import { useCallback, useRef, useState } from "react";
import { ControlsPanel, type Settings } from "./components/ControlsPanel";
import { InfoControl } from "./components/InfoControl";
import { TimeSlider } from "./components/TimeSlider";
import { ZoomControls } from "./components/ZoomControls";
import { useWindMap, type WindMap } from "./hooks/useWindMap";
import { downloadScreenshot, setLabelsVisible } from "./map/mapHelpers";

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const windMap = useWindMap(containerRef);

  return (
    <>
      <div id="map" ref={containerRef} className="h-full w-full" />
      {windMap && <MapOverlay {...windMap} />}
    </>
  );
}

function MapOverlay({ map, windGL, wind }: WindMap) {
  const [frameIndex, setFrameIndex] = useState(wind.currentIndex);
  const [settings, setSettings] = useState<Settings>({
    particleCount: windGL.numParticles,
    trailSeconds: windGL.trailSeconds,
    speedFactor: windGL.speedFactor,
    showGrid: false,
    showLabels: true,
  });
  const frame = wind.frames[frameIndex];

  const showFrame = useCallback(
    (index: number) => {
      windGL.setWind(wind.frames[index], wind.bitmaps[index]);
      setFrameIndex(index);
    },
    [windGL, wind],
  );

  function changeSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((s) => ({ ...s, [key]: value }));
    switch (key) {
      case "particleCount":
        windGL.setNumParticles(value as number);
        break;
      case "trailSeconds":
        windGL.setTrailSeconds(value as number);
        break;
      case "speedFactor":
        windGL.setSpeedFactor(value as number);
        break;
      case "showGrid":
        map.setLayoutProperty(
          "wind-grid",
          "visibility",
          value ? "visible" : "none",
        );
        break;
      case "showLabels":
        setLabelsVisible(map, value as boolean);
        break;
    }
  }

  return (
    <>
      <InfoControl frame={frame} />
      {wind.frames.length > 1 && (
        <TimeSlider
          frames={wind.frames}
          frameIndex={frameIndex}
          onFrameChange={showFrame}
        />
      )}
      <ZoomControls map={map} />
      <ControlsPanel
        frame={frame}
        settings={settings}
        onSettingChange={changeSetting}
        onScreenshot={() => downloadScreenshot(map)}
      />
    </>
  );
}
