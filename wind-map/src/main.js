import { Map, AttributionControl } from "maplibre-gl";
import { WindGL } from "./wind-gl.js";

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

const map = new Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/dark",
  center: [13.32, 52.53], // Berlin and its immediate surroundings
  zoom: 9.3,
  maxZoom: 19,
  attributionControl: false, // replaced below with one we can update with wind info
});

// MapLibre's "compact" attribution starts expanded by design and only
// collapses once the user first drags the map (see _updateCompactMinimize in
// its source) — there's no public option for "start collapsed", so force it
// right after adding, the same way that internal method does.
function collapseAttribution() {
  const el = document.querySelector(".maplibregl-ctrl-attrib");
  if (el) {
    el.classList.remove("maplibregl-compact-show");
    el.removeAttribute("open");
  }
}

let attribution = new AttributionControl({
  compact: true,
  customAttribution: "Loading wind data…",
});
map.addControl(attribution, "bottom-right");
collapseAttribution();

async function loadWind() {
  const metaRes = await fetch("/wind/wind.json");
  const meta = await metaRes.json();

  const imgRes = await fetch("/wind/wind.png");
  const blob = await imgRes.blob();
  const imageBitmap = await createImageBitmap(blob);

  return { meta, imageBitmap };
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

function setupControls(windGL, map) {
  const el = (id) => document.getElementById(id);
  const particleCount = el("particleCount");
  const fadeOpacity = el("fadeOpacity");
  const fadeOpacityValue = el("fadeOpacityValue");
  const speedFactor = el("speedFactor");
  const speedFactorValue = el("speedFactorValue");
  const dropRate = el("dropRate");
  const dropRateValue = el("dropRateValue");
  const dropRateBump = el("dropRateBump");
  const dropRateBumpValue = el("dropRateBumpValue");
  const showGrid = el("showGrid");
  const zoomValue = el("zoomValue");

  particleCount.value = String(windGL.numParticles);
  fadeOpacity.value = String(windGL.fadeOpacity);
  fadeOpacityValue.textContent = windGL.fadeOpacity.toFixed(3);
  speedFactor.value = String(windGL.speedFactor);
  speedFactorValue.textContent = String(windGL.speedFactor);
  dropRate.value = String(windGL.dropRate);
  dropRateValue.textContent = windGL.dropRate.toFixed(3);
  dropRateBump.value = String(windGL.dropRateBump);
  dropRateBumpValue.textContent = windGL.dropRateBump.toFixed(3);

  particleCount.addEventListener("change", () => {
    windGL.setNumParticles(Number(particleCount.value));
  });
  fadeOpacity.addEventListener("input", () => {
    const value = Number(fadeOpacity.value);
    windGL.fadeOpacity = value;
    fadeOpacityValue.textContent = value.toFixed(3);
  });
  speedFactor.addEventListener("input", () => {
    const value = Number(speedFactor.value);
    windGL.speedFactor = value;
    speedFactorValue.textContent = String(value);
  });
  dropRate.addEventListener("input", () => {
    const value = Number(dropRate.value);
    windGL.dropRate = value;
    dropRateValue.textContent = value.toFixed(3);
  });
  dropRateBump.addEventListener("input", () => {
    const value = Number(dropRateBump.value);
    windGL.dropRateBump = value;
    dropRateBumpValue.textContent = value.toFixed(3);
  });
  showGrid.addEventListener("change", () => {
    map.setLayoutProperty(
      "wind-grid",
      "visibility",
      showGrid.checked ? "visible" : "none",
    );
  });

  const updateZoom = () => {
    zoomValue.textContent = map.getZoom().toFixed(2);
  };
  updateZoom();
  map.on("zoom", updateZoom);

  el("controlsToggle").addEventListener("click", () => {
    el("controls").classList.toggle("collapsed");
  });

  el("zoomIn").addEventListener("click", () => map.zoomIn());
  el("zoomOut").addEventListener("click", () => map.zoomOut());
}

map.on("load", async () => {
  const { meta, imageBitmap } = await loadWind();

  // AttributionControl has no public API to update customAttribution after
  // construction, so swap in a new instance now that the real wind info is
  // known.
  map.removeControl(attribution);
  attribution = new AttributionControl({
    compact: true,
    customAttribution:
      `Wind: ${meta.source} | Forecast ${meta.forecastTime} | ` +
      `Fetched ${new Date(meta.fetchedAt).toLocaleString()}`,
  });
  map.addControl(attribution, "bottom-right");
  collapseAttribution();

  document.getElementById("avgSpeedValue").textContent =
    `${meta.avgSpeedMs.toFixed(1)} m/s`;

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

  const fpsValue = document.getElementById("fpsValue");
  let frameCount = 0;
  let fpsWindowStart = performance.now();
  function tickFps() {
    frameCount++;
    const now = performance.now();
    const elapsed = now - fpsWindowStart;
    // Update roughly twice a second rather than every frame, or the number
    // would be unreadably jittery.
    if (elapsed >= 500) {
      fpsValue.textContent = Math.round((frameCount / elapsed) * 1000);
      frameCount = 0;
      fpsWindowStart = now;
    }
  }

  map.addLayer({
    id: "wind-particles",
    type: "custom",
    renderingMode: "2d",

    onAdd(_map, gl) {
      windGL = new WindGL(gl);
      windGL.setWind(meta, imageBitmap);
      lastWidth = gl.canvas.width;
      lastHeight = gl.canvas.height;
      windGL.resize(lastWidth, lastHeight);
    },

    render(gl, options) {
      if (!windGL) return;
      tickFps();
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
});
