# Windkarte Berlin

An animated wind map of Berlin and its immediate surroundings (Oranienburg to Königs Wusterhausen, Falkensee to Strausberg). Thousands of particles drift across a dark basemap, following the current hourly wind forecast from the German Weather Service's high-resolution ICON-D2 model.

Live: <https://aeschi.github.io/learning-week/>

Built during a learning week.

## Features

- Built with React, TypeScript, Vite and Tailwind CSS
- WebGL particle animation rendered as a custom MapLibre layer, colored by wind speed
- Hourly frames from the latest ICON-D2 run (48 h ahead); the map shows the hour that is current when you open it
- Time slider with play button to step through the forecast hours
- Legend with min, average and max wind speed for the shown hour
- Adjustable particle count (1k–1M), trail length (1–10 s, default 4 s) and playback speed (1×–4×, default 1×)
- Toggle for the data grid (~2.2 km, ICON-D2's native resolution) and for place labels
- PNG screenshot download
- Liquid Glass interface with a responsive layout for phones (see [Design](#design))

## How it works

1. [`wind-map/scripts/fetch-wind-data.mjs`](wind-map/scripts/fetch-wind-data.mjs) samples a 0.02° grid over the area from the [Open-Meteo](https://open-meteo.com/) forecast API (`models=icon_d2`), converts speed and direction into u/v components, and packs all forecast hours into one stacked PNG (`public/wind/wind.png`) with per-frame value ranges in `public/wind/wind.json`.
2. [`wind-map/src/hooks/useWindMap.ts`](wind-map/src/hooks/useWindMap.ts) sets up the MapLibre map, loads the wind data and adds the particle layer ([`wind-map/src/map/WindLayer.ts`](wind-map/src/map/WindLayer.ts)). [`wind-map/src/App.tsx`](wind-map/src/App.tsx) renders the React controls in [`wind-map/src/components/`](wind-map/src/components/) on top.
3. [`wind-map/src/wind/WindGL.ts`](wind-map/src/wind/WindGL.ts) runs the particle simulation on the GPU: particle positions live in a texture, are advected by the wind texture each frame, and are drawn into a fading trail buffer.

## Design

The controls use a Liquid Glass look modeled on Apple's iOS 26 design language, reproduced in plain CSS so it works in every browser:

- **Glass surfaces:** the `glass` utility in [`wind-map/src/index.css`](wind-map/src/index.css) stacks two pseudo-elements: a lightly blurred rim with white edge highlights and a soft dark inner edge, and an inset body with a strong backdrop blur at half opacity. The values come from the Figma reference listed under [Credits](#credits). The element itself has no `backdrop-filter`, so the layers blur the map rather than each other.
- **Shapes and controls:** the time slider, zoom and info buttons are capsules with 40 px buttons. Particle count, speed and the on/off settings are segmented controls with a sliding selection pill ([`Segmented.tsx`](wind-map/src/components/Segmented.tsx)); slider thumbs are white pills.
- **Color:** white text and values, with the accent `rgb(71 121 251)` on the slider fill and the panel icon.
- **Motion:** the controls panel expands smoothly, and glass buttons shrink slightly when pressed. Both are turned off under `prefers-reduced-motion`.
- **Accessibility:** under `prefers-reduced-transparency` or `prefers-contrast: more`, the glass turns into an almost solid dark panel.
- **Phones (below 640 px):** the controls panel spans the full width, the time slider stretches from the info button to the right edge, and the zoom buttons are hidden in favor of pinch zoom.

## Getting started

Requires Node.js 22.

```bash
cd wind-map
npm install
npm run dev
```

The repository includes a committed data snapshot, so the map works without fetching. To fetch fresh data:

```bash
npm run fetch-wind
```

The script skips the download if the stored data is less than 6 h older than the latest model run; add `-- --force` to fetch anyway. A full fetch takes several minutes because requests are throttled to stay within Open-Meteo's free rate limits.

### Test data

To check the speed-to-color mapping without real data, generate a synthetic grid (every heading, 1–10 m/s) and open the app with `?testWind=1`:

```bash
node scripts/generate-test-wind.mjs
```

### Other scripts

| Command             | Description                                |
| ------------------- | ------------------------------------------ |
| `npm run build`     | Type-check and production build to `dist/` |
| `npm run preview`   | Serve the production build                 |
| `npm run typecheck` | TypeScript only                            |
| `npm run lint`      | ESLint                                     |
| `npm run format`    | Prettier                                   |

## Deployment

[`.github/workflows/wind-map-pages.yml`](.github/workflows/wind-map-pages.yml) deploys to GitHub Pages. It runs every 3 hours, on pushes to `main` that touch `wind-map/`, and on manual dispatch. Each run starts from the data the live site currently serves, fetches only when a sufficiently newer model run is out, and deploys only when the data changed (or on push/manual runs). Fetching every second ICON-D2 run keeps usage well under Open-Meteo's daily request limit.

## Credits

### Technique

- The particle rendering follows the texture-based technique by **Vladimir Agafonkin**, described in [How I built a wind map with WebGL](https://blog.mapbox.com/how-i-built-a-wind-map-with-webgl-b63022b5537f) and implemented in [mapbox/webgl-wind](https://github.com/mapbox/webgl-wind) (ISC license). The particle drop-rate defaults are taken from that demo.

### Data

- **Weather data:** [Open-Meteo](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The free API is for non-commercial use.
- **Forecast model:** ICON-D2 by the [Deutscher Wetterdienst (DWD)](https://www.dwd.de/), accessed through Open-Meteo.
- **Basemap:** [OpenFreeMap](https://openfreemap.org/) (dark style), © [OpenMapTiles](https://openmaptiles.org/), map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).

### Design

- **Liquid Glass reference:** the [iOS 26 Liquid Glass (Community)](https://www.figma.com/design/uFm1M3A0wfczloO6zJ0YMB/iOS-26-Liquid-Glass--Community-) Figma file, used for the glass layer values.

### Libraries, fonts and icons

- [MapLibre GL JS](https://maplibre.org/) (BSD-3-Clause)
- [React](https://react.dev/) (MIT)
- [TypeScript](https://www.typescriptlang.org/) (Apache-2.0)
- [Vite](https://vite.dev/) (MIT)
- [Tailwind CSS](https://tailwindcss.com/) (MIT)
- [pngjs](https://github.com/pngjs/pngjs) (MIT)
- [Host Grotesk](https://fonts.google.com/specimen/Host+Grotesk) via Google Fonts (SIL Open Font License 1.1)
- Icons from [Lucide](https://lucide.dev/) via `lucide-react` (ISC)

## License

No license has been chosen for this project's own code yet. The third-party data, libraries, fonts and icons listed above remain under their own licenses.
