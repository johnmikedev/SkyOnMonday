// Reads the packed files in Data/. Each one is a line of base64 holding deflated columns, low bytes first, then high bytes.

export async function load(name, onBytes) {
  const r = await fetch(`Data/${name}.json`);
  if (!r.ok) throw new Error(`${name} did not load (${r.status})`);
  let text = '';
  if (r.body && onBytes) {
    const rd = r.body.getReader(), dec = new TextDecoder();
    for (;;) { const { done, value } = await rd.read(); if (done) break; text += dec.decode(value, { stream: true }); onBytes(value.length); }
  } else text = await r.text();
  const raw = atob(text.slice(1, text.lastIndexOf('"'))), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

export const loadJson = async (name) => { const r = await fetch(`Data/${name}.json`); if (!r.ok) throw new Error(`${name} did not load (${r.status})`); return r.json(); };

export class Reader {
  constructor(u8) { this.u = u8; this.v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.o = 0; }
  u32() { const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  bytes(n) { const x = this.u.subarray(this.o, this.o + n); this.o += n; return x; }
  u16(n) { const lo = this.bytes(n), hi = this.bytes(n), x = new Uint16Array(n); for (let i = 0; i < n; i++) x[i] = lo[i] | (hi[i] << 8); return x; }
  bits(n) { const b = this.bytes((n + 7) >> 3), x = new Uint8Array(n); for (let i = 0; i < n; i++) x[i] = (b[i >> 3] >> (7 - (i & 7))) & 1; return x; }
}

const RAD = Math.PI / 180;
export function vec(lat, lon) {
  const a = lat * RAD, o = lon * RAD, c = Math.cos(a);
  return [c * Math.cos(o), Math.sin(a), -c * Math.sin(o)];
}
export function latlon(v) {
  const q = Math.hypot(v[0], v[1], v[2]);
  return [Math.asin(v[1] / q) / RAD, Math.atan2(-v[2], v[0]) / RAD];
}

// One slice of the day: about 16,000 flights picked at random, so any slice looks like the whole.
// Long hops arrive as two points and get their great circle filled in here.
export const STRIDE = 12;
export function unpackDay(u8) {
  const r = new Reader(u8), F = r.u32(), V = r.u32();
  const N = r.u16(F), dla = r.u16(V), dlo = r.u16(V), dt = r.u16(V), dh = r.bytes(V), seen = r.bits(V);
  const from = r.u16(F), to = r.u16(F), airline = r.u16(F);
  const s16 = (x) => (x << 16) >> 16, STEP = 330 / 6371;
  let cap = Math.ceil(V * 1.7), out = 0;
  let buf = new ArrayBuffer(cap * STRIDE), P = new Int16Array(buf), T = new Uint16Array(buf), B = new Uint8Array(buf), D = new Int8Array(buf);
  const grow = () => {
    cap = Math.ceil(cap * 1.4); const nb = new ArrayBuffer(cap * STRIDE); new Uint8Array(nb).set(new Uint8Array(buf)); buf = nb;
    P = new Int16Array(buf); T = new Uint16Array(buf); B = new Uint8Array(buf); D = new Int8Array(buf);
  };
  const start = new Uint32Array(F + 1);
  let k = 0;
  const put = (x, y, z, t, h, s, dir, rnd) => {
    if (out >= cap) grow();
    const a = out * 6, b = out * STRIDE;
    P[a] = x * 32767; P[a + 1] = y * 32767; P[a + 2] = z * 32767; T[a + 3] = t;
    B[b + 8] = h; B[b + 9] = s ? 255 : 0; D[b + 10] = dir * 127; B[b + 11] = rnd; out++;
  };
  for (let f = 0; f < F; f++) {
    start[f] = out;
    const n = N[f], rnd = (f * 97) & 255;
    let la = 0, lo = 0, t = 0, h = 0, px, py, pz, pt, ph, ps, plo, pdir = 0;
    for (let i = 0; i < n; i++, k++) {
      la = s16(la + s16(dla[k])); lo = s16(lo + s16(dlo[k])); t = (t + dt[k]) & 65535; h = (h + dh[k]) & 255;
      const A = (la / 32767) * 90 * RAD, O = (lo / 32767) * 180 * RAD, c = Math.cos(A);
      const x = c * Math.cos(O), y = Math.sin(A), z = -c * Math.sin(O);
      if (i > 0) {
        const dot = Math.min(1, x * px + y * py + z * pz), w = Math.acos(dot), m = Math.max(1, Math.ceil(w / STEP));
        let dl = O - plo; if (dl > Math.PI) dl -= 2 * Math.PI; if (dl < -Math.PI) dl += 2 * Math.PI;
        const dir = w > 1e-6 ? Math.max(-1, Math.min(1, (dl * c) / w)) : pdir;
        // the point before learns which way it was heading
        D[(out - 1) * STRIDE + 10] = dir * 127;
        if (m > 1) {
          const sw = Math.sin(w);
          for (let j = 1; j < m; j++) {
            const q = j / m, a = Math.sin((1 - q) * w) / sw, b = Math.sin(q * w) / sw;
            put(px * a + x * b, py * a + y * b, pz * a + z * b, pt + (t - pt) * q, ph + (h - ph) * q, ps, dir, rnd);
          }
        }
        pdir = dir;
      }
      put(x, y, z, t, h, seen[k], pdir, rnd);
      px = x; py = y; pz = z; pt = t; ph = h; ps = seen[k]; plo = O;
    }
  }
  start[F] = out;
  const index = new Uint32Array(out + F);
  let q = 0;
  for (let f = 0; f < F; f++) { for (let i = start[f]; i < start[f + 1]; i++) index[q++] = i; index[q++] = 0xffffffff; }
  // a ball round every flight, to skip most of them quickly when someone taps the map
  const ball = new Float32Array(F * 4);
  for (let f = 0; f < F; f++) {
    let x = 0, y = 0, z = 0;
    for (let i = start[f]; i < start[f + 1]; i++) { x += P[i * 6]; y += P[i * 6 + 1]; z += P[i * 6 + 2]; }
    const L = Math.hypot(x, y, z) || 1; x /= L; y /= L; z /= L;
    let lo = 1;
    for (let i = start[f]; i < start[f + 1]; i++) { const d = (P[i * 6] * x + P[i * 6 + 1] * y + P[i * 6 + 2] * z) / 32767; if (d < lo) lo = d; }
    ball.set([x, y, z, Math.acos(Math.max(-1, Math.min(1, lo)))], f * 4);
  }
  const t0 = new Uint16Array(F), t1 = new Uint16Array(F);
  for (let f = 0; f < F; f++) { t0[f] = T[start[f] * 6 + 3]; t1[f] = T[(start[f + 1] - 1) * 6 + 3]; }
  return { F, buf: new Uint8Array(buf.slice(0, out * STRIDE)), start, index, from, to, airline, ball, t0, t1 };
}

// The same bytes seen as numbers of different sizes.
export function views(d) {
  const b = d.buf.buffer;
  return Object.assign(d, { P: new Int16Array(b), T: new Uint16Array(b), B: new Uint8Array(b), D: new Int8Array(b), at: Uint32Array.from(d.start.subarray(0, d.F)) });
}

export function unpackRoutes(u8, places) {
  const r = new Reader(u8), n = r.u32(), a = r.u16(n), b = r.u16(n), heard = r.bits(n);
  const pos = [], idx = [];
  let c = 0;
  for (let i = 0; i < n; i++) {
    const A = places[a[i]], B = places[b[i]], p = vec(A[3], A[4]), q = vec(B[3], B[4]);
    const w = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))), m = Math.max(2, Math.ceil(w / 0.075)), sw = Math.sin(w) || 1;
    for (let j = 0; j <= m; j++) {
      const f = j / m, u = w < 1e-5 ? 1 - f : Math.sin((1 - f) * w) / sw, v = w < 1e-5 ? f : Math.sin(f * w) / sw;
      pos.push((p[0] * u + q[0] * v) * 32767, (p[1] * u + q[1] * v) * 32767, (p[2] * u + q[2] * v) * 32767, f * 32767 * (heard[i] ? 1 : -1) || (heard[i] ? 1 : -1));
      idx.push(c++);
    }
    idx.push(0xffffffff);
  }
  return { n, pos: new Int16Array(pos), index: new Uint32Array(idx) };
}

export function unpackWind(u8) {
  const n = 90 * 180;
  return { w: u8.subarray(0, n), u: new Int8Array(u8.buffer, u8.byteOffset + n, n), v: new Int8Array(u8.buffer, u8.byteOffset + 2 * n, n) };
}

export function unpackGps(u8) {
  const r = new Reader(u8), n = r.u32(), rd = (k) => { const x = new Int16Array(k); for (let i = 0; i < k; i++) x[i] = r.v.getInt16(r.o + i * 2, true); r.o += k * 2; return x; };
  const la = rd(n * 6), lo = rd(n * 6), share = r.bytes(n), planes = rd(n), lost = rd(n);
  return { n, la, lo, share, planes, lost };
}

export function unpackAir(u8) {
  const r = new Reader(u8), F = r.u32(), V = r.u32(), N = r.u16(F), arr = r.bits(F), c = [r.u16(V), r.u16(V), r.u16(V), r.u16(V)];
  const out = new Float32Array(V * 5), index = new Uint32Array(V + F), s16 = (x) => (x << 16) >> 16;
  let k = 0, q = 0;
  for (let f = 0; f < F; f++) {
    let x = 0, y = 0, z = 0, t = 0;
    for (let i = 0; i < N[f]; i++, k++) {
      x = s16(x + s16(c[0][k])); y = s16(y + s16(c[1][k])); z = s16(z + s16(c[2][k])); t = (t + c[3][k]) & 65535;
      out.set([x / 3750, y / 3750, z / 3750, t / 65535, arr[f] ? 1 : 0], k * 5); index[q++] = k;   // 1 unit is 75 km
    }
    index[q++] = 0xffffffff;
  }
  return { F, V, pos: out, index };
}
