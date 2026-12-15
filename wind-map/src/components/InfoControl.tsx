import { Info } from "lucide-react";
import { useState, type ReactNode } from "react";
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

  return (
    <div className="absolute bottom-2.5 left-2.5">
      {open && (
        <div className="panel absolute bottom-[37px] left-0 w-max max-w-80 rounded-lg px-[11px] py-[9px] text-xs leading-[1.45] text-ink-soft">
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
          <div className="mt-[7px] border-t border-white/8 pt-[7px] text-[11px] text-faint">
            OpenFreeMap © OpenMapTiles Data from OpenStreetMap
          </div>
        </div>
      )}
      <button
        type="button"
        className="panel flex size-[29px] cursor-pointer items-center justify-center rounded-md p-0 text-ink hover:bg-panel-hover"
        title="About this map"
        aria-label="About this map"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Info className="size-[15px]" />
      </button>
    </div>
  );
}
