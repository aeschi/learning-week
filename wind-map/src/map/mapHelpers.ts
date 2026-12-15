import type { Map as MapLibreMap } from "maplibre-gl";
import type { WindMeta } from "../wind/types";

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

export function brightenDarkLabels(map: MapLibreMap) {
  for (const id of DARK_LABEL_LAYERS) {
    if (map.getLayer(id)) {
      map.setPaintProperty(id, "text-color", DARK_LABEL_COLOR);
    }
  }
}

export function setLabelsVisible(map: MapLibreMap, visible: boolean) {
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

// The grid of points the wind texture was actually sampled on (see
// fetch-wind-data.mjs): one line per row/column of the lat/lon grid.
export function gridGeoJSON(meta: WindMeta) {
  const { west, east, south, north } = meta.bounds;
  const stepLon = (east - west) / (meta.width - 1);
  const stepLat = (north - south) / (meta.height - 1);
  const line = (coordinates: [number, number][]) => ({
    type: "Feature" as const,
    properties: {},
    geometry: { type: "LineString" as const, coordinates },
  });

  const features = [];
  for (let i = 0; i < meta.width; i++) {
    const lon = west + i * stepLon;
    features.push(
      line([
        [lon, south],
        [lon, north],
      ]),
    );
  }
  for (let j = 0; j < meta.height; j++) {
    const lat = south + j * stepLat;
    features.push(
      line([
        [west, lat],
        [east, lat],
      ]),
    );
  }
  return { type: "FeatureCollection" as const, features };
}

export function downloadScreenshot(map: MapLibreMap) {
  map.getCanvas().toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wind-map-${Date.now()}.png`;
    a.click();
    URL.revokeObjectURL(url);
  });
}
