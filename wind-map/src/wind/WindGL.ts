// WebGL particle wind layer, following the texture-based particle technique from Vladimir Agafonkin
// See: https://medium.com/@juniormarch48/how-i-built-a-wind-map-with-webgl-d74769282484

import {
  DRAW_FRAG,
  DRAW_VERT,
  FADE_FRAG,
  QUAD_VERT,
  SCREEN_FRAG,
  UPDATE_FRAG,
  UPDATE_VERT,
} from "./shaders";
import type { Bounds, WindFrame } from "./types";

type GL = WebGL2RenderingContext;

interface ProgramInfo {
  program: WebGLProgram;
  attribs: Record<string, number>;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

// Slow wind is a saturated blue; strong wind fades toward a light blue.
export const RAMP_COLORS: Record<number, string> = {
  0.0: "#2a7bff",
  0.25: "#3f93f5",
  0.5: "#62acf0",
  0.75: "#93c8f2",
  1.0: "#cfe5fa",
};

// Seconds for a full-brightness trail pixel to fade out completely.
export const DEFAULT_TRAIL_SECONDS = 4;
// speedFactor is calibrated to real time: 1 = true real-world wind speed
// (see the update shader). Real wind is only a few m/s, which barely covers
// one screen pixel per second at a usable zoom, so 1 looks almost frozen —
// 200 plays the animation as if 200 real seconds pass every second, like a
// time-lapse, while the underlying physics stays honest.
export const DEFAULT_SPEED_FACTOR = 200;
export const DEFAULT_NUM_PARTICLES = 16384;

function createShader(gl: GL, type: GLenum, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

function createProgram(gl: GL, vertSrc: string, fragSrc: string): ProgramInfo {
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(program)}`);
  }
  const info: ProgramInfo = { program, attribs: {}, uniforms: {} };
  const numAttribs = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < numAttribs; i++) {
    const name = gl.getActiveAttrib(program, i)!.name;
    info.attribs[name] = gl.getAttribLocation(program, name);
  }
  const numUniforms = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < numUniforms; i++) {
    const name = gl.getActiveUniform(program, i)!.name;
    info.uniforms[name] = gl.getUniformLocation(program, name);
  }
  return info;
}

function createTexture(
  gl: GL,
  filter: GLenum,
  data: Float32Array | Uint8Array | TexImageSource,
  width?: number,
  height?: number,
): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  if (data instanceof Float32Array) {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      width!,
      height!,
      0,
      gl.RGBA,
      gl.FLOAT,
      data,
    );
  } else if (data instanceof Uint8Array) {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      width!,
      height!,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    );
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

function bindTexture(gl: GL, texture: WebGLTexture, unit: number) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
}

function bindFramebuffer(
  gl: GL,
  fbo: WebGLFramebuffer | null,
  texture?: WebGLTexture,
) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  if (texture) {
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0,
    );
  }
}

function createColorRampTexture(gl: GL, colors: Record<number, string>) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createLinearGradient(0, 0, 256, 0);
  for (const [stop, color] of Object.entries(colors)) {
    gradient.addColorStop(Number(stop), color);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 1);
  return createTexture(gl, gl.LINEAR, canvas);
}

export class WindGL {
  readonly gl: GL;
  readonly floatState: boolean;
  trailSeconds = DEFAULT_TRAIL_SECONDS;
  speedFactor = DEFAULT_SPEED_FACTOR;
  // dropRate/dropRateBump are the same defaults as Vladimir Agafonkin's
  // webgl-wind demo
  // (https://github.com/mapbox/webgl-wind/blob/master/src/index.js) — no
  // longer user-adjustable, but still tuned the same way.
  dropRate = 0.003;
  dropRateBump = 0.01;
  numParticles = DEFAULT_NUM_PARTICLES;

  private lastUpdateTime: number | null = null;
  private particleStateResolution = 0;
  private drawProgram: ProgramInfo;
  private screenProgram: ProgramInfo;
  private fadeProgram: ProgramInfo;
  private updateProgram: ProgramInfo;
  private colorRampTexture: WebGLTexture;
  private quadBuffer: WebGLBuffer;
  private framebuffer: WebGLFramebuffer;
  private particleStateTexture0!: WebGLTexture;
  private particleStateTexture1!: WebGLTexture;
  private particleIndexBuffer!: WebGLBuffer;
  private backgroundTexture!: WebGLTexture;
  private screenTexture!: WebGLTexture;
  private windTexture?: WebGLTexture;
  private windData?: WindFrame;

  constructor(gl: GL) {
    this.gl = gl;
    this.floatState = gl.getExtension("EXT_color_buffer_float") !== null;

    const stateDefine = this.floatState ? "#define FLOAT_STATE\n" : "";
    this.drawProgram = createProgram(gl, stateDefine + DRAW_VERT, DRAW_FRAG);
    this.screenProgram = createProgram(gl, QUAD_VERT, SCREEN_FRAG);
    this.fadeProgram = createProgram(gl, QUAD_VERT, FADE_FRAG);
    this.updateProgram = createProgram(
      gl,
      UPDATE_VERT,
      stateDefine + UPDATE_FRAG,
    );
    this.colorRampTexture = createColorRampTexture(gl, RAMP_COLORS);

    this.quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );

    this.framebuffer = gl.createFramebuffer();
    this.initParticles();
  }

  private initParticles() {
    const gl = this.gl;
    const particleRes = (this.particleStateResolution = Math.ceil(
      Math.sqrt(this.numParticles),
    ));
    this.numParticles = particleRes * particleRes;

    const size = this.numParticles * 4;
    const particleState = this.floatState
      ? Float32Array.from({ length: size }, () => Math.random())
      : Uint8Array.from({ length: size }, () =>
          Math.floor(Math.random() * 256),
        );

    this.particleStateTexture0 = createTexture(
      gl,
      gl.NEAREST,
      particleState,
      particleRes,
      particleRes,
    );
    this.particleStateTexture1 = createTexture(
      gl,
      gl.NEAREST,
      particleState,
      particleRes,
      particleRes,
    );

    const particleIndices = new Float32Array(this.numParticles);
    for (let i = 0; i < this.numParticles; i++) particleIndices[i] = i;
    this.particleIndexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleIndexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, particleIndices, gl.STATIC_DRAW);
  }

  setWind(windData: WindFrame, imageBitmap: ImageBitmap) {
    const gl = this.gl;
    this.windData = windData;
    if (this.windTexture) gl.deleteTexture(this.windTexture);
    this.windTexture = createTexture(gl, gl.LINEAR, imageBitmap);
  }

  setTrailSeconds(seconds: number) {
    this.trailSeconds = seconds;
  }

  setSpeedFactor(factor: number) {
    this.speedFactor = factor;
  }

  setNumParticles(numParticles: number) {
    const gl = this.gl;
    gl.deleteTexture(this.particleStateTexture0);
    gl.deleteTexture(this.particleStateTexture1);
    gl.deleteBuffer(this.particleIndexBuffer);
    this.numParticles = numParticles;
    this.initParticles();
  }

  resize(width: number, height: number) {
    const gl = this.gl;
    const emptyPixels = new Uint8Array(width * height * 4);
    this.backgroundTexture = createTexture(
      gl,
      gl.NEAREST,
      emptyPixels,
      width,
      height,
    );
    this.screenTexture = createTexture(
      gl,
      gl.NEAREST,
      emptyPixels,
      width,
      height,
    );
  }

  draw(matrix: Float32List, bounds: Bounds, worldSize: number) {
    if (!this.windData || !this.windTexture) return;
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    // MapLibre's own layers draw with blending on; without turning it off here,
    // our offscreen fade pass inherits whatever blend state they left behind and
    // blends the "faded" frame onto stale texture contents instead of replacing
    // them outright, so old trails never actually clear.
    gl.disable(gl.BLEND);

    const now = performance.now();
    // Clamp so a throttled/backgrounded tab doesn't make particles leap across
    // the map in one giant catch-up step once the page regains focus.
    const deltaTime =
      this.lastUpdateTime == null
        ? 1 / 60
        : Math.min((now - this.lastUpdateTime) / 1000, 0.1);
    this.lastUpdateTime = now;

    this.drawScreen(
      matrix,
      bounds,
      worldSize,
      deltaTime,
      this.windData,
      this.windTexture,
    );
    this.updateParticles(bounds, deltaTime, this.windData, this.windTexture);
  }

  private drawScreen(
    matrix: Float32List,
    bounds: Bounds,
    worldSize: number,
    deltaTime: number,
    windData: WindFrame,
    windTexture: WebGLTexture,
  ) {
    const gl = this.gl;
    bindFramebuffer(gl, this.framebuffer, this.screenTexture);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);

    const fade = this.fadeProgram;
    gl.useProgram(fade.program);
    gl.uniform1f(
      fade.uniforms.u_fade_step,
      (255 * deltaTime) / this.trailSeconds,
    );
    gl.uniform1f(fade.uniforms.u_rand_seed, Math.random());
    this.drawTexture(fade, this.backgroundTexture);
    this.drawParticles(matrix, bounds, worldSize, windData, windTexture);

    bindFramebuffer(gl, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.screenProgram.program);
    this.drawTexture(this.screenProgram, this.screenTexture);
    gl.disable(gl.BLEND);

    const temp = this.backgroundTexture;
    this.backgroundTexture = this.screenTexture;
    this.screenTexture = temp;
  }

  private drawTexture(program: ProgramInfo, texture: WebGLTexture) {
    const gl = this.gl;
    bindTexture(gl, texture, 2);
    gl.uniform1i(program.uniforms.u_screen, 2);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(program.attribs.a_pos);
    gl.vertexAttribPointer(program.attribs.a_pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private setWindUniforms(
    program: ProgramInfo,
    bounds: Bounds,
    windData: WindFrame,
    windTexture: WebGLTexture,
  ) {
    const gl = this.gl;
    const u = program.uniforms;
    bindTexture(gl, windTexture, 0);
    gl.uniform1i(u.u_wind, 0);
    bindTexture(gl, this.particleStateTexture0, 1);
    gl.uniform1i(u.u_particles, 1);
    gl.uniform2f(u.u_wind_min, windData.uMin, windData.vMin);
    gl.uniform2f(u.u_wind_max, windData.uMax, windData.vMax);
    gl.uniform1f(u.u_min_speed, windData.minSpeedMs);
    gl.uniform1f(u.u_max_speed, windData.maxSpeedMs);
    gl.uniform4f(
      u.u_bounds,
      bounds.west,
      bounds.south,
      bounds.east,
      bounds.north,
    );
  }

  private drawParticles(
    matrix: Float32List,
    bounds: Bounds,
    worldSize: number,
    windData: WindFrame,
    windTexture: WebGLTexture,
  ) {
    const gl = this.gl;
    const program = this.drawProgram;
    const u = program.uniforms;
    gl.useProgram(program.program);

    this.setWindUniforms(program, bounds, windData, windTexture);
    bindTexture(gl, this.colorRampTexture, 3);
    gl.uniform1i(u.u_color_ramp, 3);
    gl.uniform1f(u.u_particles_res, this.particleStateResolution);
    gl.uniformMatrix4fv(u.u_matrix, false, matrix);
    gl.uniform1f(u.u_world_size, worldSize);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleIndexBuffer);
    gl.enableVertexAttribArray(program.attribs.a_index);
    gl.vertexAttribPointer(program.attribs.a_index, 1, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, this.numParticles);
  }

  private updateParticles(
    bounds: Bounds,
    deltaTime: number,
    windData: WindFrame,
    windTexture: WebGLTexture,
  ) {
    const gl = this.gl;
    bindFramebuffer(gl, this.framebuffer, this.particleStateTexture1);
    gl.viewport(
      0,
      0,
      this.particleStateResolution,
      this.particleStateResolution,
    );

    const program = this.updateProgram;
    const u = program.uniforms;
    gl.useProgram(program.program);

    this.setWindUniforms(program, bounds, windData, windTexture);
    gl.uniform1f(u.u_rand_seed, Math.random());
    gl.uniform1f(u.u_speed_factor, this.speedFactor);
    gl.uniform1f(u.u_delta_time, deltaTime);
    gl.uniform1f(u.u_drop_rate, this.dropRate);
    gl.uniform1f(u.u_drop_rate_bump, this.dropRateBump);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(program.attribs.a_pos);
    gl.vertexAttribPointer(program.attribs.a_pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const temp = this.particleStateTexture0;
    this.particleStateTexture0 = this.particleStateTexture1;
    this.particleStateTexture1 = temp;

    bindFramebuffer(gl, null);
  }
}
