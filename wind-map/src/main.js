import { Map, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { WindGL } from "./wind-gl.js";

// MapLibre looks for its worker next to its own module, which no longer
// exists once Vite bundles it, so ship the worker as an asset instead.
setWorkerUrl(workerUrl);

// The dark style's place labels (city/town/village/suburb/neighbourhood) default
// to a dim rgb(101,101,101), which is hard to read against its near-black
// background.
const DARK_LABEL_LAYERS = [
  "place_other",
  "place_suburb",
  "place_village",
  "place_town",
  "place_city",
  "place_city_large",
];
const DARK_LABEL_COLOR = "rgb(222,224,228)";

function brightenDarkLabels(map) {
  for (const id of DARK_LABEL_LAYERS) {
    if (map.getLayer(id)) {
      map.setPaintProperty(id, "text-color", DARK_LABEL_COLOR);
    }
  }
}

function formatDateTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = String(date.getFullYear()).slice(-2);
  return `${day}.${month}.${year} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const map = new Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/dark",
  center: [13.32, 52.53], // Berlin and its immediate surroundings
  zoom: 9.3,
  maxZoom: 15,
  attributionControl: false, // replaced by the custom #infoControl below
  // Needed so the canvas still holds the last-drawn frame when the
  // screenshot button reads it — by default WebGL may clear it right after
  // compositing.
  canvasContextAttributes: { preserveDrawingBuffer: true },
});

document.getElementById("infoToggle").addEventListener("click", () => {
  document.getElementById("infoControl").classList.toggle("open");
});

async function loadWind() {
  // ?testWind=1 swaps in scripts/generate-test-wind.mjs's synthetic grid (one
  // column per heading degree, 1-10 m/s down the rows) for checking the
  // speed->color mapping without touching the real fetched data.
  const useTestWind = new URLSearchParams(location.search).has("testWind");
  const prefix = `${import.meta.env.BASE_URL}wind/${useTestWind ? "test-wind" : "wind"}`;

  const metaRes = await fetch(`${prefix}.json`);
  const index = await metaRes.json();

  const imgRes = await fetch(`${prefix}.png`);
  const blob = await imgRes.blob();

  if (!index.frames) {
    return {
      frames: [index],
      bitmaps: [await createImageBitmap(blob)],
      currentIndex: 0,
    };
  }

  // wind.png stacks one frame per forecast hour; start on the latest one that
  // has already started.
  const now = Date.now();
  let currentIndex = 0;
  index.frames.forEach((frame, i) => {
    if (Date.parse(frame.forecastTime) <= now) currentIndex = i;
  });
  const bitmaps = await Promise.all(
    index.frames.map((_, i) =>
      createImageBitmap(blob, 0, i * index.height, index.width, index.height),
    ),
  );
  const frames = index.frames.map((frame) => ({ ...index, ...frame }));
  return { frames, bitmaps, currentIndex };
}

function showFrameInfo(meta) {
  const forecastLine = meta.forecastTime
    ? `<div class="info-line"><span class="k">Forecast:</span>${formatDateTime(new Date(meta.forecastTime))}</div>`
    : "";
  document.getElementById("infoPanel").innerHTML =
    `<div class="info-line"><span class="k">Wind:</span>${meta.source}</div>` +
    forecastLine +
    (meta.runInitTime
      ? `<div class="info-line"><span class="k">Model run:</span>${formatDateTime(new Date(meta.runInitTime))}</div>`
      : "") +
    `<div class="info-line"><span class="k">Fetched:</span>${formatDateTime(new Date(meta.fetchedAt))}</div>` +
    `<div class="info-line attribution">OpenFreeMap © OpenMapTiles Data from OpenStreetMap</div>`;

  document.getElementById("forecastValue").textContent = meta.forecastTime
    ? formatDateTime(new Date(meta.forecastTime))
    : "—";
  document.getElementById("legendMin").textContent =
    `${meta.minSpeedMs.toFixed(1)} m/s`;
  document.getElementById("legendMax").textContent =
    `${meta.maxSpeedMs.toFixed(1)} m/s`;
  document.getElementById("legendAvgValue").textContent =
    `${meta.avgSpeedMs.toFixed(1)} m/s`;
  const avgFraction =
    (meta.avgSpeedMs - meta.minSpeedMs) /
    (meta.maxSpeedMs - meta.minSpeedMs || 1);
  document.getElementById("legendAvgMarker").style.left =
    `${avgFraction * 100}%`;
}

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

function formatSliderTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${WEEKDAYS[date.getDay()]} ${pad(date.getDate())}.${pad(date.getMonth() + 1)}. ${pad(date.getHours())}:00`;
}

const PLAYBACK_SECONDS_PER_HOUR = 1;

function setupTimeSlider(frames, currentIndex, onChange) {
  const container = document.getElementById("timeSlider");
  if (frames.length < 2) return;

  const slider = document.getElementById("timeSliderInput");
  const value = document.getElementById("timeSliderValue");
  const playButton = document.getElementById("timeSliderPlay");
  const lastIndex = frames.length - 1;
  let shownIndex = currentIndex;
  let animationId = null;
  let lastTimestamp = 0;

  slider.max = String(lastIndex);
  slider.value = String(currentIndex);
  value.textContent = formatSliderTime(
    new Date(frames[currentIndex].forecastTime),
  );
  container.hidden = false;

  // The slider moves continuously; the wind data only switches once it has
  // passed the halfway point to the next hour.
  function showPosition(position) {
    const i = Math.round(position);
    if (i === shownIndex) return;
    shownIndex = i;
    value.textContent = formatSliderTime(new Date(frames[i].forecastTime));
    onChange(i);
  }

  function setPlaying(playing) {
    container.classList.toggle("playing", playing);
    const label = playing ? "Pause forecast" : "Play forecast";
    playButton.setAttribute("aria-label", label);
    playButton.title = label;
  }

  function tick(timestamp) {
    const position = Math.min(
      lastIndex,
      Number(slider.value) +
        (timestamp - lastTimestamp) / 1000 / PLAYBACK_SECONDS_PER_HOUR,
    );
    lastTimestamp = timestamp;
    slider.value = String(position);
    showPosition(position);
    if (position >= lastIndex) {
      pause();
      return;
    }
    animationId = requestAnimationFrame(tick);
  }

  function play() {
    if (Number(slider.value) >= lastIndex) slider.value = "0";
    lastTimestamp = performance.now();
    animationId = requestAnimationFrame(tick);
    setPlaying(true);
  }

  function pause() {
    cancelAnimationFrame(animationId);
    animationId = null;
    slider.value = String(shownIndex);
    setPlaying(false);
  }

  playButton.addEventListener("click", () => {
    if (animationId === null) play();
    else pause();
  });

  slider.addEventListener("input", () => {
    const position = Number(slider.value);
    if (animationId !== null) pause();
    slider.value = String(position);
    showPosition(position);
  });
  slider.addEventListener("change", () => {
    slider.value = String(shownIndex);
  });
}

// The grid of points the wind texture was actually sampled on (see
// fetch-wind-data.mjs): one line per row/column of the lat/lon grid.
function gridGeoJSON(meta) {
  const { west, east, south, north } = meta.bounds;
  const stepLon = (east - west) / (meta.width - 1);
  const stepLat = (north - south) / (meta.height - 1);
  const features = [];

  for (let i = 0; i < meta.width; i++) {
    const lon = west + i * stepLon;
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [lon, south],
          [lon, north],
        ],
      },
    });
  }
  for (let j = 0; j < meta.height; j++) {
    const lat = south + j * stepLat;
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [west, lat],
          [east, lat],
        ],
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function setLabelsVisible(map, visible) {
  for (const layer of map.getStyle().layers) {
    if (layer.type === "symbol") {
      map.setLayoutProperty(
        layer.id,
        "visibility",
        visible ? "visible" : "none",
      );
    }
  }
}

function downloadScreenshot(map) {
  map.getCanvas().toBlob((blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wind-map-${Date.now()}.png`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

function setupControls(windGL, map) {
  const el = (id) => document.getElementById(id);
  const particleCount = el("particleCount");
  const trailLength = el("trailLength");
  const trailLengthValue = el("trailLengthValue");
  const speedFactor = el("speedFactor");
  const speedFactorValue = el("speedFactorValue");
  const showGrid = el("showGrid");
  const showLabels = el("showLabels");

  particleCount.value = String(windGL.numParticles);
  trailLength.value = String(windGL.trailSeconds);
  trailLengthValue.textContent = `${windGL.trailSeconds} s`;
  speedFactor.value = String(windGL.speedFactor);
  speedFactorValue.textContent = String(windGL.speedFactor);

  particleCount.addEventListener("change", () => {
    windGL.setNumParticles(Number(particleCount.value));
  });
  trailLength.addEventListener("input", () => {
    const value = Number(trailLength.value);
    windGL.trailSeconds = value;
    trailLengthValue.textContent = `${value} s`;
  });
  speedFactor.addEventListener("input", () => {
    const value = Number(speedFactor.value);
    windGL.speedFactor = value;
    speedFactorValue.textContent = String(value);
  });
  showGrid.addEventListener("change", () => {
    map.setLayoutProperty(
      "wind-grid",
      "visibility",
      showGrid.checked ? "visible" : "none",
    );
  });
  showLabels.addEventListener("change", () => {
    setLabelsVisible(map, showLabels.checked);
  });

  el("controlsToggle").addEventListener("click", () => {
    el("controls").classList.toggle("collapsed");
  });

  el("zoomIn").addEventListener("click", () => map.zoomIn());
  el("zoomOut").addEventListener("click", () => map.zoomOut());
  el("downloadScreenshot").addEventListener("click", () =>
    downloadScreenshot(map),
  );
}

map.on("load", async () => {
  const { frames, bitmaps, currentIndex } = await loadWind();
  const meta = frames[currentIndex];
  showFrameInfo(meta);

  // Don't let the camera show anything outside the area we actually have wind
  // data for.
  map.setMaxBounds([
    [meta.bounds.west, meta.bounds.south],
    [meta.bounds.east, meta.bounds.north],
  ]);

  brightenDarkLabels(map);

  map.addSource("wind-grid", { type: "geojson", data: gridGeoJSON(meta) });
  map.addLayer({
    id: "wind-grid",
    type: "line",
    source: "wind-grid",
    layout: { visibility: "none" },
    paint: {
      "line-color": "#2dd4df",
      "line-width": 1,
      "line-opacity": 0.2,
    },
  });

  let windGL = null;
  let lastWidth = 0;
  let lastHeight = 0;

  map.addLayer({
    id: "wind-particles",
    type: "custom",
    renderingMode: "2d",

    onAdd(_map, gl) {
      windGL = new WindGL(gl);
      windGL.setWind(meta, bitmaps[currentIndex]);
      lastWidth = gl.canvas.width;
      lastHeight = gl.canvas.height;
      windGL.resize(lastWidth, lastHeight);
    },

    render(gl, options) {
      if (!windGL) return;
      if (gl.canvas.width !== lastWidth || gl.canvas.height !== lastHeight) {
        lastWidth = gl.canvas.width;
        lastHeight = gl.canvas.height;
        windGL.resize(lastWidth, lastHeight);
      }
      // The custom-layer matrix operates in mercator world-pixel space
      // (mercator fraction * worldSize), not the normalized 0-1
      // MercatorCoordinate range.
      const worldSize = 512 * Math.pow(2, map.getZoom());
      windGL.draw(options.modelViewProjectionMatrix, meta.bounds, worldSize);
      map.triggerRepaint();
    },
  });

  // The particle trail is accumulated in screen-space pixels, which has no
  // notion of map geography — so without this, panning or zooming leaves the
  // old trail's pixels floating in place instead of moving with the map. The
  // simplest fix is to just wipe the trail the moment a pan/zoom/rotate starts;
  // it rebuilds within a second or two once the camera settles again.
  map.on("movestart", () => {
    if (windGL) windGL.resize(lastWidth, lastHeight);
  });

  setupControls(windGL, map);
  setupTimeSlider(frames, currentIndex, (i) => {
    windGL.setWind(frames[i], bitmaps[i]);
    showFrameInfo(frames[i]);
  });
});
