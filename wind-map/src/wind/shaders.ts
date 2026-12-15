export const QUAD_VERT = `
  precision mediump float;
  attribute vec2 a_pos;
  varying vec2 v_tex_pos;
  void main() {
    v_tex_pos = a_pos;
    gl_Position = vec4(1.0 - 2.0 * a_pos, 0, 1);
  }
`;

export const SCREEN_FRAG = `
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
export const FADE_FRAG = `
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

export const DRAW_VERT = `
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

export const DRAW_FRAG = `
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

export const UPDATE_VERT = QUAD_VERT;

export const UPDATE_FRAG = `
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
