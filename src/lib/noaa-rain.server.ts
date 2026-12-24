export type ObservedRainfall = {
  stationId: string;
  stationName: string;
  distanceMi: number | null;
  totalInches: number | null;
  sampleHours: number;
  observedAt: string | null;
  method: "24-hour station report" | "six-hour station reports" | "hourly station reports" | null;
} | null;

const NWS = "https://api.weather.gov";
const HEADERS = { Accept: "application/geo+json" };
function distanceMi(aLat: number, aLon: number, bLat: number, bLon: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** NOAA/NWS last-24-hour station total using one reported hourly amount per UTC hour. */
export async function getNearestStationRainfall(lat: number, lon: number): Promise<ObservedRainfall> {
  try {
    const pointResponse = await fetch(`${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: HEADERS });
    if (!pointResponse.ok) return null;
    const point = await pointResponse.json() as { properties?: { observationStations?: string } };
    const stationsUrl = point.properties?.observationStations;
    if (!stationsUrl) return null;
    const stationsResponse = await fetch(stationsUrl, { headers: HEADERS });
    if (!stationsResponse.ok) return null;
    const stations = await stationsResponse.json() as { features?: Array<{ properties?: { stationIdentifier?: string; name?: string }; geometry?: { coordinates?: [number, number] } }> };
    const nearest = (stations.features ?? []).map((feature) => {
      const coords = feature.geometry?.coordinates;
      return { id: feature.properties?.stationIdentifier, name: feature.properties?.name, distance: coords ? distanceMi(lat, lon, coords[1], coords[0]) : null };
    }).filter((station) => station.id && station.distance != null).sort((a, b) => a.distance! - b.distance!)[0];
    if (!nearest?.id) return null;

    const end = Date.now();
    const start = end - 24 * 60 * 60 * 1000;
    const url = new URL(`${NWS}/stations/${nearest.id}/observations`);
    url.search = new URLSearchParams({ start: new Date(start).toISOString(), end: new Date(end).toISOString(), limit: "500" }).toString();
    const observationsResponse = await fetch(url, { headers: HEADERS });
    if (!observationsResponse.ok) return { stationId: nearest.id, stationName: nearest.name ?? nearest.id, distanceMi: nearest.distance, totalInches: null, sampleHours: 0, observedAt: null, method: null };
    const observations = await observationsResponse.json() as { features?: Array<{ properties?: { timestamp?: string; rawMessage?: string; precipitationLastHour?: { value?: number | null; unitCode?: string } } }> };
    const rows = (observations.features ?? []).map((feature) => feature.properties).filter((p): p is NonNullable<typeof p> & { timestamp: string } => Boolean(p?.timestamp));
    const parseGroup = (raw: string | undefined, group: "6" | "7") => {
      const match = raw?.match(new RegExp(`(?:^|\\s)${group}(\\d{4})(?=\\s|$)`));
      return match ? Number(match[1]) / 100 : null;
    };
    const daily = rows.map((row) => ({ row, amount: parseGroup(row.rawMessage, "7") })).find((entry) => entry.amount !== null);
    if (daily?.amount != null) return { stationId: nearest.id, stationName: nearest.name ?? nearest.id, distanceMi: nearest.distance, totalInches: daily.amount, sampleHours: 24, observedAt: daily.row.timestamp, method: "24-hour station report" };

    // Some ASOS/METAR stations report six-hour accumulation groups rather
    // than the API's precipitationLastHour field. Sum one group per six-hour
    // window when all four windows are present.
    const sixHourBins = new Map<number, { amount: number; timestamp: string }>();
    for (const row of rows) {
      const timestampMs = Date.parse(row.timestamp);
      if (timestampMs < start || timestampMs > end) continue;
      const amount = parseGroup(row.rawMessage, "6");
      if (amount === null) continue;
      const bin = Math.min(3, Math.floor((timestampMs - start) / (6 * 60 * 60 * 1000)));
      const prior = sixHourBins.get(bin);
      if (!prior || row.timestamp > prior.timestamp) sixHourBins.set(bin, { amount, timestamp: row.timestamp });
    }
    if (sixHourBins.size === 4) {
      const values = [...sixHourBins.values()];
      return { stationId: nearest.id, stationName: nearest.name ?? nearest.id, distanceMi: nearest.distance, totalInches: values.reduce((sum, value) => sum + value.amount, 0), sampleHours: 24, observedAt: values.map((value) => value.timestamp).sort().at(-1)!, method: "six-hour station reports" };
    }

    const byHour = new Map<number, { mm: number; timestamp: string }>();
    for (const p of rows) {
      const timestamp = p?.timestamp;
      const precipitation = p?.precipitationLastHour;
      if (!timestamp || precipitation?.value == null || !Number.isFinite(precipitation.value)) continue;
      const hour = Math.floor(Date.parse(timestamp) / 3_600_000);
      const prior = byHour.get(hour);
      if (!prior || timestamp > prior.timestamp) {
        const mm = precipitation.unitCode?.includes("mm") ? precipitation.value : precipitation.value * 25.4;
        byHour.set(hour, { mm, timestamp });
      }
    }
    const reports = [...byHour.values()];
    // Missing station reports are not zero rain. Require 18 of 24 hourly reports
    // before describing the accumulated figure as a 24-hour observation.
    const totalInches = reports.length >= 18 ? reports.reduce((sum, report) => sum + report.mm, 0) / 25.4 : null;
    const observedAt = reports.length ? reports.map((report) => report.timestamp).sort().at(-1)! : null;
    return { stationId: nearest.id, stationName: nearest.name ?? nearest.id, distanceMi: nearest.distance, totalInches, sampleHours: reports.length, observedAt, method: totalInches === null ? null : "hourly station reports" };
  } catch {
    return null;
  }
}
