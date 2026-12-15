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
import { useState, type CSSProperties, type ReactNode } from "react";
import { formatDateTime } from "../lib/format";
import type { WindFrame } from "../wind/types";
import { iconButtonClass, labelClass, valueClass } from "./classes";
import { ControlRow } from "./ControlRow";
import { Segmented } from "./Segmented";
import { SpeedLegend } from "./SpeedLegend";

const PARTICLE_COUNTS = [1024, 4096, 16384, 65536, 262144, 1048576];
const PARTICLE_LABELS = ["1k", "4k", "16k", "65k", "262k", "1M"];
const SPEEDS = [100, 200, 300, 400];
const ON_OFF = [
  { value: false, label: "Aus" },
  { value: true, label: "An" },
];

function fill(value: number, min: number, max: number) {
  return {
    "--fill": `${((value - min) / (max - min)) * 100}%`,
  } as CSSProperties;
}

function Stacked({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      {label}
      {children}
    </div>
  );
}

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
    <div className="glass absolute top-3 right-3 left-3 overflow-hidden text-[13px] text-ink sm:left-auto sm:w-[300px]">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left select-none"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((c) => !c)}
      >
        <Wind className="size-6 text-accent" />
        <span className="flex-1 font-semibold">Windkarte Berlin</span>
        <ChevronDown
          className={`size-6 text-muted transition-transform duration-150 ${collapsed ? "-rotate-90" : ""}`}
        />
      </button>

      <div
        className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${collapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}
        inert={collapsed}
      >
        <div
          className={`overflow-hidden transition-opacity duration-300 motion-reduce:transition-none ${collapsed ? "opacity-0" : "opacity-100"}`}
        >
          <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
            <ControlRow
              icon={Clock}
              title="When forecast data was last updated."
            >
              <span className={labelClass}>Aktualität</span>
              <span className={valueClass}>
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
              className="items-start"
              title="How many particles are simulated — more is denser but slower."
            >
              <Stacked label={<span className={labelClass}>Partikelzahl</span>}>
                <Segmented
                  label="Partikelzahl"
                  options={PARTICLE_COUNTS.map((n, i) => ({
                    value: n,
                    label: PARTICLE_LABELS[i],
                  }))}
                  value={settings.particleCount}
                  onChange={(v) => onSettingChange("particleCount", v)}
                />
              </Stacked>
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
                max={10}
                step={1}
                style={fill(settings.trailSeconds, 1, 10)}
                value={settings.trailSeconds}
                onChange={(e) =>
                  onSettingChange("trailSeconds", Number(e.target.value))
                }
              />
              <span className={valueClass}>{settings.trailSeconds} s</span>
            </ControlRow>

            <ControlRow
              icon={Gauge}
              className="items-start"
              title="Animation speed vs. real wind — 1 is real-time, higher plays it like a time-lapse."
            >
              <Stacked label={<span className={labelClass}>Speed</span>}>
                <Segmented
                  label="Speed"
                  options={SPEEDS.map((n) => ({
                    value: n,
                    label: `${n / 100}×`,
                  }))}
                  value={settings.speedFactor}
                  onChange={(v) => onSettingChange("speedFactor", v)}
                />
              </Stacked>
            </ControlRow>

            <ControlRow
              icon={Grid3x3}
              title="Shows the raw grid points the wind data was sampled at."
            >
              <span className={labelClass}>Datenauflösung</span>
              <Segmented
                label="Datenauflösung"
                className="w-24"
                options={ON_OFF}
                value={settings.showGrid}
                onChange={(v) => onSettingChange("showGrid", v)}
              />
            </ControlRow>

            <ControlRow
              icon={Type}
              title="Show or hide place names on the basemap."
            >
              <span className={labelClass}>Ortsnamen</span>
              <Segmented
                label="Ortsnamen"
                className="w-24"
                options={ON_OFF}
                value={settings.showLabels}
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
        </div>
      </div>
    </div>
  );
}
