import { PNG } from "pngjs";
import { writeFile, mkdir } from "node:fs/promises";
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
const BATCH_DELAY_MS = 6000; // Stay under Open-Meteo's free-tier per-minute rate limit.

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

async function fetchBatch(batch) {
  const lat = batch.map((p) => p.lat.toFixed(3)).join(",");
  const lon = batch.map((p) => p.lon.toFixed(3)).join(",");
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=wind_speed_10m,wind_direction_10m&models=icon_d2&forecast_hours=1&wind_speed_unit=ms`;
  // Node's fetch doesn't honor the sandbox's HTTPS_PROXY env var; curl does.
  let data;
  for (let attempt = 0; ; attempt++) {
    const { stdout } = await execFileAsync("curl", ["-s", url]);
    data = JSON.parse(stdout);
    if (!data.error) break;
    if (attempt >= 5) throw new Error(`Open-Meteo error: ${data.reason}`);
    console.log(`\n  rate limited, waiting... (${data.reason})`);
    await new Promise((r) => setTimeout(r, 15000));
  }
  const list = Array.isArray(data) ? data : [data];
  return list.map((entry) => {
    const speed = entry.hourly.wind_speed_10m[0];
    const dirDeg = entry.hourly.wind_direction_10m[0];
    const dirRad = (dirDeg * Math.PI) / 180;
    // Meteorological convention: direction is where the wind blows FROM.
    const u = -speed * Math.sin(dirRad);
    const v = -speed * Math.cos(dirRad);
    return { u, v, time: entry.hourly.time[0] };
  });
}

console.log(
  `Fetching ${points.length} grid points (${width}x${height}) from Open-Meteo (ICON-D2)...`,
);

const results = new Array(points.length);
let forecastTime = null;
for (let i = 0; i < points.length; i += BATCH_SIZE) {
  const batch = points.slice(i, i + BATCH_SIZE);
  const batchResults = await fetchBatch(batch);
  for (let j = 0; j < batchResults.length; j++) {
    results[i + j] = batchResults[j];
    forecastTime = batchResults[j].time;
  }
  process.stdout.write(
    `\r  ${Math.min(i + BATCH_SIZE, points.length)}/${points.length}`,
  );
  if (i + BATCH_SIZE < points.length) {
    await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));
  }
}
console.log("\nDone fetching.");

let uMin = Infinity,
  uMax = -Infinity,
  vMin = Infinity,
  vMax = -Infinity,
  speedSum = 0;
for (const { u, v } of results) {
  if (u < uMin) uMin = u;
  if (u > uMax) uMax = u;
  if (v < vMin) vMin = v;
  if (v > vMax) vMax = v;
  speedSum += Math.hypot(u, v);
}
const avgSpeedMs = speedSum / results.length;

const png = new PNG({ width, height });
for (let row = 0; row < height; row++) {
  // Flip rows: PNG row 0 is the north edge (image coordinates), grid row 0 is the south edge.
  const srcRow = height - 1 - row;
  for (let col = 0; col < width; col++) {
    const { u, v } = results[srcRow * width + col];
    const idx = (width * row + col) << 2;
    png.data[idx] = Math.round(((u - uMin) / (uMax - uMin)) * 255);
    png.data[idx + 1] = Math.round(((v - vMin) / (vMax - vMin)) * 255);
    png.data[idx + 2] = 0;
    png.data[idx + 3] = 255;
  }
}

const outDir = new URL("../public/wind/", import.meta.url);
await mkdir(outDir, { recursive: true });
await writeFile(new URL("wind.png", outDir), PNG.sync.write(png));

const meta = {
  source: "Open-Meteo (DWD ICON-D2)",
  forecastTime,
  fetchedAt: new Date().toISOString(),
  width,
  height,
  bounds: BOUNDS,
  uMin,
  uMax,
  vMin,
  vMax,
  avgSpeedMs,
};
await writeFile(new URL("wind.json", outDir), JSON.stringify(meta, null, 2));

console.log("Wrote public/wind/wind.png and public/wind/wind.json");
console.log(meta);
