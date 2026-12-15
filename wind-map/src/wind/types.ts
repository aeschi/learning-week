export interface Bounds {
  west: number;
  east: number;
  south: number;
  north: number;
}

export interface WindMeta {
  source: string;
  runInitTime?: string;
  fetchedAt: string;
  width: number;
  height: number;
  bounds: Bounds;
}

export interface FrameStats {
  forecastTime: string | null;
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  avgSpeedMs: number;
  minSpeedMs: number;
  maxSpeedMs: number;
}

export type WindFrame = WindMeta & FrameStats;

export type WindIndex = WindMeta & ({ frames: FrameStats[] } | FrameStats);

export interface WindData {
  frames: WindFrame[];
  bitmaps: ImageBitmap[];
  currentIndex: number;
}
