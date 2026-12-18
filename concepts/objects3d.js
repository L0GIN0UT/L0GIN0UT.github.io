// Modular 3D project objects in the monolith language: every object is ONE instanced mesh of rounded modules
// (cubes, flat plates, rods, tiles) with per-instance scale/orientation, visible gaps, and per-instance
// glow + core heat exactly like concepts/monolith.html. Ideas are made for massive modular objects,
// not copied from the point figures.
// OBJECTS[key] = [variant, ...]; variant = { name, note, view: { yaw, pitch }, picked?, start?, build(THREE, opts) -> { group, update(t, pointer), dispose() } }.
// start: the animation time a page shows first when the figure arrives (the first frame of its build cycle); default 0.
// group fits in about [-1, 1]^3 (y up, facing +z); group.userData.pageScale scales it to its size on the monolith page.
// buildReference(THREE, key, opts) builds the figure the current monolith page shows for that key.
// opts.segments = rounded-box segments per module (default 1).
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { monolithItems } from './monolith-shapes.js';

const TAU = Math.PI * 2;
const ZERO = { x: 0, y: 0 };
const PAGE_R = 13.5;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
const bell = (x, w) => Math.exp(-(x * x) / (w * w));
const wrap = (x) => x - Math.round(x);
const hash = (i) => fract(Math.sin(i * 127.1 + 311.7) * 43758.5453);
const plateau = (x, a, b, c, d) => smooth(a, b, x) * (1 - smooth(c, d, x));
const imod = (n, m) => ((n % m) + m) % m;

/* the monolith module material: dark clearcoat metal; aFx = (glow, core heat) per instance */
function moduleMaterial(THREE) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x111214, metalness: 0.88, roughness: 0.3, clearcoat: 0.55, clearcoatRoughness: 0.2, envMapIntensity: 1.0,
  });
  const accent = new THREE.Color('#ff5a1f');
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uAccent = { value: accent };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aFx; varying vec2 vFx;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFx = aFx;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uAccent; varying vec2 vFx;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float hot = clamp(vFx.y, 0.0, 1.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.06, 0.01), min(hot, 1.0) * 0.85);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 molten = mix(uAccent, vec3(1.0, 0.62, 0.26), min(hot * hot, 1.0));
        totalEmissiveRadiance += uAccent * vFx.x * 1.4 + molten * hot * (0.25 + 1.5 * hot);`);
  };
  return mat;
}

function tools(THREE) {
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const _e = new THREE.Euler();
  const qe = (x = 0, y = 0, z = 0, order = 'XYZ', out = new THREE.Quaternion()) => out.setFromEuler(_e.set(x, y, z, order));
  const Q = () => new THREE.Quaternion();
  const X = V(1, 0, 0), _d = V();
  /* rotate a module state about a pivot */
  const turn = (o, px, py, pz, q) => {
    o.p.x -= px; o.p.y -= py; o.p.z -= pz;
    o.p.applyQuaternion(q);
    o.p.x += px; o.p.y += py; o.p.z += pz;
    o.q.premultiply(q);
  };
  /* rods every `pitch` along a -> b, long axis = x */
  const rods = (out, a, b, pitch, thick, extra = {}) => {
    _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const L = _d.length(), n = Math.max(1, Math.round(L / pitch)), q = Q().setFromUnitVectors(X, _d.normalize());
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      out.push({ p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f], q, s: [(L / n) * 0.84, thick, thick], f, ...extra });
    }
  };
  /* a hoop of tangent plates around the y axis, then rotated by q and moved to c */
  const hoopQ = (out, q, c, y, r, step, axial, radial, extra = {}) => {
    const tmp = [];
    hoop(tmp, y, r, step, axial, radial, extra);
    for (const it of tmp) {
      const p = V(...it.p).applyQuaternion(q);
      it.p = [p.x + c[0], p.y + c[1], p.z + c[2]];
      it.q = qe(...it.r).premultiply(q);
      delete it.r;
      out.push(it);
    }
  };
  return { V, qe, Q, turn, rods, hoopQ };
}

/*
 * The animated pose of a set of modules, without any mesh. items: { p:[x,y,z], r?:[rx,ry,rz], o?:order, q?:Quaternion,
 * s:[sx,sy,sz], g?, h?, ...tags }. anim.frame(t, pointer) -> ctx once per pose; anim.mod(item, o, t, ctx, i) edits
 * o = { p, q, s, g, h }. pose(t, pointer, list?) writes P (xyz), Q (xyzw), S (xyz, already times the module size `box`)
 * and F (glow, heat) for every module, or only for the indices in `list`.
 * Fit: the animation is sampled; `centre`/`ext` frame the union of every module's extent, and `pageK` scales the
 * figure so the radius of its t = 0 module centres is PAGE_R (cfg.truePage: items are already in page units, pageK = 1).
 */
function makeRig(THREE, items, anim, cfg) {
  const n = items.length, box = cfg.box ?? 1;
  const _e = new THREE.Euler();
  const base = items.map((it) => it.q || new THREE.Quaternion().setFromEuler(_e.set(...(it.r || [0, 0, 0]), it.o || 'XYZ')));
  const P = new Float32Array(n * 3), Q = new Float32Array(n * 4), S = new Float32Array(n * 3), F = new Float32Array(n * 2);
  const o = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), g: 0, h: 0 };
  function pose(t, pointer, list) {
    const ctx = anim.frame ? anim.frame(t, pointer || ZERO) : null, m = list ? list.length : n;
    for (let j = 0; j < m; j++) {
      const i = list ? list[j] : j, it = items[i];
      o.p.fromArray(it.p); o.q.copy(base[i]); o.s.fromArray(it.s); o.g = it.g || 0; o.h = it.h || 0;
      if (anim.mod) anim.mod(it, o, t, ctx, i);
      if (!(o.s.x > 1e-4 && o.s.y > 1e-4 && o.s.z > 1e-4)) o.s.set(1e-4, 1e-4, 1e-4);
      o.p.toArray(P, i * 3); o.q.toArray(Q, i * 4);
      S[i * 3] = o.s.x * box; S[i * 3 + 1] = o.s.y * box; S[i * 3 + 2] = o.s.z * box;
      F[i * 2] = o.g; F[i * 2 + 1] = o.h;
    }
  }
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const cn = [Infinity, Infinity, Infinity], cx = [-Infinity, -Infinity, -Infinity], centres = [];
  for (const t of [0, 0.7, 1.9, 3.1, 4.6, 6.3]) {
    pose(t, ZERO);
    for (let i = 0; i < n; i++) {
      const half = Math.max(S[i * 3], S[i * 3 + 1], S[i * 3 + 2]) / 2;
      if (half < 1e-3) continue;
      for (let a = 0; a < 3; a++) {
        const c = P[i * 3 + a];
        mn[a] = Math.min(mn[a], c - half); mx[a] = Math.max(mx[a], c + half);
        if (t === 0) { cn[a] = Math.min(cn[a], c); cx[a] = Math.max(cx[a], c); }
      }
      if (t === 0) centres.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    }
  }
  let rawR = 1e-3;
  for (let i = 0; i < centres.length; i += 3) rawR = Math.max(rawR, Math.hypot(centres[i] - (cn[0] + cx[0]) / 2, centres[i + 1] - (cn[1] + cx[1]) / 2, centres[i + 2] - (cn[2] + cx[2]) / 2));
  pose(0, ZERO);
  return {
    n, items, P, Q, S, F, pose,
    centre: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2],
    ext: Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2,
    pageK: cfg.truePage ? 1 : PAGE_R / rawR,
  };
}

/*
 * One instanced mesh of modules driven by makeRig (see there for items / anim / fit).
 * cfg.box / cfg.round: module geometry; opts.rig: return only the rig, for a page that draws every figure with its own mesh.
 */
function assemble(THREE, opts, items, anim = {}, cfg = {}) {
  const rig = makeRig(THREE, items, anim, cfg);
  if (opts.rig) return rig;
  const n = rig.n, box = cfg.box ?? 1;
  const geo = new RoundedBoxGeometry(1, 1, 1, opts.segments ?? 1, (cfg.round ?? 0.08) / box);
  const fx = new THREE.InstancedBufferAttribute(rig.F, 2);
  fx.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFx', fx);
  const mat = moduleMaterial(THREE);
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const inner = new THREE.Group();
  inner.add(mesh);
  const group = new THREE.Group();
  group.add(inner);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), m4 = new THREE.Matrix4();
  function update(t, pointer) {
    rig.pose(t, pointer);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, m4.compose(p.fromArray(rig.P, i * 3), q.fromArray(rig.Q, i * 4), s.fromArray(rig.S, i * 3)));
    mesh.instanceMatrix.needsUpdate = true;
    fx.needsUpdate = true;
  }
  const k = 0.92 / rig.ext, c = rig.centre;
  inner.scale.setScalar(k);
  inner.position.set(-c[0] * k, -c[1] * k, -c[2] * k);
  group.userData.pageScale = rig.pageK / k;
  update(0, ZERO);
  return { group, update, dispose() { mesh.dispose(); geo.dispose(); mat.dispose(); group.clear(); } };
}

/* the picked variant of a key as a rig (no mesh), with its page view as rot = [pitch, yaw]; opts reach build()
   (opts.now: the word on the top floor of the experience figure, in the page language);
   page position of module i = (P[i] - centre) * pageK, page size = S[i] * pageK */
export function figureRig(THREE, key, opts = {}) {
  const list = OBJECTS[key], v = list.find((x) => x.picked) || list[0];
  const rig = v.build(THREE, { ...opts, rig: true });
  rig.rot = [v.view.pitch, v.view.yaw];
  rig.start = v.start || 0;
  return rig;
}

/* ---------- reference: the figure the monolith page shows now ---------- */

export function buildReference(THREE, key, opts = {}) {
  const { items, rot } = monolithItems(THREE, key);
  const list = [];
  for (const it of items) {
    list.push({ p: it.p, q: it.q ? new THREE.Quaternion(...it.q) : undefined, s: it.s || [1, 1, 1], g: it.g || 0, h: it.h || 0, t2: it.t === 2 ? it.ap : null, word: it.word, up: it.up });
  }
  const o = assemble(THREE, { segments: opts.segments ?? (list.length > 5000 ? 1 : 2) }, list, {
    mod(it, s, t) {
      if (it.up) {
        const b = Math.sin(t * 1.6 + it.word * 0.38) * 0.07;
        s.p.x += it.up[0] * b; s.p.y += it.up[1] * b; s.p.z += it.up[2] * b;
        return;
      }
      if (!it.t2) return;
      const [sp, mn, L] = it.t2, u = (((it.p[0] - mn + t * sp) % L) + L) % L;
      s.p.x = mn + u;
      s.s.multiplyScalar(Math.min(1, (u / L) * 10, (1 - u / L) * 10));
    },
  }, { box: 0.92, round: 0.07, truePage: true });
  o.rot = rot;
  return o;
}

/* ---------- shared module patterns ---------- */

/* the monolith gateway ring in the XY plane: S segments x T around the tube, inner row glows */
function ringItems(R, r, S, T, extra = {}) {
  const out = [], tang = (TAU * R / S) * 0.78, around = (TAU * r / T) * 0.82;
  for (let s = 0; s < S; s++) {
    const u = (s / S) * TAU;
    for (let j = 0; j < T; j++) {
      const v = (j / T) * TAU, rho = R + r * Math.cos(v), inner = j === T / 2;
      out.push({ p: [rho * Math.cos(u), rho * Math.sin(u), r * Math.sin(v)], r: [0, -v, u], o: 'ZYX',
        s: [0.365 * r, tang, around], g: inner ? 0.5 : 0, inner, u: s / S, ...extra });
    }
  }
  return out;
}

/* a horizontal hoop of tangent plates around the y axis */
function hoop(out, y, r, step, axial, radial, extra = {}) {
  const K = Math.max(6, Math.round((TAU * r) / step));
  for (let k = 0; k < K; k++) {
    const f = (k / K) * TAU;
    out.push({ p: [r * Math.cos(f), y, r * Math.sin(f)], r: [0, -f - Math.PI / 2, 0], s: [(TAU * r / K) * 0.8, axial, radial], f, ...extra });
  }
  return K;
}

/* nx x nz slabs in the XZ plane */
function slabGrid(out, nx, nz, pitch, y, s, extra = {}, cx = 0, cz = 0) {
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    out.push({ p: [cx + (i - (nx - 1) / 2) * pitch, y, cz + (k - (nz - 1) / 2) * pitch], s: [...s], gi: i, gk: k, ...extra });
  }
}

/* points on the upper hemisphere (y >= y0), Fibonacci spacing */
function hemi(n, y0 = 0.02) {
  const out = [];
  for (let i = 0; i < n * 2; i++) {
    const y = 1 - (2 * (i + 0.5)) / (n * 2), r = Math.sqrt(1 - y * y), a = i * 2.39996;
    if (y >= y0) out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}

/* pixel glyph cells, rows top -> bottom, '#' = on; centred */
function glyph(rows) {
  const out = [];
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') out.push([i - (row.length - 1) / 2, (rows.length - 1) / 2 - j]); }));
  return out;
}

/* trophy cup of stacked hoops on a stepped plinth; profile (r, y) in cup units */
const CUP = [[0.27, -0.78], [0.29, -0.74], [0.27, -0.7], [0.14, -0.66], [0.075, -0.58], [0.06, -0.44], [0.1, -0.38], [0.115, -0.32],
  [0.1, -0.26], [0.065, -0.22], [0.065, -0.17], [0.12, -0.1], [0.3, 0.02], [0.4, 0.25], [0.43, 0.5], [0.44, 0.6]];
const cupR = (y) => {
  for (let i = 1; i < CUP.length; i++) {
    const [r0, y0] = CUP[i - 1], [r1, y1] = CUP[i];
    if (y <= y1) return r0 + (r1 - r0) * clamp((y - y0) / (y1 - y0 || 1));
  }
  return CUP[CUP.length - 1][0];
};
function cupItems(sc, step, oy, plinth, extra = {}) {
  const out = [];
  for (let y = -0.76; y <= 0.6; y += (y < -0.1 ? 0.7 : 1) * step / sc) {
    const r = cupR(y) * sc, Y = oy + y * sc, knot = y > -0.38 && y < -0.27, band = Math.abs(y - 0.27) < step / sc / 2;
    hoop(out, Y, r, step * 1.1, step * 0.72, step * (y < -0.1 ? 1.1 : 0.9), { part: 'cup', g: band || knot ? 0.5 : 0, ...extra });
    if (y > 0.05) hoop(out, Y, r - step * 1.1, step * 1.15, step * 0.72, step * 0.6, { part: 'cup', ...extra });
    else if (r > step * 1.6) hoop(out, Y, r - step * 1.0, step * 1.1, step * 0.72, step * 0.8, { part: 'cup', ...extra });
    else out.push({ p: [0, Y, 0], s: [r * 1.2, step * 0.72, r * 1.2], h: 0.35, part: 'core', ...extra });
  }
  const rim = cupR(0.48) * sc - step * 1.4;
  for (let x = -rim; x <= rim; x += step * 1.1) for (let z = -rim; z <= rim; z += step * 1.1) {
    if (Math.hypot(x, z) < rim - step * 0.4) out.push({ p: [x, oy + 0.48 * sc, z], s: [step, step * 0.35, step], h: 1, part: 'melt', ...extra });
  }
  for (const side of [-1, 1]) for (let k = 0; k <= 12; k++) {
    const a = -Math.PI / 2 + (k / 12) * Math.PI, R = 0.17 * sc;
    out.push({ p: [side * (0.42 * sc + R * Math.cos(a)), oy + 0.28 * sc + R * Math.sin(a), 0], r: [0, 0, side * a], s: [step * 0.9, step * 0.9, step * 0.9], part: 'cup', ...extra });
  }
  for (const side of [-1, 1]) for (const yu of [0.11, 0.45]) {
    for (let x = cupR(yu) * sc - step * 0.4; x < 0.42 * sc; x += step * 0.8) out.push({ p: [side * x, oy + yu * sc, 0], s: [step * 0.9, step * 0.9, step * 0.9], part: 'cup', ...extra });
  }
  if (plinth) {
    const base = oy - 0.78 * sc, P = step * 3.1;
    [[6, 0], [5, 1], [4, 2]].forEach(([nn, lv]) => {
      slabGrid(out, nn, nn, P, base - (3 - lv) * step * 1.6 + step * 0.8, [P * 0.93, step * 1.35, P * 0.93], { part: 'plinth', lv, g: lv === 2 ? 0.12 : 0, ...extra });
    });
  }
  return out;
}

/* monolith-ring helper rotated into any plane */
function ringQ(T, out, q, c, R, r, S, Tn, extra) {
  const tmp = ringItems(R, r, S, Tn, extra), _e = T.qe;
  for (const it of tmp) {
    const p = T.V(...it.p).applyQuaternion(q);
    it.p = [p.x + c[0], p.y + c[1], p.z + c[2]];
    it.q = _e(...it.r, 'ZYX').premultiply(q);
    delete it.r; delete it.o;
    out.push(it);
  }
}

/* a horizontal elliptical ring of tangent plates around the y axis, centred at (cx, y, cz) */
function ellipse(out, cx, y, cz, rx, rz, step, axial, radial, extra = {}) {
  const K = Math.max(6, Math.round((Math.PI * (rx + rz)) / step));
  for (let k = 0; k < K; k++) {
    const a = (k / K) * TAU, tx = -rx * Math.sin(a), tz = rz * Math.cos(a);
    out.push({ p: [cx + rx * Math.cos(a), y, cz + rz * Math.sin(a)], r: [0, Math.atan2(-tz, tx), 0],
      s: [Math.hypot(tx, tz) * (TAU / K) * 0.8, axial, radial], a, ...extra });
  }
}

/* an ellipsoid skin of plates (Fibonacci spacing), plates face the surface normal */
function blob(T, out, c, rad, n, size, extra = {}) {
  const Z = T.V(0, 0, 1);
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996, u = [Math.cos(a) * r, y, Math.sin(a) * r];
    const nrm = T.V(u[0] / rad[0], u[1] / rad[1], u[2] / rad[2]).normalize();
    out.push({ p: [c[0] + u[0] * rad[0], c[1] + u[1] * rad[1], c[2] + u[2] * rad[2]], q: T.Q().setFromUnitVectors(Z, nrm), s: [size, size, size * 0.4], ...extra });
  }
}

/* 3x5 letters for the answer tiles and 5x5 category icons for the quiz wheel */
const LETTERS = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'], B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['.##', '#..', '#..', '#..', '.##'], D: ['##.', '#.#', '#.#', '#.#', '##.'],
};
const QMARK = ['.###.', '#...#', '....#', '...#.', '..#..', '..#..', '.....', '..#..'];
const ICONS = [
  ['..##.', '..#.#', '..#..', '###..', '###..'],
  ['#.#.#', '#####', '#...#', '#####', '#.#.#'],
  ['..#..', '.###.', '#####', '.###.', '.#.#.'],
];

/* 5x7 glyphs for engraved years and «СЕЙЧАС» / «NOW»; the zero carries a slash like the monolith word */
const FONT = {
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'], 2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'], 6: ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  С: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'], Е: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  Й: ['.#.#.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '#...#'], Ч: ['#...#', '#...#', '#...#', '.####', '....#', '....#', '....#'],
  А: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'], O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
};
/* text of cubes in the XY plane, centred at (cx, cy), protruding at z */
function engrave(out, text, cx, cy, z, pitch, extra = {}) {
  const chars = [...text], cols = chars.length * 6 - 1;
  chars.forEach((ch, ci) => FONT[ch].forEach((row, r) => [...row].forEach((px, c) => {
    if (px === '#') out.push({ p: [cx + (ci * 6 + c - (cols - 1) / 2) * pitch, cy + (3 - r) * pitch, z], s: [pitch * 0.9, pitch * 0.9, pitch * 1.4], ...extra });
  })));
}

/* a Guessverse-sized system: gateway, 12 services, a queue and 2 databases; depth = order of power-on from the gateway */
function cityLayout() {
  const B = [{ x: 0, z: 7.5, w: 3, d: 2, h: 3, depth: 0, type: 'gw' }];
  [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].forEach((x, i) => B.push({ x, z: 3.5, w: 2, d: 2, h: 2 + 1.5 * hash(i + 1), depth: 1, type: 'svc' }));
  B.push({ x: 0, z: 0.5, w: 17, d: 1, h: 0.5, depth: 2, type: 'queue' });
  [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].forEach((x, i) => B.push({ x, z: -2.5, w: 2, d: 2, h: 1.5 + 1.5 * hash(i + 9), depth: 3, type: 'svc' }));
  [-4, 4].forEach((x) => B.push({ x, z: -6.5, w: 2.8, d: 2.8, h: 3.2, depth: 4, type: 'db' }));
  const E = [];
  for (let i = 1; i <= 6; i++) E.push([[0, 7.5], [B[i].x, B[i].z], 1]);
  for (let i = 1; i <= 6; i++) E.push([[B[i].x, B[i].z], [B[i].x, 0.5], 2]);
  for (let i = 8; i <= 13; i++) E.push([[B[i].x, 0.5], [B[i].x, B[i].z], 3]);
  for (let i = 8; i <= 13; i++) E.push([[B[i].x, B[i].z], [B[i].x < 0 ? -4 : 4, -6.5], 4]);
  return { B, E };
}
/* modules of every block (shells, strips, DB hoops, queue tray), connector rods at y 0.35 and one traffic cube per edge;
   layer = the row of the monolith page's «how I build» list the block belongs to: 0 data, 1 API, 2 queues */
const CITY_LAYER = { db: 0, gw: 1, svc: 1, queue: 2 };
function cityItems(T, items) {
  const { B, E } = cityLayout(), P = 0.5;
  B.forEach((b, bi) => {
    const layer = CITY_LAYER[b.type], base = { kind: 'blk', bi, depth: b.depth, layer };
    if (b.type === 'db') {
      for (let lv = 0; lv < 7; lv++) {
        const tmp = [];
        hoop(tmp, 0.25 + lv * 0.45, 1.3, 0.4, 0.38, 0.32, { ...base, j: lv, ny: 7, top: lv === 6, g: lv % 2 ? 0 : 0.05 });
        tmp.forEach((it) => { it.p[0] += b.x; it.p[2] += b.z; items.push(it); });
      }
      for (let x = -0.9; x <= 0.91; x += 0.45) for (let z = -0.9; z <= 0.91; z += 0.45) if (Math.hypot(x, z) < 1.1) items.push({ p: [b.x + x, 0.25 + 6 * 0.45, b.z + z], s: [0.4, 0.16, 0.4], ...base, j: 6, ny: 7, top: true });
      return;
    }
    if (b.type === 'queue') {
      for (let x = -8.25; x <= 8.26; x += 0.5) {
        items.push({ p: [x, 0.15, b.z], s: [0.46, 0.26, 0.9], ...base, j: 0, ny: 1, top: true });
        for (const sz of [-0.55, 0.55]) items.push({ p: [x, 0.42, b.z + sz], s: [0.46, 0.3, 0.12], ...base, j: 0, ny: 1 });
      }
      for (let k = 0; k < 8; k++) items.push({ p: [0, 0.42, b.z], s: [0.7, 0.24, 0.6], kind: 'qmsg', k, depth: b.depth, layer });
      return;
    }
    const nx = Math.round(b.w / P), nz = Math.round(b.d / P), ny = Math.round(b.h / P);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      if (i > 0 && i < nx - 1 && k > 0 && k < nz - 1 && j < ny - 1) continue;
      items.push({ p: [b.x + (i - (nx - 1) / 2) * P, 0.25 + j * P, b.z + (k - (nz - 1) / 2) * P], s: [0.46, 0.46, 0.46], ...base, j, ny, top: j === ny - 1 });
    }
    for (let i = 0; i < nx; i++) items.push({ p: [b.x + (i - (nx - 1) / 2) * P, 0.25 + (ny - 1.5) * P, b.z + b.d / 2 + 0.03], s: [0.38, 0.1, 0.06], kind: 'strip', bi, depth: b.depth, layer, j: ny - 1, ny });
    if (b.type === 'gw') for (let j = 0; j < 3; j++) items.push({ p: [b.x, 0.25 + (ny + j) * P, b.z], s: [0.4 - j * 0.08, 0.4, 0.4 - j * 0.08], kind: 'beacon', bi, depth: 0, layer, j: ny + j, ny: ny + 3 });
  });
  E.forEach(([a, b, depth], ei) => {
    T.rods(items, [a[0], 0.35, a[1]], [b[0], 0.35, b[1]], 0.35, 0.14, { kind: 'link', ei, depth });
    items.push({ p: [0, 0, 0], s: [0.3, 0.3, 0.3], kind: 'pulse', ei, a, b, ph: hash(ei * 3 + 1) });
  });
  return { B, E };
}
const easeBack = (x) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);

/* ---------- objects ---------- */

export const OBJECTS = {
  'bci-samara': [
    {
      name: 'Нейрочип',
      picked: true,
      note: 'Крупный чип из плит: подложка с бортиком, кристалл из мелких пикселей, по 13 ножек с каждой стороны, веер дорожек под 45°, метка первого вывода, микросхемы и конденсаторы по диагоналям. Импульсы сходятся по дорожкам от ножек к кристаллу, кристалл принимает сигнал, и по его пикселям расходится волна.',
      view: { yaw: -0.5, pitch: 0.62 },
      build(THREE, opts = {}) {
        const items = [];
        slabGrid(items, 20, 20, 1.0, 0, [0.93, 0.5, 0.93], { kind: 'sub' });
        slabGrid(items, 7, 7, 0.95, 0.72, [0.88, 0.66, 0.88], { kind: 'die' });
        for (let i = 0; i < 16; i++) for (let k = 0; k < 16; k++) {
          const x = (i - 7.5) * 0.4, z = (k - 7.5) * 0.4;
          items.push({ p: [x, 1.2, z], s: [0.34, 0.26, 0.34], kind: 'px', rn: Math.max(Math.abs(x), Math.abs(z)) / 3.0, bit: hash(i * 7 + k * 13) > 0.55 ? 1 : 0, pin1: i < 2 && k < 2 });
        }
        const PIN = 13, MID = (PIN - 1) / 2;
        for (let side = 0; side < 4; side++) {
          const a = (side * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a), tr = (x, z) => [x * c - z * s, x * s + z * c];
          for (let j = 0; j < 40; j++) {
            const [x, z] = tr(9.8, (j - 19.5) * 0.5);
            items.push({ p: [x, 0.42, z], r: [0, -a, 0], s: [0.3, 0.32, 0.44], kind: 'rim' });
          }
          for (let j = 0; j < PIN; j++) {
            const zj = (j - MID) * 1.3, ph = hash(side * 17 + j);
            for (const [x, y, sx, sy] of [[10.25, 0, 0.9, 0.3], [10.85, 0, 0.5, 0.3], [11.15, -0.6, 0.3, 1.0], [11.15, -1.25, 0.42, 0.3]]) {
              const [px, pz] = tr(x, zj);
              items.push({ p: [px, y, pz], r: [0, -a, 0], s: [sx, sy, 0.42], kind: 'pin', ph });
            }
            const zs = (j - MID) * 0.42, xa = 3.75, pts = [];
            for (let x = 3.45; x < xa; x += 0.3) pts.push([x, zs]);
            const n = Math.round(Math.abs(zj - zs) / 0.3);
            for (let k = 0; k <= n; k++) pts.push([xa + k * 0.3, zs + (n ? ((zj - zs) * k) / n : 0)]);
            for (let x = xa + n * 0.3 + 0.3; x < 9.5; x += 0.3) pts.push([x, zj]);
            pts.forEach(([x, z], k) => {
              const [px, pz] = tr(x, z);
              items.push({ p: [px, 0.32, pz], s: [0.26, 0.12, 0.26], kind: 'trace', din: 1 - k / pts.length, ph });
            });
            const [vx, vz] = tr(9.5, zj);
            items.push({ p: [vx, 0.36, vz], s: [0.42, 0.16, 0.42], kind: 'pin', ph });
          }
        }
        items.push({ p: [-8.7, 0.45, -8.7], s: [0.8, 0.35, 0.8], h: 0.9, kind: 'mark' });
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          slabGrid(items, 3, 3, 0.36, 0.5, [0.32, 0.4, 0.32], { kind: 'smd' }, sx * 4.7, sz * 4.7);
          for (let k = 0; k < 4; k++) for (const e of [-1, 1]) items.push({ p: [sx * 4.7 + (k - 1.5) * 0.3, 0.38, sz * 4.7 + e * 0.68], s: [0.14, 0.12, 0.3], g: 0.1, kind: 'smd' });
          for (const d of [6.1, 7.3, 8.3]) {
            if (sx < 0 && sz < 0 && d > 8) continue;
            items.push({ p: [sx * d, 0.46, sz * d], s: [0.66, 0.34, 0.4], kind: 'smd' });
            for (const e of [-1, 1]) items.push({ p: [sx * d + e * 0.42, 0.46, sz * d], s: [0.2, 0.4, 0.44], g: 0.15, kind: 'smd' });
          }
        }
        return assemble(THREE, opts, items, {
          frame: (t) => ({ rip: fract(t * 0.45 + 0.06), base: t * 0.45 }),
          mod(it, o, t, c) {
            switch (it.kind) {
              case 'trace': o.h = 0.1 + 1.1 * bell(it.din - fract(c.base + it.ph * 0.12), 0.06); break;
              case 'pin': o.g = 0.7 * bell(fract(c.base + it.ph * 0.12), 0.05); break;
              case 'px': {
                const w = bell(it.rn - c.rip * 3, 0.16);
                o.h = 0.28 + 0.25 * it.bit + 1.0 * w + (it.pin1 ? 0.5 : 0); o.p.y += 0.1 * w;
                break;
              }
              case 'die': o.h = 0.45 + 0.45 * bell(c.rip, 0.06); break;
              case 'mark': o.h = 0.7 + 0.3 * Math.sin(t * 2); break;
              default:
            }
          },
        });
      },
    },
  ],

  traumagaze: [
    {
      name: 'Глаз из пластин',
      picked: true,
      note: 'Глазное яблоко из плотной россыпи мелких пластин. Радужка из восьми колец: тёмный лимб снаружи, светлый воротничок, редкие крипты. Глаз спокойно переводит взгляд раз в несколько секунд и изредка делает едва заметные микросаккады, зрачок медленно дышит. Наведите курсор — глаз посмотрит на него.',
      view: { yaw: -0.45, pitch: 0.12 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [], R = 8, CAP = 0.77, N = 3600, Z = T.V(0, 0, 1);
        for (let i = 0; i < N; i++) {
          const y = 1 - (2 * (i + 0.5)) / N, rr = Math.sqrt(1 - y * y), a = i * 2.39996;
          const n = T.V(Math.cos(a) * rr, y, Math.sin(a) * rr);
          if (n.z > CAP) continue;
          items.push({ p: [n.x * R, n.y * R, n.z * R], q: T.Q().setFromUnitVectors(Z, n), s: [0.47, 0.47, 0.22 + 0.3 * hash(i)], kind: 0, n: [n.x, n.y, n.z] });
        }
        const z0 = R * CAP - 0.1, RING_H = [0.9, 0.82, 0.72, 0.98, 0.6, 0.5, 0.38, 0.05], K = 96;
        for (let ring = 0; ring < 8; ring++) {
          const rr = 1.95 + ring * 0.4;
          for (let k = 0; k < K; k++) {
            const a = (k / K) * TAU + ring * 0.03 + (hash(ring * 97 + k) - 0.5) * 0.03, v = hash(ring * 31 + k * 7), crypt = ring > 0 && ring < 7 && v > 0.9;
            items.push({ p: [rr * Math.cos(a), rr * Math.sin(a), z0 + 0.35 * (1 - rr / 4.9) + (ring === 3 ? 0.12 : 0) + 0.06 * hash(k + ring * 11)],
              r: [0, 0, a], s: [0.38 + 0.14 * v, (TAU * rr / K) * 0.66, crypt ? 0.12 : 0.26],
              h: RING_H[ring] * (0.75 + 0.5 * hash(ring * 5 + k * 3)) * (crypt ? 0.35 : 1), g: ring === 3 ? 0.2 : 0, kind: 1, ring, a });
          }
        }
        for (let x = -1.75; x <= 1.76; x += 0.35) for (let y = -1.75; y <= 1.76; y += 0.35) {
          if (Math.hypot(x, y) > 1.85) continue;
          for (const dz of [0.22, -0.2]) items.push({ p: [x, y, z0 + dz], s: [0.31, 0.31, 0.31], h: 1.15, kind: 2 });
        }
        const FIX = [[0.3, 0.16], [-0.26, 0.2], [0.24, -0.22], [-0.18, -0.14], [0.04, 0.26]];
        const look = { x: 0, y: 0 }, q = T.Q();
        return assemble(THREE, opts, items, {
          frame(t, p) {
            const dwell = 3.8, n = Math.floor(t / dwell), f = t / dwell - n, L = FIX.length;
            const cur = FIX[imod(n, L)], prev = FIX[imod(n - 1, L)], e = smooth(0, 0.14, f);
            let yaw = prev[0] + (cur[0] - prev[0]) * e, pitch = prev[1] + (cur[1] - prev[1]) * e;
            if (Math.abs(p.x) + Math.abs(p.y) > 0.02) { yaw = 0.5 * p.x; pitch = 0.4 * p.y; }
            const m = Math.floor(t / 1.9), fm = smooth(0, 0.25, t / 1.9 - m);
            yaw += ((hash(m * 3 - 3) - 0.5) + (hash(m * 3) - hash(m * 3 - 3)) * fm) * 0.012;
            pitch += ((hash(m * 3 - 2) - 0.5) + (hash(m * 3 + 1) - hash(m * 3 - 2)) * fm) * 0.012;
            look.x += (yaw - look.x) * 0.12; look.y += (pitch - look.y) * 0.12;
            const d = clamp(0.62 + 0.18 * Math.sin(t * 0.45) + 0.04 * Math.sin(t * 1.3), 0.35, 0.95);
            return { q: T.qe(-look.y, look.x, 0, 'XYZ', q), d, wave: t * 0.9 };
          },
          mod(it, o, t, c) {
            if (it.kind === 0) {
              const off = 0.22 * Math.pow(0.5 + 0.5 * Math.sin(c.wave - it.n[1] * 3 - it.n[0] * 2), 8);
              o.p.x += it.n[0] * off; o.p.y += it.n[1] * off; o.p.z += it.n[2] * off;
              o.h = 0.35 * off;
            } else if (it.kind === 1) {
              const pull = 1 - (1 - (0.5 + 0.5 * c.d)) * (1 - it.ring / 8);
              o.p.x *= pull; o.p.y *= pull;
              o.h = it.h + 0.25 * (1 - c.d) * (it.ring < 4 ? 1 : 0.3) + 0.2 * bell(wrap(it.a / TAU - t * 0.08 + it.ring * 0.04), 0.05);
            } else {
              o.p.x *= c.d; o.p.y *= c.d;
              o.h = 0.95 + 0.3 * (1 - c.d);
            }
            T.turn(o, 0, 0, 0, c.q);
          },
        });
      },
    },
  ],

  'limb-function': [
    {
      name: 'Человек в шаге',
      picked: true,
      note: 'Человек из колец-пластин в анатомических пропорциях идёт по полу из плиток. Пол уплывает назад ровно со скоростью опорной стопы и растворяется к краям, поэтому стопа стоит на плитке без проскальзывания. Опорная нога почти прямая, высота таза выводится из длины ног. Шаг собран по фазам: удар пяткой, перекат, отрыв носка, перенос ноги; колени считаются обратной кинематикой, таз поворачивается, руки идут навстречу ногам, высота корпуса меняется плавно. На суставах горят ключевые точки, вокруг рамка детекции.',
      view: { yaw: -0.3, pitch: 0.06 },
      build(THREE, opts = {}) {
        const T = tools(THREE), V = T.V, items = [], STEP = 0.2;
        const B = { pelvis: 0, torso: 1, head: 2, thR: 3, shR: 4, ftR: 5, thL: 6, shL: 7, ftL: 8, uaR: 9, faR: 10, hdR: 11, uaL: 12, faL: 13, hdL: 14 };
        const UPB = new Set([B.pelvis, B.torso, B.head]);
        const LEN = { th: 3.9, sh: 3.7, ua: 2.9, fa: 2.5, torso: 5.0 };
        const TC = 1.35, DUTY = 0.62, S = 5.8, A0 = 2.6, LIFT = 0.7, ANK = 0.4, LF = 1.15, BELT = S / (DUTY * TC);
        const limb = (b, L, rad, extra = {}) => {
          const n = Math.max(3, Math.round(L / 0.26)), sgn = UPB.has(b) ? 1 : -1;
          for (let j = 0; j < n; j++) {
            const u = (j + 0.5) / n, [rx, rz] = rad(u), ring = [];
            ellipse(ring, 0, sgn * u * L, 0, rx, rz, STEP, (L / n) * 0.82, 0.14);
            ring.forEach((it) => { it.kind = 'body'; it.b = b; Object.assign(it, extra); items.push(it); });
          }
        };
        limb(B.pelvis, 1.3, (u) => [0.72 + 0.08 * Math.sin(u * Math.PI), 1.12 + 0.1 * Math.sin(u * Math.PI)]);
        limb(B.torso, LEN.torso, (u) => {
          const w = 0.98 + 0.42 * smooth(0.25, 0.75, u) - 0.5 * smooth(0.88, 1, u), d = 0.6 + 0.22 * bell(u - 0.62, 0.25) - 0.15 * smooth(0.88, 1, u);
          return [d, w];
        });
        for (let j = 0; j < 4; j++) ellipse(items, 0, LEN.torso + 0.15 + j * 0.2, 0, 0.32, 0.34, STEP, 0.17, 0.12, { kind: 'body', b: B.torso });
        blob(T, items, [0.12, LEN.torso + 1.65, 0], [0.86, 1.06, 0.76], 260, 0.2, { kind: 'body', b: B.torso });
        for (const [th, sh, ft] of [[B.thR, B.shR, B.ftR], [B.thL, B.shL, B.ftL]]) {
          limb(th, LEN.th, (u) => { const r = 0.64 - 0.24 * u; return [r, r * 0.94]; });
          limb(sh, LEN.sh, (u) => { const r = 0.4 + 0.1 * bell(u - 0.28, 0.22) - 0.12 * u; return [r, r * 0.9]; });
          blob(T, items, [0.42, -0.14, 0], [0.8, 0.24, 0.34], 90, 0.18, { kind: 'body', b: ft });
        }
        for (const [ua, fa, hd] of [[B.uaR, B.faR, B.hdR], [B.uaL, B.faL, B.hdL]]) {
          blob(T, items, [0, 0.1, 0], [0.5, 0.5, 0.48], 60, 0.2, { kind: 'body', b: ua });
          limb(ua, LEN.ua, (u) => { const r = 0.4 - 0.08 * u; return [r, r * 0.92]; });
          limb(fa, LEN.fa, (u) => { const r = 0.33 - 0.1 * u; return [r, r * 0.88]; });
          blob(T, items, [0, -0.5, 0], [0.2, 0.5, 0.32], 60, 0.16, { kind: 'body', b: hd });
        }
        const KP = [[B.torso, 1, 0], [B.uaR, 0, 1], [B.faR, 0, 1], [B.hdR, 0, 1], [B.uaL, 0, -1], [B.faL, 0, -1], [B.hdL, 0, -1],
          [B.thR, 0, 1], [B.shR, 0, 1], [B.ftR, 0, 1], [B.thL, 0, -1], [B.shL, 0, -1], [B.ftL, 0, -1]];
        KP.forEach(([b, top, side], k) => items.push({ p: [0, 0, 0], s: [0.34, 0.34, 0.34], h: 1.1, kind: 'kp', b, top, side, k }));
        /* the detection frame stands just past the front edge of the walkway, between the walker and the viewer */
        const X0 = -5.2, X1 = 5.8, Y0 = -0.6, Y1 = 17.8, CL = 2.4, FZ = 3.8;
        for (const [x, y, dx, dy] of [[X0, Y0, 1, 1], [X1, Y0, -1, 1], [X0, Y1, 1, -1], [X1, Y1, -1, -1]]) {
          T.rods(items, [x, y, FZ], [x + dx * CL, y, FZ], 0.4, 0.24, { kind: 'frame' });
          T.rods(items, [x, y, FZ], [x, y + dy * CL, FZ], 0.4, 0.24, { kind: 'frame' });
        }
        const BL = 20;
        for (let i = 0; i < 40; i++) for (let k = 0; k < 14; k++) {
          const z = (k - 6.5) * 0.5;
          items.push({ p: [0, -0.1, z], s: [0.47, 0.2, 0.47], kind: 'belt', x0: i * 0.5, zf: 1 - smooth(1.6, 3.4, Math.abs(z)) });
        }
        const A = Array.from({ length: 15 }, () => V()), QB = Array.from({ length: 15 }, () => T.Q());
        const UP = V(0, 1, 0), DOWN = V(0, -1, 0), FWD = V(1, 0, 0), dir = V(), tmp = V(), qt = T.Q(), hip = V(), ank = V();
        const foot = { x: 0, y: 0, pitch: 0 };
        /* ankle position and foot pitch over one cycle; p = 0 is heel strike */
        const footAt = (p) => {
          if (p < DUTY) {
            const s = p / DUTY, x = A0 - S * s, strike = 0.25 * (1 - smooth(0, 0.15, s)), rise = -0.6 * smooth(0.62, 1, s);
            foot.pitch = strike + rise;
            if (rise < 0) { foot.x = x + LF - LF * Math.cos(rise); foot.y = ANK - LF * Math.sin(rise); }
            else { foot.x = x; foot.y = ANK + 0.25 * strike; }
          } else {
            const w = (p - DUTY) / (1 - DUTY), e = smooth(0, 1, w), xs = A0 - S + LF - LF * Math.cos(-0.6), ys = ANK - LF * Math.sin(-0.6);
            foot.x = xs + (A0 - xs) * e;
            foot.y = ys + (ANK + 0.0625 - ys) * e + LIFT * Math.sin(Math.PI * Math.pow(w, 0.8));
            foot.pitch = -0.6 + 0.85 * smooth(0.1, 1, w);
          }
          return foot;
        };
        /* pelvis height from the legs: each foot near the ground asks for a hip height that keeps its knee at ~11 deg
           (more at loading response); a weighted soft minimum blends the requests so the height never jumps */
        const dK = (k) => Math.sqrt(LEN.th * LEN.th + LEN.sh * LEN.sh + 2 * LEN.th * LEN.sh * Math.cos((k * Math.PI) / 180));
        const hipHeight = (p0) => {
          let num = 0, den = 0;
          for (const off of [0, 0.5]) {
            const q = fract(p0 + off), st = q < DUTY, s = st ? q / DUTY : 0, f = footAt(q), dT = dK(11 + 6 * bell(s - 0.12, 0.1));
            const c = f.y + Math.sqrt(Math.max(0, dT * dT - f.x * f.x)), w = (st ? 1 - smooth(0.85, 1, s) : smooth(0.8, 1, (q - DUTY) / (1 - DUTY))) + 1e-6;
            num += w * Math.exp(-(c - 7) / 0.06); den += w;
          }
          return 7 - 0.06 * Math.log(num / den) + 0.25;
        };
        const ctx = {};
        return assemble(THREE, opts, items, {
          frame(t) {
            const p0 = fract(t / TC), tw = 0.11 * Math.cos(TAU * p0);
            const h = hipHeight(p0);
            A[B.pelvis].set(0, h, 0); T.qe(0, tw, 0, 'XYZ', QB[B.pelvis]);
            [[B.thR, B.shR, B.ftR, 1, 0], [B.thL, B.shL, B.ftL, -1, 0.5]].forEach(([th, sh, ft, side, off]) => {
              const f = footAt(fract(p0 + off));
              hip.set(0, -0.25, side * 0.62).applyQuaternion(QB[B.pelvis]).add(A[B.pelvis]);
              ank.set(f.x, f.y, hip.z);
              const vx = ank.x - hip.x, vy = ank.y - hip.y, d = Math.min(Math.hypot(vx, vy), LEN.th + LEN.sh - 1e-3);
              const base = Math.atan2(vx, -vy), g = Math.acos(clamp((LEN.th * LEN.th + d * d - LEN.sh * LEN.sh) / (2 * LEN.th * d), -1, 1));
              const tA = base + g;
              A[th].copy(hip); QB[th].setFromUnitVectors(DOWN, dir.set(Math.sin(tA), -Math.cos(tA), 0));
              A[sh].copy(hip).addScaledVector(dir, LEN.th);
              QB[sh].setFromUnitVectors(DOWN, dir.set(ank.x - A[sh].x, ank.y - A[sh].y, 0).normalize());
              A[ft].copy(ank); QB[ft].setFromUnitVectors(FWD, dir.set(Math.cos(f.pitch), Math.sin(f.pitch), 0));
            });
            T.qe(0, -tw * 1.3, 0, 'XYZ', qt);
            QB[B.torso].setFromUnitVectors(UP, dir.set(Math.sin(0.06), Math.cos(0.06), 0)).premultiply(qt);
            A[B.torso].set(0, h + 0.6, 0);
            const sb = tmp.set(0, LEN.torso - 0.45, 0).applyQuaternion(QB[B.torso]).add(A[B.torso]);
            [[B.uaR, B.faR, B.hdR, 1, -1], [B.uaL, B.faL, B.hdL, -1, 1]].forEach(([ua, fa, hd, side, sg]) => {
              const sw = sg * 0.34 * Math.cos(TAU * (p0 - 0.05)), elb = 0.2 + 0.28 * (0.5 + 0.5 * Math.sin(Math.max(-1, Math.min(1, sw / 0.34)) * Math.PI / 2));
              A[ua].set(0, 0, side * 1.28).applyQuaternion(qt).add(sb);
              QB[ua].setFromUnitVectors(DOWN, dir.set(Math.sin(sw), -Math.cos(sw), 0)); A[fa].copy(A[ua]).addScaledVector(dir, LEN.ua);
              QB[fa].setFromUnitVectors(DOWN, dir.set(Math.sin(sw + elb), -Math.cos(sw + elb), 0)); A[hd].copy(A[fa]).addScaledVector(dir, LEN.fa);
              QB[hd].copy(QB[fa]);
            });
            ctx.shift = (t * BELT) % BL;
            return ctx;
          },
          mod(it, o, t, c) {
            switch (it.kind) {
              case 'body': o.p.applyQuaternion(QB[it.b]).add(A[it.b]); o.q.premultiply(QB[it.b]); break;
              case 'kp':
                if (it.top) o.p.set(0, LEN.torso + 0.4, 0).applyQuaternion(QB[it.b]).add(A[it.b]);
                else o.p.copy(A[it.b]);
                o.p.z += it.side * 0.75; o.p.x += 0.1;
                o.h = 0.85 + 0.3 * Math.sin(t * 3 + it.k);
                break;
              case 'belt': {
                const x = imod(it.x0 - c.shift, BL) - BL / 2;
                o.p.x = x;
                o.s.multiplyScalar(it.zf * (1 - smooth(4, BL / 2, Math.abs(x))));
                break;
              }
              case 'frame': o.g = 0.5 + 0.2 * Math.sin(t * 2); break;
              default:
            }
          },
        });
      },
    },
    {
      name: 'Человек из «Монолита»',
      note: 'Фигура, которая сейчас стоит в «Монолите»: шагающий скелет из кубов с горящими суставами и уголками рамки детекции. Перенесена без изменений.',
      view: { yaw: -0.3, pitch: 0.04 },
      build(THREE, opts = {}) {
        return buildReference(THREE, 'limb-function', opts);
      },
    },
  ],

  'industrial-ids': [
    {
      name: 'Межсетевой экран в сети цеха',
      picked: true,
      note: 'Слева шкафы контроллеров цеха, справа сервер диспетчерской, между ними стена межсетевого экрана с контрфорсами и тремя шлюзами в рамках. Пакеты-плитки идут по линиям с бортиками. В шлюзе сканер проверяет каждый пакет: обычный проходит, вредоносный раскаляется, шлюз вспыхивает, пакет разлетается на модули.',
      view: { yaw: -0.62, pitch: 0.42 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [], LANES = [-4.5, 0, 4.5], K = 3, PER = 6;
        slabGrid(items, 34, 16, 1.0, -0.5, [0.94, 0.2, 0.94], { kind: 'ground' });
        LANES.forEach((z, lane) => {
          for (let x = -12; x <= 12.01; x += 0.45) items.push({ p: [x, 0, z], s: [0.36, 0.14, 1.3], kind: 'track', lane });
          for (const sz of [-0.85, 0.85]) T.rods(items, [-12.6, 0.25, z + sz], [12.6, 0.25, z + sz], 0.6, 0.18, { kind: 'edge' });
          for (let l = 0; l < 7; l++) {
            slabGrid(items, 3, 3, 0.62, 0.35 + l * 0.6, [0.58, 0.52, 0.58], { kind: 'plc' }, -14.6, z);
            items.push({ p: [-13.62, 0.35 + l * 0.6, z - 0.4], s: [0.12, 0.2, 0.2], kind: 'led', lane, l });
            items.push({ p: [-13.62, 0.35 + l * 0.6, z + 0.3], s: [0.1, 0.1, 0.5], kind: 'plc' });
          }
          for (let k = 0; k < 7; k++) for (let j = 0; j < 2; j++) items.push({ p: [0, 1.72, z + (k - 3) * 0.28], s: [0.5 - j * 0.2, 0.1, 0.24], kind: 'scan', lane });
        });
        for (let l = 0; l < 14; l++) {
          slabGrid(items, 3, 18, 0.5, 0.3 + l * 0.48, [0.46, 0.42, 0.46], { kind: 'srv' }, 14.9, 0);
          for (let k = 0; k < 18; k++) if (k % 3 !== 2) items.push({ p: [14.1, 0.3 + l * 0.48, (k - 8.5) * 0.5], s: [0.08, 0.12, 0.26], kind: 'srvled', l, k });
        }
        for (let j = 0; j < 20; j++) for (let k = -15; k <= 15; k++) {
          const y = 0.25 + j * 0.45, z = k * 0.45;
          let lane = -1, gd = 99;
          LANES.forEach((lz, li) => { const d = Math.hypot(z - lz, y - 1); if (d < gd) { gd = d; lane = li; } });
          if (Math.abs(z - LANES[lane]) < 1.1 && y < 2.2) continue;
          items.push({ p: [0, y, z], s: [0.55, 0.41, 0.41], kind: 'wall', lane, gd });
        }
        for (const z of [-7.3, -2.25, 2.25, 7.3]) for (let l = 0; l < 10; l++) for (const dx of [-0.75, 0.75]) items.push({ p: [dx, 0.4 + l * 0.9, z], s: [0.7, 0.84, 0.9], kind: 'pier' });
        LANES.forEach((lz, lane) => {
          for (let y = 0.2; y < 2.3; y += 0.3) for (const sz of [-1.15, 1.15]) items.push({ p: [0.32, y, lz + sz], s: [0.12, 0.26, 0.12], g: 0.2, kind: 'jamb', lane });
          for (let k = -4; k <= 4; k++) items.push({ p: [0.32, 2.3, lz + k * 0.27], s: [0.12, 0.12, 0.24], g: 0.2, kind: 'jamb', lane });
        });
        LANES.forEach((z, lane) => {
          for (let k = 0; k < K; k++) for (let i = 0; i < 27; i++) {
            const o3 = [(i % 3) - 1, (Math.floor(i / 3) % 3) - 1, Math.floor(i / 9) - 1];
            items.push({ p: [o3[0] * 0.32, 0.5 + o3[1] * 0.32, z + o3[2] * 0.32], s: [0.29, 0.29, 0.29], kind: 'pkt', lane, k, top: o3[1] > -1,
              dir: [o3[0] * 2 + hash(i + k * 8) - 0.5, 1.2 + o3[1] * 2 + hash(i + 3), o3[2] * 2 + hash(i + 7 + lane) - 0.5] });
          }
        });
        const P = Array.from({ length: LANES.length * K }, () => ({}));
        const alarm = [0, 0, 0], scanning = [0, 0, 0], ctx = {};
        return assemble(THREE, opts, items, {
          frame(t) {
            alarm.fill(0); scanning.fill(0);
            for (let lane = 0; lane < LANES.length; lane++) {
              for (let k = 0; k < K; k++) {
                const v = t / PER + k / K + lane * 0.13, u = fract(v), n = Math.floor(v), s = P[lane * K + k];
                s.u = u;
                s.x = u < 0.42 ? -12 + 12 * (u / 0.42) : u < 0.58 ? 0 : 12 * ((u - 0.58) / 0.42);
                s.bad = hash(n * 13 + lane * 5 + k * 3) < 0.28;
                s.scan = plateau(u, 0.42, 0.44, 0.56, 0.58);
                s.burst = s.bad ? clamp((u - 0.58) / 0.18) : 0;
                scanning[lane] = Math.max(scanning[lane], s.scan);
                if (s.bad) alarm[lane] = Math.max(alarm[lane], plateau(u, 0.5, 0.52, 0.66, 0.76));
              }
            }
            return ctx;
          },
          mod(it, o, t) {
            switch (it.kind) {
              case 'pkt': {
                const s = P[it.lane * K + it.k];
                if (!s.bad) {
                  if (it.top) { o.s.multiplyScalar(0); break; }
                  o.p.x += s.x; o.p.y -= 0.02;
                  o.s.multiplyScalar(smooth(0, 0.04, s.u) * (1 - smooth(0.94, 1, s.u)));
                  o.g = 0.2 + 0.55 * s.scan;
                  break;
                }
                if (s.u < 0.58) { o.p.x += s.x; o.h = 0.3 + 0.9 * s.scan; o.s.multiplyScalar(smooth(0, 0.04, s.u)); break; }
                const e = s.burst;
                o.p.x += it.dir[0] * 4 * e; o.p.y += it.dir[1] * 3.5 * e - 2 * e * e; o.p.z += it.dir[2] * 3 * e;
                o.s.multiplyScalar(1 - e);
                o.h = 1.25 * (1 - e);
                break;
              }
              case 'track': {
                let w = 0;
                for (let k = 0; k < K; k++) { const s = P[it.lane * K + k]; if (!s.bad || s.u < 0.58) w = Math.max(w, bell(it.p[0] - s.x, 0.8)); }
                o.g = 0.3 * w;
                break;
              }
              case 'scan': o.g = 0.1 + 0.9 * scanning[it.lane] * (0.6 + 0.4 * Math.sin(t * 18)); o.h = 1.0 * alarm[it.lane]; break;
              case 'jamb': o.g = 0.15 + 0.5 * scanning[it.lane]; o.h = 0.9 * alarm[it.lane]; break;
              case 'wall': o.h = 1.05 * alarm[it.lane] * clamp(1 - it.gd / 3.4); o.g = 0.08 * scanning[it.lane] * clamp(1 - it.gd / 2.5); break;
              case 'led': o.g = hash(Math.floor(t * 3) + it.lane * 7 + it.l) > 0.5 ? 0.6 : 0.08; break;
              case 'srvled': o.g = hash(Math.floor(t * 4) * 3 + it.l * 11 + it.k) > 0.55 ? 0.55 : 0.05; break;
              default:
            }
          },
        });
      },
    },
    {
      name: 'ПЛК за слоями щитов',
      note: 'Сцена развёрнута к зрителю, всё стоит на одной линии. Слева прилетает красный пакет из 64 кубов, по полу светится его путь. Четыре щита — тонкие светящиеся рамки с полупрозрачной решёткой — стоят друг за другом с большим шагом, за ними ПЛК. Пакет пробивает щиты по очереди: от удара расходятся раскалённые трещины, центр щита вылетает, от пакета откалываются куски. Четвёртый щит держит: трещины и вспышка, пакет рассыпается, ПЛК поднимает тревогу. Потом щиты собираются заново.',
      view: { yaw: 0.85, pitch: 0.3 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [], Y0 = 3.2, LX = [-9, -6, -3, 0], HIT = [0.24, 0.35, 0.46, 0.58], PX = 4.4;
        for (let x = -20; x <= 7.01; x += 0.5) items.push({ p: [x, -0.15, 0], s: [0.4, 0.12, 0.9], kind: 'path', x });
        const RAYS = [0.4, 1.35, 2.3, 3.4, 4.4, 5.5];
        LX.forEach((x, l) => {
          for (let z = -3.6; z <= 3.61; z += 0.4) for (const y of [0, 6.6]) items.push({ p: [x, y, z], s: [0.32, 0.32, 0.36], kind: 'edge', l });
          for (let y = 0.4; y < 6.6; y += 0.4) for (const z of [-3.6, 3.6]) items.push({ p: [x, y, z], s: [0.32, 0.36, 0.32], kind: 'edge', l });
          for (const z of [-3.6, 3.6]) for (const dx of [-0.6, 0.6]) items.push({ p: [x + dx, -0.05, z], s: [0.5, 0.2, 0.5], kind: 'foot' });
          for (let z = -3.2; z <= 3.21; z += 0.4) for (let y = 0.4; y < 6.3; y += 0.4) {
            const d = Math.hypot(z, y - Y0), ang = Math.atan2(y - Y0, z);
            let ray = 9;
            for (const ra of RAYS) ray = Math.min(ray, Math.abs(wrap((ang - ra - l) / TAU) * TAU));
            items.push({ p: [x, y, z], s: [0.08, 0.32, 0.32], g: 0.05, kind: 'pane', l, d, tz: z / (d || 1), ty: (y - Y0) / (d || 1),
              crack: ray < 0.2 && d < 3.4 && d > 0.6, rot: [hash(y * 7 + z) - 0.5, hash(y + z * 5 + l) - 0.5] });
          }
        });
        for (let x = PX - 1; x <= PX + 1.01; x += 0.5) for (let z = -3; z <= 3.01; z += 0.5) items.push({ p: [x, 0, z], s: [0.46, 0.4, 0.46], kind: 'rail' });
        for (let i = 0; i < 12; i++) {
          const z = -2.75 + i * 0.5, io = i > 3;
          for (let l = 0; l < 10; l++) items.push({ p: [PX, 0.45 + l * 0.48, z], s: [2.4, 0.44, 0.46], kind: 'mod' });
          if (io) for (let l = 0; l < 8; l++) {
            items.push({ p: [PX - 1.25, 0.9 + l * 0.48, z - 0.11], s: [0.12, 0.14, 0.14], kind: 'led', i, l });
            items.push({ p: [PX - 1.25, 0.9 + l * 0.48, z + 0.11], s: [0.14, 0.18, 0.18], kind: 'term' });
          }
        }
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) items.push({ p: [PX - 1.25, 3.4 + j * 0.27, -2.2 + i * 0.27], s: [0.1, 0.24, 0.24], kind: 'disp', i, j });
        for (let z = -3.2; z <= 3.21; z += 0.4) items.push({ p: [PX - 1.3, 5.3, z], s: [0.14, 0.2, 0.32], kind: 'alarm' });
        for (let i = 0; i < 64; i++) {
          const v = [(i % 4) - 1.5, (Math.floor(i / 4) % 4) - 1.5, Math.floor(i / 16) - 1.5];
          const outer = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) > 1;
          items.push({ p: [v[0] * 0.4, Y0 + v[1] * 0.4, v[2] * 0.4], s: [0.36, 0.36, 0.36], h: 1.15, kind: 'pkt', lose: outer ? Math.floor(hash(i * 3 + 1) * 3) : 3,
            dir: [-0.6 - hash(i + 5), v[1] * 0.6 + hash(i + 2) * 0.9, v[2] * 0.9 + hash(i) - 0.5], spin: [hash(i + 9) * 9, hash(i + 11) * 9] });
        }
        const xAt = (c) => {
          if (c < HIT[0]) return -19 + (19 + LX[0] - 0.8) * (c / HIT[0]);
          for (let l = 0; l < 3; l++) if (c < HIT[l + 1]) return LX[l] - 0.8 + (LX[l + 1] - LX[l]) * ((c - HIT[l]) / (HIT[l + 1] - HIT[l]));
          return LX[3] - 0.8;
        };
        const qs = T.Q(), ctx = { crack: [0, 0, 0, 0] };
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 9 + 0.6), back = 1 - smooth(0.86, 0.97, c);
            for (let l = 0; l < 4; l++) ctx.crack[l] = smooth(HIT[l], HIT[l] + 0.02, c) * back;
            ctx.c = c; ctx.x = xAt(c); ctx.flash = c > HIT[3] ? Math.exp(-(c - HIT[3]) * 14) : 0;
            ctx.alarm = plateau(c, HIT[3], HIT[3] + 0.02, 0.82, 0.88);
            return ctx;
          },
          mod(it, o, t, c) {
            switch (it.kind) {
              case 'pane': {
                const since = c.c - HIT[it.l], cr = c.crack[it.l], hole = it.l < 3 ? clamp(1 - it.d / 1.4) * cr : 0;
                const ripple = since > 0 ? bell(it.d - since * 30, 0.7) * Math.exp(-since * 7) : 0;
                if (hole > 0) {
                  o.p.x += 2.4 * hole; o.p.y += it.ty * 1.8 * hole - 1.6 * hole * hole; o.p.z += it.tz * 1.8 * hole;
                  T.turn(o, o.p.x, o.p.y, o.p.z, T.qe(it.rot[0] * 3 * hole, it.rot[1] * 3 * hole, 0, 'XYZ', qs));
                }
                o.h = 1.1 * ripple + (it.crack ? 1.15 * cr : 0) + 0.6 * hole;
                o.g = 0.05 + 0.4 * ripple + (it.l === 3 ? 0.7 * c.flash : 0);
                break;
              }
              case 'edge': o.g = (it.l === 3 ? 0.45 : 0.28) + 0.6 * c.crack[it.l] * Math.exp(-Math.max(0, c.c - HIT[it.l]) * 10) + (it.l === 3 ? 0.8 * c.flash : 0); break;
              case 'path': { const done = c.x > it.x && c.c < HIT[3] + 0.1 ? 1 : 0; o.g = 0.05 + 0.6 * bell(it.x - c.x, 1.0) + 0.12 * done; break; }
              case 'pkt': {
                const loseT = HIT[it.lose];
                if (c.c < loseT) { o.p.x += c.x; o.s.multiplyScalar(smooth(0, 0.03, c.c)); break; }
                const e = clamp((c.c - loseT) / 0.18), x0 = LX[it.lose] - 0.8;
                o.p.x += x0 + it.dir[0] * 3.5 * e; o.p.y += it.dir[1] * 3 * e - 3.2 * e * e; o.p.z += it.dir[2] * 3.5 * e;
                T.turn(o, o.p.x, o.p.y, o.p.z, T.qe(it.spin[0] * e, it.spin[1] * e, 0, 'XYZ', qs));
                o.s.multiplyScalar(1 - e * e);
                o.h = 1.25 * (1 - e);
                break;
              }
              case 'led': o.g = c.alarm > 0.1 ? 0.8 * (Math.sin(t * 16) > 0 ? 1 : 0.1) : hash(Math.floor(t * 3) * 5 + it.i * 13 + it.l) > 0.5 ? 0.55 : 0.06; break;
              case 'disp': o.h = 0.4 + 0.15 * hash(Math.floor(t * 2) + it.i * 3 + it.j) + 0.8 * c.alarm; break;
              case 'alarm': o.g = 0.05 + 0.9 * c.alarm * (Math.sin(t * 12) > 0 ? 1 : 0.2); break;
              default:
            }
          },
        });
      },
    },
  ],

  oncue: [
    {
      name: 'Табло ответов',
      picked: true,
      note: 'Табло телевикторины из плит: сверху вопрос с крупным «?» и строками текста, под ним таймер из плиток, ниже четыре плитки ответов A, B, C, D, вокруг бегут лампочки. Плитки стоят рубашкой с «?» и переворачиваются на 180° в игру, таймер тает, игрок выбирает ответ, плитки переворачиваются ещё раз: правильная раскаляется и выходит вперёд, остальные гаснут и отступают.',
      view: { yaw: -0.3, pitch: 0.1 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [];
        for (let i = 0; i < 48; i++) for (let j = 0; j < 9; j++) items.push({ p: [(i - 23.5) / 3, 9.17 + j / 3, 0], s: [0.3, 0.3, 0.5], kind: 'qbar' });
        glyph(QMARK).forEach(([x, y]) => { for (const dx of [-0.095, 0.095]) for (const dy of [-0.095, 0.095]) items.push({ p: [x * 0.38 + dx, 10.5 + y * 0.38 + dy, 0.45], s: [0.17, 0.17, 0.3], h: 0.9, kind: 'q' }); });
        for (const side of [-1, 1]) for (const [y, n] of [[10.95, 5], [10.05, 4]]) for (let k = 0; k < n; k++) {
          items.push({ p: [side * (2.6 + k * 0.92), y, 0.35], s: [0.78, 0.24, 0.14], g: 0.12, kind: 'qtext' });
        }
        for (let k = 0; k < 40; k++) for (const dy of [-0.11, 0.11]) items.push({ p: [(k - 19.5) * 0.4, 8.1 + dy, 0], s: [0.34, 0.18, 0.3], kind: 'timer', k: k / 2 });
        const TILES = [[-4.3, 5.2], [4.3, 5.2], [-4.3, 1.4], [4.3, 1.4]];
        TILES.forEach(([cx, cy], ti) => {
          const base = { ti, cx, cy };
          for (let i = 0; i < 24; i++) for (let j = 0; j < 9; j++) items.push({ p: [cx + (i - 11.5) / 3, cy + (j - 4) / 3, 0], s: [0.3, 0.3, 0.45], kind: 'tile', edge: i === 0 || j === 0 || i === 23 || j === 8, ...base });
          glyph(LETTERS['ABCD'[ti]]).forEach(([x, y]) => { for (const dx of [-0.105, 0.105]) for (const dy of [-0.105, 0.105]) items.push({ p: [cx - 2.9 + x * 0.42 + dx, cy + y * 0.42 + dy, 0.42], s: [0.19, 0.19, 0.3], kind: 'letter', ...base }); });
          glyph(QMARK).forEach(([x, y]) => items.push({ p: [cx + x * 0.24, cy - y * 0.24, -0.4], s: [0.21, 0.21, 0.26], kind: 'back', ...base }));
          for (const [y, n] of [[0.35, 5], [-0.45, 3]]) for (let k = 0; k < n; k++) {
            for (let m = 0; m < 4; m++) items.push({ p: [cx - 1.6 + k * 0.9 + m * 0.2, cy + y, 0.33], s: [0.17, 0.22, 0.12], g: 0.1, kind: 'atext', ...base });
          }
        });
        const bulbs = [];
        for (let x = -9.2; x <= 9.21; x += 0.46) bulbs.push([x, -0.8], [x, 12.8]);
        for (let y = -0.34; y < 12.6; y += 0.46) bulbs.push([-9.2, y], [9.2, y]);
        bulbs.forEach(([x, y]) => items.push({ p: [x, y, 0.1], s: [0.3, 0.3, 0.3], kind: 'bulb', u: Math.atan2(y - 6, x) / TAU }));
        for (let x = -9.6; x <= 9.61; x += 0.48) for (const y of [-1.3, 13.3]) items.push({ p: [x, y, -0.1], s: [0.44, 0.44, 0.6], kind: 'qbar' });
        for (let y = -0.85; y < 13; y += 0.48) for (const x of [-9.75, 9.75]) items.push({ p: [x, y, -0.1], s: [0.44, 0.44, 0.6], kind: 'qbar' });
        const ORDER = [1, 3, 0, 2], qf = T.Q();
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 10), n = Math.floor(t / 10), correct = ORDER[imod(n, 4)];
            const chosen = n % 2 ? (correct + 1) % 4 : correct;
            return { c, correct, chosen, tl: clamp((c - 0.12) / 0.43), pick: plateau(c, 0.5, 0.52, 0.6, 0.62), show: smooth(0.68, 0.72, c) * (1 - smooth(0.92, 0.96, c)) };
          },
          mod(it, o, t, c) {
            switch (it.kind) {
              case 'timer': {
                const live = it.k / 20 >= c.tl ? 1 : 0;
                o.g = 0.65 * live * (c.c < 0.55 ? 1 : 0); o.h = c.tl > 0.8 && live ? 0.6 * (0.5 + 0.5 * Math.sin(t * 12)) : 0;
                break;
              }
              case 'q': o.h = 0.75 + 0.35 * Math.sin(t * 3) + 0.4 * c.pick; break;
              case 'bulb': o.g = 0.08 + 0.75 * (fract(it.u * 6 - t * 1.2) < 0.33 ? 1 : 0) * (1 + 0.6 * c.show); break;
              case 'tile': case 'letter': case 'atext': case 'back': {
                const fin = 1 - smooth(0.02 + it.ti * 0.025, 0.08 + it.ti * 0.025, c.c), fout = smooth(0.92 + it.ti * 0.015, 0.97 + it.ti * 0.015, c.c);
                const flip = smooth(0.62 + it.ti * 0.015, 0.68 + it.ti * 0.015, c.c) * TAU;
                const right = it.ti === c.correct, sel = it.ti === c.chosen;
                const z = c.show * (right ? 0.9 : -0.7);
                if (it.kind === 'tile') o.g = (it.edge ? 0.12 : 0) + c.show * (right ? 0.55 : 0) + c.pick * (sel ? 0.45 * (0.5 + 0.5 * Math.sin(t * 14)) : 0);
                else if (it.kind === 'back') o.h = 0.7;
                else if (it.kind === 'letter') o.h = 0.7 + c.show * (right ? 0.6 : -0.6) + c.pick * (sel ? 0.4 : 0);
                else o.g = 0.1 + c.show * (right ? 0.4 : -0.08);
                o.p.z += z;
                if (!right) o.s.multiplyScalar(1 - 0.08 * c.show);
                T.turn(o, it.cx, it.cy, z, T.qe((fin + fout) * Math.PI + flip, 0, 0, 'XYZ', qf));
                break;
              }
              default:
            }
          },
        });
      },
    },
    {
      name: 'Колесо викторины и кнопка',
      note: 'Колесо из пластин на восемь секторов с иконками музыки, кино и аниме, в обод из кольца «Монолита» с бегущими огнями, сверху язычок-указатель. Справа подиум с кнопкой. Кнопка нажимается и вспыхивает, колесо раскручивается и замедляется, язычок щёлкает по спицам, выпавший сектор и его иконка раскаляются.',
      view: { yaw: -0.35, pitch: 0.14 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [], CX = -3, CY = 7, SEC = 8, SA = TAU / SEC;
        for (let r = 1.8; r <= 7.01; r += 0.65) {
          const K = Math.round((TAU * r) / 0.7);
          for (let k = 0; k < K; k++) {
            const a = (k / K) * TAU, rel = fract(a / SA);
            if (rel < 0.06 || rel > 0.94) continue;
            const sec = Math.floor(a / SA);
            items.push({ p: [CX + r * Math.cos(a), CY + r * Math.sin(a), 0], r: [0, 0, a], s: [0.55, (TAU * r / K) * 0.8, 0.35], kind: 'face', sec, g: sec % 2 ? 0.06 : 0 });
          }
        }
        for (let s = 0; s < SEC; s++) {
          const a = s * SA;
          T.rods(items, [CX + 1.5 * Math.cos(a), CY + 1.5 * Math.sin(a), 0.25], [CX + 7.4 * Math.cos(a), CY + 7.4 * Math.sin(a), 0.25], 0.7, 0.32, { kind: 'spoke' });
          const ca = (s + 0.5) * SA, ix = CX + 4.9 * Math.cos(ca), iy = CY + 4.9 * Math.sin(ca);
          glyph(ICONS[s % 3]).forEach(([x, y]) => items.push({ p: [ix + x * 0.36, iy + y * 0.36, 0.4], s: [0.32, 0.32, 0.26], kind: 'icon', sec: s, h: 0.25 }));
        }
        ringQ(T, items, T.Q(), [CX, CY, 0], 8.1, 0.6, 64, 4, { kind: 'rim' });
        for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) items.push({ p: [CX + x * 0.5, CY + y * 0.5, 0.3], s: [0.46, 0.46, 0.46], h: 1.0, kind: 'hub' });
        [[3, 16.6], [2, 16.05], [1, 15.5]].forEach(([n, y]) => {
          for (let i = 0; i < n; i++) items.push({ p: [CX + (i - (n - 1) / 2) * 0.55, y, 0.5], s: [0.5, 0.5, 0.5], h: n === 1 ? 1.0 : 0, kind: 'pointer' });
        });
        for (const sx of [-1, 1]) T.rods(items, [CX + sx * 1.2, CY - 1, -0.9], [CX + sx * 4.2, -3.2, -0.9], 0.8, 0.45, { kind: 'stand' });
        slabGrid(items, 8, 3, 1.1, -3.7, [1.0, 0.5, 1.0], { kind: 'stand' }, CX, -0.9);
        const BX = 8.5, BZ = 3;
        [[3, 0], [3, 1], [3, 2], [3, 3], [2, 4], [2, 5], [2, 6]].forEach(([n, l]) => slabGrid(items, n, n, 1.1, -3.4 + l * 0.85, [1.0, 0.75, 1.0], { kind: 'podium', l }, BX, BZ));
        for (let l = 1; l < 4; l++) items.push({ p: [BX, -3.4 + l * 0.85, BZ + 1.75], s: [2.6, 0.2, 0.12], kind: 'stripe', l });
        hoop(items, 2.75, 1.35, 0.6, 0.35, 0.35, { kind: 'brim' });
        hemi(70, 0.05).forEach(([x, y, z]) => items.push({ p: [BX + x * 1.15, 2.9 + y * 0.9, BZ + z * 1.15], q: T.Q().setFromUnitVectors(T.V(0, 0, 1), T.V(x, y, z)), s: [0.42, 0.42, 0.2], kind: 'dome' }));
        for (let r = 0; r < 2; r++) for (let k = 0; k < 24; k++) items.push({ p: [0, 0, 0], r: [0, -(k / 24) * TAU - Math.PI / 2, 0], s: [0.5, 0.16, 0.26], kind: 'wave', ring: r, a: (k / 24) * TAU });
        items.forEach((it) => { if (it.kind === 'brim') { it.p[0] += BX; it.p[2] += BZ; } });
        const land = (n) => imod(n * 3, SEC), thetaEnd = (n) => Math.PI / 2 - (land(n) + 0.5) * SA, qw = T.Q(), qp = T.Q();
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 8), n = Math.floor(t / 8), e = 1 - Math.pow(1 - clamp((c - 0.08) / 0.6), 3);
            const delta = -(3 * TAU + imod(land(n) - land(n - 1), SEC) * SA), th = thetaEnd(n - 1) + delta * e;
            const speed = 3 * Math.pow(1 - clamp((c - 0.08) / 0.6), 2) * (c > 0.08 ? 1 : 0);
            return { c, th, q: T.qe(0, 0, th, 'XYZ', qw), tick: T.qe(0, 0, 0.45 * speed * bell(wrap((th + Math.PI / 2) / SA), 0.18), 'XYZ', qp),
              press: plateau(c, 0.02, 0.05, 0.1, 0.14), landed: smooth(0.66, 0.7, c) * (1 - smooth(0.95, 1, c)), sec: land(n) };
          },
          mod(it, o, t, c) {
            switch (it.kind) {
              case 'face': case 'spoke': case 'icon': case 'hub':
                if (it.kind === 'face' && it.sec === c.sec) o.g = 0.06 + 0.75 * c.landed * (0.75 + 0.25 * Math.sin(t * 8));
                if (it.kind === 'icon') o.h = 0.25 + (it.sec === c.sec ? 1.0 * c.landed : 0);
                T.turn(o, CX, CY, 0, c.q);
                break;
              case 'rim': if (it.inner) o.g = 0.1 + 0.9 * (fract(it.u * 16 - t * 2) < 0.4 ? 1 : 0) * (0.4 + 0.6 * c.landed); break;
              case 'pointer': T.turn(o, CX, 17.2, 0.5, c.tick); break;
              case 'dome': o.p.y -= 0.45 * c.press; o.h = 0.55 + 0.8 * c.press + 0.2 * c.landed; break;
              case 'stripe': o.g = 0.1 + 0.7 * c.press + 0.5 * c.landed * (Math.sin(t * 9 + it.l) > 0 ? 1 : 0); break;
              case 'wave': {
                const a = clamp((c.c - 0.04 - it.ring * 0.03) / 0.14), R = 1.6 + 5 * a;
                o.p.set(BX + R * Math.cos(it.a), 2.8, BZ + R * Math.sin(it.a));
                o.s.multiplyScalar(a > 0 && a < 1 ? 1 : 0);
                o.h = 1.0 * (1 - a);
                break;
              }
              default:
            }
          },
        });
      },
    },
  ],

  pillpal: [
    {
      name: 'Кольцо-таблетница',
      picked: true,
      note: 'Основание — полное кольцо BCI из «Монолита» (300 сегментов по 8 пластин), лежит как циферблат. Ячейки из мелких стенок и крышек-решёток, на нём семь ячеек по дням, между ними риски, снаружи точки с номером дня. В каждой ячейке двухцветная капсула со скруглёнными концами и две круглые таблетки с риской на подсвеченном дне. Стрелка с противовесом идёт по кругу вокруг ступицы с колпачком: у ячейки крышка откидывается на петлях, из ячейки поднимаются таблетки и исчезают, индикатор дня остаётся гореть.',
      view: { yaw: -0.4, pitch: 0.55 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [], R = 9, D = 7, qcap = T.qe(Math.PI / 2, 0, 0), qh = T.Q(), ql = T.Q(), AX = [];
        ringQ(T, items, T.qe(Math.PI / 2, 0, 0), [0, -0.3, 0], R, 1.7, 300, 8, { kind: 'ring' });
        for (let d = 0; d < D; d++) {
          const a = (d / D) * TAU, cx = R * Math.cos(a), cz = R * Math.sin(a), ry = -a;
          const at = (lx, lz) => [cx + lx * Math.cos(a) - lz * Math.sin(a), cz + lx * Math.sin(a) + lz * Math.cos(a)];
          const put = (lx, y, lz, s, extra) => { const [x, z] = at(lx, lz); items.push({ p: [x, y, z], r: [0, ry, 0], s, d, ...extra }); };
          put(0, 1.7, 0, [2.6, 0.3, 2.6], { kind: 'cell' });
          for (let k = 0; k < 6; k++) for (let j = 0; j < 3; j++) {
            const u = (k - 2.5) * 0.44, y = 2.05 + j * 0.36;
            put(1.2, y, u, [0.24, 0.32, 0.4], { kind: 'cell' });
            put(-1.2, y, u, [0.24, 0.32, 0.4], { kind: 'cell' });
            if (k > 0 && k < 6) { put(u - 0.22, y, 1.2, [0.4, 0.32, 0.24], { kind: 'cell' }); put(u - 0.22, y, -1.2, [0.4, 0.32, 0.24], { kind: 'cell' }); }
          }
          const [hx, hz] = at(-1.3, 0), hp = [hx, 3.05, hz];
          AX.push(T.V(-Math.sin(a), 0, Math.cos(a)));
          for (let i = 0; i < 9; i++) for (let k = 0; k < 9; k++) put((i - 4) * 0.29, 3.05, (k - 4) * 0.29, [0.27, 0.18, 0.27], { kind: 'lid', hp, g: (i === 0 || i === 8 || k === 0 || k === 8) ? 0.12 : 0 });
          for (const lz of [-0.3, 0, 0.3]) put(1.25, 3.0, lz, [0.16, 0.3, 0.24], { kind: 'lid', hp, g: 0.5 });
          for (let k = 0; k < 7; k++) put(-1.36, 3.05, (k - 3) * 0.34, [0.22, 0.22, 0.3], { kind: 'cell' });
          for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) put((i - 2) * 0.44, 1.9, (k - 2) * 0.44, [0.4, 0.1, 0.4], { kind: 'floor' });
          const qd = T.qe(0, ry, 0).multiply(qcap), qf = T.qe(0, ry, 0);
          [[-0.64, 0.12, 0.8], [-0.53, 0.2, 0.8], [-0.38, 0.26, 0.8], [-0.2, 0.28, 0.8], [-0.03, 0.29, 0.5], [0.13, 0.28, 0.06], [0.31, 0.28, 0.06], [0.47, 0.26, 0.06], [0.58, 0.2, 0.06], [0.66, 0.12, 0.06]].forEach(([u, r, h]) => {
            const [x, z] = at(-0.42, u);
            T.hoopQ(items, qd, [x, 2.3, z], 0, r, 0.15, 0.15, 0.12, { kind: 'pill', d, h, g: h === 0.5 ? 0.4 : 0 });
          });
          for (const lz of [-0.45, 0.45]) {
            const [x, z] = at(0.5, lz);
            T.hoopQ(items, qf, [x, 2.12, z], 0, 0.34, 0.14, 0.16, 0.13, { kind: 'pill', d, h: 0.32 });
            T.hoopQ(items, qf, [x, 2.12, z], 0, 0.18, 0.12, 0.16, 0.1, { kind: 'pill', d, h: 0.32 });
            put(0.5, 2.2, lz, [0.07, 0.06, 0.5], { kind: 'pill', h: 0, g: 0.5 });
          }
          put(2.0, 1.0, 0, [0.5, 0.5, 0.5], { kind: 'led' });
          const ta = ((d + 0.5) / D) * TAU;
          items.push({ p: [R * Math.cos(ta), 1.62, R * Math.sin(ta)], r: [0, -ta, 0], s: [2.2, 0.2, 0.32], kind: 'tick' });
          for (let k = 0; k <= d; k++) {
            const da = a + (k - d / 2) * 0.07;
            items.push({ p: [(R + 2.3) * Math.cos(da), 0.3, (R + 2.3) * Math.sin(da)], s: [0.3, 0.3, 0.3], kind: 'dot', d });
          }
        }
        for (let l = 0; l < 8; l++) hoop(items, 0.2 + l * 0.32, 1.4, 0.38, 0.27, 0.3, { kind: 'hub' });
        for (let l = 0; l < 3; l++) hoop(items, 0.2 + l * 0.9, 1.75, 0.4, 0.2, 0.25, { kind: 'hub', g: 0.2 });
        hoop(items, 2.75, 1.0, 0.6, 0.35, 0.35, { kind: 'hub' });
        hoop(items, 3.1, 0.55, 0.5, 0.3, 0.3, { kind: 'hub' });
        items.push({ p: [0, 3.35, 0], s: [0.5, 0.35, 0.5], h: 0.9, kind: 'hub' });
        for (let k = 0; k < 9; k++) items.push({ p: [1.6 + k * 0.72, 2.6, 0], s: [0.62, 0.35, 0.5 - k * 0.025], kind: 'hand', g: k === 8 ? 0.6 : 0 });
        for (let k = 0; k < 3; k++) items.push({ p: [-1.6 - k * 0.7, 2.6, 0], s: [0.62, 0.5, 0.9 + k * 0.15], kind: 'hand' });
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 19);
            return { c, q: T.qe(0, -c * TAU, 0, 'XYZ', qh) };
          },
          mod(it, o, t, c) {
            if (it.kind === 'hand') { T.turn(o, 0, 0, 0, c.q); return; }
            if (it.kind === 'ring') { if (it.inner) o.g = 0.25 + 0.9 * bell(wrap(it.u - c.c), 0.03); return; }
            if (it.kind === 'hub' || it.kind === 'tick') return;
            const da = wrap(c.c - it.d / D), here = plateau(da, -0.012, 0.01, 0.06, 0.08), rise = plateau(da, 0.006, 0.026, 0.05, 0.07), done = c.c > it.d / D + 0.045 ? 1 : 0;
            if (it.kind === 'lid') { if (here > 0) T.turn(o, it.hp[0], it.hp[1], it.hp[2], ql.setFromAxisAngle(AX[it.d], 1.95 * here)); }
            else if (it.kind === 'pill') { o.p.y += 1.7 * rise; o.h = it.h + 0.6 * rise; o.s.multiplyScalar(1 - done * (1 - rise)); }
            else if (it.kind === 'floor') o.g = 0.04 + 0.6 * here;
            else if (it.kind === 'led') o.g = 0.05 + 0.8 * done;
            else if (it.kind === 'dot') o.g = 0.04 + 0.5 * done + 0.5 * here;
          },
        });
      },
    },
  ],

  'vr-hand': [
    {
      name: 'Кисть и ЭМГ-браслет',
      picked: true,
      note: 'Анатомическая кисть из колец-пластин: объёмная ладонь, бугры большого пальца и мизинца, четыре пальца по три фаланги в естественных пропорциях, сужаются к ногтям, костяшки идут дугой. Большой палец противопоставлен, запястье сужается и переходит в предплечье. На предплечье ЭМГ-браслет с датчиками: по нему проходит сигнал, и кисть сжимается в кулак.',
      view: { yaw: -0.5, pitch: 0.12 },
      build(THREE, opts = {}) {
        const T = tools(THREE), V = T.V, items = [];
        const armRx = (y) => (y > -4.6 ? 1.5 + 0.1 * (y + 4.6) / 1.6 : 1.5 + 0.5 * clamp((-4.6 - y) / 8));
        const armRz = (y) => armRx(y) * (y > -4.6 ? 0.62 : 0.72);
        for (let y = -16; y < -3.0; y += 0.5) ellipse(items, 0, y, 0, armRx(y), armRz(y), 0.34, 0.44, 0.3, { kind: 'arm' });
        [-9.2, -9.9, -10.6, -11.3].forEach((y, band) => {
          const rx = armRx(y) + 0.42, rz = armRz(y) + 0.42;
          for (let k = 0; k < 40; k++) {
            const a = (k / 40) * TAU, tx = -rx * Math.sin(a), tz = rz * Math.cos(a);
            items.push({ p: [rx * Math.cos(a), y, rz * Math.sin(a)], r: [0, Math.atan2(-tz, tx), 0], s: [Math.hypot(tx, tz) * (TAU / 40) * 0.8, 0.6, 0.32], g: band === 0 || band === 3 ? 0.1 : 0.03, kind: 'band', u: k / 40 });
          }
        });
        for (let k = 0; k < 10; k++) for (let lv = 0; lv < 2; lv++) {
          const a = (k / 10) * TAU, rx = armRx(-10.25) + 0.85 + lv * 0.4, rz = armRz(-10.25) + 0.85 + lv * 0.4, tx = -rx * Math.sin(a), tz = rz * Math.cos(a);
          items.push({ p: [rx * Math.cos(a), -10.25, rz * Math.sin(a)], r: [0, Math.atan2(-tz, tx), 0], s: [lv ? 0.6 : 0.95, lv ? 1.1 : 1.9, 0.36], kind: 'pod', u: k / 10, lv });
        }
        for (let y = -2.8; y <= 1.85; y += 0.38) {
          const f = (y + 2.8) / 4.65, rx = 1.6 + 0.55 * smooth(0, 0.7, f), rz = 0.86 - 0.14 * f;
          ellipse(items, 0, y, 0, rx, rz, 0.32, 0.34, 0.28, { kind: 'arm' });
        }
        for (let x = -1.87; x <= 1.88; x += 0.34) for (let z = -0.45; z <= 0.46; z += 0.3) items.push({ p: [x, 2.0, z], s: [0.31, 0.24, 0.27], kind: 'arm' });
        blob(T, items, [-1.3, -1.7, 0.45], [0.8, 1.35, 0.62], 170, 0.29, { kind: 'arm' });
        blob(T, items, [1.45, -1.1, 0.4], [0.55, 1.45, 0.5], 110, 0.27, { kind: 'arm' });
        const FING = [
          { base: V(-1.72, 2.0, 0), len: [2.4, 1.4, 1.0], r: 0.4, splay: -0.24 },
          { base: V(-0.58, 2.25, 0), len: [2.7, 1.7, 1.1], r: 0.42, splay: -0.07 },
          { base: V(0.58, 2.15, 0), len: [2.5, 1.6, 1.05], r: 0.4, splay: 0.09 },
          { base: V(1.7, 1.75, 0), len: [1.9, 1.1, 0.9], r: 0.34, splay: 0.27 },
          { base: V(-1.75, -1.3, 0.45), len: [1.9, 1.5, 1.15], r: 0.56, thumb: true },
        ];
        const THUMB_REST = [V(-0.62, 0.72, 0.32), V(-0.45, 0.85, 0.28), V(-0.35, 0.9, 0.25)].map((v) => v.normalize());
        const THUMB_FIST = [V(-0.05, 0.7, 0.72), V(0.55, 0.45, 0.7), V(0.85, 0.05, 0.52)].map((v) => v.normalize());
        FING.forEach((f, fi) => {
          const total = f.len[0] + f.len[1] + f.len[2];
          let run = 0;
          f.len.forEach((L, s) => {
            const ph = fi * 3 + s, n = Math.max(3, Math.round(L / 0.27));
            for (let j = 0; j < n; j++) {
              const along = ((j + 0.5) / n) * L * 0.94, r = f.r * (1 - 0.32 * ((run + along) / total));
              const ring = [];
              ellipse(ring, 0, along, 0, r, r * 0.85, 0.2, (L / n) * 0.8, 0.13);
              ring.forEach((it) => { it.kind = 'fing'; it.ph = ph; it.fi = fi; it.knuck = j === 0 && it.p[2] < 0 ? (s === 0 ? 1 : 0.7) : 0; items.push(it); });
            }
            run += L;
            if (s === 2) {
              items.push({ p: [0, L * 0.97, 0], s: [f.r * 0.75, 0.22, f.r * 0.68], kind: 'fing', ph, fi, knuck: 0 });
              items.push({ p: [0, L * 0.6, -f.r * 0.62], s: [f.r * 1.0, L * 0.5, 0.08], g: 0.05, kind: 'fing', ph, fi, knuck: 0 });
            }
          });
        });
        const A = Array.from({ length: 15 }, () => V()), QB = Array.from({ length: 15 }, () => T.Q());
        const UP = V(0, 1, 0), dir = V(), curl = [0, 0, 0, 0, 0], a = V();
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 4.4);
            [4, 0, 1, 2, 3].forEach((f, j) => { curl[f] = plateau(c, 0.25 + j * 0.05, 0.42 + j * 0.05, 0.72, 0.9); });
            FING.forEach((f, fi) => {
              a.copy(f.base);
              let ang = 0;
              f.len.forEach((L, s) => {
                const ph = fi * 3 + s;
                if (f.thumb) dir.copy(THUMB_REST[s]).lerp(THUMB_FIST[s], curl[4]).normalize();
                else {
                  ang += 0.12 + curl[fi] * [0.95, 1.2, 0.85][s];
                  dir.set(Math.sin(f.splay) * Math.cos(ang), Math.cos(f.splay) * Math.cos(ang), Math.sin(ang));
                }
                A[ph].copy(a); QB[ph].setFromUnitVectors(UP, dir);
                a.addScaledVector(dir, L);
              });
            });
            return { c };
          },
          mod(it, o, t, c) {
            const sig = (u) => bell(c.c - 0.04 - u * 0.2, 0.05);
            switch (it.kind) {
              case 'band': o.g += 0.95 * sig(it.u) + 0.12 * bell(c.c - 0.4, 0.12); break;
              case 'pod': if (it.lv) o.h = 0.25 + 1.0 * sig(it.u); else o.g = 0.5 * sig(it.u); break;
              case 'fing':
                o.p.applyQuaternion(QB[it.ph]).add(A[it.ph]); o.q.premultiply(QB[it.ph]);
                if (it.knuck) o.h = it.knuck * (0.12 + 0.7 * curl[it.fi]);
                break;
              default:
            }
          },
        });
      },
    },
  ],

  fantazer: [
    {
      name: 'Кубок из колец',
      picked: true,
      note: 'Кубок из колец-пластин на ступенчатом постаменте из плит. Ножка плотная, узел светится как ряд кольца «Монолита». Внутри колышется расплав, из него летят искры.',
      view: { yaw: -0.3, pitch: 0.28 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = cupItems(12, 0.55, 0, true), qc = T.Q();
        for (let i = 0; i < 18; i++) items.push({ p: [0, 0, 0], s: [0.35, 0.35, 0.35], h: 1.1, part: 'spark', i });
        return assemble(THREE, opts, items, {
          frame: (t) => ({ q: T.qe(0, t * 0.3, 0, 'XYZ', qc) }),
          mod(it, o, t, c) {
            if (it.part === 'plinth') { o.p.y += 0.12 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.4 - it.lv - (it.gi + it.gk) * 0.4), 8); return; }
            if (it.part === 'melt') {
              o.p.y += 0.35 * Math.sin(t * 2 + it.p[0] * 0.7) * Math.cos(t * 1.4 + it.p[2] * 0.6) + 0.25 * Math.sin(t * 1.3) * it.p[0] / 4;
              o.h = 0.95 + 0.25 * Math.sin(t * 3 + it.p[0] + it.p[2]);
            } else if (it.part === 'spark') {
              const a = fract(t / 2.2 + hash(it.i)), ang = hash(it.i + 3) * TAU, r = 3.5 * hash(it.i + 7) + 1.5 * a;
              o.p.set(r * Math.cos(ang), 5.8 + 5 * a, r * Math.sin(ang));
              T.qe(t * 4 + it.i, t * 3, 0, 'XYZ', o.q);
              o.s.multiplyScalar(1 - a);
              o.h = 1.2 * (1 - a);
            } else if (it.g) o.g = 0.35 + 0.3 * Math.sin(t * 1.5 + it.f * 2);
            T.turn(o, 0, 0, 0, c.q);
          },
        });
      },
    },
  ],

  experience: [
    {
      name: 'Здание карьеры',
      picked: true,
      start: (1 - 0.86) * 14,
      note: 'Дом строится по этажам, каждый этаж — период, на фасаде год: 2020 — СамГТУ, бакалавриат; 2024 — разработчик в СамГМУ и магистратура; 2026 — аспирантура. Башенный кран поднимает последний этаж «СЕЙЧАС» и ставит его наверх: окна загораются, надпись «СЕЙЧАС» раскаляется, на крыше вспыхивает маяк. Годы на этажах светятся, по краю каждого перекрытия и по крыше идёт тонкий светящийся карниз.',
      view: { yaw: -0.5, pitch: 0.2 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [], W = 8, D = 5, FH = 3.2, P = 0.5;
        slabGrid(items, 30, 14, 0.8, -0.3, [0.74, 0.3, 0.74], { kind: 'ground' }, -1.5, 0);
        slabGrid(items, 18, 12, 0.5, 0.05, [0.46, 0.4, 0.46], { kind: 'found' });
        const LABEL = ['2020', '2024', '2026', opts.now || 'СЕЙЧАС'];
        for (let f = 0; f < 4; f++) {
          const y0 = 0.3 + f * FH, top = f === 3;
          const fx = { kind: 'floor', f, top };
          for (let i = 0; i < W / P; i++) for (let j = 0; j < 6; j++) {
            const x = -W / 2 + (i + 0.5) * P, y = y0 + (j + 0.5) * P;
            const win = j >= 1 && j <= 2 && i % 3 !== 0;
            for (const zs of [-1, 1]) {
              if (win && (zs < 0 || j === 1)) items.push({ p: [x, y, zs * D / 2], s: [0.44, 0.44, 0.12], ...fx, kind: 'win', seed: hash(i * 7 + j + f * 31 + zs) });
              else items.push({ p: [x, y, zs * D / 2], s: [0.46, 0.46, 0.3], ...fx });
            }
          }
          for (let k = 0; k < D / P; k++) for (let j = 0; j < 6; j++) for (const xs of [-1, 1]) {
            const z = -D / 2 + (k + 0.5) * P, y = y0 + (j + 0.5) * P;
            if (j >= 1 && j <= 2 && k % 3 === 1) items.push({ p: [xs * W / 2, y, z], s: [0.12, 0.44, 0.44], ...fx, kind: 'win', seed: hash(k * 5 + j + f * 13 + xs) });
            else items.push({ p: [xs * W / 2, y, z], s: [0.3, 0.46, 0.46], ...fx });
          }
          slabGrid(items, 16, 10, P, y0 + 6 * P + 0.1, [0.48, 0.18, 0.48], fx);
          const ty = y0 + 6 * P + 0.1, tg = top ? 0.55 : 0.32;
          for (let i = 0; i < 34; i++) for (const zs of [-1, 1]) items.push({ p: [-W / 2 - 0.12 + i * 0.25, ty, zs * (D / 2 + 0.2)], s: [0.23, 0.08, 0.08], ...fx, kind: 'trim', g: tg });
          for (let k = 0; k < 22; k++) for (const xs of [-1, 1]) items.push({ p: [xs * (W / 2 + 0.2), ty, -D / 2 - 0.12 + k * 0.25], s: [0.08, 0.08, 0.23], ...fx, kind: 'trim', g: tg });
          const txt = LABEL[f], pitch = top ? Math.min(0.24, 7 / (txt.length * 6 - 1)) : 0.24;
          engrave(items, txt, 0, y0 + 2.2 + (top ? 0.1 : 0), D / 2 + 0.2, pitch, { ...fx, kind: 'label' });
        }
        for (let i = 0; i < 9; i++) items.push({ p: [0, 0, 0], s: [0.4, 0.4, 0.4], kind: 'beacon', i });
        const CX = 6.5, CZ = 0, MH = 19;
        for (let y = 0; y < MH; y += 0.9) {
          for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) items.push({ p: [CX + sx * 0.5, y + 0.45, CZ + sz * 0.5], s: [0.2, 0.86, 0.2], kind: 'crane' });
          T.rods(items, [CX - 0.5, y, CZ + 0.5], [CX + 0.5, y + 0.9, CZ + 0.5], 1.4, 0.1, { kind: 'crane' });
          T.rods(items, [CX - 0.5, y, CZ - 0.5], [CX + 0.5, y + 0.9, CZ - 0.5], 1.4, 0.1, { kind: 'crane' });
        }
        const JY = MH + 0.4;
        for (const sz of [-0.35, 0.35]) T.rods(items, [CX + 3.5, JY, CZ + sz], [CX - 17.5, JY, CZ + sz], 0.6, 0.22, { kind: 'crane' });
        T.rods(items, [CX + 3.5, JY + 0.8, CZ], [CX - 17.5, JY + 0.8, CZ], 0.8, 0.16, { kind: 'crane' });
        for (let x = CX - 17; x < CX + 3.5; x += 1.0) T.rods(items, [x, JY, CZ], [x + 0.5, JY + 0.8, CZ], 1.0, 0.1, { kind: 'crane' });
        slabGrid(items, 2, 2, 0.8, JY, [0.78, 0.7, 0.78], { kind: 'crane' }, CX + 3.0, CZ);
        T.rods(items, [CX, JY + 0.8, CZ], [CX, JY + 2.6, CZ], 0.6, 0.3, { kind: 'crane' });
        items.push({ p: [CX, JY + 2.8, CZ], s: [0.35, 0.35, 0.35], kind: 'tip' });
        for (let i = 0; i < 4; i++) items.push({ p: [(i % 2 - 0.5) * 0.5, 0, (Math.floor(i / 2) - 0.5) * 0.5], s: [0.45, 0.35, 0.45], kind: 'trolley' });
        for (let k = 0; k < 16; k++) items.push({ p: [0, 0, 0], s: [0.1, 0.6, 0.1], kind: 'cable', k });
        const TOP0 = 0.3 + 3 * FH, LIFT_X = -10;
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 14 + 0.86), down = smooth(0.94, 0.99, c);
            const lift = smooth(0.4, 0.52, c), swing = smooth(0.52, 0.66, c), lower = smooth(0.66, 0.74, c);
            const ret = smooth(0.78, 0.9, c), tx = LIFT_X * (1 - swing), ty = -TOP0 + (TOP0 + 4) * lift - 4 * lower;
            const trolley = c < 0.52 ? LIFT_X : c < 0.78 ? tx : LIFT_X * ret;
            const hookY = c < 0.74 ? TOP0 + ty + 3.4 : TOP0 + 3.4 + 2.5 * smooth(0.74, 0.78, c) - (TOP0 + 2.5) * smooth(0.9, 0.95, c);
            return { c, down, tx, ty, trolley, hookY, lit: smooth(0.72, 0.75, c) * (1 - down) };
          },
          mod(it, o, t, c) {
            const keep = 1 - c.down;
            switch (it.kind) {
              case 'floor': case 'win': case 'label': case 'trim': {
                if (it.top) {
                  const show = smooth(0.36, 0.4, c.c) * keep;
                  o.p.x += c.tx; o.p.y += c.ty;
                  o.s.multiplyScalar(show);
                  if (it.kind === 'win') o.g = c.lit * (0.55 + 0.35 * it.seed);
                  if (it.kind === 'label') { o.h = 0.75 + 0.55 * c.lit; o.g = 0.5 + 0.4 * c.lit; }
                  break;
                }
                const e = smooth(0.04 + it.f * 0.1, 0.12 + it.f * 0.1, c.c);
                o.p.y -= 2.5 * (1 - e);
                o.s.multiplyScalar(e * keep);
                if (it.kind === 'win') o.g = e * (it.seed > 0.35 ? 0.35 + 0.25 * it.seed : 0.04) + 0.3 * c.lit * it.seed;
                if (it.kind === 'label') { o.h = (0.85 + 0.15 * Math.sin(t * 2 + it.f)) * e; o.g = 0.55 * e; }
                break;
              }
              case 'found': o.s.multiplyScalar(smooth(0.0, 0.04, c.c) * keep); break;
              case 'beacon': {
                o.p.set(((it.i % 3) - 1) * 0.42, 0.3 + 4 * FH + 0.5, (Math.floor(it.i / 3) - 1) * 0.42);
                if (it.i === 4) o.p.y += 0.45;
                o.s.multiplyScalar(c.lit > 0.01 ? keep : 0);
                o.h = c.lit * (0.8 + 0.4 * Math.sin(t * 6));
                break;
              }
              case 'trolley': o.p.x += c.trolley; o.p.y += JY - 0.45; o.p.z += CZ; break;
              case 'cable': {
                const x = c.trolley, bottom = c.hookY, L = JY - 0.7 - bottom;
                o.p.set(x, bottom + (it.k + 0.5) * (L / 16), CZ);
                o.s.y = Math.max(0.05, (L / 16) * 0.85);
                break;
              }
              case 'tip': o.h = 0.4 + 0.6 * (Math.sin(t * 4) > 0 ? 1 : 0); break;
              default:
            }
          },
        });
      },
    },
    {
      name: 'Лестница лет',
      note: 'Четыре больших блока-ступени, на каждом выбит год: 2020, 2024, 2026. Блоки растут слева направо, по ним вверх прыгает раскалённый куб-«я», пройденные годы остаются подсвеченными. Последний, самый высокий блок «СЕЙЧАС» раскаляется надписью, над ним поднимается флаг.',
      view: { yaw: -0.35, pitch: 0.2 },
      build(THREE, opts = {}) {
        const items = [], P = 0.5, BL = [[-10.5, 3, '2020'], [-4.5, 6, '2024'], [1.5, 9, '2026'], [7.5, 12.5, 'СЕЙЧАС']], BW = 5.5, BD = 4;
        BL.forEach(([cx, H, txt], b) => {
          const nx = Math.round(BW / P), ny = Math.round(H / P), nz = Math.round(BD / P);
          for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
            if (i > 0 && i < nx - 1 && k > 0 && k < nz - 1 && j > 0 && j < ny - 1) continue;
            items.push({ p: [cx + (i - (nx - 1) / 2) * P, (j + 0.5) * P, (k - (nz - 1) / 2) * P], s: [0.46, 0.46, 0.46], kind: 'blk', b, lv: j / ny, top: j === ny - 1 });
          }
          engrave(items, txt, cx, H - 1.6, BD / 2 + 0.15, b === 3 ? 0.13 : 0.2, { kind: 'label', b });
        });
        for (let y = 0; y < 4.5; y += 0.5) items.push({ p: [7.5 + 2.1, 12.5 + 0.25 + y, -1.2], s: [0.22, 0.46, 0.22], kind: 'pole' });
        for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) items.push({ p: [7.5 + 2.1 - 0.3 - i * 0.42, 12.5 + 4.6 - j * 0.42, -1.2], s: [0.4, 0.4, 0.1], kind: 'flag', i, j });
        for (let i = 0; i < 8; i++) items.push({ p: [((i & 1) - 0.5) * 0.5, ((i & 2 ? 1 : 0) - 0.5) * 0.5, ((i & 4 ? 1 : 0) - 0.5) * 0.5], s: [0.46, 0.46, 0.46], h: 1.15, kind: 'me' });
        const STOPS = BL.map(([cx, H]) => [cx, H + 0.55]);
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 12 + 0.84), down = smooth(0.94, 0.99, c), seg = clamp((c - 0.05) / 0.6) * 3, s = Math.min(2, Math.floor(seg)), f = seg - s;
            const [ax, ay] = STOPS[s], [bx, by] = STOPS[Math.min(3, s + 1)], e = smooth(0.35, 0.85, f);
            return { c, down, mx: ax + (bx - ax) * e, my: ay + (by - ay) * e + 3 * Math.sin(Math.PI * e), reach: seg, fin: smooth(0.66, 0.74, c) * (1 - down) };
          },
          mod(it, o, t, c) {
            const keep = 1 - c.down;
            switch (it.kind) {
              case 'blk': case 'label': {
                const grow = clamp((c.c - 0.02 - it.b * 0.15) / 0.12);
                if (it.kind === 'blk') { o.s.multiplyScalar(clamp((grow - it.lv * 0.8) * 5) * keep); if (it.top) o.g = (c.reach >= it.b - 0.1 ? 0.35 : 0) * keep; }
                else { o.s.multiplyScalar(smooth(0.8, 1, grow) * keep); o.h = 0.25 + (c.reach >= it.b - 0.1 ? 0.6 : 0) + (it.b === 3 ? 0.6 * c.fin : 0); }
                break;
              }
              case 'me': o.p.x += c.mx; o.p.y += c.my; o.s.multiplyScalar(smooth(0.03, 0.06, c.c) * keep); break;
              case 'pole': o.s.multiplyScalar(c.fin); break;
              case 'flag': o.s.multiplyScalar(c.fin); o.p.z += 0.25 * Math.sin(t * 4 - it.i * 0.8) * (it.i / 5); o.g = 0.55 * c.fin; break;
              default:
            }
          },
        });
      },
    },
  ],

  service: [
    {
      name: 'Система собирается из облака',
      note: 'Как я строю систему: тринадцать сервисов, как в Guessverse, плюс очередь и две базы. Модули разлетелись облаком, потом блок за блоком прилетают и защёлкиваются в цельную архитектуру: шлюз, ряд сервисов, очередь, обработчики, базы. Между блоками протягиваются связи, система включается волной от шлюза, по связям бежит трафик. В конце всё снова рассыпается в облако.',
      view: { yaw: -0.45, pitch: 0.55 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [];
        slabGrid(items, 40, 34, 0.5, -0.1, [0.46, 0.16, 0.46], { kind: 'floor' });
        items.forEach((it) => { if (it.gi % 6 === 0 || it.gk % 6 === 0) it.g = 0.05; });
        const { B } = cityItems(T, items);
        const ORDER = B.map((_, i) => i).sort((a, b) => B[a].depth - B[b].depth || hash(a) - hash(b)).reverse();
        const AT = new Float32Array(B.length);
        ORDER.forEach((bi, k) => { AT[bi] = 0.04 + k * 0.026; });
        items.forEach((it, i) => {
          if (it.kind !== 'blk' && it.kind !== 'strip' && it.kind !== 'beacon') return;
          const a = hash(i * 1.3) * TAU, r = 5 + 5 * hash(i * 2.1), up = 3 + 6 * hash(i * 3.7);
          it.cd = [Math.cos(a) * r, up, Math.sin(a) * r]; it.sd = hash(i * 5.3); it.rs = [hash(i + 1) * 6, hash(i + 2) * 6];
        });
        const qs = T.Q(), ctx = {};
        return assemble(THREE, opts, items, {
          frame(t) {
            ctx.c = fract(t / 18 + 0.74);
            ctx.run = plateau(ctx.c, 0.7, 0.74, 0.9, 0.92);
            return ctx;
          },
          mod(it, o, t, c) {
            const lit = smooth(0.58 + it.depth * 0.035, 0.62 + it.depth * 0.035, c.c) * (1 - smooth(0.9, 0.93, c.c));
            switch (it.kind) {
              case 'blk': case 'strip': case 'beacon': {
                const a = AT[it.bi] + it.sd * 0.05, e = clamp((c.c - a) / 0.09), back = smooth(0.92 + it.sd * 0.04, 0.975 + it.sd * 0.02, c.c);
                const k = back > 0 ? 1 - back : easeBack(e);
                const f = back > 0 ? back : 1 - e;
                o.p.x += it.cd[0] * (1 - k); o.p.y += it.cd[1] * (1 - k); o.p.z += it.cd[2] * (1 - k);
                if (f > 0.001) T.turn(o, o.p.x, o.p.y, o.p.z, T.qe(it.rs[0] * f, it.rs[1] * f, 0, 'XYZ', qs));
                o.s.multiplyScalar(0.35 + 0.65 * Math.min(1, k + 0.0));
                if (it.kind === 'strip') o.g = 0.85 * lit;
                else if (it.kind === 'beacon') o.h = lit * (0.9 + 0.3 * Math.sin(t * 5));
                else if (it.top) o.h = 0.45 * lit;
                if (it.kind === 'blk' && it.g) o.g = it.g + 0.25 * lit;
                break;
              }
              case 'link': {
                const grow = clamp((c.c - 0.48 - it.depth * 0.018) / 0.06) * (1 - smooth(0.9, 0.93, c.c));
                o.s.multiplyScalar(it.f < grow ? 1 : 0);
                o.g = 0.12 + 0.5 * lit;
                break;
              }
              case 'pulse': {
                const u = fract(t * 0.6 + it.ph);
                o.p.set(it.a[0] + (it.b[0] - it.a[0]) * u, 0.38, it.a[1] + (it.b[1] - it.a[1]) * u);
                o.s.multiplyScalar(c.run); o.h = 1.15;
                break;
              }
              case 'qmsg': o.p.x = -8 + fract(t * 0.12 + it.k / 8) * 16; o.s.multiplyScalar(c.run); o.g = 0.5; break;
              default:
            }
          },
        });
      },
    },
    {
      name: 'Чертёж → система: тонкие линии',
      note: 'Как я строю систему: сначала архитектура. На тёмном полу тонкими светящимися линиями чертятся контуры тринадцати сервисов, очереди и баз, их размерные линии с засечками, затем линии связей. Из плана вырастают объёмные блоки, связи поднимаются трубками, система включается волной от шлюза, по ней бежит трафик, на шлюзе загорается маяк. Потом блоки уходят обратно в чертёж.',
      view: { yaw: -0.45, pitch: 0.62 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [];
        slabGrid(items, 21, 18, 1.0, -0.1, [0.995, 0.08, 0.995], { kind: 'grid' });
        const { B, E } = cityItems(T, items);
        B.forEach((b) => {
          const per = [], hw = b.type === 'db' ? 1.55 : b.w / 2 + 0.25, hd = b.type === 'db' ? 1.55 : b.d / 2 + 0.25;
          for (let x = -hw; x < hw; x += 0.15) per.push([x, -hd]);
          for (let z = -hd; z < hd; z += 0.15) per.push([hw, z]);
          for (let x = hw; x > -hw; x -= 0.15) per.push([x, hd]);
          for (let z = hd; z > -hd; z -= 0.15) per.push([-hw, z]);
          per.forEach(([x, z], k) => items.push({ p: [b.x + x, -0.04, b.z + z], s: [0.13, 0.03, 0.13], kind: 'ol', depth: b.depth, u: k / per.length }));
          const dz = b.z + hd + 0.6, dx = b.x + hw + 0.6;
          for (let x = -hw; x <= hw + 0.01; x += 0.15) items.push({ p: [b.x + x, -0.045, dz], s: [0.12, 0.02, 0.04], kind: 'ol', depth: b.depth, u: (x + hw) / (2 * hw) });
          for (let z = -hd; z <= hd + 0.01; z += 0.15) items.push({ p: [dx, -0.045, b.z + z], s: [0.04, 0.02, 0.12], kind: 'ol', depth: b.depth, u: (z + hd) / (2 * hd) });
          for (const sx of [-1, 1]) {
            items.push({ p: [b.x + sx * hw, -0.045, dz], s: [0.04, 0.02, 0.5], kind: 'ol', depth: b.depth, u: 1 });
            items.push({ p: [dx, -0.045, b.z + sx * hd], s: [0.5, 0.02, 0.04], kind: 'ol', depth: b.depth, u: 1 });
          }
        });
        E.forEach(([a, b, depth]) => {
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 0.18);
          for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; items.push({ p: [a[0] + (b[0] - a[0]) * f, -0.04, a[1] + (b[1] - a[1]) * f], s: [0.1, 0.03, 0.1], kind: 'pl', depth, f }); }
        });
        const ctx = {};
        return assemble(THREE, opts, items, {
          frame(t) {
            ctx.c = fract(t / 18 + 0.78);
            ctx.sink = smooth(0.93, 0.985, ctx.c);
            ctx.run = plateau(ctx.c, 0.7, 0.74, 0.9, 0.92);
            ctx.beacon = plateau(ctx.c, 0.78, 0.8, 0.9, 0.92);
            return ctx;
          },
          mod(it, o, t, c) {
            const lit = smooth(0.6 + it.depth * 0.03, 0.63 + it.depth * 0.03, c.c) * (1 - c.sink);
            switch (it.kind) {
              case 'ol': { const draw = clamp((c.c - 0.03 - it.depth * 0.035) / 0.07); o.s.multiplyScalar(it.u < draw ? 1 : 0); o.g = 0.65 * (1 - smooth(0.12, 0.3, c.c - it.depth * 0.035)) + 0.25; break; }
              case 'pl': { const draw = clamp((c.c - 0.2 - it.depth * 0.025) / 0.05); o.s.multiplyScalar(it.f < draw ? 1 : 0); o.g = 0.35 + 0.3 * lit; break; }
              case 'blk': case 'strip': case 'beacon': {
                const r = clamp((c.c - 0.32 - it.depth * 0.02) / 0.055) * (1 - c.sink);
                o.s.multiplyScalar(clamp(r * it.ny - it.j));
                if (it.kind === 'strip') o.g = 0.85 * lit;
                else if (it.kind === 'beacon') o.h = 0.3 * lit + 1.0 * c.beacon * (0.8 + 0.2 * Math.sin(t * 6));
                else if (it.top) o.h = 0.45 * lit;
                if (it.kind === 'blk' && it.g) o.g = it.g + 0.25 * lit;
                break;
              }
              case 'link': { const up = clamp((c.c - 0.5 - it.depth * 0.015) / 0.05) * (1 - c.sink); o.p.y = 0.35 * up; o.s.multiplyScalar(up > 0 ? 1 : 0); o.g = 0.12 + 0.5 * lit; break; }
              case 'pulse': { const u = fract(t * 0.6 + it.ph); o.p.set(it.a[0] + (it.b[0] - it.a[0]) * u, 0.38, it.a[1] + (it.b[1] - it.a[1]) * u); o.s.multiplyScalar(c.run); o.h = 1.15; break; }
              case 'qmsg': o.p.x = -8 + fract(t * 0.12 + it.k / 8) * 16; o.s.multiplyScalar(c.run); o.g = 0.5; break;
              default:
            }
          },
        });
      },
    },
    {
      name: 'Чертёж → система: постамент',
      picked: true,
      start: (1 - 0.78) * 18,
      note: 'Как я строю систему: сначала архитектура. Система стоит на компактном тёмном постаменте со светящейся кромкой и рисками по краю. На его верхней грани гравировкой чертятся контуры тринадцати сервисов, очереди и баз, затем линии связей. Из плана вырастают объёмные блоки, связи поднимаются трубками, система включается волной от шлюза, по ней бежит трафик, на шлюзе загорается маяк. Потом блоки уходят обратно в чертёж.',
      view: { yaw: -0.45, pitch: 0.62 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [];
        slabGrid(items, 42, 37, 0.5, -0.2, [0.5, 0.4, 0.5], { kind: 'grid', layer: 3 });
        slabGrid(items, 23, 20, 1.0, -0.62, [1.0, 0.44, 1.0], { kind: 'grid', layer: 3 });
        for (let x = -10.4; x <= 10.41; x += 0.2) for (const z of [-9.25, 9.25]) items.push({ p: [x, 0.01, z], s: [0.23, 0.04, 0.08], kind: 'grid', layer: 3, g: 0.45 });
        for (let z = -9.15; z <= 9.16; z += 0.2) for (const x of [-10.5, 10.5]) items.push({ p: [x, 0.01, z], s: [0.08, 0.04, 0.23], kind: 'grid', layer: 3, g: 0.45 });
        for (let x = -10; x <= 10.01; x += 1) for (const z of [-9.27, 9.27]) items.push({ p: [x, -0.14, z + Math.sign(z) * 0.03], s: [0.06, 0.22, 0.06], kind: 'grid', layer: 3, g: Math.round(x) % 5 === 0 ? 0.4 : 0.22 });
        for (let z = -9; z <= 9.01; z += 1) for (const x of [-10.52, 10.52]) items.push({ p: [x + Math.sign(x) * 0.03, -0.14, z], s: [0.06, 0.22, 0.06], kind: 'grid', layer: 3, g: Math.round(z) % 5 === 0 ? 0.4 : 0.22 });
        const { B, E } = cityItems(T, items);
        B.forEach((b) => {
          const per = [], hw = b.type === 'db' ? 1.55 : b.w / 2 + 0.25, hd = b.type === 'db' ? 1.55 : b.d / 2 + 0.25;
          for (let x = -hw; x < hw; x += 0.15) per.push([x, -hd]);
          for (let z = -hd; z < hd; z += 0.15) per.push([hw, z]);
          for (let x = hw; x > -hw; x -= 0.15) per.push([x, hd]);
          for (let z = hd; z > -hd; z -= 0.15) per.push([-hw, z]);
          per.forEach(([x, z], k) => items.push({ p: [b.x + x, 0.008, b.z + z], s: Math.abs(z) === hd ? [0.17, 0.02, 0.13] : [0.13, 0.02, 0.17], kind: 'ol', depth: b.depth, u: k / per.length }));
        });
        E.forEach(([a, b, depth]) => {
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 0.18);
          for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; items.push({ p: [a[0] + (b[0] - a[0]) * f, 0.008, a[1] + (b[1] - a[1]) * f], s: [0.1, 0.02, 0.1], kind: 'pl', depth, f }); }
        });
        const ctx = {};
        return assemble(THREE, opts, items, {
          frame(t) {
            ctx.c = fract(t / 18 + 0.78);
            ctx.sink = smooth(0.93, 0.985, ctx.c);
            ctx.run = plateau(ctx.c, 0.7, 0.74, 0.9, 0.92);
            ctx.beacon = plateau(ctx.c, 0.78, 0.8, 0.9, 0.92);
            ctx.clear = 1 - smooth(0.98, 1, ctx.c);
            return ctx;
          },
          mod(it, o, t, c) {
            const lit = smooth(0.6 + it.depth * 0.03, 0.63 + it.depth * 0.03, c.c) * (1 - c.sink);
            switch (it.kind) {
              case 'ol': {
                const pen = (c.c - 0.03 - it.depth * 0.035) / 0.07 - it.u;
                o.s.multiplyScalar(pen > 0 ? c.clear : 0);
                o.g = (0.65 * (1 - smooth(0.12, 0.3, c.c - it.depth * 0.035)) + 0.25) * c.clear;
                o.h = 0.7 * clamp(1 - pen * 20) * c.clear;
                break;
              }
              case 'pl': { const draw = clamp((c.c - 0.2 - it.depth * 0.025) / 0.05); o.s.multiplyScalar(it.f < draw ? c.clear : 0); o.g = (0.35 + 0.3 * lit) * c.clear; break; }
              case 'blk': case 'strip': case 'beacon': {
                const r = clamp((c.c - 0.32 - it.depth * 0.02) / 0.055) * (1 - c.sink), own = clamp(r * it.ny - it.j);
                o.s.multiplyScalar(own);
                if (it.kind === 'strip') o.g = 0.85 * own;
                else if (it.kind === 'beacon') o.h = 0.3 * own + 1.0 * c.beacon * (0.8 + 0.2 * Math.sin(t * 6));
                else if (it.top) o.h = 0.45 * own;
                if (it.kind === 'blk' && it.g) o.g = it.g + 0.25 * own;
                break;
              }
              case 'link': { const up = clamp((c.c - 0.5 - it.depth * 0.015) / 0.05) * (1 - c.sink); o.p.y = 0.35 * up; o.s.multiplyScalar(clamp(up * 4)); o.g = 0.12 + 0.5 * up; break; }
              case 'pulse': { const u = fract(t * 0.6 + it.ph); o.p.set(it.a[0] + (it.b[0] - it.a[0]) * u, 0.38, it.a[1] + (it.b[1] - it.a[1]) * u); o.s.multiplyScalar(c.run); o.h = 1.15; break; }
              case 'qmsg': o.p.x = -8 + fract(t * 0.12 + it.k / 8) * 16; o.s.multiplyScalar(c.run); o.g = 0.5; break;
              default:
            }
          },
        });
      },
    },
    {
      name: 'Стойки с выдвижными юнитами',
      note: 'Три плотные серверные стойки: по двадцать юнитов из плит, у каждого ручки, решётка вентиляции и полоска индикаторов, по бокам перфорированные стенки. Сверху коммутаторы с рядами портов, между стойками кабели, по которым бегут импульсы. Юниты по очереди выезжают вперёд и светятся изнутри.',
      view: { yaw: -0.55, pitch: 0.22 },
      build(THREE, opts = {}) {
        const items = [], ROWS = 20, PY = 0.98, RX = [-7.2, 0, 7.2];
        let unit = 0;
        for (const rx of RX) {
          for (let row = 0; row < ROWS; row++, unit++) {
            const y = -9.3 + row * PY;
            for (let i = 0; i < 7; i++) items.push({ p: [rx + (i - 3) * 0.84, y, 0], s: [0.78, 0.84, 4.6], part: 'unit', unit });
            for (const sx of [-1, 1]) items.push({ p: [rx + sx * 2.75, y, 2.42], s: [0.16, 0.6, 0.26], part: 'unit', unit });
            for (let v = 0; v < 3; v++) items.push({ p: [rx - 1.1, y - 0.25 + v * 0.25, 2.36], s: [2.6, 0.09, 0.14], part: 'unit', unit });
            for (let k = 0; k < 4; k++) items.push({ p: [rx + 1.2 + k * 0.32, y, 2.38], s: [0.2, 0.2, 0.16], part: 'led', unit, k });
          }
          for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let k = 0; k < ROWS; k++) items.push({ p: [rx + sx * 3.25, -9.3 + k * PY, sz * 2.5], s: [0.35, 0.92, 0.35], part: 'post' });
          for (const sx of [-1, 1]) for (let k = 0; k < ROWS; k++) for (let j = 0; j < 4; j++) items.push({ p: [rx + sx * 3.25, -9.3 + k * PY, (j - 1.5) * 1.15], s: [0.12, 0.8, 0.95], part: 'post' });
          for (const y of [-10.4, 9.95]) for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) items.push({ p: [rx + (i - 2.5) * 1.1, y, (k - 1.5) * 1.3], s: [1.0, 0.3, 1.2], part: 'post' });
          for (let i = 0; i < 6; i++) items.push({ p: [rx + (i - 2.5) * 1.05, 10.6, 0], s: [0.98, 0.7, 4.2], part: 'post' });
          for (let i = 0; i < 14; i++) for (let j = 0; j < 2; j++) items.push({ p: [rx - 2.6 + i * 0.4, 10.45 + j * 0.32, 2.15], s: [0.28, 0.2, 0.14], part: 'port', i, j, rx });
        }
        for (let a = 0; a < 2; a++) for (const dz of [-1.2, 0, 1.2]) {
          const x0 = RX[a] + 2.4, x1 = RX[a + 1] - 2.4;
          for (let k = 0; k <= 12; k++) {
            const u = k / 12, x = x0 + (x1 - x0) * u, y = 11.2 + 1.6 * Math.sin(Math.PI * u);
            items.push({ p: [x, y, dz], s: [0.42, 0.18, 0.18], r: [0, 0, Math.cos(Math.PI * u) * 0.9], part: 'cable', u, dz });
          }
        }
        const ORDER = Array.from({ length: unit }, (_, i) => i).sort((a, b) => hash(a + 3) - hash(b + 3)), ctx = {};
        return assemble(THREE, opts, items, {
          frame(t) {
            const slot = 0.9, n = Math.floor(t / slot), f = t / slot - n;
            ctx.active = ORDER[imod(n, ORDER.length)]; ctx.out = 2.6 * plateau(f, 0, 0.3, 0.7, 1);
            return ctx;
          },
          mod(it, o, t, c) {
            if (it.part === 'post') return;
            if (it.part === 'port') { o.g = hash(it.i * 3 + it.j * 7 + it.rx + Math.floor(t * 6)) > 0.5 ? 0.7 : 0.06; return; }
            if (it.part === 'cable') { o.g = 0.04 + 0.8 * bell(wrap(it.u - t * 0.6 - it.dz * 0.2), 0.06); return; }
            const out = it.unit === c.active ? c.out : 0;
            o.p.z += out;
            if (it.part === 'unit') o.h = 0.55 * out / 2.6;
            else o.g = hash(it.unit * 13 + it.k * 5 + Math.floor(t * 5)) > 0.45 ? 0.9 : 0.08;
          },
        });
      },
    },
    {
      name: 'Слои сервиса',
      note: 'Как я строю сервис, по слоям сверху вниз: клиент, API-шлюз, сервисы (основной и воркер), очередь, база данных. Слои встают на место по одному, связи между ними выведены вперёд светящимися трубками. Клиент отправляет запрос: он проходит через шлюз в сервис. Сервис публикует сообщение в очередь и сразу отвечает клиенту. Сообщение едет по очереди, воркер забирает его и пишет в базу, база вспыхивает. Ни один блок не появляется из ниоткуда: всё движется только по трубкам.',
      view: { yaw: -0.5, pitch: 0.32 },
      build(THREE, opts = {}) {
        const T = tools(THREE), items = [], Y = [0, 4, 8, 12, 16], F = 4.8, P = 0.5, qg = T.Q();
        for (let l = 0; l < 5; l++) for (let i = 0; i < 24; i++) for (let k = 0; k < 16; k++) {
          const edge = i === 0 || k === 0 || i === 23 || k === 15;
          items.push({ p: [-6 + (i + 0.5) * P, Y[l], -4 + (k + 0.5) * P], s: [0.46, 0.18, 0.46], g: edge ? 0.22 : 0, kind: 'plate', l });
        }
        const top = (l) => Y[l] + 0.09;
        for (const [cx, main] of [[3, 1], [-1.5, 0]]) for (let lv = 0; lv < 7; lv++) {
          const tmp = [];
          hoop(tmp, top(0) + 0.25 + lv * 0.42, 1.2, 0.4, 0.36, 0.3, { kind: 'db', l: 0, lv, main, g: lv === 6 ? 0.25 : 0 });
          tmp.forEach((it) => { it.p[0] += cx; items.push(it); });
          if (lv === 6) for (let x = -0.8; x <= 0.81; x += 0.4) for (let z = -0.8; z <= 0.81; z += 0.4) if (Math.hypot(x, z) < 1.0) items.push({ p: [cx + x, top(0) + 0.25 + lv * 0.42, z], s: [0.36, 0.14, 0.36], kind: 'db', l: 0, lv, main });
        }
        for (let i = 0; i < 18; i++) {
          const x = -4.25 + i * 0.5;
          items.push({ p: [x, top(1) + 0.12, 0], s: [0.46, 0.22, 1.6], kind: 'c', l: 1, g: i % 2 ? 0.08 : 0 });
          for (const sz of [-0.95, 0.95]) if (Math.abs(x + 3.6) > 0.4 && Math.abs(x - 3.6) > 0.4) items.push({ p: [x, top(1) + 0.45, sz], s: [0.46, 0.44, 0.14], kind: 'c', l: 1 });
        }
        for (const [cx, role] of [[-3, 'svc'], [3, 'worker']]) {
          for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 3; k++) items.push({ p: [cx + (i - 1.5) * 0.42, top(2) + 0.22 + j * 0.42, (k - 1) * 0.42], s: [0.38, 0.38, 0.38], kind: 'c', l: 2 });
          for (let i = 0; i < 4; i++) items.push({ p: [cx + (i - 1.5) * 0.42, top(2) + 1.0, 0.68], s: [0.36, 0.12, 0.1], kind: role, l: 2 });
        }
        const gear = [];
        hoop(gear, top(2) + 1.95, 0.6, 0.3, 0.22, 0.2, { kind: 'gear', l: 2 });
        gear.forEach((it) => { it.p[0] += 3; items.push(it); });
        for (let i = 0; i < 20; i++) for (let j = 0; j < 3; j++) for (const z of [-0.3, 0.3]) {
          const x = -4.75 + i * 0.5, port = z > 0 && j === 1 && (Math.abs(x + 2.6) < 0.3 || Math.abs(x + 1.4) < 0.3);
          items.push({ p: [x, top(3) + 0.22 + j * 0.42, z], s: port ? [0.4, 0.34, 0.18] : [0.46, 0.38, 0.5], kind: port ? 'port' : 'c', l: 3, g: port ? 0.15 : 0, px: x });
        }
        for (let i = 0; i < 11; i++) for (let k = 0; k < 6; k++) items.push({ p: [-3 + (i - 5) * 0.36, top(4) + 0.08, 0.2 + k * 0.36], s: [0.33, 0.1, 0.33], kind: 'c', l: 4 });
        for (let i = 0; i < 11; i++) for (let j = 0; j < 7; j++) {
          const inner = j > 0 && j < 6 && i > 0 && i < 10;
          items.push({ p: [-3 + (i - 5) * 0.36, top(4) + 0.25 + j * 0.36, -0.2], s: [0.33, 0.33, inner ? 0.08 : 0.14], kind: inner ? 'screen' : 'c', l: 4, seed: hash(i * 7 + j) });
        }
        for (let i = 0; i < 4; i++) for (let j = 0; j < 7; j++) items.push({ p: [2.6 + i * 0.32, top(4) + 0.25 + j * 0.32, 0], s: [0.29, 0.29, 0.12], kind: j > 0 && j < 6 && i > 0 && i < 3 ? 'screen' : 'c', l: 4, seed: hash(i * 3 + j * 5) });
        const line = (pts) => { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])); return { pts, cum, L: cum[cum.length - 1] }; };
        const PATHS = [
          line([[-2.6, top(4) + 1.3, 0.1], [-2.6, top(4) + 1.3, F], [-2.6, top(3) + 0.64, F], [-2.6, top(3) + 0.64, 0.6], [-2.6, top(3) + 0.64, F], [-2.6, top(2) + 0.9, F], [-2.6, top(2) + 0.9, 0.8]]),
          line([[-1.4, top(2) + 0.5, 0.8], [-1.4, top(2) + 0.5, F], [-1.4, top(3) + 0.64, F], [-1.4, top(3) + 0.64, 0.6], [-1.4, top(3) + 0.64, F], [-1.4, top(4) + 1.0, F], [-1.4, top(4) + 1.0, 0.1]]),
          line([[-3.6, top(2) + 0.5, 0.8], [-3.6, top(2) + 0.5, F], [-3.6, top(1) + 0.5, F], [-3.6, top(1) + 0.5, 0], [3.6, top(1) + 0.5, 0], [3.6, top(1) + 0.5, F], [3.6, top(2) + 0.5, F], [3.6, top(2) + 0.5, 0.8]]),
          line([[2.4, top(2) + 0.5, 0.8], [2.4, top(2) + 0.5, F], [2.4, top(0) + 1.6, F], [2.4, top(0) + 1.6, 1.4]]),
        ];
        const WIN = [[0, 0.26], [0.3, 0.52], [0.3, 0.64], [0.68, 0.84]];
        PATHS.forEach((pl, pi) => {
          for (let i = 1; i < pl.pts.length; i++) {
            const a = pl.pts[i - 1], b = pl.pts[i], L = pl.cum[i] - pl.cum[i - 1];
            if (pi === 2 && i === 4) continue;
            const n = Math.max(1, Math.round(L / 0.35)), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const ax = Math.abs(d[0]) > 1e-3 ? 0 : Math.abs(d[1]) > 1e-3 ? 1 : 2;
            for (let k = 0; k < n; k++) {
              const f = (k + 0.5) / n, s = [0.16, 0.16, 0.16];
              s[ax] = (L / n) * 0.8;
              items.push({ p: [a[0] + d[0] * f, a[1] + d[1] * f, a[2] + d[2] * f], s, kind: 'link', pi, sa: pl.cum[i - 1] + f * L, l: 5 });
            }
          }
        });
        const KINDS = ['req', 'ack', 'msg', 'write'];
        for (let pi = 0; pi < 4; pi++) for (let i = 0; i < 8; i++) {
          const v = [((i & 1) - 0.5) * 0.3, ((i & 2 ? 1 : 0) - 0.5) * 0.3, ((i & 4 ? 1 : 0) - 0.5) * 0.3];
          items.push({ p: v, s: pi === 2 ? [0.28, 0.12, 0.28] : [0.27, 0.27, 0.27], kind: 'blk', pi, role: KINDS[pi] });
        }
        const ctx = { slot: [0, 0, 0, 0, 0, 0], head: [-9, -9, -9, -9], at: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], on: [0, 0, 0, 0] };
        const posAt = (pl, s, out) => {
          let i = 1;
          while (i < pl.cum.length - 1 && pl.cum[i] < s) i++;
          const a = pl.pts[i - 1], b = pl.pts[i], f = clamp((s - pl.cum[i - 1]) / (pl.cum[i] - pl.cum[i - 1] || 1));
          out[0] = a[0] + (b[0] - a[0]) * f; out[1] = a[1] + (b[1] - a[1]) * f; out[2] = a[2] + (b[2] - a[2]) * f;
        };
        return assemble(THREE, opts, items, {
          frame(t) {
            const c = fract(t / 24 + 0.62), down = smooth(0.95, 0.995, c);
            for (let l = 0; l < 5; l++) ctx.slot[l] = smooth(0.02 + (4 - l) * 0.05, 0.07 + (4 - l) * 0.05, c) * (1 - down);
            ctx.slot[5] = smooth(0.28, 0.32, c) * (1 - down);
            const run = c > 0.33 && c < 0.94, u = fract(t / 7);
            for (let pi = 0; pi < 4; pi++) {
              const [w0, w1] = WIN[pi], e = (u - w0) / (w1 - w0), pl = PATHS[pi];
              ctx.on[pi] = run && e >= 0 && e <= 1 ? 1 : 0;
              ctx.head[pi] = ctx.on[pi] ? smooth(0, 1, e) * pl.L : -9;
              if (ctx.on[pi]) posAt(pl, ctx.head[pi], ctx.at[pi]);
            }
            ctx.u = u; ctx.run = run ? 1 : 0;
            ctx.dbFlash = run ? bell(u - 0.86, 0.03) : 0; ctx.screen = run ? bell(u - 0.54, 0.03) : 0; ctx.gear = run ? plateau(u, 0.62, 0.64, 0.7, 0.72) : 0;
            return ctx;
          },
          mod(it, o, t, c) {
            if (it.kind === 'blk') {
              if (!c.on[it.pi]) { o.s.multiplyScalar(0); return; }
              const a = c.at[it.pi];
              o.p.x += a[0]; o.p.y += a[1]; o.p.z += a[2];
              if (it.role === 'ack') o.g = 0.9; else o.h = 1.15;
              return;
            }
            const e = c.slot[it.l];
            if (it.kind === 'link') {
              o.s.multiplyScalar(e > 0.01 ? 1 : 0);
              o.g = 0.12 * e + (c.on[it.pi] ? 0.95 * bell(it.sa - c.head[it.pi], 0.9) : 0);
              return;
            }
            o.p.y += 5 * (1 - e) * (1 - e);
            o.s.multiplyScalar(e);
            switch (it.kind) {
              case 'db': o.h = it.main ? 0.15 * c.run + 1.0 * c.dbFlash * (it.lv >= 4 ? 1 : 0.4) : 0.1 * c.run; break;
              case 'port': o.g = 0.15 + 0.85 * (c.on[0] && Math.abs(it.px + 2.6) < 0.3 ? bell(c.u - 0.12, 0.04) : 0) + 0.85 * (c.on[1] && Math.abs(it.px + 1.4) < 0.3 ? bell(c.u - 0.42, 0.04) : 0); break;
              case 'screen': o.g = (0.08 + 0.35 * it.seed) * e + 0.7 * c.screen; break;
              case 'svc': o.g = 0.2 + 0.7 * (c.run ? bell(c.u - 0.28, 0.04) : 0); break;
              case 'worker': o.g = 0.2 + 0.7 * c.gear; break;
              case 'gear': T.turn(o, 3, 0, 0, T.qe(0, t * 0.5 + c.gear * 2, 0, 'XYZ', qg)); o.g = 0.3 * c.gear; break;
              case 'plate': if (it.g) o.g = 0.22 * e; break;
              default:
            }
          },
        });
      },
    },
  ],

  contacts: [
    {
      name: 'Монолит с надписью',
      picked: true,
      note: 'Решение владельца: на контактах фигура собирается обратно в стартовый куб «Монолита» с надписью L0GIN0UT над ступенчатой выемкой. Отдельного объекта нет, это то же состояние, что на первом экране.',
      view: { yaw: -0.72, pitch: 0.36 },
      build(THREE, opts = {}) {
        return buildReference(THREE, 'contacts', opts);
      },
    },
  ],
};
