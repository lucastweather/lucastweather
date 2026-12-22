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
      else reject(new Error(`Model ingest exited with ${signal ?? `code ${code}`}`));
    });
  });
}
const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is required");

const requestBlobs = await list({ prefix: "model-queue/", limit: 100 });
const now = Date.now();
const pending = [];
for (const blob of requestBlobs.blobs) {
  try {
    const response = await fetch(blob.url, { cache: "no-store" });
    if (!response.ok) continue;
    const item = await response.json();
    if (now - Number(item.requestedAt) > 48 * 60 * 60 * 1000) {
      await del(blob.url);
      continue;
    }
    pending.push({ ...item, blobUrl: blob.url });
  } catch (error) {
    console.error(`Skipping unreadable queue record ${blob.pathname}:`, error);
  }
}

// Keep the app's out-of-box location warm before a visitor opens the page.
const defaultCoordinates = { lat: 40.71, lon: -74.01 };
const defaultKey = Buffer.from(`${defaultCoordinates.lat.toFixed(2)},${defaultCoordinates.lon.toFixed(2)}`).toString("base64url");
const defaultCache = await list({ prefix: `model-cache/${defaultKey}.json`, limit: 1 });
const defaultAlreadyPending = pending.some((item) => item.key === defaultKey);
let defaultCacheCurrent = false;
if (defaultCache.blobs[0] && now - defaultCache.blobs[0].uploadedAt.getTime() <= 8 * 60 * 60 * 1000) {
  try {
    const response = await fetch(defaultCache.blobs[0].url, { cache: "no-store" });
    if (response.ok) {
      const forecast = await response.json();
      defaultCacheCurrent = forecast.precipUnitVersion === 2 && forecast.modelBlendVersion === 2;
    }
  } catch {
    // A cache that cannot be inspected will be refreshed below.
  }
}
if (
  !defaultAlreadyPending &&
  !defaultCacheCurrent
) {
  pending.push({ key: defaultKey, ...defaultCoordinates, requestedAt: now });
}

if (pending.length === 0) {
  console.log("No recent locations are waiting for model data.");
  process.exit(0);
}

// Limit one scheduled run to a bounded batch; the rest stay queued.
const batch = pending.slice(0, 20);
const temp = await mkdtemp(join(tmpdir(), "lucast-model-ingest-"));
const inputPath = join(temp, "requests.json");
const outputDir = join(temp, "forecasts");
await writeFile(inputPath, JSON.stringify(batch.map(({ key, lat, lon }) => ({ key, lat, lon }))));

try {
  await runPython([
    resolve("scripts/ingest-ecmwf.py"),
    inputPath,
    outputDir,
  ]);

  const completed = new Set();
  for (const file of await readdir(outputDir)) {
    if (!file.endsWith(".json")) continue;
    const key = file.slice(0, -5);
    const body = await readFile(join(outputDir, file), "utf8");
    const forecast = JSON.parse(body);
    try {
      const previous = await get(`model-cache/${key}.json`, { access: "public", useCache: false });
      if (previous?.statusCode === 200) {
        const cached = await new Response(previous.stream).json();
        if (Number(cached.rapidUpdatedAt) > Number(forecast.rapidUpdatedAt ?? 0)) {
          forecast.rapidUpdatedAt = cached.rapidUpdatedAt;
          forecast.rapidPrecip = cached.rapidPrecip;
        }
      }
    } catch {
      // A missing or expired model cache is expected on the first ingest.
    }
    await put(`model-cache/${key}.json`, JSON.stringify(forecast), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      ttlDays: 3,
    });
    completed.add(key);
  }

  for (const request of batch) {
    if (completed.has(request.key) && request.blobUrl) await del(request.blobUrl);
  }
  console.log(`Published ${completed.size} multi-model forecasts.`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
