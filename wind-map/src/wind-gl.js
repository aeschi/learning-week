// WebGL particle wind layer, following the texture-based particle technique from Vladimir Agafonkin
// See: https://medium.com/@juniormarch48/how-i-built-a-wind-map-with-webgl-d74769282484

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc) {
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(program)}`);
  }
  const wrapper = { program };
  const numAttribs = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < numAttribs; i++) {
    const name = gl.getActiveAttrib(program, i).name;
    wrapper[name] = gl.getAttribLocation(program, name);
  }
  const numUniforms = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < numUniforms; i++) {
    const name = gl.getActiveUniform(program, i).name;
    wrapper[name] = gl.getUniformLocation(program, name);
  }
  return wrapper;
}

function createTexture(gl, filter, data, width, height) {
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
      width,
      height,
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
      width,
      height,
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

function bindTexture(gl, texture, unit) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
}

function bindFramebuffer(gl, fbo, texture) {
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

// Slow wind is a saturated blue; strong wind fades toward a light blue.
const RAMP_COLORS = {
  0.0: "#2a7bff",
  0.25: "#3f93f5",
  0.5: "#62acf0",
  0.75: "#93c8f2",
  1.0: "#cfe5fa",
};

function createColorRampTexture(gl, colors) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, 256, 0);
  for (const stop in colors) {
    gradient.addColorStop(Number(stop), colors[stop]);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 1);
  return createTexture(gl, gl.LINEAR, canvas);
}

const QUAD_VERT = `
  precision mediump float;
  attribute vec2 a_pos;
  varying vec2 v_tex_pos;
  void main() {
    v_tex_pos = a_pos;
    gl_Position = vec4(1.0 - 2.0 * a_pos, 0, 1);
  }
`;

const SCREEN_FRAG = `
  precision mediump float;
  uniform sampler2D u_screen;
  varying vec2 v_tex_pos;
  void main() {
    gl_FragColor = texture2D(u_screen, 1.0 - v_tex_pos);
  }
`;

// The trail texture is 8-bit, so a multiplicative fade can never remove less
// than one level per frame — that capped every trail at ~255 frames and made
// darker colours vanish even sooner. Instead, fade linearly by a fractional
// number of levels per frame and dither the remainder, so on average a
// full-brightness pixel takes exactly u_fade_step⁻¹·255 frames to disappear.
const FADE_FRAG = `
  precision highp float;
  uniform sampler2D u_screen;
  uniform float u_fade_step; // 8-bit levels to remove this frame (may be < 1)
  uniform float u_rand_seed;
  varying vec2 v_tex_pos;

  float rand(const vec2 co) {
    float t = dot(vec2(12.9898, 78.233), co);
    return fract(sin(t) * 43758.5453123);
  }

  void main() {
    vec4 levels = floor(texture2D(u_screen, 1.0 - v_tex_pos) * 255.0 + 0.5);
    float decrement = floor(u_fade_step + rand(v_tex_pos + u_rand_seed));
    gl_FragColor = max(levels - decrement, 0.0) / 255.0;
  }
`;

// Particle positions live in a texture. With float render targets they are
// stored directly; otherwise they are split across 8-bit RGBA channels, which
// gives only 16 bits per axis (~1 m over the Berlin area).
const DECODE_POS_GLSL = `
  vec2 decodePos(const vec4 c) {
  #ifdef FLOAT_STATE
    return c.rg;
  #else
    return vec2(c.r / 255.0 + c.b, c.g / 255.0 + c.a);
  #endif
  }
`;

const DRAW_VERT = `
  // highp matters here: u_world_size (512 * 2^zoom) grows into the hundreds of
  // millions at high zoom, and on GPUs that implement mediump as real 16-bit
  // floats (common on mobile, and some desktop drivers via ANGLE), that
  // overflows to garbage well before you'd ever zoom in "close" — which looks
  // exactly like particles silently vanishing.
  precision highp float;
  attribute float a_index;
  uniform sampler2D u_particles;
  uniform float u_particles_res;
  uniform mat4 u_matrix;
  uniform vec4 u_bounds; // west, south, east, north (lon/lat)
  uniform float u_world_size; // mercator world size in pixels at the current zoom
  varying vec2 v_particle_pos;
  ${DECODE_POS_GLSL}
  const float PI = 3.14159265358979323846;

  vec2 lngLatToMercator(vec2 lngLat) {
    float x = (lngLat.x + 180.0) / 360.0;
    float sinLat = sin(lngLat.y * PI / 180.0);
    float y = 0.5 - 0.25 * log((1.0 + sinLat) / (1.0 - sinLat)) / PI;
    return vec2(x, y);
  }

  void main() {
    vec4 color = texture2D(u_particles, vec2(
      fract(a_index / u_particles_res),
      floor(a_index / u_particles_res) / u_particles_res));
    v_particle_pos = decodePos(color);

    vec2 lngLat = mix(u_bounds.xw, u_bounds.zy, v_particle_pos);
    vec2 merc = lngLatToMercator(lngLat) * u_world_size;
    gl_Position = u_matrix * vec4(merc, 0, 1);
    gl_PointSize = 1.0;
  }
`;

const DRAW_FRAG = `
  precision mediump float;
  uniform sampler2D u_wind;
  uniform vec2 u_wind_min;
  uniform vec2 u_wind_max;
  // True min/max |velocity| in the grid. The ramp stretches across this
  // range (not 0-to-max) so a day with a narrow speed spread still uses the
  // full dark-to-light gradient instead of being squeezed into one end of it.
  uniform float u_min_speed;
  uniform float u_max_speed;
  uniform sampler2D u_color_ramp;
  varying vec2 v_particle_pos;

  void main() {
    vec2 velocity = mix(u_wind_min, u_wind_max, texture2D(u_wind, v_particle_pos).rg);
    float speedT = clamp(
      (length(velocity) - u_min_speed) / max(u_max_speed - u_min_speed, 0.0001),
      0.0,
      1.0
    );

    gl_FragColor = texture2D(u_color_ramp, vec2(speedT, 0.5));
  }
`;

const UPDATE_VERT = QUAD_VERT;

const UPDATE_FRAG = `
  precision highp float;
  uniform sampler2D u_particles;
  uniform sampler2D u_wind;
  uniform vec2 u_wind_min;
  uniform vec2 u_wind_max;
  uniform float u_min_speed; // true min |velocity| in the grid
  uniform float u_max_speed; // true max |velocity| in the grid
  uniform vec4 u_bounds; // west, south, east, north (lon/lat)
  uniform float u_rand_seed;
  uniform float u_speed_factor;
  uniform float u_delta_time; // real seconds elapsed since the last update
  uniform float u_drop_rate;
  uniform float u_drop_rate_bump;
  varying vec2 v_tex_pos;

  const float METERS_PER_DEGREE_LAT = 111320.0;
  ${DECODE_POS_GLSL}
  float rand(const vec2 co) {
    float t = dot(vec2(12.9898, 78.233), co);
    return fract(sin(t) * 43758.5453123);
  }

  vec2 lookupWind(const vec2 uv) {
    vec4 raw = texture2D(u_wind, uv);
    return mix(u_wind_min, u_wind_max, raw.rg);
  }

  void main() {
    vec4 color = texture2D(u_particles, v_tex_pos);
    vec2 pos = decodePos(color);

    vec2 velocity = lookupWind(pos);
    float speedT = clamp(
      (length(velocity) - u_min_speed) / max(u_max_speed - u_min_speed, 0.0001),
      0.0,
      1.0
    );

    // Convert the real wind velocity (m/s) into bounding-box fraction per real
    // second, so speedFactor==1 genuinely means "real-world speed" regardless of
    // zoom or how large an area wind.json happens to cover — not an arbitrary
    // tuning constant. Longitude degrees shrink toward the poles (the same
    // east-west ground speed covers more degrees at higher latitudes), hence the
    // distortion correction on the x axis only.
    float lat = mix(u_bounds.w, u_bounds.y, pos.y);
    float distortion = cos(radians(lat));
    float metersPerDegreeLon = METERS_PER_DEGREE_LAT * distortion;
    float lonSpanDeg = u_bounds.z - u_bounds.x;
    float latSpanDeg = u_bounds.w - u_bounds.y;
    vec2 fracPerSecond = vec2(
      velocity.x / metersPerDegreeLon / lonSpanDeg,
      -velocity.y / METERS_PER_DEGREE_LAT / latSpanDeg
    );
    vec2 offset = fracPerSecond * u_delta_time * u_speed_factor;
    pos = fract(1.0 + pos + offset);

    vec2 seed = (pos + v_tex_pos) * u_rand_seed;
    float dropRate = u_drop_rate + speedT * u_drop_rate_bump;
    float drop = step(1.0 - dropRate, rand(seed));

    vec2 randomPos = vec2(
      rand(seed + 1.3),
      rand(seed + 2.1));
    pos = mix(pos, randomPos, drop);

  #ifdef FLOAT_STATE
    gl_FragColor = vec4(pos, 0.0, 1.0);
  #else
    // Each frame's offset is often smaller than one 16-bit step; plain
    // rounding would throw it away every frame and freeze slow particles.
    // Random rounding keeps the movement correct on average.
    vec2 dither = (vec2(rand(seed + 3.7), rand(seed + 5.3)) - 0.5) / 65025.0;
    vec2 encPos = fract(1.0 + pos + dither);
    gl_FragColor = vec4(fract(encPos * 255.0), floor(encPos * 255.0) / 255.0);
  #endif
  }
`;

export class WindGL {
  constructor(gl) {
    this.gl = gl;
    this.floatState =
      gl.RGBA32F !== undefined &&
      gl.getExtension("EXT_color_buffer_float") !== null;
    // Seconds for a full-brightness trail pixel to fade out completely.
    this.trailSeconds = 4;
    // speedFactor is calibrated to real time: 1 = true real-world wind speed
    // (see the update shader). Real wind is only a few m/s, which barely covers
    // one screen pixel per second at a usable zoom, so 1 looks almost frozen —
    // 200 plays the animation as if 200 real seconds pass every second, like a
    // time-lapse, while the underlying physics stays honest.
    this.speedFactor = 200;
    // dropRate/dropRateBump are the same defaults as Vladimir Agafonkin's
    // webgl-wind demo
    // (https://github.com/mapbox/webgl-wind/blob/master/src/index.js) — no
    // longer user-adjustable, but still tuned the same way.
    this.dropRate = 0.003;
    this.dropRateBump = 0.01;
    this.numParticles = 16384;
    this.lastUpdateTime = null;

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
    this._initParticles();
  }

  _initParticles() {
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

  setWind(windData, imageBitmap) {
    const gl = this.gl;
    this.windData = windData;
    if (this.windTexture) gl.deleteTexture(this.windTexture);
    this.windTexture = createTexture(gl, gl.LINEAR, imageBitmap);
  }

  setNumParticles(numParticles) {
    const gl = this.gl;
    gl.deleteTexture(this.particleStateTexture0);
    gl.deleteTexture(this.particleStateTexture1);
    gl.deleteBuffer(this.particleIndexBuffer);
    this.numParticles = numParticles;
    this._initParticles();
  }

  resize(width, height) {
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

  draw(matrix, bounds, worldSize) {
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

    this._drawScreen(matrix, bounds, worldSize, deltaTime);
    this._updateParticles(bounds, deltaTime);
  }

  _drawScreen(matrix, bounds, worldSize, deltaTime) {
    const gl = this.gl;
    bindFramebuffer(gl, this.framebuffer, this.screenTexture);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);

    const fade = this.fadeProgram;
    gl.useProgram(fade.program);
    gl.uniform1f(fade.u_fade_step, (255 * deltaTime) / this.trailSeconds);
    gl.uniform1f(fade.u_rand_seed, Math.random());
    this._drawTexture(fade, this.backgroundTexture);
    this._drawParticles(matrix, bounds, worldSize);

    bindFramebuffer(gl, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.screenProgram.program);
    this._drawTexture(this.screenProgram, this.screenTexture);
    gl.disable(gl.BLEND);

    const temp = this.backgroundTexture;
    this.backgroundTexture = this.screenTexture;
    this.screenTexture = temp;
  }

  _drawTexture(program, texture) {
    const gl = this.gl;
    bindTexture(gl, texture, 2);
    gl.uniform1i(program.u_screen, 2);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(program.a_pos);
    gl.vertexAttribPointer(program.a_pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  _drawParticles(matrix, bounds, worldSize) {
    const gl = this.gl;
    const program = this.drawProgram;
    gl.useProgram(program.program);

    bindTexture(gl, this.windTexture, 0);
    gl.uniform1i(program.u_wind, 0);
    bindTexture(gl, this.particleStateTexture0, 1);
    gl.uniform1i(program.u_particles, 1);
    bindTexture(gl, this.colorRampTexture, 3);
    gl.uniform1i(program.u_color_ramp, 3);
    gl.uniform1f(program.u_particles_res, this.particleStateResolution);
    gl.uniformMatrix4fv(program.u_matrix, false, matrix);
    gl.uniform1f(program.u_world_size, worldSize);
    gl.uniform2f(program.u_wind_min, this.windData.uMin, this.windData.vMin);
    gl.uniform2f(program.u_wind_max, this.windData.uMax, this.windData.vMax);
    gl.uniform1f(program.u_min_speed, this.windData.minSpeedMs);
    gl.uniform1f(program.u_max_speed, this.windData.maxSpeedMs);
    gl.uniform4f(
      program.u_bounds,
      bounds.west,
      bounds.south,
      bounds.east,
      bounds.north,
    );

    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleIndexBuffer);
    gl.enableVertexAttribArray(program.a_index);
    gl.vertexAttribPointer(program.a_index, 1, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, this.numParticles);
  }

  _updateParticles(bounds, deltaTime) {
    const gl = this.gl;
    bindFramebuffer(gl, this.framebuffer, this.particleStateTexture1);
    gl.viewport(
      0,
      0,
      this.particleStateResolution,
      this.particleStateResolution,
    );

    const program = this.updateProgram;
    gl.useProgram(program.program);

    bindTexture(gl, this.windTexture, 0);
    gl.uniform1i(program.u_wind, 0);
    bindTexture(gl, this.particleStateTexture0, 1);
    gl.uniform1i(program.u_particles, 1);

    gl.uniform1f(program.u_rand_seed, Math.random());
    gl.uniform2f(program.u_wind_min, this.windData.uMin, this.windData.vMin);
    gl.uniform2f(program.u_wind_max, this.windData.uMax, this.windData.vMax);
    gl.uniform1f(program.u_min_speed, this.windData.minSpeedMs);
    gl.uniform1f(program.u_max_speed, this.windData.maxSpeedMs);
    gl.uniform4f(
      program.u_bounds,
      bounds.west,
      bounds.south,
      bounds.east,
      bounds.north,
    );
    gl.uniform1f(program.u_speed_factor, this.speedFactor);
    gl.uniform1f(program.u_delta_time, deltaTime);
    gl.uniform1f(program.u_drop_rate, this.dropRate);
    gl.uniform1f(program.u_drop_rate_bump, this.dropRateBump);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(program.a_pos);
    gl.vertexAttribPointer(program.a_pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const temp = this.particleStateTexture0;
    this.particleStateTexture0 = this.particleStateTexture1;
    this.particleStateTexture1 = temp;

    bindFramebuffer(gl, null);
  }
}
