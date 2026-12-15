import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { formatSliderTime } from "../lib/format";
import type { WindFrame } from "../wind/types";
import { valueBaseClass } from "./classes";

const PLAYBACK_SECONDS_PER_HOUR = 1;

interface Props {
  frames: WindFrame[];
  frameIndex: number;
  onFrameChange: (index: number) => void;
}

// The slider moves continuously; the wind data only switches once it has
// passed the halfway point to the next hour.
export function TimeSlider({ frames, frameIndex, onFrameChange }: Props) {
  const lastIndex = frames.length - 1;
  const [position, setPosition] = useState(frameIndex);
  const [playFrom, setPlayFrom] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const playing = playFrom !== null;

  useEffect(() => {
    if (playFrom === null) return;
    let pos = playFrom;
    let shown = Math.round(pos);
    let lastTimestamp = performance.now();
    let animationId = requestAnimationFrame(function tick(timestamp) {
      pos = Math.min(
        lastIndex,
        pos + (timestamp - lastTimestamp) / 1000 / PLAYBACK_SECONDS_PER_HOUR,
      );
      lastTimestamp = timestamp;
      setPosition(pos);
      if (Math.round(pos) !== shown) {
        shown = Math.round(pos);
        onFrameChange(shown);
      }
      if (pos >= lastIndex) {
        setPlayFrom(null);
        return;
      }
      animationId = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(animationId);
  }, [playFrom, lastIndex, onFrameChange]);

  // Snap back to the shown hour once a drag ends; React's onChange fires on
  // every input event, so listen for the native change event directly.
  useEffect(() => {
    const input = inputRef.current!;
    const snap = () => setPosition((p) => Math.round(p));
    input.addEventListener("change", snap);
    return () => input.removeEventListener("change", snap);
  }, []);

  function togglePlay() {
    if (playing) {
      setPlayFrom(null);
      setPosition(frameIndex);
      return;
    }
    if (position >= lastIndex) {
      setPosition(0);
      onFrameChange(0);
      setPlayFrom(0);
    } else {
      setPlayFrom(position);
    }
  }

  function handleInput(value: number) {
    setPlayFrom(null);
    setPosition(value);
    if (Math.round(value) !== frameIndex) onFrameChange(Math.round(value));
  }

  const label = playing ? "Pause forecast" : "Play forecast";

  return (
    <div className="glass absolute right-3 bottom-3 left-[68px] py-1 pr-5 pl-1 text-[13px] text-ink [--glass-r:999px] sm:right-auto sm:left-1/2 sm:w-[min(540px,calc(100%-150px))] sm:-translate-x-1/2">
      <div
        className="flex items-center gap-3"
        title="Move through the 48-hour forecast."
      >
        <button
          type="button"
          className="glass-button size-10 p-0 text-ink [&_svg]:size-4"
          aria-label={label}
          title={label}
          onClick={togglePlay}
        >
          {playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        <input
          ref={inputRef}
          type="range"
          className="range-slider"
          min={0}
          max={lastIndex}
          step="any"
          aria-label="Forecast time"
          style={
            { "--fill": `${(position / lastIndex) * 100}%` } as CSSProperties
          }
          value={position}
          onChange={(e) => handleInput(Number(e.target.value))}
        />
        <span className={`${valueBaseClass} min-w-[92px] text-ink`}>
          {formatSliderTime(new Date(frames[frameIndex].forecastTime!))}
        </span>
      </div>
    </div>
  );
}
