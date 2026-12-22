import { del, get, list, put } from "@vercel/blob";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

function runPython(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON ?? "python3", args, { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Rapid model ingest exited with ${signal ?? `code ${code}`}`));
    });
  });
}

if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("BLOB_READ_WRITE_TOKEN is required");

async function readForecast(key) {
  const blob = await get(`model-cache/${key}.json`, { access: "public", useCache: false });
  if (!blob || blob.statusCode !== 200) return null;
  return await new Response(blob.stream).json();
}

const queue = await list({ prefix: "model-rapid-queue/", limit: 100 });
const pending = [];
const now = Date.now();
for (const blob of queue.blobs) {
  try {
    const response = await fetch(blob.url, { cache: "no-store" });
    if (!response.ok) continue;
    const item = await response.json();
    if (now - Number(item.requestedAt) > 48 * 60 * 60 * 1000) {
      await del(blob.url);
      continue;
    }
    if (item.lat < 24 || item.lat > 83 || item.lon < -141 || item.lon > -48) {
      await del(blob.url);
      continue;
    }
    pending.push({ ...item, blobUrl: blob.url });
  } catch (error) {
    console.error(`Skipping unreadable rapid queue record ${blob.pathname}:`, error);
  }
}

const defaultCoordinates = { lat: 40.71, lon: -74.01 };
const defaultKey = Buffer.from(`${defaultCoordinates.lat.toFixed(2)},${defaultCoordinates.lon.toFixed(2)}`).toString("base64url");
if (!pending.some((item) => item.key === defaultKey)) {
  const cached = await readForecast(defaultKey).catch(() => null);
  if (
    process.env.FORCE_RAPID_REFRESH === "true" ||
    !cached?.rapidUpdatedAt ||
    now - cached.rapidUpdatedAt > 45 * 60 * 1000
  ) {
    pending.unshift({ key: defaultKey, ...defaultCoordinates, requestedAt: now, isDefault: true });
  }
}

if (pending.length === 0) {
  console.log("No locations need a rapid-model refresh.");
  process.exit(0);
}

const batch = pending.slice(0, 20);
const temp = await mkdtemp(join(tmpdir(), "lucast-rapid-ingest-"));
const inputPath = join(temp, "requests.json");
const outputDir = join(temp, "forecasts");
await writeFile(inputPath, JSON.stringify(batch.map(({ key, lat, lon }) => ({ key, lat, lon }))));

try {
  await runPython([resolve("scripts/ingest-ecmwf.py"), inputPath, outputDir, "--rapid-only"]);
  const completed = new Set();
  for (const file of await readdir(outputDir)) {
    if (!file.endsWith(".json")) continue;
    const key = file.slice(0, -5);
    const fresh = JSON.parse(await readFile(join(outputDir, file), "utf8"));
    const previous = await readForecast(key).catch(() => null);
    const forecast = {
      generatedAt: Number(previous?.generatedAt) || 0,
      precipUnitVersion: Number(previous?.precipUnitVersion) || 0,
      modelBlendVersion: Number(previous?.modelBlendVersion) || 0,
      modelSources: Array.isArray(previous?.modelSources) ? previous.modelSources : [],
      hours: Array.isArray(previous?.hours) ? previous.hours : [],
      rapidUpdatedAt: fresh.rapidUpdatedAt,
      rapidPrecip: fresh.rapidPrecip,
    };
    await put(`model-cache/${key}.json`, JSON.stringify(forecast), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      ttlDays: 3,
    });
    completed.add(key);
  }

  for (const item of batch) {
    if (completed.has(item.key) && item.blobUrl) await del(item.blobUrl);
  }
  console.log(`Published rapid-model precipitation for ${completed.size} locations.`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
