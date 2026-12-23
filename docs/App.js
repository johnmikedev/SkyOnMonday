import { load, loadJson, unpackDay, views, unpackRoutes, unpackWind, unpackGps, unpackAir, vec, latlon, STRIDE } from './Data.js';
import { Sky, camera, patch, project, ray, dot, unit, cross } from './Sky.js';

const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), css = (c, a = 1) => `rgba(${c.map((x) => Math.round(x * 255)).join(',')},${a})`;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const num = (n) => Math.round(n).toLocaleString('en-US'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, touch = matchMedia('(pointer: coarse)').matches;
// Moments are kept as a share of the day from midnight in London (UTC) on 21 December 2026, and shown in whatever time zone makes sense.
const MIDNIGHT = Date.UTC(2026, 11, 21), faces = {}, HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
function local(d, zone) {
  const f = (faces[zone] ||= new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', weekday: 'long', hourCycle: 'h23' })), p = Object.fromEntries(f.formatToParts(MIDNIGHT + d * 864e5).map((x) => [x.type, x.value]));
  return { time: `${p.hour}:${p.minute}`, day: p.weekday };
}

/* ---------- what every scene looks like ---------- */
const INK = { dark: '#070910', plain: '#ffe3a1', east: '#ffd429', west: '#6cc4ff', low: '#ffd429', top: '#ff2f58', route: '#5fd6c4', seaDay: '#122a45', seaNight: '#080b16', landDay: '#28486a', landNight: '#1a2338' };
const BASE = { lat: 25, lon: 0, far: 3.2, sink: 0, tip: 0, turn: 0, zoom: 1, disc: 1, roll: 0, globe: 1, shore: 0, lit: 0, keep: 0, all: 0, trail: 0.03, way: 0, quiet: 0.3, dots: 0, lift: 9, gain: 1, routes: 0, gps: 0, high: 0.32, wind: 0, long: 0, close: 0, up: 1, ring: 1, bars: 0, tide: 0, rose: 0, pin: 0, dense: 0, swing: 0 };
const scenes = {
  open:    { sky: '#1280d8', ground: '#0e3a2c', lat: 24, sunny: -58, lit: 1.3, keep: 0.14, dots: 7, trail: 0.02, bars: 1, run: 1 / 46, shore: 0.25, dense: 1 },
  sun:     { sky: '#ffdc4e', ground: '#0e3a2c', lat: 30, lon: 10, spin: -4, all: 0.2, disc: 1.22, zoom: 1.02, ring: 0, now: 0.5, quiet: 0.3, dense: 1 },
  tide:    { sky: '#f6b3c0', ground: '#0c3547', lat: 48, lon: -37, zoom: 1.45, way: 1, lit: 1.7, keep: 0, trail: 0.03, dots: 1, run: 1 / 22, tide: 1, shore: 0.8, quiet: 0.75 },
  wind:    { sky: '#9fd2ee', ground: '#123c5a', lat: 31, lon: 124, zoom: 1.75, all: 0.012, wind: 1, shore: 1, rose: 1, now: 0.18, roll: -5 },
  long:    { sky: '#dfeaec', ground: '#2c5a70', lat: 68, lon: 92, zoom: 1.12, all: 0.012, long: 1, shore: 1, now: 0.15, roll: 4, ring: 0 },
  gps:     { sky: '#ffcd00', ground: '#15150f', lat: 45, lon: 36, zoom: 2.5, sink: 1, tip: 1.06, far: 1.35, all: 0.016, gps: 1, shore: 1, now: 0.4, ring: 0, swing: 0.5 },
  close:   { sky: '#27336b', ground: '#0c0f22', lat: 51.47, lon: -0.46, zoom: 9, all: 0.3, globe: 0, close: 1, ring: 1, rose: 1, now: 0.5 },
  missing: { sky: '#b4b9b8', ground: '#34383b', lat: 4, lon: 19, zoom: 1.05, all: 0.1, routes: 1, dense: 1, shore: 0.6, now: 0.5, ring: 0 },
  yours:   { sky: '#1280d8', ground: '#0e3a2c', lat: 1.3, lon: 36.8, zoom: 1.7, all: 0.05, keep: 0, lit: 0.6, trail: 0.03, dots: 1, shore: 1, run: 1 / 60, bars: 1, pin: 1 },
};
if (calm) { Object.assign(scenes.open, { run: 0, now: 0.608 }); Object.assign(scenes.tide, { run: 0, now: 0.2 }); scenes.yours.run = 0; }   // nothing moves by itself for people who asked for that
const COLS = ['sky', 'ground'], names = Object.keys(scenes);
for (const k of names) { scenes[k] = { ...BASE, ...scenes[k] }; for (const c of COLS) scenes[k][c] = hex(scenes[k][c]); }
const col = Object.fromEntries(Object.entries(INK).map(([k, v]) => [k, new Float32Array(hex(v))]));

/* ---------- state ---------- */
let sky; try { sky = new Sky($('#sky')); } catch (e) { document.body.classList.add('plain'); $('#wait').textContent = "This browser can't draw the globe, but you can still read what I found."; throw e; }
const dial = $('#dial'), pen = dial.getContext('2d');
let story, places = [], airlines = [], zones = [], live = { ...scenes.open }, from = null, to = scenes.open, toName = 'open', tween = 1, now = 0.02, clock = 0, rolling = 0, lay, airNow = 0, windRun = 0, fast = 1;
const you = { lat: 0, lon: 0, zoom: 1, turn: 0, tip: 0, vx: 0, vy: 0 };
let air = null, airKey = 'LHR', airPose = { turn: 0.3, tip: 0 }, pin = null, overGain = 1, labels = [];

function layout() {
  const W = innerWidth, H = $('#rule').offsetHeight || innerHeight, full = $('#sky').clientHeight || innerHeight, wide = (W >= 900 && W > H * 1.05) || (W >= 640 && W > H * 1.4);
  const dpr = Math.min(devicePixelRatio || 1, 2) * (devicePixelRatio < 1.5 && !touch ? 1.4 : 1), R = wide ? Math.min(H * 0.445, W * 0.3) : Math.min(W * 0.468, H * (H < 700 ? 0.235 : 0.268)), ring = wide ? 30 : 20;
  lay = { W, H, full, wide, dpr: dpr * fast, R, ring, cx: wide ? W * 0.68 : W / 2, cy: wide ? H * 0.5 : Math.max(R + (H < 700 ? 44 : 58), H * (H < 700 ? 0.3 : 0.335)) };
  sky.resize(Math.round(W * lay.dpr), Math.round(full * lay.dpr)); const q = Math.min(devicePixelRatio || 1, 2.5); dial.width = Math.round(W * q); dial.height = Math.round(full * q); lay.q = q;
  const st = document.documentElement.style; st.setProperty('--cx', lay.cx + 'px'); st.setProperty('--cy', lay.cy + 'px'); st.setProperty('--r', R + 'px'); document.body.classList.toggle('wide', wide);
}

const sunLon = (d) => -15 * (d * 24 + 0.03 - 12);
function go(name) {
  if (name === toName) return; from = { ...live }; to = scenes[name]; toName = name; tween = calm ? 1 : 0; rolling = (names.indexOf(name) % 2 ? 1 : -1) * 0.16;
  if (to.now !== undefined && !to.run) { from.nowAt = now; }
  Object.assign(you, { lat: 0, lon: 0, zoom: 1, turn: 0, tip: 0, vx: 0, vy: 0 }); document.body.dataset.scene = name; $('meta[name=theme-color]').content = '#' + to.sky.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  for (const s of $$('main section')) s.classList.toggle('on', s.dataset.scene === name);
}
const near = (a, b) => a + ((((b - a) % 360) + 540) % 360) - 180;

function step(dt) {
  clock += dt;
  if (to.run) now = (now + dt * to.run) % 1; else if (to.now !== undefined) now = tween < 1 && from ? mix(from.nowAt ?? now, to.now, ease(tween)) : to.now;
  if (tween < 1) tween = Math.min(1, tween + dt / 1.7);
  const t = ease(tween), goal = { ...to };
  goal.lon = to.sunny !== undefined ? sunLon(now) + to.sunny : to.lon + (to.spin || 0) * clock;
  if (from && tween < 1) { goal.lon = near(from.lon, goal.lon); for (const k in BASE) live[k] = mix(from[k], goal[k], k === 'gps' || k === 'routes' ? 0 : t); for (const c of COLS) live[c] = from[c].map((x, i) => mix(x, goal[c][i], t)); }
  else for (const k in goal) if (k !== 'gps' && k !== 'routes') live[k] = goal[k];
  // columns and routes grow on their own clock, after the camera has arrived
  for (const [k, r] of [['gps', 0.7], ['routes', 0.45]]) live[k] = clamp((live[k] || 0) + (to[k] ? (tween > 0.55 ? r : 0) : -2.5) * dt);
  you.lon += you.vx * dt; you.lat += you.vy * dt; const f = Math.exp(-dt * 3.2); you.vx *= f; you.vy *= f; if (Math.hypot(you.vx, you.vy) < 0.05) you.vx = you.vy = 0; windRun += dt * 0.16; airNow = (airNow + dt / 34) % 1;
  if (toName === 'close') { airPose.turn += dt * (calm ? 0 : 0.11); airPose.tip = mix(airPose.tip, 1.02 + you.tip, 1 - Math.exp(-dt * (tween < 1 ? 0.2 : 1.1))); } else airPose.tip *= Math.exp(-dt * 2);
}

function frame() {
  const L = lay, d = L.dpr, g = live, phone = !L.wide, rad = L.R * g.disc, mid = phone ? L.cy - (g.disc - 1) * L.R : L.cy;
  const mx = (L.cx + (phone ? 0 : (g.disc - 1) * L.R)) * d, my = (L.full - mid) * d, rim = (rad - L.ring * g.ring) * d, zoom = g.zoom * you.zoom, R = rim * 0.965 * zoom;
  const lat = clamp(g.lat + you.lat, -88, 89.5), lon = g.lon + you.lon, tip = clamp(g.tip + you.tip * (toName === 'close' ? 0 : 1), 0, 1.35);
  const cam = camera({ lat, lon, far: g.far, sink: g.sink, tip, turn: g.turn + you.turn + (calm ? 0 : g.swing * Math.sin(clock * 0.16)), focal: R * Math.sqrt(g.far * g.far - 1 + g.sink * g.sink), mx, my, w: sky.w, h: sky.h });
  const local = patch({ far: 3.4, tip: airPose.tip, turn: airPose.turn + you.turn, focal: rim * (0.98 + 0.22 * clamp(airPose.tip)) * 3.4, mx, my: my - rim * 0.10 * airPose.tip, w: sky.w, h: sky.h });
  const sl = sunLon(now), dec = -23.44, bank = calm ? 0 : Math.sin(Math.PI * clamp(tween)) * rolling;
  if (g.dots > 0.01) sky.findPlanes(now, g.lift);
  const fat = [];
  if (g.wind > 0.01) fat.push({ name: 'wind', wide: 0.8 * d, gain: 1.5 * g.wind, mode: 1, run: windRun });
  if (g.long > 0.01) { fat.push({ name: 'straight', wide: 1.0 * d, gain: 0.7 * g.long, mode: 2, run: 26 }, { name: 'long', wide: 1.5 * d, gain: 1.5 * g.long }); }
  if (pin && g.pin > 0.01) fat.push({ name: 'over', wide: 0.5 * d, gain: 0.5 * overGain * g.pin, add: 1 }, { name: 'pin', wide: 1.2 * d, gain: 2 * g.pin });
  sky.draw({ ...g, col: { ...col, sky: g.sky, ground: g.ground }, now, mx, my, rim, edge: rad * d, roll: (phone ? (g.roll * Math.PI) / 180 : 0) + bank * (phone ? 1 : 0.45), gain: g.gain * Math.pow(zoom, 0.75), dot: (zoom > 3 ? 9 : zoom > 1.6 ? 5.5 : 3.6) * d, sun: vec(dec, sl), fat, expose: 1.35, dpr: d, airNow, airGain: 1.05, airLit: 2.2 }, cam, local);
  drawDial(cam, mid, rad, g, mx, my, rim); L.cam = cam; L.rim = rim; L.mid = mid;
}

/* ---------- the instrument's rim, and place names ---------- */
function drawDial(cam, mid, rad, g, mx, my, rim) {
  const { q, W, full, ring } = lay, cx = mx / lay.dpr, c = pen; if (!story) return;
  const hand = $('#hand').style, showHand = g.ring * Math.max(g.bars, g.tide); hand.opacity = showHand; if (showHand > 0.02) hand.transform = `translate(${cx}px, ${mid}px) rotate(${now * 360}deg) translateY(${-(rad - ring - 1)}px)`;
  const still = tween >= 1 && !g.swing && !(toName === 'close') && !you.vx && !you.vy, key = still ? [toName, Math.floor(now * 144), mid, rad, q, W, you.lat, you.lon, you.zoom].join() : ''; if (key && key === lay.key) return; lay.key = key;
  c.setTransform(q, 0, 0, q, 0, 0); c.clearRect(0, 0, W, full);
  const r1 = rad - 2, r0 = rad - ring + 1;
  if (r0 < 2) return;                     // no room for the clock yet, which happens while another page is still sizing its frame
  c.lineCap = 'butt';
  const hours = Math.max(g.bars, g.tide);
  if (g.ring > 0.02 && hours > 0.02) {
    const A = g.ring * hours, N = g.tide > g.bars ? story.east.length : story.up.length;
    for (let i = 0; i < N; i++) {
      const h = (i / N) * 24, past = h <= now * 24, a0 = ((i + 0.12) / N) * 2 * Math.PI - Math.PI / 2, a1 = ((i + 0.88) / N) * 2 * Math.PI - Math.PI / 2, bar = (lo, hi, colr, al) => { c.fillStyle = css(colr, al * A); c.beginPath(); c.arc(cx, mid, lo, a0, a1); c.arc(cx, mid, hi, a1, a0, true); c.fill(); }, span = r1 - r0 - 3;
      if (g.tide > g.bars) { const e = story.east[i] / story.tideTop, w = story.west[i] / story.tideTop; bar(r0, r0 + span * e, hex(INK.east), past ? 1 : 0.45); bar(r0 + span * e, r0 + span * (e + w), hex(INK.west), past ? 1 : 0.45); }
      else bar(r0, r0 + span * (story.up[i] / story.upTop), [1, 1, 1], past ? 0.95 : 0.28);
    }
  }
  if (g.ring > 0.02 && g.rose > 0.02) {
    c.font = `700 ${lay.wide ? 15 : 12}px B612`; c.textAlign = 'center'; c.textBaseline = 'middle'; const turn = g.close > 0.5 ? airPose.turn + you.turn : 0;
    for (let i = 0; i < 36; i++) { const a = (i / 36) * 2 * Math.PI + turn - Math.PI / 2, big = i % 9 === 0, x = Math.cos(a), y = Math.sin(a), m = (r0 + r1) / 2; if (big) { c.fillStyle = css([1, 1, 1], g.ring * g.rose); c.fillText('NESW'[i / 9], cx + x * m, mid + y * m); } else { c.strokeStyle = css([1, 1, 1], 0.5 * g.ring * g.rose); c.lineWidth = 1.2; const s = i % 3 === 0 ? 5 : 2.5; c.beginPath(); c.moveTo(cx + x * (m - s), mid + y * (m - s)); c.lineTo(cx + x * (m + s), mid + y * (m + s)); c.stroke(); } }
  }
  c.font = `400 ${lay.wide ? 14 : 12}px B612`; c.textBaseline = 'middle';
  for (const l of labels) {
    if (l.scene !== toName || tween < 0.6) continue; const al = clamp((tween - 0.6) / 0.4); let x, y;
    const p = vec(l.lat, l.lon).map((v) => v * (l.high || 1.004)), e = cam.eye, k = dot(unit(p), unit([e[0] - p[0], e[1] - p[1], e[2] - p[2]])); if (k < 0.12 && !l.high) continue;
    [x, y] = project(cam, p); x /= lay.dpr; y = full - y / lay.dpr; if (Math.hypot(x - cx, y - mid) > r0 - 8) continue;
    const side = l.side || 1, dx = side * 9, w = c.measureText(l.text).width; c.fillStyle = css([1, 1, 1], al); c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fill();
    c.textAlign = side > 0 ? 'left' : 'right'; c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = css(hex(INK.dark), 0.75 * al); c.strokeText(l.text, x + dx, y + (l.dy || 0)); c.fillText(l.text, x + dx, y + (l.dy || 0));
  }
}

/* ---------- lines worked out in the browser ---------- */
function windLines(g) {
  const at = (la, lo) => { // smooth between the 2 degree squares
    const y = (la + 90) / 2 - 0.5, x = (((lo + 180) / 2 - 0.5) + 180) % 180, y0 = Math.floor(y), x0 = Math.floor(x), fy = y - y0, fx = x - x0; let W = 0, U = 0, V = 0;
    for (const [dy, dx, k] of [[0, 0, (1 - fy) * (1 - fx)], [0, 1, (1 - fy) * fx], [1, 0, fy * (1 - fx)], [1, 1, fy * fx]]) { const yy = y0 + dy; if (yy < 0 || yy > 89) continue; const i = yy * 180 + ((x0 + dx) % 180), w = (g.w[i] / 255) * k; W += w; U += g.u[i] * 2 * w; V += g.v[i] * 2 * w; }
    return W > 0.02 ? [U / W, V / W, W] : null;
  };
  const N = touch ? 2400 : 4200, out = []; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), slow = [0.16, 0.45, 0.62], quick = [1, 0.36, 0.5], hot = [1, 0.95, 0.72];
  for (let n = 0, tries = 0; n < N && tries < N * 30; tries++) {
    let la = (Math.asin(rnd() * 2 - 1) * 180) / Math.PI, lo = rnd() * 360 - 180, w = at(la, lo); if (!w || w[2] < 0.05) continue;
    n++; let p = vec(la, lo); const s0 = rnd();
    for (let k = 0; k < 24; k++) {
      const w1 = at(la, lo); if (!w1) break; const h = 0.42 * 1.852; // hours, and knots to km/h
      const go2 = (u, v) => [la + (v * h) / 111.2, lo + (u * h) / (111.2 * Math.max(0.15, Math.cos((la * Math.PI) / 180)))], [a1, o1] = go2(w1[0] / 2, w1[1] / 2), w2 = at(a1, o1) || w1; [la, lo] = go2(w2[0], w2[1]); if (Math.abs(la) > 86) break; lo = ((lo + 540) % 360) - 180;
      const q = vec(la, lo), sp = Math.hypot(w2[0], w2[1]), t = clamp((sp - 25) / 75), t2 = clamp((sp - 100) / 65), c = slow.map((v, i) => mix(mix(v, quick[i], t), hot[i], t2) * (0.35 + 0.65 * t + 0.6 * t2));
      out.push(p[0] * 1.006, p[1] * 1.006, p[2] * 1.006, q[0] * 1.006, q[1] * 1.006, q[2] * 1.006, s0 + k / 24, s0 + (k + 1) / 24, ...c, 0.45 + 0.8 * t + 0.6 * t2); p = q;
    }
  }
  return new Float32Array(out);
}
function onArc(p, q, f) { const w = Math.acos(clamp(dot(p, q), -1, 1)), s = Math.sin(w) || 1, a = Math.sin((1 - f) * w) / s, b = Math.sin(f * w) / s; return [0, 1, 2].map((i) => p[i] * a + q[i] * b); }
function longLines(list) {
  const pick = [['JAL48', INK.east, 1.25], ['JAL47', INK.west, 1.25], ['FIN87', '#fff0b8', 0.7], ['DKH1608', '#ffffff', 0.9]], out = [];
  for (const [call, colr, wide] of pick) {
    const f = list.filter((x) => x.call === call), g = f[call === 'DKH1608' || call === 'FIN87' ? f.length - 1 : 0]; if (!g) continue; const c = hex(colr);
    for (let i = 0; i + 1 < g.p.length; i++) { const a = g.p[i], b = g.p[i + 1], p = vec(a[1], a[2]), q = vec(b[1], b[2]), quiet = a[4] ? 1 : 0.42, m = Math.max(1, Math.ceil(Math.acos(clamp(dot(p, q), -1, 1)) / 0.03)); for (let j = 0; j < m; j++) { const u = onArc(p, q, j / m), v = onArc(p, q, (j + 1) / m), k = 1.008; out.push(...u.map((x) => x * k), ...v.map((x) => x * k), 0, 0, ...c.map((x) => x * quiet), wide); } }
  }
  const p = vec(60.317, 24.963), q = vec(35.553, 139.781), line = []; for (let j = 0; j < 90; j++) line.push(...onArc(p, q, j / 90).map((x) => x * 1.004), ...onArc(p, q, (j + 1) / 90).map((x) => x * 1.004), j / 90, (j + 1) / 90, 1, 1, 1, 1);
  sky.setFat('long', out); sky.setFat('straight', line);
}

/* ---------- one airport, close up ---------- */
let airports = {};
const airCache = {};
async function showAir(k) {
  airKey = k; for (const b of $$('#pick button')) b.setAttribute('aria-pressed', String(b.dataset.k === k));
  const a = airports[k]; $('#airname').textContent = `${a.name}. ${num(a.dep)} took off, ${num(a.arr)} landed, ${num(a.circled)} after circling.`; Object.assign(scenes.close, { lat: a.lat, lon: a.lon });
  airCache[k] ||= load(`Air${k}`).then(unpackAir); const d = await airCache[k]; if (airKey !== k) return;
  sky.setAir(d); air = k; airPose = { turn: 0.25, tip: 0.05 }; you.turn = you.tip = 0;
  stir(); sky.setFat('runway', a.runways.flatMap(([x0, y0, x1, y1]) => [x0 / 75, 0, -y0 / 75, x1 / 75, 0, -y1 / 75, 0, 0, 1, 1, 1, 1]));
}

/* ---------- what flew over this spot ---------- */
const KM = 6371;
function flewOver(lat, lon, km) {
  const p = vec(lat, lon), rad = km / KM, cosr = Math.cos(rad), hits = [];
  sky.days.forEach((d, c) => {
    const { P, T, B, start, ball, F } = d;
    for (let f = 0; f < F; f++) {
      const o = f * 4, q = ball[o] * p[0] + ball[o + 1] * p[1] + ball[o + 2] * p[2], reach = ball[o + 3] + rad + 0.01; if (reach < Math.PI && q < Math.cos(reach)) continue;
      let best = -1, when = 0, heard = 0, high = 0;
      for (let i = start[f]; i < start[f + 1] - 1; i++) {
        const a = i * 6, b = a + 6, ax = P[a] / 32767, ay = P[a + 1] / 32767, az = P[a + 2] / 32767, dx = P[b] / 32767 - ax, dy = P[b + 1] / 32767 - ay, dz = P[b + 2] / 32767 - az, L = dx * dx + dy * dy + dz * dz;
        const t = L > 0 ? clamp(((p[0] - ax) * dx + (p[1] - ay) * dy + (p[2] - az) * dz) / L) : 0, x = ax + dx * t, y = ay + dy * t, z = az + dz * t, k = (x * p[0] + y * p[1] + z * p[2]) / Math.hypot(x, y, z);
        if (k > best) { best = k; when = T[a + 3] + (T[b + 3] - T[a + 3]) * t; heard = B[i * STRIDE + 9]; high = (B[i * STRIDE + 8] + (B[(i + 1) * STRIDE + 8] - B[i * STRIDE + 8]) * t) * 200; }
      }
      if (best >= cosr) hits.push({ c, f, when: when / 65535, heard: heard > 0, high, off: Math.acos(Math.min(1, best)) * KM });
    }
  });
  return hits.sort((a, b) => a.when - b.when);
}
const road = (a, b) => (a && b ? (a === b ? `round trip from ${a[1]}` : `${a[1]} to ${b[1]}`) : a ? `from ${a[1]}` : b ? `to ${b[1]}` : 'route not known');
const nameOf = (i) => (i === 65535 || !places[i] ? null : places[i]);
function dropPin(lat, lon, quiet) {
  stir();
  pin = { lat, lon }; const km = 50, hits = flewOver(lat, lon, km), p = vec(lat, lon), e = unit(cross([0, 1, 0], p)), n = cross(p, e), ringp = (a) => { const c = Math.cos(km / KM), s = Math.sin(km / KM); return [0, 1, 2].map((i) => (p[i] * c + (e[i] * Math.cos(a) + n[i] * Math.sin(a)) * s) * 1.004); }, out = [];
  for (let i = 0; i < 64; i++) out.push(...ringp((i / 64) * 2 * Math.PI), ...ringp(((i + 1) / 64) * 2 * Math.PI), 0, 0, 1, 1, 1, 1.4); sky.setFat('pin', out);
  const lines = []; const every = Math.ceil(hits.length / 1500); overGain = Math.min(1, (150 / Math.max(1, hits.length / every)) ** 0.85); scenes.yours.all = 0.05 * Math.min(1, (200 / Math.max(1, hits.length)) ** 0.75); if (toName === 'yours') to.all = scenes.yours.all; for (const h of hits.filter((_, i) => i % every === 0)) { const d = sky.days[h.c], P = d.P; for (let i = d.start[h.f]; i < d.start[h.f + 1] - 1; i++) { const a = i * 6, k = 1.006 / 32767, q = d.B[i * STRIDE + 9] ? 1 : 0.35; lines.push(P[a] * k, P[a + 1] * k, P[a + 2] * k, P[a + 6] * k, P[a + 7] * k, P[a + 8] * k, 0, 0, 1 * q, 0.83 * q, 0.32 * q, 1); } } sky.setFat('over', new Float32Array(lines));
  // the nearest airport gives the spot a name people know
  let who = null, far = 1e9; for (const a of places) { const v = vec(a[3], a[4]), d = Math.acos(clamp(dot(v, p), -1, 1)) * KM; if (d < far && a[0]) { far = d; who = a; } }
  const spot = who && far < 400 ? (far < 60 ? who[1] : `a spot ${num(far)} km from ${who[1]}`) : `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? 'south' : 'north'}, ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'west' : 'east'}`, got = hits.filter((h) => h.heard).length;
  pin.zone = who ? zones[who[5]] : HERE; pin.name = who && far < 400 ? who[1] : ''; shown = '';
  $('#where').textContent = hits.length ? `${num(hits.length)} airline ${hits.length === 1 ? 'flight' : 'flights'} within 50 km of ${spot}` : `Nothing I can see within 50 km of ${spot}`;
  $('#sure').textContent = hits.length ? (got === hits.length ? 'All of them were heard right there.' : got ? `${num(got)} heard there, the rest are straight-line guesses.` : 'Nobody was listening here, so these are straight-line guesses.') + (pin.name ? ` Times are local to ${pin.name}.` : '') : 'That can mean a quiet sky, or no aerial close enough to hear it.';
  const list = $('#list'); list.replaceChildren(); const pickN = hits.length > 40 ? hits.filter((_, i) => i % Math.ceil(hits.length / 40) === 0) : hits;
  for (const h of pickN) { const d = sky.days[h.c], a = nameOf(d.from[h.f]), b = nameOf(d.to[h.f]), li = document.createElement('li'), t = document.createElement('b'), s = document.createElement('span'); const at = local(h.when, pin.zone); t.textContent = at.day === 'Monday' ? at.time : `${at.day.slice(0, 3)} ${at.time}`; s.textContent = `${airlines[d.airline[h.f]] || 'Unknown airline'}, ${road(a, b)}${h.high > 10000 ? `, ${(h.high / 3280.84).toFixed(1)} km up` : ''}`; li.append(t, ' ', s); list.append(li); }
  if (hits.length > pickN.length) { const li = document.createElement('li'); li.textContent = `Showing ${pickN.length} of ${num(hits.length)}, spread over the day.`; list.append(li); }
  if (!quiet) { you.lat = clamp(lat - live.lat, -80, 80); you.lon = ((lon - live.lon + 540) % 360) - 180; }
  return hits;
}

/* ---------- hands on ---------- */
let playing = !calm, last = null, pinch = 0, moved = 0;
const held = new Map(), stage = $('main');
function toDisc(e) { return [e.clientX - lay.cx, e.clientY - lay.mid]; }
function grab(e) { if (e.target.closest('button, input, a, ol')) return; const g = e.target.closest('.grab'); held.set(e.pointerId, [e.clientX, e.clientY]); if (g) { try { g.setPointerCapture(e.pointerId); } catch { /* the finger already left */ } } moved = 0; last = [e.clientX, e.clientY, performance.now()]; you.vx = you.vy = 0; }
function drag(e) {
  if (!held.has(e.pointerId) || !last) return; const free = !!e.target.closest?.('.grab'); held.set(e.pointerId, [e.clientX, e.clientY]);
  if (held.size === 2 && free) { const [a, b] = [...held.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch && toName === 'yours') you.zoom = clamp((you.zoom * d) / pinch, 0.6, 9); pinch = d; moved = 99; return; }
  const dx = e.clientX - last[0], dy = e.clientY - last[1], dt = Math.max(8, performance.now() - last[2]) / 1000; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY, performance.now()];
  if (toName === 'close') { you.turn -= dx * 0.008; if (free) { you.tip = clamp(you.tip - dy * 0.005, -1.0, 0.35); airPose.tip = clamp(airPose.tip - dy * 0.005, 0, 1.38); } return; }
  const k = 57.3 / (lay.R * live.zoom * you.zoom), lx = (-dx * k) / Math.max(0.35, Math.cos(((live.lat + you.lat) * Math.PI) / 180)); you.lon += lx; you.vx = clamp(lx / dt, -160, 160); if (free) { you.lat = clamp(you.lat + dy * k, -88 - live.lat, 88 - live.lat); you.vy = clamp((dy * k) / dt, -120, 120); }
}
function drop(e) {
  const had = held.delete(e.pointerId); pinch = 0; if (!had) return;
  if (toName === 'yours' && moved < 9 && e.target.closest?.('.grab') && e.type === 'pointerup') {
    const [x, y] = toDisc(e), r = Math.hypot(x, y); if (r > lay.R - lay.ring) { setTime((Math.atan2(y, x) / (2 * Math.PI) + 1.25) % 1); return; }
    const hit = ray(lay.cam, e.clientX * lay.dpr, (lay.full - e.clientY) * lay.dpr); if (hit) dropPin(...latlon(hit));
  }
  if (!held.size) last = null;
}
function setTime(t) { now = t; playing = false; scenes.yours.run = 0; $('#play').textContent = 'Play'; }
stage.addEventListener('pointerdown', grab); stage.addEventListener('pointermove', drag); stage.addEventListener('pointerup', drop); stage.addEventListener('pointercancel', drop);
$('#play').addEventListener('click', () => { playing = !playing; scenes.yours.run = playing ? 1 / 60 : 0; $('#play').textContent = playing ? 'Pause' : 'Play'; });
function busiest(ok) {
  const traffic = new Uint32Array(places.length); for (const d of sky.days) for (const l of [d.from, d.to]) for (const x of l) if (x < traffic.length) traffic[x]++;
  let b = -1; places.forEach((a, i) => { if (ok(a) && (b < 0 || traffic[i] > traffic[b])) b = i; }); return places[b];
}
// The last map opens on the busiest city in your own time zone, which the browser already knows, so nobody has to be asked where they are.
function homeTown() {
  const name = (z) => { try { return new Intl.DateTimeFormat('en', { timeZone: z }).resolvedOptions().timeZone; } catch { return z; } };
  let z = zones.indexOf(HERE); if (z < 0) z = zones.findIndex((x) => name(x) === HERE); const a = z < 0 ? null : busiest((p) => p[5] === z); return a ? [a[3], a[4]] : [-1.29, 36.82];
}
function pinHome() { const at = homeTown(); Object.assign(scenes.yours, { lat: clamp(at[0] + 2, -70, 70), lon: at[1] }); if (toName === 'yours') Object.assign(to, { lat: scenes.yours.lat, lon: at[1] }); dropPin(...at, true); pin.first = true; }
$('#find').addEventListener('submit', (e) => {
  e.preventDefault(); const q = $('#city').value.trim().toLowerCase(); if (!q || !places.length) return; const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), k = plain(q);
  // more than one London, so take the one with the most flights that day
  const hit = busiest((a) => a[0].toLowerCase() === k) || busiest((a) => plain(a[1]) === k) || busiest((a) => plain(a[1]).startsWith(k)) || busiest((a) => plain(a[1]).includes(k));
  if (hit) { dropPin(hit[3], hit[4]); $('#city').blur(); } else { $('#where').textContent = `I don't have a place called ${$('#city').value.trim()}. Try the nearest big city.`; $('#sure').textContent = ''; $('#list').replaceChildren(); }
});
$('#slide').addEventListener('input', (e) => setTime(e.target.value / 1440));
$('#closer').addEventListener('click', () => { you.zoom = clamp(you.zoom * 1.5, 0.6, 9); }); $('#wider').addEventListener('click', () => { you.zoom = clamp(you.zoom / 1.5, 0.6, 9); });
const watch = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) enter(e.target.dataset.scene); }, { threshold: 0.55 });
function enter(name) { go(name); if (name === 'close' && !air) showAir(airKey); if (name === 'yours' && !pin && sky.days.length && places.length) pinHome(); }
for (const s of $$('main section')) watch.observe(s);

/* ---------- running it ---------- */
let helper; const asked = new Map();
function getDay(name, onBytes) {
  const here = async () => views(unpackDay(await load(name, onBytes)));
  if (helper === undefined) {
    try {
      helper = new Worker('Unpack.js', { type: 'module' });
      helper.onmessage = ({ data }) => { const a = asked.get(data.name); if (data.got) return a.onBytes?.(data.got); asked.delete(data.name); if (data.error) a.no(new Error(data.error)); else a.yes(views(data.d)); };
      helper.onerror = () => { helper = null; for (const a of asked.values()) a.no(new Error('no helper')); asked.clear(); };
    } catch { helper = null; }
  }
  return helper ? new Promise((yes, no) => { asked.set(name, { yes, no, onBytes }); helper.postMessage(name); }).catch(here) : here();
}
let prev = 0, slow = 0, seen = 0, shown = '', wake = 0, drawn = -1;
const stir = () => { wake = performance.now() + 700; };
for (const k of ['pointerdown', 'pointermove', 'keydown', 'input', 'click', 'submit', 'resize']) addEventListener(k, stir, { passive: true });
function tick(t) {
  requestAnimationFrame(tick); if (document.hidden || !lay) { prev = 0; return; }
  const dt = prev ? Math.min(0.1, (t - prev) / 1000) : 0.016; prev = t; step(dt);
  // a picture that isn't changing doesn't need drawing again, which saves the battery
  const busy = t < wake || tween < 1 || to.run || (!calm && (to.spin || to.swing || to.wind || to.close)) || you.vx || you.vy || held.size || live.gps < to.gps || live.routes < to.routes || sky.days.length !== drawn; if (!busy) return; drawn = sky.days.length; frame();
  tell();
  // draw fewer flights on a phone that can't keep up, and more on one that can
  slow = mix(slow || dt, dt, 0.06); if (++seen > 45 && tween >= 1) { if (slow > 0.042 && sky.show > 2) { sky.show--; seen = 0; } else if (slow > 0.05 && fast > 0.75) { fast = 0.75; layout(); seen = 0; } else if (slow < 0.021 && sky.show < 6) { sky.show++; seen = 0; } }
}
$('#sky').addEventListener('webglcontextlost', (e) => { e.preventDefault(); location.reload(); });
// The two corners. Over the Atlantic they're New York and London, on the last map it's the place you picked, otherwise it's your own time.
function tell() {
  const key = toName + Math.floor(now * 1440); if (key === shown) return; shown = key; const put = (id, b, small) => { $(`#${id} b`).textContent = b; $(`#${id} span`).textContent = small; };
  if (toName === 'tide') { const a = local(now, 'America/New_York'), b = local(now, 'Europe/London'); put('clock', a.time, `${a.day}, New York`); put('count', b.time, `${b.day}, London`); return; }
  const zone = toName === 'yours' && pin?.name ? pin.zone : HERE, t = local(now, zone); put('clock', t.time, toName === 'yours' && pin?.name ? `${t.day} in ${pin.name}` : `${t.day}, your time`);
  if (story) { const i = now * story.up.length, a = Math.floor(i) % story.up.length; put('count', num(mix(story.up[a], story.up[(a + 1) % story.up.length], i % 1)), 'planes in the air'); }
  if (toName === 'yours' && document.activeElement !== $('#slide')) $('#slide').value = Math.floor(now * 1440);
}
async function start() {
  layout(); sky.show = touch ? 3 : 6; addEventListener('resize', layout); requestAnimationFrame(tick); const wait = $('#wait');
  const img = new Image(); img.onload = () => { sky.setLand(img); stir(); }; img.src = 'Data/Land.png';
  loadJson('Story').then((s) => (story = s)); let got = 0;
  try { sky.addDay(await getDay('Day0', (n) => { got += n; wait.textContent = `Getting the first 16,000 flights, ${(got / 1e6).toFixed(1)} of 1.2 MB`; })); } catch (e) { wait.textContent = 'The flights did not load. Check your connection and open the page again.'; throw e; }
  wait.textContent = touch ? 'Swipe up' : 'Scroll down';
  const rest = async () => { for (let i = 1; i < 6; i++) { sky.addDay(await getDay(`Day${i}`)); await new Promise((r) => setTimeout(r, 60)); } };
  const extra = [loadJson('Places').then((p) => { places = p.places; zones = p.zones; airlines = p.airlines.map((a) => a.replace(/,? (Limited|Ltd\.?|Inc\.?|LLC|GmbH|S\.A\.|Co\.?)$/i, '')); return load('Routes').then((r) => sky.setRoutes(unpackRoutes(r, places))); }), load('Wind').then((w) => sky.setFat('wind', windLines(unpackWind(w)))), load('Gps').then((g) => sky.setTowers(unpackGps(g))), loadJson('Long').then(longLines),
    loadJson('Airports').then((a) => { airports = a; $('#pick').append(...Object.entries(a).map(([k, v]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.k = k; b.textContent = v.city; b.setAttribute('aria-pressed', 'false'); b.onclick = () => showAir(k); return b; })); return showAir('LHR'); })];
  await Promise.all([rest(), ...extra]); if (!pin || pin.first) pinHome(); else dropPin(pin.lat, pin.lon, true); window.ready = true; window.sky = sky; stir();
}
labels = [
  { scene: 'tide', lat: 51.5, lon: -0.1, text: 'London', side: -1, dy: -12 }, { scene: 'tide', lat: 40.7, lon: -74, text: 'New York', side: 1 },
  { scene: 'wind', lat: 35.7, lon: 139.7, text: 'Tokyo', side: 1, dy: 12 }, { scene: 'wind', lat: 22.3, lon: 114.2, text: 'Hong Kong', side: -1, dy: 10 },
  { scene: 'long', lat: 60.2, lon: 25, text: 'Helsinki', side: 1, dy: -10 }, { scene: 'long', lat: 35.6, lon: 139.8, text: 'Tokyo', side: -1, dy: 12 }, { scene: 'long', lat: 90, lon: 0, text: 'North Pole', side: 1 }, { scene: 'long', lat: 31.1, lon: 121.8, text: 'Shanghai', side: -1, dy: 12 },
  { scene: 'gps', lat: 43.3, lon: 31.5, text: 'Black Sea', side: -1, high: 1.3 }, { scene: 'gps', lat: 55.8, lon: 37.6, text: 'Moscow', side: 1, high: 1.302 }, { scene: 'gps', lat: 25.6, lon: 56.6, text: 'Strait of Hormuz', side: -1, high: 1.17 },
  { scene: 'missing', lat: -1.3, lon: 36.9, text: 'Nairobi', side: 1 }, { scene: 'missing', lat: 6.6, lon: 3.3, text: 'Lagos', side: -1 }, { scene: 'missing', lat: -26.1, lon: 28.2, text: 'Johannesburg', side: 1 }, { scene: 'missing', lat: 30.1, lon: 31.4, text: 'Cairo', side: 1 },
];
// for taking pictures: jump straight to a moment
window.still = (name, o = {}) => { if (o.via) { window.still(o.via, { now: o.now }); const g = live.gps, r = live.routes; go(name); tween = o.t; live.gps = g * (1 - o.t); live.routes = r * (1 - o.t); if (o.now !== undefined) now = o.now; step(0); frame(); return tween; }
  go(name); tween = 1; from = null; live = { ...live, ...scenes[name] }; if (o.set) { Object.assign(scenes[name], o.set); live = { ...live, ...o.set }; } if (o.now !== undefined) { now = o.now; scenes[name].now = o.now; if (o.freeze) scenes[name].run = 0; } live.gps = name === 'gps' ? 1 : 0; live.routes = name === 'missing' ? 1 : 0; Object.assign(you, o.you || {}); if (o.pose) airPose = o.pose; if (o.clock !== undefined) clock = o.clock; sky.show = o.show ?? 6; step(0); if (o.pose) airPose = o.pose; frame(); shown = ''; tell(); return sky.up; };
start().catch((e) => { console.error(e); });
