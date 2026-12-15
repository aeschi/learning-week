import { Info } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatDateTime } from "../lib/format";
import type { WindFrame } from "../wind/types";

function InfoLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="whitespace-nowrap">
      <span className="mr-1 text-muted">{label}</span>
      {children}
    </div>
  );
}

// A custom overlay rather than MapLibre's AttributionControl, which can't be
// restyled to match this UI.
export function InfoControl({ frame }: { frame: WindFrame }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Capture phase, since MapLibre stops some pointer events on the map.
  useEffect(() => {
    if (!open) return;
    function closeOutside(e: PointerEvent) {
      if (!ref.current!.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside, true);
    return () =>
      document.removeEventListener("pointerdown", closeOutside, true);
  }, [open]);

  return (
    <div ref={ref} className="absolute bottom-3 left-3">
      {open && (
        <div className="glass absolute bottom-[52px] left-0 w-max max-w-80 px-3.5 py-2.5 text-xs leading-[1.45] text-ink-soft [--glass-r:18px]">
          <InfoLine label="Wind:">{frame.source}</InfoLine>
          {frame.forecastTime && (
            <InfoLine label="Forecast:">
              {formatDateTime(new Date(frame.forecastTime))}
            </InfoLine>
          )}
          {frame.runInitTime && (
            <InfoLine label="Model run:">
              {formatDateTime(new Date(frame.runInitTime))}
            </InfoLine>
          )}
          <InfoLine label="Fetched:">
            {formatDateTime(new Date(frame.fetchedAt))}
          </InfoLine>
          <div className="mt-[7px] border-t border-white/12 pt-[7px] text-[11px] text-faint">
            OpenFreeMap © OpenMapTiles Data from OpenStreetMap
          </div>
        </div>
      )}
      <div className="glass relative p-1 [--glass-r:999px]">
        <button
          type="button"
          className="glass-button size-10 p-0 text-ink"
          title="About this map"
          aria-label="About this map"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Info className="size-[18px]" />
        </button>
      </div>
    </div>
  );
}
