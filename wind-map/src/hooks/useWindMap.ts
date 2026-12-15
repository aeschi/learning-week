import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useState, type RefObject } from "react";
import { brightenDarkLabels, gridGeoJSON } from "../map/mapHelpers";
import { WindLayer } from "../map/WindLayer";
import { loadWind } from "../wind/loadWind";
import type { WindData } from "../wind/types";
import type { WindGL } from "../wind/WindGL";

// MapLibre looks for its worker next to its own module, which no longer
// exists once Vite bundles it, so ship the worker as an asset instead.
setWorkerUrl(workerUrl);

export interface WindMap {
  map: MapLibreMap;
  windGL: WindGL;
  wind: WindData;
}

export function useWindMap(
  containerRef: RefObject<HTMLDivElement | null>,
): WindMap | null {
  const [windMap, setWindMap] = useState<WindMap | null>(null);

  useEffect(() => {
    const map = new MapLibreMap({
      container: containerRef.current!,
      style: "https://tiles.openfreemap.org/styles/dark",
      center: [13.32, 52.53], // Berlin and its immediate surroundings
      zoom: 9.3,
      maxZoom: 15,
      attributionControl: false, // replaced by the custom InfoControl
      // Needed so the canvas still holds the last-drawn frame when the
      // screenshot button reads it — by default WebGL may clear it right after
      // compositing.
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    let cancelled = false;
    const windPromise = loadWind();

    map.on("load", async () => {
      const wind = await windPromise;
      if (cancelled) return;
      const frame = wind.frames[wind.currentIndex];
      const { bounds } = frame;

      // Don't let the camera show anything outside the area we actually have
      // wind data for.
      map.setMaxBounds([
        [bounds.west, bounds.south],
        [bounds.east, bounds.north],
      ]);

      brightenDarkLabels(map);

      map.addSource("wind-grid", { type: "geojson", data: gridGeoJSON(frame) });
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

      const windLayer = new WindLayer(
        bounds,
        frame,
        wind.bitmaps[wind.currentIndex],
      );
      map.addLayer(windLayer);

      // The particle trail is accumulated in screen-space pixels, which has no
      // notion of map geography — so without this, panning or zooming leaves
      // the old trail's pixels floating in place instead of moving with the
      // map. The simplest fix is to just wipe the trail the moment a
      // pan/zoom/rotate starts; it rebuilds within a second or two once the
      // camera settles again.
      map.on("movestart", () => windLayer.clearTrails());

      setWindMap({ map, windGL: windLayer.windGL!, wind });
    });

    return () => {
      cancelled = true;
      map.remove();
    };
  }, [containerRef]);

  return windMap;
}
