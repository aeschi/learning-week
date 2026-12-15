import { Minus, Plus } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";

const buttonClass =
  "flex size-[29px] cursor-pointer items-center justify-center p-0 text-ink hover:bg-white/8";

// A plain overlay rather than MapLibre's own IControl: MapLibre stacks
// same-corner controls in add order, which made the attribution icon jump back
// above these once it got recreated with real data on load.
export function ZoomControls({ map }: { map: MapLibreMap }) {
  return (
    <div className="panel absolute right-2.5 bottom-11 flex flex-col overflow-hidden rounded-md">
      <button
        type="button"
        className={`${buttonClass} border-b border-white/8`}
        title="Zoom in"
        aria-label="Zoom in"
        onClick={() => map.zoomIn()}
      >
        <Plus className="size-[15px]" />
      </button>
      <button
        type="button"
        className={buttonClass}
        title="Zoom out"
        aria-label="Zoom out"
        onClick={() => map.zoomOut()}
      >
        <Minus className="size-[15px]" />
      </button>
    </div>
  );
}
