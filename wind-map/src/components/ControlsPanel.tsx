import {
  ChevronDown,
  Clock,
  Download,
  Gauge,
  Grid3x3,
  Map as MapIcon,
  Sparkles,
  Timer,
  Type,
  Wind,
} from "lucide-react";
import { useState } from "react";
import { formatDateTime } from "../lib/format";
import type { WindFrame } from "../wind/types";
import {
  iconButtonClass,
  labelClass,
  valueBaseClass,
  valueClass,
} from "./classes";
import { ControlRow } from "./ControlRow";
import { SpeedLegend } from "./SpeedLegend";
import { Switch } from "./Switch";

const PARTICLE_COUNTS = [1024, 4096, 16384, 65536, 262144, 1048576];

export interface Settings {
  particleCount: number;
  trailSeconds: number;
  speedFactor: number;
  showGrid: boolean;
  showLabels: boolean;
}

interface Props {
  frame: WindFrame;
  settings: Settings;
  onSettingChange: <K extends keyof Settings>(
    key: K,
    value: Settings[K],
  ) => void;
  onScreenshot: () => void;
}

export function ControlsPanel({
  frame,
  settings,
  onSettingChange,
  onScreenshot,
}: Props) {
  const [collapsed, setCollapsed] = useState(true);

  return (
    <div className="panel absolute top-2.5 right-2.5 w-[280px] overflow-hidden rounded-[10px] text-[13px] text-ink">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 bg-white/4 px-3 py-2.5 text-left select-none"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((c) => !c)}
      >
        <Wind className="size-6 text-accent" />
        <span className="flex-1 font-semibold">Windkarte Berlin</span>
        <ChevronDown
          className={`size-6 text-muted transition-transform duration-150 ${collapsed ? "-rotate-90" : ""}`}
        />
      </button>

      {!collapsed && (
        <div className="flex flex-col gap-[11px] px-3 pt-2.5 pb-3">
          <ControlRow icon={Clock} title="When forecast data was last updated.">
            <span className={labelClass}>Aktualität</span>
            <span className={`${valueBaseClass} min-w-[38px] text-readout`}>
              {frame.forecastTime
                ? formatDateTime(new Date(frame.forecastTime))
                : "—"}
            </span>
          </ControlRow>

          <ControlRow
            icon={Wind}
            className="items-start"
            title="Particle color shows speed: dark, saturated blue = slow, light blue = fast. Marker shows today's average."
          >
            <SpeedLegend frame={frame} />
          </ControlRow>

          <ControlRow
            icon={Sparkles}
            title="How many particles are simulated — more is denser but slower."
          >
            <label className={labelClass} htmlFor="particleCount">
              Partikelzahl
            </label>
            <select
              id="particleCount"
              className="rounded-md border border-white/12 bg-white/7 px-[5px] py-[3px] text-xs text-ink"
              value={settings.particleCount}
              onChange={(e) =>
                onSettingChange("particleCount", Number(e.target.value))
              }
            >
              {PARTICLE_COUNTS.map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString("en-US")}
                </option>
              ))}
            </select>
          </ControlRow>

          <ControlRow
            icon={Timer}
            title="How long particle trails linger before fading — higher is longer and smoother."
          >
            <label className={labelClass} htmlFor="trailLength">
              Trail length
            </label>
            <input
              type="range"
              id="trailLength"
              className="range-slider"
              min={1}
              max={30}
              step={1}
              value={settings.trailSeconds}
              onChange={(e) =>
                onSettingChange("trailSeconds", Number(e.target.value))
              }
            />
            <span className={valueClass}>{settings.trailSeconds} s</span>
          </ControlRow>

          <ControlRow
            icon={Gauge}
            title="Animation speed vs. real wind — 1 is real-time, higher plays it like a time-lapse."
          >
            <label className={labelClass} htmlFor="speedFactor">
              Speed
            </label>
            <input
              type="range"
              id="speedFactor"
              className="range-slider"
              min={100}
              max={400}
              step={100}
              value={settings.speedFactor}
              onChange={(e) =>
                onSettingChange("speedFactor", Number(e.target.value))
              }
            />
            <span className={valueClass}>{settings.speedFactor}</span>
          </ControlRow>

          <ControlRow
            icon={Grid3x3}
            title="Shows the raw grid points the wind data was sampled at."
          >
            <label className={labelClass} htmlFor="showGrid">
              Datenauflösung (2.2km)
            </label>
            <Switch
              id="showGrid"
              checked={settings.showGrid}
              onChange={(v) => onSettingChange("showGrid", v)}
            />
          </ControlRow>

          <ControlRow
            icon={Type}
            title="Show or hide place names on the basemap."
          >
            <label className={labelClass} htmlFor="showLabels">
              Ortsnamen
            </label>
            <Switch
              id="showLabels"
              checked={settings.showLabels}
              onChange={(v) => onSettingChange("showLabels", v)}
            />
          </ControlRow>

          <ControlRow
            icon={MapIcon}
            title="Save the current view as a PNG image."
          >
            <span className={labelClass}>Screenshot</span>
            <button
              type="button"
              className={iconButtonClass}
              aria-label="Download screenshot"
              onClick={onScreenshot}
            >
              <Download />
            </button>
          </ControlRow>
        </div>
      )}
    </div>
  );
}
