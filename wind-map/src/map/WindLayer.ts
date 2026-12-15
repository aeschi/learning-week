import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapLibreMap,
} from "maplibre-gl";
import { WindGL } from "../wind/WindGL";
import type { Bounds, WindFrame } from "../wind/types";

export class WindLayer implements CustomLayerInterface {
  readonly id = "wind-particles";
  readonly type = "custom";
  readonly renderingMode = "2d";
  windGL: WindGL | null = null;
  private map: MapLibreMap | null = null;
  private width = 0;
  private height = 0;

  constructor(
    private readonly bounds: Bounds,
    private readonly initialFrame: WindFrame,
    private readonly initialBitmap: ImageBitmap,
  ) {}

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.windGL = new WindGL(gl);
    this.windGL.setWind(this.initialFrame, this.initialBitmap);
    this.width = gl.canvas.width;
    this.height = gl.canvas.height;
    this.windGL.resize(this.width, this.height);
  }

  render(gl: WebGL2RenderingContext, options: CustomRenderMethodInput) {
    if (!this.windGL || !this.map) return;
    if (gl.canvas.width !== this.width || gl.canvas.height !== this.height) {
      this.width = gl.canvas.width;
      this.height = gl.canvas.height;
      this.windGL.resize(this.width, this.height);
    }
    // The custom-layer matrix operates in mercator world-pixel space
    // (mercator fraction * worldSize), not the normalized 0-1
    // MercatorCoordinate range.
    const worldSize = 512 * Math.pow(2, this.map.getZoom());
    this.windGL.draw(
      options.modelViewProjectionMatrix as Float32List,
      this.bounds,
      worldSize,
    );
    this.map.triggerRepaint();
  }

  clearTrails() {
    this.windGL?.resize(this.width, this.height);
  }
}
