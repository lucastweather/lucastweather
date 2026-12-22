#!/usr/bin/env python3
"""Download and sample ECMWF, NOAA and ECCC model guidance for queued coordinates."""

from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

import requests

from eccodes import (
    codes_get,
    codes_get_double_element,
    codes_grib_find_nearest,
    codes_grib_new_from_file,
    codes_release,
)
from ecmwf.opendata import Client


PARAMETERS = ["2t", "2d", "10u", "10v", "msl", "tp", "tcc"]
MODEL_CONFIG = {
    "ifs": {"steps": list(range(0, 73, 3)), "model": "ifs"},
    "aifs": {"steps": list(range(0, 361, 6)), "model": "aifs-single"},
}
ENS_STEPS = list(range(0, 145, 6))
ENS_NUMBERS = list(range(1, 51, 5))


def c_to_f(value: float) -> float:
    return (value - 273.15) * 9 / 5 + 32


def relative_humidity(temp_k: float, dew_k: float) -> float:
    temp_c = temp_k - 273.15
    dew_c = dew_k - 273.15
    actual = math.exp((17.625 * dew_c) / (243.04 + dew_c))
    saturation = math.exp((17.625 * temp_c) / (243.04 + temp_c))
    return max(0.0, min(100.0, actual / saturation * 100))


def weather_code(temp_k: float, precip_in: float, cloud_pct: float) -> int:
    if precip_in > 0.004:
        if temp_k <= 273.15:
            return 71 if precip_in < 0.08 else 73
        return 61 if precip_in < 0.04 else 63 if precip_in < 0.25 else 65
    if cloud_pct >= 88:
        return 3
    if cloud_pct >= 55:
        return 2
    if cloud_pct >= 20:
        return 1
    return 0


def download_model(model: str, target: Path) -> datetime:
    config = MODEL_CONFIG[model]
    # The upstream client defaults to 500 retries with a two-minute backoff.
    # A missing open-data object could otherwise keep the scheduled worker
    # occupied for many hours without surfacing the actual provider response.
    params_to_try = [
        PARAMETERS,
        # Cloud cover was not included in every AIFS open-data cycle at launch.
        ["2t", "2d", "10u", "10v", "msl", "tp"],
    ]
    failures = []
    result = None
    # ECMWF publishes the same open data to AWS, Google Cloud and Azure. Try
    # another official mirror when one is temporarily returning 503s.
    for source in ("aws", "google", "azure", "ecmwf"):
        client = Client(
            source=source,
            model=config["model"],
            resol="0p25",
            maximum_retries=2,
            retry_after=3,
            use_server_retry_after=False,
        )
        for params in params_to_try:
            target.unlink(missing_ok=True)
            try:
                result = client.retrieve(
                    stream="oper",
                    type="fc",
                    param=params,
                    step=config["steps"],
                    target=str(target),
                )
                break
            except Exception as error:
                failures.append(f"{source} ({','.join(params)}): {error}")
        if result is not None:
            break
    if result is None:
        raise RuntimeError("All ECMWF sources failed: " + " | ".join(failures))
    if not target.exists() or target.stat().st_size == 0:
        raise RuntimeError(f"ECMWF {model} returned an empty GRIB file")
    return result.datetime.replace(tzinfo=timezone.utc)


def download_ecmwf_ensemble(target: Path) -> datetime:
    """Download a regular 10-member sample of ECMWF's 50-member ENS."""
    failures = []
    result = None
    for source in ("aws", "google", "azure", "ecmwf"):
        client = Client(
            source=source,
            model="ifs",
            resol="0p25",
            maximum_retries=2,
            retry_after=3,
            use_server_retry_after=False,
        )
        target.unlink(missing_ok=True)
        try:
            result = client.retrieve(
                stream="enfo",
                type="ef",
                param=PARAMETERS,
                step=ENS_STEPS,
                number=ENS_NUMBERS,
                target=str(target),
            )
            break
        except Exception as error:
            failures.append(f"{source}: {error}")
    if result is None:
        raise RuntimeError("All ECMWF ENS sources failed: " + " | ".join(failures))
    if not target.exists() or target.stat().st_size == 0:
        raise RuntimeError("ECMWF ENS returned an empty GRIB file")
    return result.datetime.replace(tzinfo=timezone.utc)


def read_nearest_fields(path: Path, sites: list[dict]) -> dict[str, dict[int, dict[str, float]]]:
    output = {site["key"]: {} for site in sites}
    grid_indices: dict[str, int] = {}
    with path.open("rb") as source:
        while handle := codes_grib_new_from_file(source):
            try:
                short_name = codes_get(handle, "shortName")
                step = int(codes_get(handle, "endStep"))
                for site in sites:
                    key = site["key"]
                    # All selected fields in one ECMWF retrieval use the same
                    # regular 0.25-degree grid and value ordering. Find each
                    # grid point once, then read that index in every field.
                    if key not in grid_indices:
                        nearest = codes_grib_find_nearest(handle, site["lat"], site["lon"])[0]
                        grid_indices[key] = int(nearest["index"])
                    value = codes_get_double_element(handle, "values", grid_indices[key])
                    row = output[key].setdefault(step, {})
                    row[short_name] = float(value)
                    if short_name == "tp":
                        units = str(codes_get(handle, "units")).lower()
                        # ECMWF migrated GRIB2 precipitation from metres to the
                        # WMO unit kg m-2. One kg m-2 is one mm of water; the
                        # legacy ECMWF unit m needs the 1000x larger scale.
                        row["tpScale"] = 1 / 25.4 if "kg" in units or "mm" in units else 39.3700787
            finally:
                codes_release(handle)
    return output


def read_nearest_ensemble_fields(
    path: Path,
    sites: list[dict],
) -> dict[str, dict[int, dict[int, dict[str, float]]]]:
    output = {site["key"]: {} for site in sites}
    grid_indices: dict[str, int] = {}
    with path.open("rb") as source:
        while handle := codes_grib_new_from_file(source):
            try:
                short_name = codes_get(handle, "shortName")
                step = int(codes_get(handle, "endStep"))
                member = int(codes_get(handle, "number"))
                units = str(codes_get(handle, "units")).lower() if short_name == "tp" else ""
                for site in sites:
                    key = site["key"]
                    if key not in grid_indices:
                        nearest = codes_grib_find_nearest(handle, site["lat"], site["lon"])[0]
                        grid_indices[key] = int(nearest["index"])
                    value = codes_get_double_element(handle, "values", grid_indices[key])
                    row = output[key].setdefault(member, {}).setdefault(step, {})
                    row[short_name] = float(value)
                    if short_name == "tp":
                        row["tpScale"] = 1 / 25.4 if "kg" in units or "mm" in units else 39.3700787
            finally:
                codes_release(handle)
    return output


def read_ncep_nearest_fields(
    path: Path,
    sites: list[dict],
    grid_indices: dict[str, int],
) -> dict[str, dict[int, dict[str, float]]]:
    aliases = {"prmsl": "msl", "mslet": "msl", "pres": "msl", "apcp": "tp"}
    output = {site["key"]: {} for site in sites}
    with path.open("rb") as source:
        while handle := codes_grib_new_from_file(source):
            try:
                short_name = codes_get(handle, "shortName").lower()
                key_name = aliases.get(short_name, short_name)
                if key_name not in {"2t", "2d", "10u", "10v", "msl", "tp", "tcc"}:
                    continue
                step = int(codes_get(handle, "endStep"))
                for site in sites:
                    key = site["key"]
                    if key not in grid_indices:
                        nearest = codes_grib_find_nearest(handle, site["lat"], site["lon"])[0]
                        grid_indices[key] = int(nearest["index"])
                    value = codes_get_double_element(handle, "values", grid_indices[key])
                    row = output[key].setdefault(step, {})
                    row[key_name] = float(value)
                    if key_name == "tp":
                        row["tpStart"] = int(codes_get(handle, "startStep"))
            finally:
                codes_release(handle)
    return output


def ncep_cycle(model: str) -> datetime:
    now = datetime.now(timezone.utc)
    if model == "hrrr":
        at = now - timedelta(hours=2)
        return at.replace(minute=0, second=0, microsecond=0)
    # GFS 384-hour files take longer to appear than HRRR's short cycles.
    at = now - timedelta(hours=8)
    return at.replace(hour=(at.hour // 6) * 6, minute=0, second=0, microsecond=0)


def download_ncep_model(
    sites: list[dict],
    tmp: Path,
    model: str,
) -> tuple[datetime | None, dict[str, dict[int, dict[str, float]]]]:
    """Download regionalized GFS, GEFS mean, or HRRR GRIB2 subsets from NOMADS."""
    if model == "gfs":
        cycle = ncep_cycle(model)
        steps = [*range(0, 73, 3), *range(84, 385, 12)]
        endpoint = "filter_gfs_0p25.pl"
        path = "pgrb2.0p25"
        directory = f"/gfs.{cycle:%Y%m%d}/{cycle:%H}/atmos"
        params = {
            "var_TMP": "on", "lev_2_m_above_ground": "on",
            "var_DPT": "on", "var_UGRD": "on", "lev_10_m_above_ground": "on",
            "var_VGRD": "on", "var_PRMSL": "on", "lev_mean_sea_level": "on",
            "var_APCP": "on", "lev_surface": "on",
            "var_TCDC": "on", "lev_entire_atmosphere": "on",
        }
        eligible_sites = sites
    elif model == "gefs":
        cycle = ncep_cycle(model)
        steps = list(range(0, 241, 6))
        endpoint = "filter_gefs_atmos_0p25s.pl"
        path = "pgrb2s.0p25"
        directory = f"/gefs.{cycle:%Y%m%d}/{cycle:%H}/atmos/pgrb2sp25"
        params = {
            "var_TMP": "on", "lev_2_m_above_ground": "on",
            "var_DPT": "on",
            "var_UGRD": "on", "var_VGRD": "on", "lev_10_m_above_ground": "on",
            "var_PRMSL": "on", "lev_mean_sea_level": "on",
            "var_APCP": "on", "lev_surface": "on",
            "var_TCDC": "on", "lev_entire_atmosphere": "on",
        }
        eligible_sites = sites
    elif model == "hrrr":
        cycle = ncep_cycle(model)
        steps = list(range(0, 19))
        endpoint = "filter_hrrr_2d.pl"
        path = "wrfsfc"
        directory = f"/hrrr.{cycle:%Y%m%d}/conus"
        params = {
            "var_TMP": "on", "lev_2_m_above_ground": "on",
            "var_DPT": "on", "var_UGRD": "on", "lev_10_m_above_ground": "on",
            "var_VGRD": "on", "var_PRES": "on", "lev_surface": "on",
            "var_APCP": "on", "var_TCDC": "on", "lev_entire_atmosphere": "on",
        }
        eligible_sites = [
            site for site in sites
            if 24 <= site["lat"] <= 51
            and -127 <= site["lon"] <= -64
        ]
    else:
        raise ValueError(f"Unsupported NOAA model: {model}")
    all_fields = {site["key"]: {} for site in sites}
    if not eligible_sites:
        return None, all_fields
    params["subregion"] = ""
    # Group queued locations into 5-degree tiles. Each NOAA request then
    # downloads only the variables and area needed by that tile.
    tiles: dict[tuple[int, int], list[dict]] = {}
    for site in eligible_sites:
        global_grid = model in {"gfs", "gefs"}
        lat_origin = -90
        lon = site["lon"] % 360 if global_grid else site["lon"]
        lon_origin = 0 if global_grid else -180
        lat_tile = math.floor((site["lat"] - lat_origin) / 5)
        lon_tile = math.floor((lon - lon_origin) / 5)
        tiles.setdefault((lat_tile, lon_tile), []).append(site)

    target_dir = tmp / model
    target_dir.mkdir(parents=True, exist_ok=True)
    for (lat_tile, lon_tile), tile_sites in tiles.items():
        global_grid = model in {"gfs", "gefs"}
        lat_origin = -90
        lon_origin = 0 if global_grid else -180
        bottom = max(-90, lat_origin + lat_tile * 5 - 1)
        top = min(90, bottom + 7)
        left = max(lon_origin, lon_origin + lon_tile * 5 - 1)
        right = min(lon_origin + 360, lon_origin + lon_tile * 5 + 6)
        grid_indices: dict[str, int] = {}
        for step in steps:
            lead = f"{step:03d}" if model == "gfs" else f"{step:02d}"
            if model in {"gfs", "gefs"}:
                filename = f"gfs.t{cycle:%H}z.{path}.f{lead}"
                if model == "gefs":
                    filename = f"geavg.t{cycle:%H}z.{path}.f{lead}"
            else:
                filename = f"hrrr.t{cycle:%H}z.{path}f{lead}.grib2"
            query = {
                **params,
                "file": filename,
                "leftlon": left,
                "rightlon": right,
                "toplat": top,
                "bottomlat": bottom,
                "dir": directory,
            }
            url = f"https://nomads.ncep.noaa.gov/cgi-bin/{endpoint}?" + urlencode(query)
            response = None
            for attempt in range(3):
                try:
                    response = requests.get(url, timeout=120)
                    if response.status_code == 404:
                        break
                    response.raise_for_status()
                    break
                except requests.RequestException:
                    if attempt == 2:
                        raise
                    import time
                    time.sleep(2 * (attempt + 1))
            if response is None or response.status_code == 404:
                continue
            if not response.content.startswith(b"GRIB"):
                raise RuntimeError(f"NOAA NOMADS returned a non-GRIB response for {model.upper()} f{lead}")
            grib_path = target_dir / f"tile-{lat_tile}-{lon_tile}-f{lead}.grib2"
            grib_path.write_bytes(response.content)
            fields = read_ncep_nearest_fields(grib_path, tile_sites, grid_indices)
            for key, lead_fields in fields.items():
                all_fields[key].update(lead_fields)
            grib_path.unlink(missing_ok=True)
            print(f"Downloaded {model.upper()} f{lead} for tile {lat_tile}/{lon_tile}", flush=True)
    return cycle, all_fields


def current_leads(cycle: datetime, now: datetime, count: int = 2) -> list[int]:
    first = max(1, math.floor((now - cycle).total_seconds() / 3600) + 1)
    return list(range(first, first + count))


def sample_precip_grib(path: Path, sites: list[dict], base: datetime, step: int, model: str) -> dict[str, list[dict]]:
    samples: dict[str, list[dict]] = {site["key"]: [] for site in sites}
    grid_indices: dict[str, int] = {}
    inspected = False
    with path.open("rb") as source:
        while handle := codes_grib_new_from_file(source):
            try:
                short_name = codes_get(handle, "shortName").lower()
                param_id = int(codes_get(handle, "paramId"))
                if short_name not in {"tp", "apcp"} and param_id not in {61, 228}:
                    if model == "hrdps" and not inspected:
                        print(
                            "ECCC HRDPS first field metadata: "
                            f"shortName={short_name}, paramId={param_id}, units={codes_get(handle, 'units')}",
                            flush=True,
                        )
                        inspected = True
                    continue
                for site in sites:
                    key = site["key"]
                    if key not in grid_indices:
                        nearest = codes_grib_find_nearest(handle, site["lat"], site["lon"])[0]
                        grid_indices[key] = int(nearest["index"])
                    value_mm = float(codes_get_double_element(handle, "values", grid_indices[key]))
                    samples[key].append({
                        "timeMs": int((base + timedelta(hours=step)).timestamp() * 1000),
                        "precip": max(0.0, value_mm / 25.4),
                        "model": model,
                    })
            finally:
                codes_release(handle)
    return samples


def download_rrfs_minute_precip(sites: list[dict], tmp: Path) -> dict[str, list[dict]]:
    """Read only the hourly APCP messages from NOAA's operational 3 km RRFS GRIBs."""
    now = datetime.now(timezone.utc)
    # RRFS core cycles are every 6 hours. Allow three hours for the hourly
    # precipitation messages to land before selecting that cycle.
    available = now - timedelta(hours=3)
    cycle = available.replace(hour=(available.hour // 6) * 6, minute=0, second=0, microsecond=0)
    steps = current_leads(cycle, now, 3)
    eligible = [site for site in sites if 24 <= site["lat"] <= 51 and -127 <= site["lon"] <= -64]
    output = {site["key"]: [] for site in sites}
    if not eligible:
        return output
    target_dir = tmp / "rrfs"
    target_dir.mkdir(parents=True, exist_ok=True)
    for step in steps:
        stem = f"rrfs.t{cycle:%H}z.2dfld.3km.f{step:03d}.conus.grib2"
        base_url = f"https://noaa-rrfs-ops-pds.s3.amazonaws.com/rrfs.{cycle:%Y%m%d}/{cycle:%H}/{stem}"
        index_response = requests.get(base_url + ".idx", timeout=30)
        index_response.raise_for_status()
        index_lines = index_response.text.splitlines()
        selected = next((i for i, line in enumerate(index_lines)
                         if ":APCP:surface:" in line and "acc fcst" in line.lower()), None)
        if selected is None:
            raise RuntimeError(f"RRFS index has no surface accumulated precipitation field for f{step:03d}")
        start = int(index_lines[selected].split(":", 2)[1])
        end = None
        for line in index_lines[selected + 1:]:
            next_start = int(line.split(":", 2)[1])
            if next_start > start:
                end = next_start - 1
                break
        if end is None:
            head = requests.head(base_url, timeout=30)
            head.raise_for_status()
            end = int(head.headers["Content-Length"]) - 1
        response = requests.get(base_url, headers={"Range": f"bytes={start}-{end}"}, timeout=90)
        if response.status_code != 206:
            raise RuntimeError(f"RRFS did not honor the GRIB byte-range request (HTTP {response.status_code})")
        grib_path = target_dir / f"rrfs-f{step:03d}-apcp.grib2"
        grib_path.write_bytes(response.content)
        fields = sample_precip_grib(grib_path, eligible, cycle, step, "rrfs")
        for key, points in fields.items():
            output[key].extend(points)
        grib_path.unlink(missing_ok=True)
        print(f"Sampled NOAA RRFS 3 km APCP f{step:03d}", flush=True)
    return output


def download_hrrr_minute_precip(sites: list[dict], tmp: Path) -> dict[str, list[dict]]:
    """Sample NOAA HRRR precipitation over a small NOMADS subset around US sites."""
    now = datetime.now(timezone.utc)
    cycle = ncep_cycle("hrrr")
    steps = current_leads(cycle, now, 3)
    eligible = [site for site in sites if 24 <= site["lat"] <= 51 and -127 <= site["lon"] <= -64]
    output = {site["key"]: [] for site in sites}
    if not eligible:
        return output
    tiles: dict[tuple[int, int], list[dict]] = {}
    for site in eligible:
        tiles.setdefault((math.floor((site["lat"] + 90) / 5), math.floor((site["lon"] + 180) / 5)), []).append(site)
    target_dir = tmp / "hrrr-minute"
    target_dir.mkdir(parents=True, exist_ok=True)
    output_steps = set(steps)
    for (lat_tile, lon_tile), tile_sites in tiles.items():
        bottom, left = -90 + lat_tile * 5 - 1, -180 + lon_tile * 5 - 1
        query_base = {
            "var_APCP": "on", "lev_surface": "on", "subregion": "",
            "leftlon": max(-180, left), "rightlon": min(180, left + 7),
            "toplat": min(90, bottom + 7), "bottomlat": max(-90, bottom),
            "dir": f"/hrrr.{cycle:%Y%m%d}/conus",
        }
        grid_indices: dict[str, int] = {}
        cumulative: dict[str, float] = {site["key"]: 0.0 for site in tile_sites}
        for step in range(1, max(steps) + 1):
            lead = f"{step:02d}"
            query = {**query_base, "file": f"hrrr.t{cycle:%H}z.wrfsfcf{lead}.grib2"}
            url = "https://nomads.ncep.noaa.gov/cgi-bin/filter_hrrr_2d.pl?" + urlencode(query)
            response = requests.get(url, timeout=90)
            if response.status_code == 404:
                continue
            response.raise_for_status()
            if not response.content.startswith(b"GRIB"):
                raise RuntimeError(f"NOAA NOMADS returned a non-GRIB response for HRRR f{lead}")
            grib_path = target_dir / f"hrrr-{lat_tile}-{lon_tile}-f{lead}.grib2"
            grib_path.write_bytes(response.content)
            fields = read_ncep_nearest_fields(grib_path, tile_sites, grid_indices)
            for key, rows in fields.items():
                row = rows.get(step, {})
                if "tp" in row:
                    total_mm = row["tp"]
                    start_step = row.get("tpStart", 0)
                    if start_step < step - 1:
                        amount_mm = max(0.0, total_mm - cumulative[key])
                        cumulative[key] = max(cumulative[key], total_mm)
                    else:
                        amount_mm = max(0.0, total_mm)
                    if step in output_steps:
                        output[key].append({
                            "timeMs": int((cycle + timedelta(hours=step)).timestamp() * 1000),
                            "precip": amount_mm / 25.4,
                            "model": "hrrr",
                        })
            grib_path.unlink(missing_ok=True)
            print(f"Sampled NOAA HRRR APCP f{lead} for tile {lat_tile}/{lon_tile}", flush=True)
    return output


def download_hrdps_minute_precip(sites: list[dict], tmp: Path) -> dict[str, list[dict]]:
    """Sample Canada's operational 2.5 km HRDPS hourly precipitation fields."""
    now = datetime.now(timezone.utc)
    available = now - timedelta(hours=3)
    cycle = available.replace(hour=(available.hour // 6) * 6, minute=0, second=0, microsecond=0)
    steps = current_leads(cycle, now, 2)
    eligible = [site for site in sites if 37 <= site["lat"] <= 83 and -141 <= site["lon"] <= -48]
    output = {site["key"]: [] for site in sites}
    if not eligible:
        return output
    target_dir = tmp / "hrdps"
    target_dir.mkdir(parents=True, exist_ok=True)
    for step in steps:
        # HRDPS publishes run-to-date APCP at f001, then a direct 1 h amount.
        field = "APCP_Sfc" if step == 1 else "APCP-Accum1h_Sfc"
        lead = f"{step:03d}"
        filename = f"{cycle:%Y%m%d}T{cycle:%H}Z_MSC_HRDPS-WEonG_{field}_RLatLon0.0225_PT{lead}H.grib2"
        url = f"https://dd.weather.gc.ca/today/model_hrdps/continental/2.5km/{cycle:%H}/{lead}/{filename}"
        response = requests.get(url, timeout=90)
        if response.status_code == 404:
            continue
        response.raise_for_status()
        if not response.content.startswith(b"GRIB"):
            raise RuntimeError(f"ECCC returned a non-GRIB response for HRDPS f{lead}")
        grib_path = target_dir / filename
        grib_path.write_bytes(response.content)
        fields = sample_precip_grib(grib_path, eligible, cycle, step, "hrdps")
        for key, points in fields.items():
            output[key].extend(points)
        grib_path.unlink(missing_ok=True)
        print(f"Sampled ECCC HRDPS 2.5 km APCP f{lead}", flush=True)
    return output


def download_rapid_model_precip(sites: list[dict], tmp: Path) -> tuple[int, dict[str, list[dict]]]:
    updated_at = int(datetime.now(timezone.utc).timestamp() * 1000)
    output = {site["key"]: [] for site in sites}
    sources = (
        ("RRFS", download_rrfs_minute_precip),
        ("HRRR", download_hrrr_minute_precip),
        ("HRDPS", download_hrdps_minute_precip),
    )
    for label, downloader in sources:
        try:
            points_by_site = downloader(sites, tmp)
            count = sum(len(points) for points in points_by_site.values())
            if count:
                for key, points in points_by_site.items():
                    output[key].extend(points)
                print(f"Downloaded {count} {label} rapid precipitation samples", flush=True)
        except Exception as error:
            print(f"{label} rapid precipitation ingest failed: {error}", file=sys.stderr, flush=True)
    return updated_at, output


def to_hours(
    site: dict,
    model_fields: dict[int, dict[str, float]],
    base: datetime,
    *,
    precip_is_interval: bool = False,
    precip_scale: float = 39.3700787,
    cloud_is_percent: bool = False,
) -> list[dict]:
    precip_by_step: dict[int, float] = {}
    previous_total = 0.0
    hours = []
    for step in sorted(model_fields):
        fields = model_fields[step]
        temp_k = fields.get("2t")
        if temp_k is None:
            continue
        dew_k = fields.get("2d", temp_k - 5)
        u = fields.get("10u", 0)
        v = fields.get("10v", 0)
        speed = math.hypot(u, v)
        wind_mph = speed * 2.236936
        direction = (math.degrees(math.atan2(-u, -v)) + 360) % 360
        total_m = fields.get("tp", previous_total)
        if precip_is_interval and fields.get("tpStart", 0) > 0:
            precip_amount = total_m
        elif precip_is_interval or total_m < previous_total:
            precip_amount = max(0.0, total_m - previous_total) if total_m >= previous_total else total_m
        else:
            precip_amount = total_m - previous_total
        precip_in = max(0.0, precip_amount) * fields.get("tpScale", precip_scale)
        previous_total = max(previous_total, total_m)
        cloud_raw = fields.get("tcc", 0.4)
        cloud = max(0.0, min(100.0, cloud_raw if cloud_is_percent else cloud_raw * 100))
        valid = base + timedelta(hours=step)
        hours.append({
            "timeMs": int(valid.timestamp() * 1000),
            "temp": c_to_f(temp_k),
            "dewPoint": c_to_f(dew_k),
            "humidity": relative_humidity(temp_k, dew_k),
            "pressure": fields.get("msl", 101325) / 3386.389,
            "windSpeed": wind_mph,
            "windGust": wind_mph * 1.35,
            "windDirection": direction,
            "cloudCover": cloud,
            "uvIndex": 0,
            "precip": precip_in,
            "precipProb": 70 if precip_in > 0.004 else 5,
            "weatherCode": weather_code(temp_k, precip_in, cloud),
        })
    return hours


def mean_ensemble_hours(members: list[list[dict]]) -> list[dict]:
    """Reduce sampled member traces to a mean and empirical rain probability."""
    by_time: dict[int, list[dict]] = {}
    for member in members:
        for hour in member:
            by_time.setdefault(hour["timeMs"], []).append(hour)

    result = []
    averaged_fields = (
        "temp", "dewPoint", "humidity", "pressure", "windSpeed", "windGust",
        "cloudCover", "uvIndex", "precip",
    )
    for time_ms in sorted(by_time):
        samples = by_time[time_ms]
        row = {key: sum(sample[key] for sample in samples) / len(samples) for key in averaged_fields}
        u = sum(-sample["windSpeed"] * math.sin(math.radians(sample["windDirection"])) for sample in samples)
        v = sum(-sample["windSpeed"] * math.cos(math.radians(sample["windDirection"])) for sample in samples)
        row["timeMs"] = time_ms
        row["windDirection"] = (math.degrees(math.atan2(-u, -v)) + 360) % 360
        row["precipProb"] = 100 * sum(sample["precip"] > 0.004 for sample in samples) / len(samples)
        temp_k = (row["temp"] - 32) * 5 / 9 + 273.15
        row["weatherCode"] = weather_code(temp_k, row["precip"], row["cloudCover"])
        result.append(row)
    return result


def blend_models(models: list[list[dict]]) -> list[dict]:
    by_time: dict[int, list[dict]] = {}
    for model in models:
        for row in model:
            by_time.setdefault(row["timeMs"], []).append(row)

    blended = []
    averaged = ("temp", "dewPoint", "humidity", "pressure", "windSpeed", "cloudCover", "precip", "precipProb")
    for time_ms in sorted(by_time):
        samples = by_time[time_ms]
        row = dict(samples[0])
        for key in averaged:
            row[key] = sum(sample[key] for sample in samples) / len(samples)
        row["windGust"] = max(sample["windGust"] for sample in samples)
        u = sum(-sample["windSpeed"] * math.sin(math.radians(sample["windDirection"])) for sample in samples)
        v = sum(-sample["windSpeed"] * math.cos(math.radians(sample["windDirection"])) for sample in samples)
        row["windDirection"] = (math.degrees(math.atan2(-u, -v)) + 360) % 360
        if any(sample["weatherCode"] >= 95 for sample in samples):
            row["weatherCode"] = 95
        blended.append(row)
    return blended


def interpolate_hourly(points: list[dict]) -> list[dict]:
    """Expand native 3/6-hour model output to the app's hourly forecast grid."""
    if len(points) < 2:
        return points
    result = [dict(points[0])]
    result[0]["precip"] = 0.0
    continuous = (
        "temp", "dewPoint", "humidity", "pressure", "windSpeed", "windGust",
        "precipProb", "cloudCover", "uvIndex",
    )
    for left, right in zip(points, points[1:]):
        gap = max(1, round((right["timeMs"] - left["timeMs"]) / 3_600_000))
        angle_delta = ((right["windDirection"] - left["windDirection"] + 180) % 360) - 180
        for hour in range(1, gap + 1):
            fraction = hour / gap
            row = dict(left)
            row["timeMs"] = left["timeMs"] + hour * 3_600_000
            for key in continuous:
                row[key] = left[key] + (right[key] - left[key]) * fraction
            row["windDirection"] = (left["windDirection"] + angle_delta * fraction) % 360
            # Model precipitation is accumulated since the previous lead; spread
            # that interval's total evenly across its constituent hourly rows.
            row["precip"] = right["precip"] / gap
            row["weatherCode"] = left["weatherCode"] if fraction < 0.5 else right["weatherCode"]
            result.append(row)
    return result


def main() -> None:
    request_file = Path(sys.argv[1])
    output_dir = Path(sys.argv[2])
    output_dir.mkdir(parents=True, exist_ok=True)
    requests = json.loads(request_file.read_text(encoding="utf-8"))
    sites = [{"key": item["key"], "lat": item["lat"], "lon": item["lon"]} for item in requests]
    if not sites:
        return

    tmp = Path(".model-ingest")
    tmp.mkdir(exist_ok=True)
    if len(sys.argv) > 3 and sys.argv[3] == "--rapid-only":
        updated_at, rapid_by_site = download_rapid_model_precip(sites, tmp)
        if not any(rapid_by_site.values()):
            raise RuntimeError("No RRFS, HRRR, or HRDPS precipitation samples were available")
        for site in sites:
            points = sorted(rapid_by_site.get(site["key"], []), key=lambda point: (point["timeMs"], point["model"]))
            if points:
                (output_dir / f"{site['key']}.json").write_text(
                    json.dumps({"rapidUpdatedAt": updated_at, "rapidPrecip": points}, separators=(",", ":")),
                    encoding="utf-8",
                )
        return

    model_results = {}
    for model in ("ifs", "aifs"):
        target = tmp / f"{model}.grib2"
        try:
            print(f"Downloading ECMWF {model.upper()}…", flush=True)
            base = download_model(model, target)
            print(f"Sampling ECMWF {model.upper()} fields…", flush=True)
            model_results[model] = (base, read_nearest_fields(target, sites))
            print(f"Downloaded and sampled ECMWF {model.upper()} from {base.isoformat()}", flush=True)
        except Exception as error:
            print(f"ECMWF {model.upper()} ingest failed: {error}", file=sys.stderr, flush=True)

    gfs_cycle = None
    gfs_fields = None
    try:
        print("Downloading NOAA GFS subsets…", flush=True)
        gfs_cycle, gfs_fields = download_ncep_model(sites, tmp, "gfs")
        print(f"Downloaded NOAA GFS from {gfs_cycle.isoformat()}", flush=True)
    except Exception as error:
        print(f"NOAA GFS ingest failed: {error}", file=sys.stderr, flush=True)

    ncep_results = {}
    if gfs_cycle is not None and gfs_fields is not None:
        ncep_results["gfs"] = (gfs_cycle, gfs_fields)
    try:
        print("Downloading NOAA GEFS ensemble-mean subsets…", flush=True)
        gefs_cycle, gefs_fields = download_ncep_model(sites, tmp, "gefs")
        if gefs_cycle is not None:
            ncep_results["gefs"] = (gefs_cycle, gefs_fields)
            print(f"Downloaded NOAA GEFS ensemble mean from {gefs_cycle.isoformat()}", flush=True)
    except Exception as error:
        print(f"NOAA GEFS ensemble ingest failed: {error}", file=sys.stderr, flush=True)

    ecmwf_ens = None
    try:
        ens_target = tmp / "ecmwf-ens.grib2"
        print("Downloading ECMWF ENS member sample…", flush=True)
        ens_cycle = download_ecmwf_ensemble(ens_target)
        ens_fields = read_nearest_ensemble_fields(ens_target, sites)
        ecmwf_ens = (ens_cycle, ens_fields)
        print(f"Downloaded and sampled 10 ECMWF ENS members from {ens_cycle.isoformat()}", flush=True)
    except Exception as error:
        print(f"ECMWF ENS ingest failed: {error}", file=sys.stderr, flush=True)

    try:
        print("Downloading NOAA HRRR subsets…", flush=True)
        hrrr_cycle, hrrr_fields = download_ncep_model(sites, tmp, "hrrr")
        if hrrr_cycle is not None:
            ncep_results["hrrr"] = (hrrr_cycle, hrrr_fields)
            print(f"Downloaded NOAA HRRR from {hrrr_cycle.isoformat()}", flush=True)
    except Exception as error:
        print(f"NOAA HRRR ingest failed: {error}", file=sys.stderr, flush=True)

    if not model_results and not ncep_results and not ecmwf_ens:
        raise RuntimeError("No ECMWF or NOAA model data could be downloaded")

    generated_at = int(datetime.now(timezone.utc).timestamp() * 1000)
    source_labels = {
        "ifs": "ECMWF IFS",
        "aifs": "ECMWF AIFS",
        "gfs": "NOAA GFS",
        "gefs": "NOAA GEFS ensemble mean",
        "hrrr": "NOAA HRRR",
    }
    model_sources = [source_labels[model] for model in [*model_results, *ncep_results]]
    if ecmwf_ens:
        model_sources.append("ECMWF ENS (10 members)")
    for site in sites:
        members = []
        for model, (base, fields_by_site) in model_results.items():
            members.append(to_hours(site, fields_by_site.get(site["key"], {}), base))
        for model, (base, fields_by_site) in ncep_results.items():
            model_hours = to_hours(
                site,
                fields_by_site.get(site["key"], {}),
                base,
                precip_is_interval=True,
                precip_scale=1 / 25.4,
                cloud_is_percent=True,
            )
            if model_hours:
                members.append(interpolate_hourly(model_hours))
        if ecmwf_ens:
            ens_cycle, fields_by_site = ecmwf_ens
            ens_member_hours = [
                to_hours(site, steps, ens_cycle)
                for steps in fields_by_site.get(site["key"], {}).values()
            ]
            ens_member_hours = [hours for hours in ens_member_hours if hours]
            if ens_member_hours:
                members.append(interpolate_hourly(mean_ensemble_hours(ens_member_hours)))
        if not members:
            continue
        hours = blend_models(members)
        if len(hours) < 24:
            continue
        hours = interpolate_hourly(hours)
        (output_dir / f"{site['key']}.json").write_text(
            json.dumps({
                "generatedAt": generated_at,
                "precipUnitVersion": 2,
                "modelBlendVersion": 2,
                "modelSources": model_sources,
                "hours": hours,
            }, separators=(",", ":")),
            encoding="utf-8",
        )


if __name__ == "__main__":
    main()
