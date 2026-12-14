import { PNG } from "pngjs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Berlin and its immediate surroundings (Oranienburg to Königs Wusterhausen,
// Falkensee to Strausberg) rather than all of Brandenburg.
const BOUNDS = { west: 12.7, east: 13.94, south: 52.26, north: 52.8 };
// ~0.02 degrees of latitude is about 2.2km at this latitude, matching ICON-D2's
// own native grid spacing — finer than this wouldn't add real information, since
// the model itself doesn't resolve anything smaller.
const STEP_DEG = 0.02;
const BATCH_SIZE = 100; // Open-Meteo GET requests stay under URL length limits at this batch size.
// Open-Meteo appears to count each location in a multi-location request
// toward its per-minute quota, and the sandbox's shared egress IP means
// other unrelated traffic eats into the same quota — 6s between 100-location
// batches (1000 locations/min) was still tripping the minutely limit
// constantly, so this is deliberately conservative.
const BATCH_DELAY_MS = 15000;
// Open-Meteo's own retry-after for its minutely cap is "one minute" — waiting
// only 15s (as this used to) frequently retried into the same still-open
// window and just kept tripping it again.
const RATE_LIMIT_RETRY_MS = 65000;
const MAX_RATE_LIMIT_RETRIES = 10;
// ICON-D2 runs every 3h and each run covers 48h, so every frame is stored and
// the map picks the current hour. Every location costs one API call no matter
// how many hours it returns, so one grid fetch costs ~1,800 of the 10,000
// daily calls: taking only every second run keeps a frequent schedule under
// that cap while the stored frames still reach well past the next fetch.
const FORECAST_HOURS = 48;
const MIN_HOURS_BETWEEN_RUNS = 6;
// Open-Meteo advises waiting this long after a run's availability time.
const AVAILABILITY_GRACE_S = 600;
const MODEL_META_URL =
  "https://api.open-meteo.com/data/dwd_icon_d2/static/meta.json";
const force = process.argv.includes("--force");

const width = Math.round((BOUNDS.east - BOUNDS.west) / STEP_DEG) + 1;
const height = Math.round((BOUNDS.north - BOUNDS.south) / STEP_DEG) + 1;

const points = [];
for (let row = 0; row < height; row++) {
  for (let col = 0; col < width; col++) {
    points.push({
      lat: BOUNDS.south + row * STEP_DEG,
      lon: BOUNDS.west + col * STEP_DEG,
    });
  }
}

const outDir = new URL("../public/wind/", import.meta.url);

// Node's fetch doesn't honor the sandbox's HTTPS_PROXY env var; curl does.
async function curlJson(url) {
  const { stdout } = await execFileAsync("curl", ["-sL", url], {
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

async function readStoredRunTime() {
  try {
    const stored = JSON.parse(await readFile(new URL("wind.json", outDir)));
    return stored.runInitTime ? Date.parse(stored.runInitTime) / 1000 : null;
  } catch {
    return null;
  }
}

// The model metadata endpoint doesn't count toward the API quota.
const modelMeta = await curlJson(MODEL_META_URL);
const runInitTime = modelMeta.last_run_initialisation_time;
const storedRunTime = await readStoredRunTime();
const nowS = Date.now() / 1000;
const runLabel = new Date(runInitTime * 1000).toISOString();

if (!force) {
  if (nowS < modelMeta.last_run_availability_time + AVAILABILITY_GRACE_S) {
    console.log(`Run ${runLabel} was only just published; try again shortly.`);
    process.exit(0);
  }
  if (
    storedRunTime !== null &&
    runInitTime - storedRunTime < MIN_HOURS_BETWEEN_RUNS * 3600
  ) {
    console.log(
      `Stored data (run ${new Date(storedRunTime * 1000).toISOString()}) is recent enough; latest run is ${runLabel}. Use --force to fetch anyway.`,
    );
    process.exit(0);
  }
}

async function fetchBatch(batch) {
  const lat = batch.map((p) => p.lat.toFixed(3)).join(",");
  const lon = batch.map((p) => p.lon.toFixed(3)).join(",");
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=wind_speed_10m,wind_direction_10m&models=icon_d2` +
    `&forecast_hours=${FORECAST_HOURS}&wind_speed_unit=ms&timeformat=unixtime`;
  let data;
  for (let attempt = 0; ; attempt++) {
    data = await curlJson(url);
    if (!data.error) break;
    // A daily cap won't clear by waiting within the same run — retrying just
    // burns more of tomorrow's quota for nothing.
    if (/daily/i.test(data.reason)) {
      throw new Error(`Open-Meteo error: ${data.reason}`);
    }
    if (attempt >= MAX_RATE_LIMIT_RETRIES) {
      throw new Error(`Open-Meteo error: ${data.reason}`);
    }
    console.log(
      `\n  rate limited, waiting ${RATE_LIMIT_RETRY_MS / 1000}s... (${data.reason})`,
    );
    await new Promise((r) => setTimeout(r, RATE_LIMIT_RETRY_MS));
  }
  const list = Array.isArray(data) ? data : [data];
  return list.map((entry) => {
    const { time, wind_speed_10m, wind_direction_10m } = entry.hourly;
    return time.map((t, h) => {
      const speed = wind_speed_10m[h];
      const dirDeg = wind_direction_10m[h];
      // Hours past the end of the model run come back as null.
      if (speed == null || dirDeg == null) return null;
      const dirRad = (dirDeg * Math.PI) / 180;
      // Meteorological convention: direction is where the wind blows FROM.
      return {
        u: -speed * Math.sin(dirRad),
        v: -speed * Math.cos(dirRad),
        time: t,
      };
    });
  });
}

console.log(
  `Fetching run ${runLabel}: ${points.length} grid points (${width}x${height}) x ${FORECAST_HOURS}h from Open-Meteo (ICON-D2)...`,
);

// series[pointIndex][hour] = { u, v, time } | null
const series = new Array(points.length);
for (let i = 0; i < points.length; i += BATCH_SIZE) {
  const batch = points.slice(i, i + BATCH_SIZE);
  const batchResults = await fetchBatch(batch);
  for (let j = 0; j < batchResults.length; j++) series[i + j] = batchResults[j];
  process.stdout.write(
    `\r  ${Math.min(i + BATCH_SIZE, points.length)}/${points.length}`,
  );
  if (i + BATCH_SIZE < points.length) {
    await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));
  }
}
console.log("\nDone fetching.");

let hourCount = Math.min(...series.map((s) => s.length));
for (let h = 0; h < hourCount; h++) {
  if (series.some((s) => s[h] === null)) {
    hourCount = h;
    break;
  }
}
if (hourCount === 0) throw new Error("Open-Meteo returned no complete hours.");

// All frames are stacked top to bottom in one PNG, each with its own u/v
// range so calm and stormy hours both use the full 0-255 precision.
const png = new PNG({ width, height: height * hourCount });
const frames = [];
for (let h = 0; h < hourCount; h++) {
  let uMin = Infinity,
    uMax = -Infinity,
    vMin = Infinity,
    vMax = -Infinity,
    speedSum = 0,
    minSpeedMs = Infinity,
    maxSpeedMs = 0;
  for (const s of series) {
    const { u, v } = s[h];
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
    const speed = Math.hypot(u, v);
    speedSum += speed;
    if (speed < minSpeedMs) minSpeedMs = speed;
    if (speed > maxSpeedMs) maxSpeedMs = speed;
  }

  for (let row = 0; row < height; row++) {
    // Flip rows: PNG row 0 is the north edge (image coordinates), grid row 0 is the south edge.
    const srcRow = height - 1 - row;
    for (let col = 0; col < width; col++) {
      const { u, v } = series[srcRow * width + col][h];
      const idx = (width * (h * height + row) + col) << 2;
      png.data[idx] = Math.round(((u - uMin) / (uMax - uMin || 1)) * 255);
      png.data[idx + 1] = Math.round(((v - vMin) / (vMax - vMin || 1)) * 255);
      png.data[idx + 2] = 0;
      png.data[idx + 3] = 255;
    }
  }

  frames.push({
    forecastTime: new Date(series[0][h].time * 1000).toISOString(),
    uMin,
    uMax,
    vMin,
    vMax,
    avgSpeedMs: speedSum / series.length,
    minSpeedMs,
    maxSpeedMs,
  });
}

await mkdir(outDir, { recursive: true });
await writeFile(new URL("wind.png", outDir), PNG.sync.write(png));

const meta = {
  source: "Open-Meteo (DWD ICON-D2)",
  runInitTime: runLabel,
  fetchedAt: new Date().toISOString(),
  width,
  height,
  bounds: BOUNDS,
  frames,
};
await writeFile(new URL("wind.json", outDir), JSON.stringify(meta, null, 2));

console.log(
  `Wrote public/wind/wind.png and public/wind/wind.json (${hourCount} hourly frames, ${frames[0].forecastTime} to ${frames.at(-1).forecastTime})`,
);
