// Port of the CURRENT monolith figures (concepts/monolith.html, init()) for side-by-side comparison in the lab.
// monolithItems(THREE, key) -> { items: [{ p, q:[x,y,z,w], s, g, t, ap, h }], rot: [pitch, yaw] } in page units,
// with the same module budget (N = 2744, desktop), the same seeds and the same normalisation radius as the page.

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MONOLITH_FOR = {
  'bci-samara': 'gateway', traumagaze: 'eye', 'limb-function': 'gait', 'industrial-ids': 'field',
  oncue: 'bus', pillpal: 'pill', 'vr-hand': 'hand', fantazer: 'ziggurat',
  experience: 'rack', service: 'layers', contacts: 'cube',
};

export function monolithItems(THREE, key) {
  const CN = 14, N = CN * CN * CN;
  const rnd = mulberry32(1337);
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  
  const _e = new THREE.Euler(), _q = new THREE.Quaternion();
  const qEuler = (x, y, z, order = 'XYZ') => { _e.set(x, y, z, order); _q.setFromEuler(_e); return [_q.x, _q.y, _q.z, _q.w]; };
  
  /* distance from point to segment a-b; also returns the position t along it */
  const seg = { d: 0, t: 0 };
  function segD(x, y, z, a, b) {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const t = clamp01(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / (abx * abx + aby * aby + abz * abz));
    seg.t = t;
    seg.d = Math.hypot(x - a[0] - abx * t, y - a[1] - aby * t, z - a[2] - abz * t);
    return seg.d;
  }
  const chain = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);
  
  /* fills a solid described by fn(x,y,z,pitch) -> glow|null with up to n cubes; grid pitch is tuned to the budget */
  function voxelize(fn, b, n) {
    const scan = (sp, out) => {
      const nx = Math.floor((b[1] - b[0]) / sp), ny = Math.floor((b[3] - b[2]) / sp), nz = Math.floor((b[5] - b[4]) / sp);
      const ox = (b[0] + b[1] - (nx - 1) * sp) / 2, oy = (b[2] + b[3] - (ny - 1) * sp) / 2, oz = (b[4] + b[5] - (nz - 1) * sp) / 2;
      let c = 0;
      for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
        const x = ox + i * sp, y = oy + j * sp, z = oz + k * sp, g = fn(x, y, z, sp);
        if (g === null) continue;
        c++;
        if (out) out.push({ p: [x, y, z], s: [sp, sp, sp], g });
      }
      return c;
    };
    let sp = Math.cbrt((b[1] - b[0]) * (b[3] - b[2]) * (b[5] - b[4]) / n), best = null;
    for (let it = 0; it < 8; it++) {
      const c = scan(sp);
      if (c <= n && (!best || c > best.c)) best = { sp, c };
      if (best && best.c >= n * 0.94) break;
      sp = c ? sp * Math.cbrt(c / (n * 0.97)) : sp * 0.6;
    }
    const out = [];
    scan(best ? best.sp : sp, out);
    return out.slice(0, n);
  }
  
  /* ---------- shape generators: each returns items {p,q,s,g,t,ap,tag} ---------- */
  const SHAPES = {
    /* single entry point in front of services */
    gateway: { rot: [0.14, -0.6], make(n) {
      const T = 8, S = Math.max(6, Math.round(n / T)), R = 9, r = 1.7, out = [];
      const tang = (2 * Math.PI * R / S) * 0.78, around = (2 * Math.PI * r / T) * 0.82;
      for (let s = 0; s < S; s++) {
        const u = (s / S) * Math.PI * 2;
        for (let t = 0; t < T; t++) {
          const v = (t / T) * Math.PI * 2, rho = R + r * Math.cos(v);
          out.push({ p: [rho * Math.cos(u), rho * Math.sin(u), r * Math.sin(v)], q: qEuler(0, -v, u, 'ZYX'),
            s: [0.62, tang, around], g: t === T / 2 ? 0.5 : 0 });
        }
      }
      return out;
    } },
    /* eye-tracking: almond lids, domed iris, glowing pupil */
    eye: { rot: [0.12, -0.38], make(n) {
      const w = 10, h = 4.6, R = (w * w + h * h) / (2 * h), c = R - h;
      return voxelize((x, y, z) => {
        const de = Math.min(R - Math.hypot(x, y + c), R - Math.hypot(x, y - c));
        if (de < 0) return null;
        if (de < 1.05 && Math.abs(z) < 0.95) return 0;
        const r = Math.hypot(x, y);
        if (r < 4.3) {
          const cap = 0.5 + 1.7 * Math.sqrt(Math.max(0, 1 - (r / 4.3) ** 2));
          if (z > -0.7 && z < cap) return r < 1.7 ? 0.95 : r > 3.5 ? 0.12 : 0;
        }
        return null;
      }, [-10.6, 10.6, -5, 5, -1.2, 2.4], n);
    } },
    /* video gait analysis: walking pose skeleton, keypoints lit, detection-box corners */
    gait: { rot: [0.04, -0.3], make(n) {
      const f = 0.9, J = {
        head: [0.6, 15.3, 0], neck: [0.3, 13, 0], pelvis: [0, 6, 0],
        shR: [0.4, 12.4, f], elR: [-1.4, 9.8, f], wrR: [-2.2, 7.6, f],
        shL: [0.4, 12.4, -f], elL: [1.8, 10, -f], wrL: [3.2, 8.2, -f],
        hipR: [0.2, 6, f], knR: [2.4, 2.8, f], anR: [3.0, -1.0, f], toR: [4.7, -1.3, f],
        hipL: [-0.2, 6, -f], knL: [-1.0, 2.6, -f], anL: [-3.0, 0.4, -f], toL: [-1.7, -1.2, -f],
      };
      const bones = [[J.neck, J.pelvis], [J.hipR, J.hipL], [J.shR, J.shL],
        ...chain([J.shR, J.elR, J.wrR]), ...chain([J.shL, J.elL, J.wrL]),
        ...chain([J.hipR, J.knR, J.anR, J.toR]), ...chain([J.hipL, J.knL, J.anL, J.toL])];
      const joints = ['neck', 'shR', 'elR', 'wrR', 'shL', 'elL', 'wrL', 'hipR', 'knR', 'anR', 'toR', 'hipL', 'knL', 'anL', 'toL'].map((k) => J[k]);
      const x0 = -6.5, x1 = 7.5, y0 = -2.6, y1 = 17.6, L = 2.6;
      const corners = [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]
        .flatMap(([x, y, sx, sy]) => [[[x, y, 0], [x + sx * L, y, 0]], [[x, y, 0], [x, y + sy * L, 0]]]);
      return voxelize((x, y, z, sp) => {
        for (const j of joints) {
          const r = Math.hypot(x - j[0], y - j[1], z - j[2]);
          if (r < 0.85) return r < Math.max(0.5, sp * 0.75) ? 0.9 : 0;
        }
        if (Math.hypot(x - J.head[0], y - J.head[1], z - J.head[2]) < 1.75) return 0;
        for (const [a, b] of bones) if (segD(x, y, z, a, b) < 0.6) return 0;
        for (const [a, b] of corners) if (segD(x, y, z, a, b) < 0.45) return 0.45;
        return null;
      }, [-7.2, 8.2, -3.3, 18.3, -2, 2], n);
    } },
    /* traffic field with one anomaly spike */
    field: { rot: [0.62, 0.55], make(n) {
      const g = Math.max(2, Math.floor(Math.sqrt(n))), sp = 26 / g, out = [];
      for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
        const x = (i - (g - 1) / 2) * sp, z = (j - (g - 1) / 2) * sp;
        const base = 0.35 + 0.5 * (Math.sin(x * 0.7 + 1) * Math.cos(z * 0.55) + 1) * 0.5 + rnd() * 0.3;
        const bump = 7 * Math.exp(-((x - 2.6) ** 2 + (z + 1.6) ** 2) / 2.4);
        const h = base + bump;
        out.push({ p: [x, h / 2 - 3, z], s: [sp * 0.83, h, sp * 0.83], g: bump > 0.8 ? Math.min(0.9, bump / 6) : 0 });
      }
      return out;
    } },
    /* 13 service blocks spiralling around one event bus, each wired to it */
    bus: { rot: [0.35, 0.5], make(n) {
      const K = 13, RAD = 6.5, HB = 1.25, bus = [[-11, 0, 0], [11, 0, 0]];
      const svc = Array.from({ length: K }, (_, k) => {
        const x = -10 + (k * 20) / (K - 1), a = k * 2.4;
        return [x, RAD * Math.cos(a), RAD * Math.sin(a)];
      });
      return voxelize((x, y, z) => {
        if (segD(x, y, z, bus[0], bus[1]) < 1.35) return Math.floor((x + 11) / 1.6) % 3 === 0 ? 0.55 : 0;
        for (const s of svc) {
          if (Math.abs(x - s[0]) > HB) continue;
          if (Math.max(Math.abs(y - s[1]), Math.abs(z - s[2])) < HB) return 0;
          if (Math.abs(x - s[0]) < 0.5 && segD(x, y, z, [s[0], 0, 0], s) < 0.5) return 0.3;
        }
        return null;
      }, [-12, 12, -8, 8, -8, 8], n);
    } },
    /* mobile app: phone frame with dose rows, a capsule laid across it */
    pill: { rot: [0.1, -0.45], make(n) {
      const pa = [-4.8, -3.4, 2.7], pb = [4.8, 3.4, 2.7], PR = 2.4;
      const rr = (x, y, hx, hy, r) => {
        const qx = Math.abs(x) - hx + r, qy = Math.abs(y) - hy + r;
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      };
      const rows = [7, 5.2, -5.2, -7];
      return voxelize((x, y, z) => {
        if (segD(x, y, z, pa, pb) < PR) {
          if (Math.abs(seg.t - 0.5) < 0.035) return null;
          return seg.t < 0.5 ? 0.35 : 0;
        }
        if (Math.abs(z) < 0.75) {
          const d = rr(x, y, 5, 9.5, 1.8);
          if (d < 0 && d > -1.15) return 0;
        }
        if (Math.abs(z) < 0.4) for (let r = 0; r < rows.length; r++) {
          if (Math.abs(y - rows[r]) > 0.4) continue;
          if (x > -3.5 && x < -2.6) return r % 2 ? 0 : 0.7;
          if (x > -2.1 && x < 3.5) return 0;
        }
        return null;
      }, [-7.4, 7.4, -10, 10, -0.9, 5.3], n);
    } },
    /* EMG-driven hand: forearm with eight electrodes, palm, four fingers, thumb */
    hand: { rot: [0.06, 0.32], make(n) {
      const arm = [[0, -15, 0], [0, -3.4, 0]], ER = 8;
      const fingers = [
        [[-1.95, 2.3, 0], [-2.3, 5.2, 0.25], [-2.5, 7.3, 0.7]],
        [[-0.65, 2.5, 0], [-0.7, 5.7, 0.25], [-0.75, 8.1, 0.7]],
        [[0.65, 2.4, 0], [0.95, 5.3, 0.25], [1.15, 7.6, 0.7]],
        [[1.95, 2.0, 0], [2.5, 4.3, 0.25], [2.9, 6.0, 0.6]],
        [[-2.3, -1.6, 0.3], [-4.0, 0.5, 0.6], [-4.9, 2.6, 0.9]],
      ].flatMap(chain);
      const palm = (x, y, z) => {
        const qx = Math.abs(x) - 2.2, qy = Math.abs(y + 0.4) - 2.6, qz = Math.abs(z) - 0.45;
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.45;
      };
      return voxelize((x, y, z, sp) => {
        const d = segD(x, y, z, arm[0], arm[1]), r = 2.15 - 0.55 * seg.t;
        if (d < r) {
          if (y > -11.8 && y < -8.8 && d > r - Math.max(1.1, sp * 1.2)) {
            const a = Math.atan2(z, x) / (Math.PI * 2 / ER), off = Math.abs(a - Math.round(a));
            if (off < Math.max(0.2, (sp * 0.6 * ER) / (Math.PI * 2 * d))) return 0.95;
          }
          return 0;
        }
        if (palm(x, y, z) < 0) return 0;
        for (const [a, b] of fingers) if (segD(x, y, z, a, b) < 0.74) return 0;
        return null;
      }, [-6, 4.2, -15.6, 9, -2.4, 2.4], n);
    } },
    /* stepped tiers */
    ziggurat: { rot: [0.5, 0.785], make(n) {
      const out = []; let m = 1, sum = 1;
      while (sum + (m + 2) ** 2 <= n * 0.8) { m += 2; sum += m * m; }
      const levels = (m + 1) / 2;
      for (let L = 0; L < levels; L++) {
        const s = m - 2 * L, y = L - levels / 2;
        for (let x = 0; x < s; x++) for (let z = 0; z < s; z++)
          out.push({ p: [x - (s - 1) / 2, y, z - (s - 1) / 2], g: s === 1 ? 0.9 : 0 });
      }
      const rem = n - out.length, rad = m / 2 + 3;
      for (let k = 0; k < rem; k++) {
        const f = k / Math.max(1, rem), a = k * 0.42;
        out.push({ p: [Math.cos(a) * rad, -levels / 2 + f * levels * 1.4, Math.sin(a) * rad], q: qEuler(0, -a, 0),
          s: [0.34, 0.34, 0.34], g: k % 11 === 0 ? 0.6 : 0 });
      }
      return out;
    } },
  };
  function normalize(items, R) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const it of items) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], it.p[a]); mx[a] = Math.max(mx[a], it.p[a]); }
    const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    let r = 0.001;
    for (const it of items) r = Math.max(r, Math.hypot(it.p[0] - c[0], it.p[1] - c[1], it.p[2] - c[2]));
    const k = R / r;
    for (const it of items) {
      it.p = [(it.p[0] - c[0]) * k, (it.p[1] - c[1]) * k, (it.p[2] - c[2]) * k];
      it.s = (it.s || [1, 1, 1]).map((v) => v * k);
      if (it.ap) it.ap = [it.ap[0] * k, (it.ap[1] - c[0]) * k, it.ap[2] * k];
    }
    return items;
  }
  function layersItems() {
    const q = Math.floor(N / 4), f = Math.sqrt(q / 243), out = [];
    const s0 = Math.ceil(Math.sqrt(q / 3)), d0 = 9 / s0, data = [];
    for (let y = 0; y < 3; y++) for (let z = 0; z < s0; z++) for (let x = 0; x < s0; x++)
      data.push({ p: [(x - (s0 - 1) / 2) * d0, -10 + y * d0, (z - (s0 - 1) / 2) * d0], s: [d0, d0, d0], tag: 0 });
    out.push(...data.slice(0, q));
  
    let m = Math.ceil(17 * f), api = [];
    for (; api.length < q; m++) {
      api = [];
      const sp = (17 * 0.95) / m, sz = (0.82 * 17) / m;
      for (let x = 0; x < m; x++) for (let z = 0; z < m; z++) {
        if (x % 4 === 2 && z % 4 === 2) continue;
        api.push({ p: [(x - (m - 1) / 2) * sp, -3.4, (z - (m - 1) / 2) * sp], s: [sz, 0.5, sz], tag: 1 });
      }
    }
    api.sort((a, b) => Math.hypot(a.p[0], a.p[2]) - Math.hypot(b.p[0], b.p[2]));
    out.push(...api.slice(0, q));
  
    const lanes = 9, per = Math.ceil(q / lanes), step = 21 / per, lw = Math.min(step * 0.8, (0.5 * 27) / per);
    let cnt = 0;
    for (let l = 0; l < lanes; l++) for (let k = 0; k < per && cnt < q; k++, cnt++)
      out.push({ p: [-10.5 + k * step, 2.6, (l - 4) * 1.3], s: [lw, 0.42, 0.85], t: 2,
        ap: [1.4 + (l % 3) * 0.6, -10.5, 21], g: (k + l * 3) % 9 === 0 ? 0.65 : 0, tag: 2 });
  
    const r = Math.max(4, Math.round(16 * f)), e = 15 / (r - 1), dep = [];
    for (let h = 0; h < 2; h++) for (let x = 0; x < r; x++) for (let z = 0; z < r; z++)
      if (x === 0 || z === 0 || x === r - 1 || z === r - 1) dep.push({ p: [(x - (r - 1) / 2) * e, 8.6 + h * e, (z - (r - 1) / 2) * e], s: [e, e, e], tag: 3 });
    const mi = Math.max(3, Math.round(11 * f)), ie = 10 / (mi - 1), inner = [];
    for (let x = 0; x < mi; x++) for (let z = 0; z < mi; z++)
      if (x % 4 !== 3 && z % 4 !== 3) inner.push([(x - (mi - 1) / 2) * ie, (z - (mi - 1) / 2) * ie]);
    for (let k = 0; dep.length < q; k++) {
      const c = inner[k % inner.length];
      dep.push({ p: [c[0], 8.6 + Math.floor(k / inner.length) * ie, c[1]], s: [0.9 * ie, 0.9 * ie, 0.9 * ie], tag: 3 });
    }
    out.push(...dep.slice(0, q));
    return out;
  }
  
  /* four racks of the same footprint at any budget: more modules means more, thinner units */
  function rackItems() {
    const out = [], racks = 4, w = Math.round(5 * Math.cbrt(N / 1000)), rows = Math.floor(N / (racks * w)), u = 5 / w;
    const rh = 25 / rows;
    for (let r = 0; r < racks; r++) for (let row = 0; row < rows; row++) for (let x = 0; x < w; x++)
      out.push({ p: [(r - 1.5) * 6.4 + (x - (w - 1) / 2) * u, (row - rows / 2) * rh, 0], s: [0.94 * u, 0.76 * rh, 3.2],
        g: rnd() < 0.035 ? 0.75 : 0 });
    return out;
  }
  
  const name = MONOLITH_FOR[key];
  let items, rot;
  if (name === 'rack') { items = normalize(rackItems(), 15); rot = [0.1, -0.5]; }
  else if (name === 'layers') { items = layersItems(); rot = [0.5, 0.62]; }
  else if (name === 'cube') {
    /* the hero state at a finer grid than the morph shapes: HCN^3 modules; the ones that leave carve a stepped pit
       into the top and float above it as the word, each bitmap pixel split into SUB x SUB modules */
    const HCN = 22, HU = 10 / HCN, HS = 1.06 * HU, HALF = (HCN - 1) / 2, CUBE_Y = -2.2, BOX = 0.92, HERO_ROT = [0.36, -0.72], TEXT_YAW = -0.16;
    items = [];
    for (let y = 0; y < HCN; y++) for (let z = 0; z < HCN; z++) for (let x = 0; x < HCN; x++) {
      const d = Math.min(x, HCN - 1 - x, y, HCN - 1 - y, z, HCN - 1 - z) / HALF;
      items.push({ p: [(x - HALF) * HU, CUBE_Y + (y - HALF) * HU, (z - HALF) * HU], s: [HS, HS, HS], h: Math.pow(clamp01(d * 1.7), 1.15) });
    }
    const CUBE_TOP = CUBE_Y + HALF * HU + (BOX * HS) / 2;
    const heroQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(HERO_ROT[0], HERO_ROT[1], 0, 'XYZ'));
    const heroQInv = heroQ.clone().invert();
    const textQWorld = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, TEXT_YAW, 0));
    const TEXT_WORLD = new THREE.Vector3(0, CUBE_TOP, 0).applyQuaternion(heroQ).add(new THREE.Vector3(0, 5.4, 0));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(heroQInv).toArray();
    const GLYPHS = {
      L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
      0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
      G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
      I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
      N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
      U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
      T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    };
    const WORD = 'L0GIN0UT', SUB = 3, PITCH = 0.4 / SUB, VOX = 0.9 * PITCH, FC = (WORD.length * 6 - 1) * SUB, FR = 7 * SUB;
    const pixels = [];
    [...WORD].forEach((ch, ci) => GLYPHS[ch].forEach((row, r) => [...row].forEach((px, c) => {
      if (px !== '#') return;
      for (let sy = 0; sy < SUB; sy++) for (let sx = 0; sx < SUB; sx++) {
        const fc = (ci * 6 + c) * SUB + sx, fr = r * SUB + sy;
        const w = new THREE.Vector3((fc - (FC - 1) / 2) * PITCH, ((FR - 1) / 2 - fr) * PITCH, 0).applyQuaternion(textQWorld).add(TEXT_WORLD);
        pixels.push({ col: fc / SUB, wx: w.x, local: w.applyQuaternion(heroQInv) });
      }
    })));
    const wv = new THREE.Vector3();
    const worldX = (i) => wv.fromArray(items[i].p).applyQuaternion(heroQ).x;
    const pit = items.map((it, i) => {
      const x = i % HCN, z = Math.floor(i / HCN) % HCN, y = Math.floor(i / (HCN * HCN));
      return [(HCN - 1 - y) + Math.max(Math.abs(x - HALF), Math.abs(z - HALF)) + i * 1e-7, i];
    }).sort((a, b) => a[0] - b[0]).slice(0, pixels.length).map((e) => e[1]);
    pit.sort((a, b) => worldX(a) - worldX(b));
    pixels.sort((a, b) => a.wx - b.wx);
    const tq = heroQInv.clone().multiply(textQWorld).toArray();
    pit.forEach((i, k) => {
      const px = pixels[k];
      items[i] = { p: px.local.toArray(), q: tq, s: [VOX, VOX, 0.7 / Math.sqrt(SUB)], h: 1, word: px.col, up };
    });
    rot = HERO_ROT;
  } else {
    const sh = SHAPES[name];
    items = normalize(sh.make(N), 13.5).slice(0, N);
    rot = sh.rot;
  }
  return { items, rot };
}
