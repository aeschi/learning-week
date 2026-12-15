import { Minus, Plus } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";

const buttonClass = "glass-button size-10 p-0 text-ink";

// A plain overlay rather than MapLibre's own IControl: MapLibre stacks
// same-corner controls in add order, which made the attribution icon jump back
// above these once it got recreated with real data on load.
export function ZoomControls({ map }: { map: MapLibreMap }) {
  return (
    <div className="glass absolute right-3 bottom-3 hidden flex-col gap-0.5 p-1 sm:flex [--glass-r:999px]">
      <button
        type="button"
        className={buttonClass}
        title="Zoom in"
        aria-label="Zoom in"
        onClick={() => map.zoomIn()}
      >
        <Plus className="size-[18px]" />
      </button>
      <button
        type="button"
        className={buttonClass}
        title="Zoom out"
        aria-label="Zoom out"
        onClick={() => map.zoomOut()}
      >
        <Minus className="size-[18px]" />
      </button>
    </div>
  );
}
