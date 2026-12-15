import { formatSpeed } from "../lib/format";
import type { WindFrame } from "../wind/types";
import { RAMP_COLORS } from "../wind/WindGL";

const RAMP_GRADIENT = `linear-gradient(to right, ${Object.entries(RAMP_COLORS)
  .map(([stop, color]) => `${color} ${Number(stop) * 100}%`)
  .join(", ")})`;

export function SpeedLegend({ frame }: { frame: WindFrame }) {
  const { minSpeedMs, maxSpeedMs, avgSpeedMs } = frame;
  const avgFraction =
    (avgSpeedMs - minSpeedMs) / (maxSpeedMs - minSpeedMs || 1);

  return (
    <div className="min-w-0 flex-1">
      <span className="mb-[5px] block truncate text-ink-soft">
        Windgeschwindigkeit
      </span>
      <div className="relative pt-4">
        <div className="h-2.5 rounded" style={{ background: RAMP_GRADIENT }} />
        <div
          className="absolute top-[13px] h-4 w-0.5 -translate-x-1/2 bg-ink"
          style={{ left: `${avgFraction * 100}%` }}
        >
          <span className="absolute bottom-5 left-1/2 -translate-x-1/2 text-[10px] whitespace-nowrap text-ink tabular-nums">
            {formatSpeed(avgSpeedMs)}
          </span>
        </div>
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted tabular-nums">
        <span>{formatSpeed(minSpeedMs)}</span>
        <span>{formatSpeed(maxSpeedMs)}</span>
      </div>
    </div>
  );
}
