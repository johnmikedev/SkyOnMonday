// Draws the globe and everything on it. Light is added up in a deep buffer first and developed at the end,
// the way a long exposure photo works, so a thousand flights over one city don't just turn into a white blob.
import { STRIDE, vec } from './Data.js';

const HEAD = `#version 300 es
precision highp float; precision highp int;`;

const VIEW = `uniform mat4 u_vp; uniform vec3 u_eye;`;

const src = {
  track: [`in vec3 a_p; in float a_t; in vec2 a_h; in float a_d; ${VIEW} uniform float u_lift;
    out float v_t, v_h, v_d, v_f; out vec3 v_n;
    void main() { v_n = normalize(a_p); vec3 p = v_n * (1.0012 + a_h.x * 0.00244 * u_lift); gl_Position = u_vp * vec4(p, 1.0);
      v_t = a_t; v_h = a_h.y; v_d = a_d; v_f = dot(v_n, normalize(u_eye - p)); }`,
  `in float v_t, v_h, v_d, v_f; in vec3 v_n; out vec4 o;
    uniform float u_now, u_trail, u_lit, u_keep, u_all, u_way, u_quiet, u_gain; uniform vec3 u_sun, u_plain, u_east, u_west;
    void main() { float age = u_now - v_t, a = u_all;
      if (age >= 0.0) a += u_lit * exp(-age / u_trail) + u_keep;
      a *= mix(u_quiet, 1.0, v_h) * smoothstep(-0.02, 0.22, v_f) * u_gain;
      if (a < 0.0004) discard;
      vec3 c = mix(u_plain, v_d > 0.0 ? u_east : u_west, u_way * smoothstep(0.0, 0.25, abs(v_d)));
      o = vec4(c * a, 0.0); }`],

  plane: [`in vec3 a_p; in vec3 a_v; in float a_d; ${VIEW} uniform float u_size, u_way; uniform vec2 u_px; uniform vec3 u_east, u_west;
    out vec2 v_r; out vec3 v_c; out float v_s;
    void main() { vec4 p = u_vp * vec4(a_p, 1.0), q = u_vp * vec4(a_p + a_v * 0.004, 1.0); gl_Position = p;
      vec2 d = (q.xy / q.w - p.xy / p.w) * u_px; float L = length(d); v_r = L > 0.0 ? d / L : vec2(0.0, 1.0);
      v_c = mix(vec3(1.0, 0.97, 0.9), a_d > 0.0 ? u_east : u_west, u_way * 0.8 * smoothstep(0.0, 0.25, abs(a_d)));
      float f = dot(normalize(a_p), normalize(u_eye - a_p)); v_s = smoothstep(-0.05, 0.15, f); gl_PointSize = u_size; }`,
  `in vec2 v_r; in vec3 v_c; in float v_s; out vec4 o; uniform float u_size, u_bright;
    float seg(vec2 p, vec2 a, vec2 b, float r) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)) - r; }
    void main() { vec2 p = (gl_PointCoord - 0.5) * 2.0; p.y = -p.y; float a;
      if (u_size < 7.0) a = smoothstep(1.0, 0.35, length(p));
      else { p = vec2(p.x * v_r.y - p.y * v_r.x, p.x * v_r.x + p.y * v_r.y); p.x = abs(p.x); float e = 2.4 / u_size;
        float d = min(seg(p, vec2(0.0, 0.78), vec2(0.0, -0.75), 0.11), min(seg(p, vec2(0.0, 0.2), vec2(0.82, -0.28), 0.09), seg(p, vec2(0.0, -0.62), vec2(0.32, -0.84), 0.07)));
        a = smoothstep(e, -e, d); }
      if (a * v_s < 0.01) discard; o = vec4(v_c * a * v_s * u_bright, 0.0); }`],

  ball: [`in vec3 a_p; ${VIEW} void main() { gl_Position = u_vp * vec4(a_p, 1.0); }`, `out vec4 o; void main() { o = vec4(0.0); }`],

  route: [`in vec3 a_p; in float a_s; ${VIEW} out float v_s, v_f, v_k; void main() { vec3 n = normalize(a_p); float s = abs(a_s); vec3 p = n * (1.002 + 0.012 * s * (1.0 - s) * 4.0);
      gl_Position = u_vp * vec4(p, 1.0); v_s = s; v_k = a_s > 0.0 ? 1.0 : 0.0; v_f = dot(n, normalize(u_eye - p)); }`,
  `in float v_s, v_f, v_k; out vec4 o; uniform float u_grow, u_gain; uniform vec3 u_c; void main() { float a = smoothstep(u_grow, u_grow - 0.08, v_s) * smoothstep(-0.02, 0.25, v_f) * u_gain;
      if (v_k > 0.5) a *= 0.0; if (a < 0.0005) discard; o = vec4(u_c * a, 0.0); }`],

  // thick lines, drawn as one small quad per step
  fat: [`in vec2 a_q; in vec3 a_a; in vec3 a_b; in vec2 a_s; in vec4 a_c; ${VIEW} uniform vec2 u_px; uniform float u_wide, u_run; out vec4 v_c; out float v_s, v_e, v_f;
    void main() { vec4 A = u_vp * vec4(a_a, 1.0), B = u_vp * vec4(a_b, 1.0); vec2 a = A.xy / A.w * u_px, b = B.xy / B.w * u_px, d = b - a; float L = length(d); d = L > 1e-5 ? d / L : vec2(1.0, 0.0);
      vec4 p = a_q.x < 0.5 ? A : B; float w = u_wide * a_c.w + 1.0; vec2 off = (vec2(-d.y, d.x) * a_q.y + d * (a_q.x < 0.5 ? -0.5 : 0.5)) * w; p.xy += off / u_px * p.w; gl_Position = p;
      vec3 q = a_q.x < 0.5 ? a_a : a_b; v_f = dot(normalize(q), normalize(u_eye - q)); v_c = a_c; v_s = mix(a_s.x, a_s.y, a_q.x); v_e = a_q.y * w; }`,
  `in vec4 v_c; in float v_s, v_e, v_f; out vec4 o; uniform float u_wide, u_mode, u_run, u_gain, u_flat; void main() { float w = u_wide * v_c.w, a = smoothstep(w + 1.0, max(w - 0.6, 0.0), abs(v_e)) * mix(smoothstep(-0.03, 0.12, v_f), 1.0, u_flat) * u_gain;
      if (u_mode > 1.5) a *= step(0.45, fract(v_s * u_run));                                 // dashes
      else if (u_mode > 0.5) { float h = fract(v_s - u_run); a *= pow(h, 4.0) * smoothstep(1.0, 0.985, h) + 0.04; }        // running with the wind
      if (a < 0.003) discard; o = vec4(v_c.rgb * a, 0.0); }`],

  tower: [`in vec3 a_p; in vec4 a_k; ${VIEW} uniform float u_grow, u_high; out vec3 v_k; out float v_f;
    void main() { float g = clamp(u_grow * 1.7 - a_k.z * 0.7, 0.0, 1.0); g = 1.0 - pow(1.0 - g, 3.0); vec3 n = normalize(a_p), p = n * (1.001 + a_k.x * pow(a_k.y, 0.75) * u_high * g); gl_Position = u_vp * vec4(p, 1.0); v_k = vec3(a_k.x, a_k.y, a_k.w); v_f = g; }`,
  `in vec3 v_k; in float v_f; out vec4 o; uniform float u_gain; uniform vec3 u_low, u_top; void main() { vec3 c = mix(u_low, u_top, smoothstep(0.05, 0.6, v_k.y)); float b = mix(0.10, 1.0, pow(v_k.x, 1.3)) * v_k.z, a = min(1.0, u_gain) * smoothstep(0.0, 0.15, v_f); o = vec4(c * b * 2.1 * a, a); }`],

  air: [`in vec3 a_p; in vec2 a_k; ${VIEW} uniform float u_up; out float v_t, v_a, v_r; void main() { gl_Position = u_vp * vec4(a_p.x, a_p.z * u_up, -a_p.y, 1.0); v_t = a_k.x; v_a = a_k.y; v_r = length(a_p.xy); }`,
  `in float v_t, v_a, v_r; out vec4 o; uniform float u_now, u_gain, u_lit, u_all; uniform vec3 u_east, u_west; void main() { float age = u_now - v_t; if (age < 0.0) age += 1.0; float a = u_all + u_lit * exp(-age / 0.006); a *= smoothstep(1.0, 0.9, v_r) * u_gain; o = vec4(mix(u_east, u_west, v_a) * a, 0.0); }`],

  show: [`in vec2 a_p; out vec2 v_p; void main() { v_p = a_p; gl_Position = vec4(a_p, 0.0, 1.0); }`,
  `in vec2 v_p; out vec4 o; uniform sampler2D u_light, u_land; uniform vec2 u_px, u_mid; uniform float u_rim, u_edge, u_roll, u_globe, u_shore, u_expose, u_soft; uniform vec3 u_eye, u_sky, u_ground, u_dark, u_sun, u_seaDay, u_seaNight, u_landDay, u_landNight; uniform mat3 u_cam; uniform float u_focal, u_dusk;
    void main() { vec2 f = gl_FragCoord.xy - u_mid; float r = length(f);
      // the horizon behind the instrument
      float h = f.x * sin(u_roll) + f.y * cos(u_roll); vec3 back = mix(u_ground, u_sky, smoothstep(-0.8, 0.8, h));
      vec3 c = u_dark;
      if (u_globe > 0.001) {
        vec3 d = normalize(u_cam * vec3(f / u_focal, -1.0)); float b = dot(u_eye, d), q = b * b - dot(u_eye, u_eye) + 1.0;
        float near = sqrt(max(dot(u_eye, u_eye) - b * b, 0.0));       // how close the ray passes to the middle of the Earth
        float px = length(u_eye) / u_focal, inside = smoothstep(1.0 + px, 1.0 - px, near);
        if (inside > 0.0) { vec3 n = normalize(u_eye + d * (-b - sqrt(max(q, 0.0)))); vec2 uv = vec2(atan(-n.z, n.x) / 6.2831853 + 0.5, 0.5 - asin(clamp(n.y, -1.0, 1.0)) / 3.14159265);
          float land = smoothstep(0.32, 0.68, textureLod(u_land, uv, 0.0).r) * u_shore, day = smoothstep(-0.12, 0.10, dot(n, u_sun)), face = -dot(n, d);
          vec3 g = mix(mix(u_seaNight, u_seaDay, day), mix(u_landNight, u_landDay, day), land); g *= mix(0.55, 1.0, smoothstep(0.0, 0.55, face));
          c = mix(c, g, inside * u_globe); } }
      vec3 L = texture(u_light, gl_FragCoord.xy / u_px).rgb * u_expose;
      // a plain exposure for a few lines, and a slower one for thousands so the busiest skies keep their detail
      float m = max(L.r, max(L.g, L.b)), t = pow(clamp(log(1.0 + m * 9.0) / 6.0, 0.0, 1.0), 1.25);
      vec3 a = 1.0 - exp(-L), b = mix(L / max(m, 1e-4), vec3(1.0), 0.92 * smoothstep(0.36, 0.85, t)) * min(1.0, t * 1.24); c = 1.0 - (1.0 - c) * (1.0 - mix(a, b, u_soft));
      float k0 = smoothstep(u_rim + 0.8, u_rim - 0.8, r); c = mix(u_dark, c, k0);
      float k = smoothstep(u_edge + 0.8, u_edge - 0.8, r); o = vec4(mix(back, c, k), 1.0); }`],
};

function program(gl, [v, f], name) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
    const h = gl.createShader(t); gl.shaderSource(h, HEAD + '\n' + s); gl.compileShader(h);
    if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(h)}`);
    gl.attachShader(p, h);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
  const u = {}, a = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); }
  return { p, u, a };
}

export const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export class Sky {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.canvas = canvas;
    this.deep = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')); gl.getExtension('EXT_float_blend');
    this.prog = {}; for (const k in src) this.prog[k] = program(gl, src[k], k);
    this.days = []; this.fats = {}; this.show = 6;
    this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.full = this.vao('show', new Float32Array([-1, -1, 3, -1, -1, 3]), [['a_p', 2, gl.FLOAT, false, 0]], 8);
    // a plain ball that only writes depth, so the far side of the world stays hidden
    const b = [], ix = [], X = 144, Y = 72;
    for (let y = 0; y <= Y; y++) for (let x = 0; x <= X; x++) b.push(...vec(90 - (y / Y) * 180, (x / X) * 360 - 180).map((q) => q * 0.9995));
    for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) { const i = y * (X + 1) + x; ix.push(i, i + 1, i + X + 1, i + 1, i + X + 2, i + X + 1); }
    this.ball = this.vao('ball', new Float32Array(b), [['a_p', 3, gl.FLOAT, false, 0]], 12, new Uint32Array(ix)); this.ballN = ix.length;
    this.pbuf = gl.createBuffer(); this.planes = new Float32Array(7 * 12000); this.pvao = gl.createVertexArray(); gl.bindVertexArray(this.pvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf); gl.bufferData(gl.ARRAY_BUFFER, this.planes.byteLength, gl.DYNAMIC_DRAW);
    for (const [n, s, o] of [['a_p', 3, 0], ['a_v', 3, 12], ['a_d', 1, 24]]) { const l = this.prog.plane.a[n]; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, 28, o); }
    this.land = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.land); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    gl.bindVertexArray(null);
  }

  vao(prog, data, attrs, stride, index) {
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (const [n, s, t, norm, o] of attrs) { const l = this.prog[prog].a[n]; if (l === undefined) continue; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, t, norm, stride, o); }
    if (index) { const e = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
    gl.bindVertexArray(null); return v;
  }

  resize(w, h) {
    const gl = this.gl; if (this.w === w && this.h === h) return;
    this.w = w; this.h = h; this.canvas.width = w; this.canvas.height = h;
    if (this.fbo) { gl.deleteFramebuffer(this.fbo); gl.deleteTexture(this.tex); gl.deleteRenderbuffer(this.zb); }
    const t = this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, this.deep ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.zb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.zb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.zb);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && this.deep) { this.deep = false; this.w = 0; gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.resize(w, h); return; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  setLand(img) {
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.land); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  addDay(d) {
    const gl = this.gl;
    d.vao = this.vao('track', d.buf, [['a_p', 3, gl.SHORT, true, 0], ['a_t', 1, gl.UNSIGNED_SHORT, true, 6], ['a_h', 2, gl.UNSIGNED_BYTE, true, 8], ['a_d', 1, gl.BYTE, true, 10]], STRIDE, d.index);
    d.n = d.index.length; d.index = null; this.days.push(d);
  }
  setRoutes(r) { const gl = this.gl; this.routes = { vao: this.vao('route', r.pos, [['a_p', 3, gl.SHORT, true, 0], ['a_s', 1, gl.SHORT, true, 6]], 8, r.index), n: r.index.length }; }
  setAir(a) { const gl = this.gl; this.air = a && { ...a, vao: this.vao('air', a.pos, [['a_p', 3, gl.FLOAT, false, 0], ['a_k', 2, gl.FLOAT, false, 12]], 20, a.index), n: a.index.length }; }

  // steps: arrays of [ax, ay, az, bx, by, bz, s0, s1, r, g, b, width]
  setFat(name, steps) {
    const gl = this.gl, f = (this.fats[name] ||= { buf: gl.createBuffer() }), a = this.prog.fat.a; f.n = steps.length / 12;
    if (!f.vao) {
      f.vao = gl.createVertexArray(); gl.bindVertexArray(f.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.enableVertexAttribArray(a.a_q); gl.vertexAttribPointer(a.a_q, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, f.buf);
      for (const [n, s, o] of [['a_a', 3, 0], ['a_b', 3, 12], ['a_s', 2, 24], ['a_c', 4, 32]]) { gl.enableVertexAttribArray(a[n]); gl.vertexAttribPointer(a[n], s, gl.FLOAT, false, 48, o); gl.vertexAttribDivisor(a[n], 1); }
      gl.bindVertexArray(null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, f.buf); gl.bufferData(gl.ARRAY_BUFFER, steps instanceof Float32Array ? steps : new Float32Array(steps), gl.STATIC_DRAW);
  }

  setTowers(g) {
    const gl = this.gl, out = [], RADV = (la, lo) => vec((la / 32767) * 90, (lo / 32767) * 180);
    for (let i = 0; i < g.n; i++) {
      const s = g.share[i] / 255, c = [], rnd = ((i * 73) % 97) / 97; let mx = 0, my = 0, mz = 0;
      for (let k = 0; k < 6; k++) { const v = RADV(g.la[i * 6 + k], g.lo[i * 6 + k]); c.push(v); mx += v[0]; my += v[1]; mz += v[2]; }
      const m = unit([mx, my, mz]), in_ = c.map((v) => unit([m[0] + (v[0] - m[0]) * 0.86, m[1] + (v[1] - m[1]) * 0.86, m[2] + (v[2] - m[2]) * 0.86]));
      const put = (v, h, l) => out.push(v[0], v[1], v[2], h, s, rnd, l);
      for (let k = 0; k < 6; k++) { const a = in_[k], b = in_[(k + 1) % 6]; const l = 0.62 + 0.38 * Math.cos(((k + 0.5) / 6) * 2 * Math.PI); put(a, 0, l); put(b, 0, l); put(b, 1, l); put(a, 0, l); put(b, 1, l); put(a, 1, l); put(m, 1, 1.5); put(a, 1, 1.5); put(b, 1, 1.5); }
    }
    this.towers = { vao: this.vao('tower', new Float32Array(out), [['a_p', 3, gl.FLOAT, false, 0], ['a_k', 4, gl.FLOAT, false, 12]], 28), n: out.length / 7 };
  }

  // Every plane that's up at this moment, between its last point and its next one.
  findPlanes(now, lift) {
    const T0 = now * 65535; let n = 0, up = 0; const out = this.planes, max = out.length / 7;
    for (const d of this.days.slice(0, this.show)) {
      const { T, P, B, D, start, F, t0, t1, at } = d;
      for (let f = 0; f < F; f++) {
        if (t0[f] > T0 || t1[f] < T0) continue;
        up++; if (n >= max) continue;
        // time moves a little between pictures, so the plane is nearly always still on the step it was on
        let a = at[f];
        if (T[a * 6 + 3] > T0 || T[a * 6 + 9] < T0 || a >= start[f + 1] - 1) { a = start[f]; let b = start[f + 1] - 1; while (b - a > 1) { const m = (a + b) >> 1; if (T[m * 6 + 3] <= T0) a = m; else b = m; } at[f] = a; }
        const b = a + 1;
        const ta = T[a * 6 + 3], tb = T[b * 6 + 3], q = tb > ta ? (T0 - ta) / (tb - ta) : 0, i = a * 6, j = b * 6;
        let x = P[i] + (P[j] - P[i]) * q, y = P[i + 1] + (P[j + 1] - P[i + 1]) * q, z = P[i + 2] + (P[j + 2] - P[i + 2]) * q; const L = Math.hypot(x, y, z) || 1, h = (B[a * STRIDE + 8] + (B[b * STRIDE + 8] - B[a * STRIDE + 8]) * q) / 255, k = (1.0025 + h * 0.00244 * lift) / L;
        const o = n * 7, vx = P[j] - P[i], vy = P[j + 1] - P[i + 1], vz = P[j + 2] - P[i + 2], V = Math.hypot(vx, vy, vz) || 1;
        out[o] = x * k; out[o + 1] = y * k; out[o + 2] = z * k; out[o + 3] = vx / V; out[o + 4] = vy / V; out[o + 5] = vz / V; out[o + 6] = D[a * STRIDE + 10] / 127; n++;
      }
    }
    this.up = up; this.np = n; return up;
  }

  use(k, cam) { const gl = this.gl, p = this.prog[k]; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.u_vp, false, cam.vp); if (p.u.u_eye) gl.uniform3fv(p.u.u_eye, cam.eye); return p.u; }

  draw(s, cam, local) {
    const gl = this.gl, { w, h } = this, C = s.col;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, w, h);
    const x0 = Math.max(0, Math.floor(s.mx - s.rim - 2)), y0 = Math.max(0, Math.floor(s.my - s.rim - 2)), x1 = Math.min(w, Math.ceil(s.mx + s.rim + 2)), y1 = Math.min(h, Math.ceil(s.my + s.rim + 2));
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
    let u;
    if (s.globe > 0.02) {
      gl.colorMask(false, false, false, false); u = this.use('ball', cam); gl.bindVertexArray(this.ball); gl.drawElements(gl.TRIANGLES, this.ballN, gl.UNSIGNED_INT, 0); gl.colorMask(true, true, true, true);
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (s.globe > 0.02) {
      if (s.gps > 0.01 && this.towers) { u = this.use('tower', cam); gl.uniform1f(u.u_grow, s.gps); gl.uniform1f(u.u_high, s.high); gl.uniform1f(u.u_gain, s.globe); gl.uniform3fv(u.u_low, C.low); gl.uniform3fv(u.u_top, C.top); gl.bindVertexArray(this.towers.vao); gl.drawArrays(gl.TRIANGLES, 0, this.towers.n); }
      gl.depthMask(false);
      const spread = s.gain * s.globe / Math.max(0.05, this.share());
      if (s.routes > 0.01 && this.routes) { u = this.use('route', cam); gl.uniform1f(u.u_grow, s.routes * 1.08); gl.uniform1f(u.u_gain, s.gain * 0.5 * Math.min(1, s.routes * 3) * s.globe); gl.uniform3fv(u.u_c, C.route); gl.bindVertexArray(this.routes.vao); gl.drawElements(gl.LINE_STRIP, this.routes.n, gl.UNSIGNED_INT, 0); }
      if (s.lit + s.keep + s.all > 0.0005) {
        u = this.use('track', cam); gl.uniform1f(u.u_lift, s.lift); gl.uniform1f(u.u_now, s.now); gl.uniform1f(u.u_trail, s.trail); gl.uniform1f(u.u_lit, s.lit); gl.uniform1f(u.u_keep, s.keep); gl.uniform1f(u.u_all, s.all); gl.uniform1f(u.u_way, s.way); gl.uniform1f(u.u_quiet, s.quiet); gl.uniform1f(u.u_gain, spread);
        gl.uniform3fv(u.u_plain, C.plain); gl.uniform3fv(u.u_east, C.east); gl.uniform3fv(u.u_west, C.west);
        for (const d of this.days.slice(0, this.show)) { gl.bindVertexArray(d.vao); gl.drawElements(gl.LINE_STRIP, d.n, gl.UNSIGNED_INT, 0); }
      }
      if (s.dots > 0.01 && this.np) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.planes, 0, this.np * 7);
        u = this.use('plane', cam); gl.uniform1f(u.u_size, s.dot); gl.uniform2f(u.u_px, w / 2, h / 2); gl.uniform1f(u.u_way, s.way); gl.uniform1f(u.u_bright, s.dots * s.globe); gl.uniform3fv(u.u_east, C.east); gl.uniform3fv(u.u_west, C.west);
        gl.bindVertexArray(this.pvao); gl.drawArrays(gl.POINTS, 0, this.np);
      }
      for (const f of s.fat) this.drawFat(f, cam, s);
    }
    gl.depthMask(false);
    if (s.close > 0.01 && this.air) {
      gl.disable(gl.DEPTH_TEST); u = this.use('air', local); gl.uniform1f(u.u_up, s.up); gl.uniform1f(u.u_now, s.airNow); gl.uniform1f(u.u_gain, s.close * s.airGain * Math.sqrt(1000 / Math.max(300, this.air.F))); gl.uniform1f(u.u_lit, s.airLit); gl.uniform1f(u.u_all, 0.16); gl.uniform3fv(u.u_east, C.east); gl.uniform3fv(u.u_west, C.west);
      gl.bindVertexArray(this.air.vao); gl.drawElements(gl.LINE_STRIP, this.air.n, gl.UNSIGNED_INT, 0);
      if (this.fats.runway) this.drawFat({ name: 'runway', wide: 0.9 * s.dpr, gain: 1.4 * s.close, mode: 0, flat: 1 }, local, s);
      gl.enable(gl.DEPTH_TEST);
    }
    // develop
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.viewport(0, 0, w, h);
    const p = this.prog.show; gl.useProgram(p.p); u = p.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(u.u_light, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.land); gl.uniform1i(u.u_land, 1); gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(u.u_px, w, h); gl.uniform2f(u.u_mid, s.mx, s.my); gl.uniform1f(u.u_rim, s.rim); gl.uniform1f(u.u_edge, s.edge); gl.uniform1f(u.u_roll, s.roll); gl.uniform1f(u.u_globe, s.globe); gl.uniform1f(u.u_shore, s.shore); gl.uniform1f(u.u_expose, s.expose); gl.uniform1f(u.u_soft, s.dense);
    gl.uniform3fv(u.u_eye, cam.eye); gl.uniformMatrix3fv(u.u_cam, false, cam.basis); gl.uniform1f(u.u_focal, cam.focal); gl.uniform3fv(u.u_sky, C.sky); gl.uniform3fv(u.u_ground, C.ground); gl.uniform3fv(u.u_dark, C.dark); gl.uniform3fv(u.u_sun, s.sun);
    gl.uniform3fv(u.u_seaDay, C.seaDay); gl.uniform3fv(u.u_seaNight, C.seaNight); gl.uniform3fv(u.u_landDay, C.landDay); gl.uniform3fv(u.u_landNight, C.landNight);
    gl.bindVertexArray(this.full); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
  }

  drawFat(f, cam, s) {
    const gl = this.gl, m = this.fats[f.name]; if (!m || !m.n || f.gain < 0.01) return;
    const u = this.use('fat', cam); gl.uniform2f(u.u_px, this.w / 2, this.h / 2); gl.uniform1f(u.u_wide, f.wide); gl.uniform1f(u.u_mode, f.mode || 0); gl.uniform1f(u.u_run, f.run || 0); gl.uniform1f(u.u_gain, f.gain); gl.uniform1f(u.u_flat, f.flat || 0);
    gl.bindVertexArray(m.vao); if (!f.add) gl.blendEquation(gl.MAX);   // so the joints between steps don't show up as beads
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.n); gl.blendEquation(gl.FUNC_ADD);
  }

  share() { return Math.min(this.show, this.days.length) / 6; }
}

// A camera that looks at a spot on (or inside) the Earth. sink 0 aims at the middle of the Earth, 1 at the surface.
export function camera(c) {
  const n = vec(c.lat, c.lon), pole = Math.abs(n[1]) > 0.9999 ? [1, 0, 0] : [0, 1, 0], e = unit(cross(pole, n));
  return orbit(n, e, cross(n, e), c);
}
// The same thing over a flat patch: x is east, y is up, z is south.
export const patch = (c) => orbit([0, 1, 0], [1, 0, 0], [0, 0, -1], { ...c, sink: 0 });
function orbit(n, e, no, { far, sink, tip, turn, focal, mx, my, w, h }) {
  const ct = Math.cos(turn), st = Math.sin(turn), up0 = [0, 1, 2].map((i) => no[i] * ct + e[i] * st), right = [0, 1, 2].map((i) => e[i] * ct - no[i] * st);
  const cp = Math.cos(tip), sp = Math.sin(tip), at = n.map((x) => x * sink);
  const back = [0, 1, 2].map((i) => n[i] * cp - up0[i] * sp), up = [0, 1, 2].map((i) => up0[i] * cp + n[i] * sp), eye = [0, 1, 2].map((i) => at[i] + back[i] * far);
  return lens(eye, right, up, back, focal, mx, my, w, h, Math.max(0.02, far - 1.6), far + 2.6);
}
export function lens(eye, right, up, back, focal, mx, my, w, h, near, away) {
  const V = new Float32Array([right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, eye), -dot(up, eye), -dot(back, eye), 1]);
  const P = new Float32Array([(2 * focal) / w, 0, 0, 0, 0, (2 * focal) / h, 0, 0, 1 - (2 * mx) / w, 1 - (2 * my) / h, -(away + near) / (away - near), -1, 0, 0, (-2 * away * near) / (away - near), 0]);
  return { eye: new Float32Array(eye), vp: mul(P, V), basis: new Float32Array([...right, ...up, ...back]), focal, mx, my, w, h };
}
export function project(cam, p) {
  const m = cam.vp, x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], q = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return [((x / q) * 0.5 + 0.5) * cam.w, ((y / q) * 0.5 + 0.5) * cam.h, q];
}
export function ray(cam, px, py) {
  const b = cam.basis, a = (px - cam.mx) / cam.focal, c = (py - cam.my) / cam.focal, d = unit([0, 1, 2].map((i) => b[i] * a + b[3 + i] * c - b[6 + i])), e = cam.eye, k = dot(e, d), q = k * k - dot(e, e) + 1;
  if (q < 0) return null; const t = -k - Math.sqrt(q); return [0, 1, 2].map((i) => e[i] + d[i] * t);
}
