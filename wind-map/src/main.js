import { Map, NavigationControl } from "maplibre-gl";
import { GUI } from "dat.gui";
import { WindGL } from "./wind-gl.js";

const info = document.getElementById("info");

const STYLES = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  light: "https://tiles.openfreemap.org/styles/positron",
};

// The dark style's place labels (city/town/village/suburb/neighbourhood) default
// to a dim rgb(101,101,101), which is hard to read against its near-black
// background. The light style's labels are already near-black on near-white, so
// they don't need this.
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
  style: STYLES.dark,
  center: [13.32, 52.53], // Berlin and its immediate surroundings
  zoom: 9.3,
});

map.addControl(new NavigationControl());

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

// dat.gui doesn't have a built-in way to attach a help tooltip to a control,
// but every controller's input sits inside a <li>, which happily takes a
// native `title` attribute for a hover tooltip.
function withTooltip(controller, text) {
  controller.domElement.parentElement.title = text;
  return controller;
}

map.on("load", async () => {
  const { meta, imageBitmap } = await loadWind();

  info.textContent =
    `Wind source: ${meta.source}\n` +
    `Forecast time: ${meta.forecastTime}\n` +
    `Fetched: ${new Date(meta.fetchedAt).toLocaleString()}`;
  info.style.whiteSpace = "pre-line";

  // Don't let the camera show anything outside the area we actually have wind
  // data for. This also caps how far out you can zoom: zooming out further
  // would mean revealing area beyond these bounds, which this forbids.
  map.setMaxBounds([
    [meta.bounds.west, meta.bounds.south],
    [meta.bounds.east, meta.bounds.north],
  ]);

  brightenDarkLabels(map);

  let windGL = null;
  let lastWidth = 0;
  let lastHeight = 0;
  // Set once the GUI exists. Re-applied to each fresh WindGL instance so slider
  // changes survive a theme switch (switching basemap style wipes and re-adds
  // every custom layer, so the particle sim otherwise restarts from defaults).
  let params = null;

  // Custom layers (and, it turns out, plain geojson ones we added ourselves)
  // survive a map.setStyle() call — they aren't part of either style's own
  // layer list, so MapLibre's diffing leaves them alone rather than removing
  // and re-adding them. That's good (the particle sim keeps running through a
  // theme switch instead of restarting), but it means addWindLayers() must be
  // idempotent: calling it again after a style switch should skip anything
  // that's already there rather than erroring on a duplicate id.
  function addWindLayers() {
    if (!map.getSource("wind-grid")) {
      map.addSource("wind-grid", { type: "geojson", data: gridGeoJSON(meta) });
    }
    if (!map.getLayer("wind-grid")) {
      map.addLayer({
        id: "wind-grid",
        type: "line",
        source: "wind-grid",
        layout: {
          visibility: !params || params.showGrid ? "visible" : "none",
        },
        paint: {
          "line-color": "#2dd4df",
          "line-width": 1,
          "line-opacity": 0.2,
        },
      });
    }

    if (map.getLayer("wind-particles")) return;
    map.addLayer({
      id: "wind-particles",
      type: "custom",
      renderingMode: "2d",

      onAdd(_map, gl) {
        windGL = new WindGL(gl);
        windGL.setWind(meta, imageBitmap);
        if (params) {
          windGL.fadeOpacity = params.fadeOpacity;
          windGL.speedFactor = params.speedFactor;
          windGL.dropRate = params.dropRate;
          windGL.dropRateBump = params.dropRateBump;
          windGL.setNumParticles(Number(params.particles));
        }
        // Unconditional: a freshly-created WindGL has no background/screen
        // textures yet, regardless of whether the canvas itself has resized.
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
  }

  function setTheme(theme) {
    map.setStyle(STYLES[theme]);
    map.once("style.load", () => {
      if (theme === "dark") brightenDarkLabels(map);
      addWindLayers();
    });
  }

  // The particle trail is accumulated in screen-space pixels, which has no
  // notion of map geography — so without this, panning or zooming leaves the
  // old trail's pixels floating in place instead of moving with the map. The
  // simplest fix is to just wipe the trail the moment a pan/zoom/rotate starts;
  // it rebuilds within a second or two once the camera settles again.
  map.on("movestart", () => {
    if (windGL) windGL.resize(lastWidth, lastHeight);
  });

  addWindLayers();

  params = {
    theme: "dark",
    particles: windGL.numParticles,
    fadeOpacity: windGL.fadeOpacity,
    speedFactor: windGL.speedFactor,
    dropRate: windGL.dropRate,
    dropRateBump: windGL.dropRateBump,
    showGrid: true,
  };

  const gui = new GUI({ width: 280 });
  gui.domElement.style.position = "absolute";
  gui.domElement.style.top = "10px";
  gui.domElement.style.right = "10px";

  withTooltip(
    gui.add(params, "theme", ["dark", "light"]).onChange(setTheme),
    "Switches the basemap between a dark and a light style. The particle " +
      "simulation restarts briefly when you switch, since changing the " +
      "basemap style also clears and re-adds every layer drawn on top of it.",
  );

  const particlesFolder = gui.addFolder("particles");
  withTooltip(
    particlesFolder
      .add(params, "particles", [1024, 4096, 16384, 65536, 262144, 1048576])
      .name("count")
      .onChange((value) => windGL.setNumParticles(Number(value))),
    "How many particles are simulated. More particles give denser, more " +
      "continuous-looking coverage, but over a small area or with long trails " +
      "they can merge into a solid wash. Fewer particles look sparser but read " +
      "as clearer individual streaks, and run faster.",
  );
  withTooltip(
    particlesFolder
      .add(params, "fadeOpacity", 0.96, 0.999, 0.001)
      .onChange((value) => (windGL.fadeOpacity = value)),
    "How much of the previous frame survives into the next one — the trail's " +
      '"memory". Closer to 1 (e.g. 0.999) gives long, smooth, comet-like ' +
      "streaks that take seconds to fade. Lower (e.g. 0.96) makes trails vanish " +
      "almost immediately, so particles look like short dashes or dots.",
  );
  withTooltip(
    particlesFolder
      .add(params, "speedFactor", 0.05, 1.0, 0.01)
      .onChange((value) => (windGL.speedFactor = value)),
    "Multiplies how far each particle actually moves per frame for a given " +
      "wind speed. Higher values make the flow look faster and more energetic " +
      "(longer streak stretches per second); lower values make it look slow " +
      "and calm, and very low values can look almost static.",
  );
  withTooltip(
    particlesFolder
      .add(params, "dropRate", 0, 0.1, 0.001)
      .onChange((value) => (windGL.dropRate = value)),
    "The baseline chance each particle randomly respawns at a new random spot " +
      "every frame, regardless of speed. This exists so particles don't all " +
      'drift into low-wind "dead zones" and clump up over time. Higher values ' +
      "give a more flickering, sparkling look with shorter-lived trails; lower " +
      "values give longer, more deliberate paths but can clump unevenly.",
  );
  withTooltip(
    particlesFolder
      .add(params, "dropRateBump", 0, 0.2, 0.001)
      .onChange((value) => (windGL.dropRateBump = value)),
    "An extra respawn chance added only for fast-moving particles, on top of " +
      "dropRate. Higher values make fast-wind areas look busier, with a more " +
      "constant stream of fresh particles passing through; lower values make " +
      "respawn rate more uniform between fast and slow areas.",
  );
  particlesFolder.open();

  withTooltip(
    gui
      .add(params, "showGrid")
      .name("2.2km data grid")
      .onChange((value) => {
        map.setLayoutProperty(
          "wind-grid",
          "visibility",
          value ? "visible" : "none",
        );
      }),
    "Purely a reference overlay: shows the actual lat/lon points the wind " +
      "texture was sampled at. It doesn't affect the simulation at all — it " +
      "just shows how coarse or fine the underlying data really is.",
  );
});
