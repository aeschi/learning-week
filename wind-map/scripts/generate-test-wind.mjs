// Synthetic wind grid for visually checking the speed->color mapping in
// wind-gl.js: one column per compass degree (0-359, heading the particle
// moves toward) and a linear 1-10 m/s speed gradient down the rows. Load it
// in the app with ?testWind=1 instead of running the full Open-Meteo fetch.
import { PNG } from "pngjs";
import { writeFile, mkdir } from "node:fs/promises";

const BOUNDS = { west: 12.7, east: 13.94, south: 52.26, north: 52.8 };
const width = 360; // one column per degree of heading
const height = 50; // speed rows, linearly spaced 1-10 m/s
const MIN_SPEED = 1;
const MAX_SPEED = 10;

const results = new Array(width * height);
for (let row = 0; row < height; row++) {
  const speed = MIN_SPEED + (row / (height - 1)) * (MAX_SPEED - MIN_SPEED);
  for (let col = 0; col < width; col++) {
    const headingDeg = col;
    const headingRad = (headingDeg * Math.PI) / 180;
    // Matches the shader's bearingDeg = atan2(u, v) convention: 0=north,
    // 90=east, clockwise, so the test exercises the exact same formula the
    // draw shader inverts.
    const u = speed * Math.sin(headingRad);
    const v = speed * Math.cos(headingRad);
    results[row * width + col] = { u, v };
  }
}

let uMin = Infinity,
  uMax = -Infinity,
  vMin = Infinity,
  vMax = -Infinity,
  speedSum = 0,
  minSpeedMs = Infinity,
  maxSpeedMs = 0;
for (const { u, v } of results) {
  if (u < uMin) uMin = u;
  if (u > uMax) uMax = u;
  if (v < vMin) vMin = v;
  if (v > vMax) vMax = v;
  const speed = Math.hypot(u, v);
  speedSum += speed;
  if (speed < minSpeedMs) minSpeedMs = speed;
  if (speed > maxSpeedMs) maxSpeedMs = speed;
}
const avgSpeedMs = speedSum / results.length;

const png = new PNG({ width, height });
for (let row = 0; row < height; row++) {
  // Flip rows: PNG row 0 is the north edge (image coordinates), grid row 0 is
  // the south edge — same convention as fetch-wind-data.mjs.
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
await writeFile(new URL("test-wind.png", outDir), PNG.sync.write(png));

const meta = {
  source: "Synthetic test grid (every heading degree x 1-10 m/s)",
  forecastTime: null,
  fetchedAt: new Date().toISOString(),
  width,
  height,
  bounds: BOUNDS,
  uMin,
  uMax,
  vMin,
  vMax,
  avgSpeedMs,
  minSpeedMs,
  maxSpeedMs,
};
await writeFile(
  new URL("test-wind.json", outDir),
  JSON.stringify(meta, null, 2),
);

console.log("Wrote public/wind/test-wind.png and public/wind/test-wind.json");
console.log(meta);
