import type { WindData, WindIndex } from "./types";

export async function loadWind(): Promise<WindData> {
  // ?testWind=1 swaps in scripts/generate-test-wind.mjs's synthetic grid (one
  // column per heading degree, 1-10 m/s down the rows) for checking the
  // speed->color mapping without touching the real fetched data.
  const useTestWind = new URLSearchParams(location.search).has("testWind");
  const prefix = `${import.meta.env.BASE_URL}wind/${useTestWind ? "test-wind" : "wind"}`;

  const [index, blob] = await Promise.all([
    fetch(`${prefix}.json`).then((res) => res.json() as Promise<WindIndex>),
    fetch(`${prefix}.png`).then((res) => res.blob()),
  ]);

  if (!("frames" in index)) {
    return {
      frames: [index],
      bitmaps: [await createImageBitmap(blob)],
      currentIndex: 0,
    };
  }

  // wind.png stacks one frame per forecast hour; start on the latest one that
  // has already started.
  const { frames: frameStats, ...meta } = index;
  const now = Date.now();
  let currentIndex = 0;
  frameStats.forEach((frame, i) => {
    if (frame.forecastTime && Date.parse(frame.forecastTime) <= now) {
      currentIndex = i;
    }
  });
  const bitmaps = await Promise.all(
    frameStats.map((_, i) =>
      createImageBitmap(blob, 0, i * meta.height, meta.width, meta.height),
    ),
  );
  const frames = frameStats.map((frame) => ({ ...meta, ...frame }));
  return { frames, bitmaps, currentIndex };
}
