// Shared, renderer-agnostic figure library for project shapes.
// window.SHAPES[key] = [variant, ...], the owner's pick first; variant = { name, note, parts, view, sway, still, picked, sample(n, seed), motion? }.
// sample(n, seed) -> { p: Float32Array(n*3) in [-1,1] (y up, centred), a: Float32Array(n) accent 0..1, g: Uint8Array(n) part id }.
// motion(t, base, out, g, pointer, vis?) writes animated positions for the same points; pointer = { x, y } in [-1,1];
// vis (optional Float32Array(n)) is reset to 1 and lowered by the motion for points that are hidden or fading.
// view = { yaw, pitch } start view in radians, sway = idle yaw amplitude in radians, still = motion time shown when animation is off,
// picked = chosen by the owner.
// window.SHAPE_VOXELS = { cells, close, shell, cellFor, sampleN } turns a sample into a culled, shaded voxel shell.
(function () {
  'use strict'
  const TAU = Math.PI * 2
  const DEG = Math.PI / 180
  const ZERO_PTR = { x: 0, y: 0 }

  function rng(seed) {
    let a = seed >>> 0 || 1
    return function () {
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const hash = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
  const fract = (x) => x - Math.floor(x)

  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const len = (a) => Math.hypot(a[0], a[1], a[2])
  const norm = (a) => mul(a, 1 / (len(a) || 1))
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

  function frame(w) {
    w = norm(w)
    const t = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
    const u = norm(cross(t, w))
    return [u, cross(w, u), w]
  }
  const at3 = (c, ax, x, y, z) => [
    c[0] + ax[0][0] * x + ax[1][0] * y + ax[2][0] * z,
    c[1] + ax[0][1] * x + ax[1][1] * y + ax[2][1] * z,
    c[2] + ax[0][2] * x + ax[1][2] * y + ax[2][2] * z,
  ]
  const rotX = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c] }
  const rotY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c] }
  const rotZ = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]] }
  function rotAxis(p, o, k, ang) {
    const v = sub(p, o), c = Math.cos(ang), s = Math.sin(ang), d = dot(k, v), x = cross(k, v)
    return [o[0] + v[0] * c + x[0] * s + k[0] * d * (1 - c), o[1] + v[1] * c + x[1] * s + k[1] * d * (1 - c), o[2] + v[2] * c + x[2] * s + k[2] * d * (1 - c)]
  }
  const onSphere = (r) => { const z = 2 * r() - 1, a = TAU * r(), s = Math.sqrt(1 - z * z); return [s * Math.cos(a), s * Math.sin(a), z] }
  const pick = (r, list) => { let k = r() * list.total; for (const e of list) { k -= e.area; if (k <= 0) return e } return list[list.length - 1] }
  const weighted = (list) => { list.total = list.reduce((s, e) => s + e.area, 0); return list }

  // ---- surface primitives: each returns { area, at(rng) -> [x,y,z] } ----

  function ellipsoid(c, r, o = {}) {
    const ax = o.axes || I3, e = o.e || 1
    const point = (d) => {
      const q = e === 1 ? d : d.map((v) => Math.sign(v) * Math.pow(Math.abs(v), e))
      const base = at3(c, ax, q[0] * r[0], q[1] * r[1], q[2] * r[2])
      return o.disp ? add(c, mul(sub(base, c), o.disp(base))) : base
    }
    const P = 1.6
    const area = 4 * Math.PI * Math.pow((Math.pow(r[0] * r[1], P) + Math.pow(r[0] * r[2], P) + Math.pow(r[1] * r[2], P)) / 3, 1 / P) * (e === 1 ? 1 : 1.2)
    return { area, at: (rr) => point(onSphere(rr)) }
  }

  function tube(a, b, ra, rb = ra, caps = true) {
    const ax = sub(b, a), L = len(ax), [u, v, w] = frame(ax)
    const side = Math.PI * (ra + rb) * L, ca = caps ? TAU * ra * ra : 0, cb = caps ? TAU * rb * rb : 0, rm = Math.max(ra, rb)
    return {
      area: side + ca + cb,
      at(r) {
        const k = r() * (side + ca + cb)
        if (k < side) {
          let t = r()
          for (let i = 0; i < 16 && r() * rm > ra + (rb - ra) * t; i++) t = r()
          const rad = ra + (rb - ra) * t, f = TAU * r(), cs = Math.cos(f) * rad, sn = Math.sin(f) * rad
          return [a[0] + ax[0] * t + u[0] * cs + v[0] * sn, a[1] + ax[1] * t + u[1] * cs + v[1] * sn, a[2] + ax[2] * t + u[2] * cs + v[2] * sn]
        }
        const atA = k < side + ca, d = onSphere(r), s = dot(d, w)
        const dd = (atA ? s > 0 : s < 0) ? mul(d, -1) : d
        return add(atA ? a : b, mul(dd, atA ? ra : rb))
      },
    }
  }

  function polyTube(pts, r0, r1 = r0, closed = false) {
    const list = closed ? pts.concat([pts[0]]) : pts
    const cum = [0]
    for (let i = 1; i < list.length; i++) cum.push(cum[i - 1] + len(sub(list[i], list[i - 1])))
    const total = cum[cum.length - 1] || 1, out = []
    for (let i = 1; i < list.length; i++) {
      out.push(tube(list[i - 1], list[i], r0 + (r1 - r0) * cum[i - 1] / total, r0 + (r1 - r0) * cum[i] / total))
    }
    return out
  }

  const FACES = { r: [0, 1, 2, 1], l: [0, 1, 2, -1], t: [1, 0, 2, 1], b: [1, 0, 2, -1], f: [2, 0, 1, 1], k: [2, 0, 1, -1] }
  function box(c, s, o = {}) {
    const ax = o.axes || I3
    const list = weighted((o.faces || 'rltbfk').split('').map((f) => { const [n, i, j, sg] = FACES[f]; return { n, i, j, sg, area: s[i] * s[j] } }))
    return {
      area: list.total,
      at(r) {
        const F = pick(r, list), q = [0, 0, 0]
        q[F.n] = F.sg * s[F.n] / 2
        q[F.i] = (r() - 0.5) * s[F.i]
        q[F.j] = (r() - 0.5) * s[F.j]
        return at3(c, ax, q[0], q[1], q[2])
      },
    }
  }

  function boxEdges(c, s, rad, axes = I3) {
    const out = [], h = mul(s, 0.5)
    for (let axis = 0; axis < 3; axis++) {
      const o1 = (axis + 1) % 3, o2 = (axis + 2) % 3
      for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        const a = [0, 0, 0], b = [0, 0, 0]
        a[axis] = -h[axis]; b[axis] = h[axis]; a[o1] = b[o1] = s1 * h[o1]; a[o2] = b[o2] = s2 * h[o2]
        out.push(tube(at3(c, axes, ...a), at3(c, axes, ...b), rad))
      }
    }
    return out
  }

  // Surface of revolution around axes[1]; profile = [[radius, height], ...].
  function lathe(prof, c, o = {}) {
    const ax = o.axes || I3, segs = []
    for (let i = 0; i + 1 < prof.length; i++) {
      const [r1, y1] = prof[i], [r2, y2] = prof[i + 1]
      const area = Math.PI * (r1 + r2) * Math.hypot(r2 - r1, y2 - y1)
      if (area > 0) segs.push({ r1, y1, r2, y2, area })
    }
    weighted(segs)
    return {
      area: segs.total,
      at(r) {
        const S = pick(r, segs), rm = Math.max(S.r1, S.r2)
        let t = r()
        for (let i = 0; i < 16 && r() * rm > S.r1 + (S.r2 - S.r1) * t; i++) t = r()
        const rad = S.r1 + (S.r2 - S.r1) * t, y = S.y1 + (S.y2 - S.y1) * t, f = TAU * r()
        return at3(c, ax, Math.cos(f) * rad, y, Math.sin(f) * rad)
      },
    }
  }

  function disc(c, R, n = [0, 0, 1], inner = 0) {
    const [u, v] = frame(n)
    return {
      area: Math.PI * (R * R - inner * inner),
      at(r) {
        const rr = Math.sqrt(inner * inner + (R * R - inner * inner) * r()), f = TAU * r()
        return add(c, add(mul(u, Math.cos(f) * rr), mul(v, Math.sin(f) * rr)))
      },
    }
  }

  function torus(c, R, rt, n = [0, 0, 1]) {
    const [u, v, w] = frame(n)
    return {
      area: 4 * Math.PI * Math.PI * R * rt,
      at(r) {
        const th = TAU * r(), ph = TAU * r(), k = R + rt * Math.cos(ph)
        return add(c, add(add(mul(u, Math.cos(th) * k), mul(v, Math.sin(th) * k)), mul(w, rt * Math.sin(ph))))
      },
    }
  }

  function tri(a, b, c) {
    return {
      area: len(cross(sub(b, a), sub(c, a))) / 2,
      at(r) {
        let s = r(), t = r()
        if (s + t > 1) { s = 1 - s; t = 1 - t }
        return add(a, add(mul(sub(b, a), s), mul(sub(c, a), t)))
      },
    }
  }

  function inside(poly, x, y) {
    let hit = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j]
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }

  // Flat polygon (2D, in axes[0]/axes[1]) extruded along axes[2] by depth; depth 0 = single sheet.
  function plate(poly, c, o = {}) {
    const ax = o.axes || I3, s = o.s || 1, dz = o.depth || 0
    let A = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    const edges = []
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length]
      A += p[0] * q[1] - q[0] * p[1]
      edges.push({ p, q, area: Math.hypot(q[0] - p[0], q[1] - p[1]) })
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1])
    }
    weighted(edges)
    const faceA = Math.abs(A / 2) * s * s * (dz > 0 ? 2 : 1)
    const rimA = dz > 0 && o.rim !== false ? edges.total * s * dz : 0
    return {
      area: faceA + rimA,
      at(r) {
        if (r() * (faceA + rimA) < faceA) {
          let x = 0, y = 0
          for (let i = 0; i < 64; i++) {
            x = minX + (maxX - minX) * r(); y = minY + (maxY - minY) * r()
            if (inside(poly, x, y)) break
          }
          return at3(c, ax, x * s, y * s, dz > 0 ? (r() < 0.5 ? -dz / 2 : dz / 2) : 0)
        }
        const E = pick(r, edges), t = r()
        return at3(c, ax, (E.p[0] + (E.q[0] - E.p[0]) * t) * s, (E.p[1] + (E.q[1] - E.p[1]) * t) * s, (r() - 0.5) * dz)
      },
    }
  }

  // Free-form part: at(r) and an explicit area weight.
  const custom = (area, at) => ({ area, at })

  // Keep only points for which keep(p) is true; area shrinks by the acceptance rate.
  function keepPart(part, keep) {
    const r = rng(9)
    let k = 0
    for (let i = 0; i < 600; i++) if (keep(part.at(r))) k++
    return {
      area: part.area * Math.max(k, 6) / 600,
      at(rr) {
        let p = part.at(rr)
        for (let i = 0; i < 4000 && !keep(p); i++) p = part.at(rr)
        return p
      },
    }
  }

  const flat = (x) => (Array.isArray(x) ? x.flat(Infinity) : [x])
  function paint(parts, g, a = 0, w = 1) {
    return flat(parts).map((p) => ({ area: p.area, at: p.at, g, a, w }))
  }

  // Uniform scale -> rz -> rx -> ry -> translate.
  function xf(o) {
    const s = o.s || 1, t = o.t || [0, 0, 0]
    return (p) => add(rotY(rotX(rotZ(mul(p, s), o.rz || 0), o.rx || 0), o.ry || 0), t)
  }
  function move(parts, o) {
    const f = xf(o), s = o.s || 1
    return flat(parts).map((p) => ({ area: p.area * s * s, at: (r) => f(p.at(r)), g: p.g, a: p.a, w: p.w }))
  }

  const pts2 = (list, z = 0) => list.map(([x, y]) => [x, y, z])
  const roundRect = (w, h, rr, seg = 5) => {
    const out = [], hw = w / 2 - rr, hh = h / 2 - rr
    for (const [cx, cy, a0] of [[hw, hh, 0], [-hw, hh, 90], [-hw, -hh, 180], [hw, -hh, 270]]) {
      for (let i = 0; i <= seg; i++) { const a = (a0 + 90 * i / seg) * DEG; out.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]) }
    }
    return out
  }
  const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
  function bez(p0, p1, p2, p3, n) {
    const out = []
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t
      out.push(p0.map((_, k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]))
    }
    return out
  }
  function resample(pts, step) {
    const out = [pts[0]]
    let carry = 0
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1])
      let s = step - carry
      while (s <= d) { const t = s / d; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); s += step }
      carry = d - (s - step)
    }
    return out
  }

  // Arc-length parametrised polyline: param(q) -> 0..1 of the closest point, at(u) -> { p, d } point and unit tangent.
  function polyPath(pts) {
    const cum = [0]
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])))
    const total = cum[cum.length - 1] || 1
    return {
      pts, total,
      param(q) {
        let best = Infinity, u = 0
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], ab = sub(pts[i], a), L2 = dot(ab, ab) || 1, t = clamp(dot(sub(q, a), ab) / L2, 0, 1)
          const d = len(sub(q, add(a, mul(ab, t))))
          if (d < best) { best = d; u = (cum[i - 1] + t * (cum[i] - cum[i - 1])) / total }
        }
        return u
      },
      at(u) {
        const s = clamp(u, 0, 1) * total
        let i = 1
        while (i < pts.length - 1 && cum[i] < s) i++
        const a = pts[i - 1], b = pts[i], seg = cum[i] - cum[i - 1] || 1
        return { p: mix(a, b, (s - cum[i - 1]) / seg), d: norm(sub(b, a)) }
      },
    }
  }

  // Stroke glyphs, cell ~0.32 tall, centred on the baseline middle.
  const ellPts = (rx, ry, n = 18) => Array.from({ length: n + 1 }, (_, i) => [rx * Math.sin(i / n * TAU), ry * Math.cos(i / n * TAU)])
  const GLYPH = {
    0: [ellPts(0.07, 0.16)],
    1: [[[-0.05, 0.09], [0.02, 0.16], [0.02, -0.16]]],
    2: [[[-0.08, 0.1], [-0.02, 0.16], [0.06, 0.12], [0.06, 0.04], [-0.08, -0.16], [0.08, -0.16]]],
    3: [[[-0.08, 0.14], [0.07, 0.14], [-0.01, 0.02], [0.07, -0.05], [0.04, -0.15], [-0.08, -0.15]]],
    O: [ellPts(0.085, 0.16)],
    K: [[[-0.07, 0.16], [-0.07, -0.16]], [[0.08, 0.16], [-0.07, -0.01]], [[-0.03, 0.03], [0.08, -0.16]]],
    '>': [[[-0.05, 0.08], [0.05, 0], [-0.05, -0.08]]],
  }
  function text(str, c, s, r, adv = 0.22) {
    const out = []
    Array.from(str).forEach((ch, i) => {
      for (const st of GLYPH[ch] || []) out.push(polyTube(st.map(([x, y]) => [c[0] + (x + i * adv) * s, c[1] + y * s, c[2]]), r))
    })
    return out
  }

  // ---- variant assembly: area-weighted allocation, then a uniform fit (static pose + motion extents) into the unit box ----

  const VIEW = { yaw: 0, pitch: 0.1 }
  // Depth-style tone of a non-accent point: tone[0] + tone[1] * a (0 dim → 0.5 bone); accent points (a ≥ 0.5) are 1.
  const TONE = [0.3, 0.6]
  // Hints for flat 2D particle renderers (session.html): groups to keep parked on the body, and a particle-budget multiplier.
  const FLAT = { hide: [], boost: 1 }
  function variant(name, note, build, motion, parts, o = {}) {
    let cache = null, fit = null
    const getParts = () => cache || (cache = flat(build()))
    function raw(n, seed) {
      const ps = getParts(), r = rng(Math.imul(seed | 0, 2654435761) ^ 0x5bd1e995)
      const W = ps.map((q) => q.area * (q.w == null ? 1 : q.w)), tot = W.reduce((s, w) => s + w, 0)
      const exact = W.map((w) => w / tot * n), cnt = exact.map(Math.floor)
      let rest = n - cnt.reduce((s, c) => s + c, 0)
      const order = exact.map((e, i) => [e - cnt[i], i]).sort((x, y) => y[0] - x[0] || x[1] - y[1])
      for (let j = 0; rest > 0; j++, rest--) cnt[order[j % order.length][1]]++
      const p = new Float32Array(n * 3), a = new Float32Array(n), g = new Uint8Array(n)
      let i = 0
      ps.forEach((part, k) => {
        for (let m = 0; m < cnt[k]; m++, i++) {
          const q = part.at(r)
          p[i * 3] = q[0]; p[i * 3 + 1] = q[1]; p[i * 3 + 2] = q[2]
          a[i] = typeof part.a === 'function' ? part.a(q) : part.a || 0
          g[i] = part.g || 0
        }
      })
      return { p, a, g }
    }
    function getFit() {
      if (fit) return fit
      const { p, g } = raw(4000, 4242), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
      const grow = (q, vis) => {
        for (let i = 0; i < q.length; i++) {
          if (vis && vis[(i / 3) | 0] < 0.5) continue
          const k = i % 3
          lo[k] = Math.min(lo[k], q[i]); hi[k] = Math.max(hi[k], q[i])
        }
      }
      grow(p)
      if (motion) {
        const q = new Float32Array(p.length), vis = new Float32Array(p.length / 3)
        for (let s = 0; s < 32; s++) { q.set(p); vis.fill(1); motion(s * 0.41, p, q, g, ZERO_PTR, vis); grow(q, vis) }
      }
      const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2)
      fit = { c, k: 0.94 / Math.max(...[0, 1, 2].map((k) => (hi[k] - lo[k]) / 2)) }
      return fit
    }
    const v = {
      name, note, parts: parts || {}, view: o.view || VIEW, sway: o.sway == null ? 0.26 : o.sway, still: o.still || 0, picked: !!o.picked,
      tone: o.tone || TONE, dens: o.dens || 1, flat: o.flat || FLAT,
      sample(n, seed = 1) {
        const out = raw(n, seed), { c, k } = getFit(), p = out.p
        for (let i = 0; i < p.length; i++) p[i] = (p[i] - c[i % 3]) * k
        return out
      },
    }
    if (motion) {
      let lb = null, lo = null, lv = null
      v.motion = function (t, base, out, g, ptr, vis) {
        const { c, k } = getFit(), N = base.length
        if (!lb || lb.length !== N) { lb = new Float32Array(N); lo = new Float32Array(N); lv = new Float32Array(N / 3) }
        for (let i = 0; i < N; i++) lb[i] = base[i] / k + c[i % 3]
        lo.set(lb)
        const vv = vis || lv
        vv.fill(1)
        motion(t, lb, lo, g, ptr || ZERO_PTR, vv)
        for (let i = 0; i < N; i++) out[i] = (lo[i] - c[i % 3]) * k
      }
    }
    return v
  }

  const get = (b, i) => [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]]
  const put = (o, i, q) => { o[i * 3] = q[0]; o[i * 3 + 1] = q[1]; o[i * 3 + 2] = q[2] }
  const cyc = (t, T) => ((t % T) + T) % T

  // ================= bci-samara =================

  const BR = { head: 0, brain: 1, wire: 2, screen: 4, trace: 5, dot: 6, cortex: 7, sulcus: 8, motor: 9, cereb: 10, stem: 11, scalp: 12, band: 13, rod: 14, puck: 20, ring: 40, pulse: 60 }
  const fold = (p) => Math.sin(10 * p[0] + 2.3 * Math.sin(6 * p[1] + 2 * p[2])) + Math.sin(11 * p[1] + 2.1 * Math.sin(7 * p[2] - 3 * p[0])) + 0.7 * Math.sin(9 * p[2] + 2 * Math.sin(8 * p[0] + 3 * p[1]))
  const gyri = (c, r) => keepPart(ellipsoid(c, r, { disp: (p) => 1 + 0.035 * Math.tanh(fold(p)) }), (p) => Math.abs(fold(p)) > 0.3)
  const eegWave = (x, t, ch) => 0.07 * Math.sin(14 * x - 5 * t + ch * 1.3) + 0.035 * Math.sin(31 * x - 9 * t + ch * 2.1) + 0.05 * Math.exp(-Math.pow(fract((x - 0.3 * t + ch * 0.37) * 1.4) - 0.5, 2) * 160)

  // 1: head profile (face to the left), brain inside, three wires from the occipital-parietal area to an EEG screen.
  const HEAD = {
    profile: [[0.02, -0.78], [0.03, -0.5], [0.1, -0.3]]
      .concat(Array.from({ length: 25 }, (_, i) => { const a = (-35 + 200 * i / 24) * DEG; return [-0.3 + 0.5 * Math.cos(a), 0.2 + 0.55 * Math.sin(a)] }))
      .concat([[-0.8, 0.22], [-0.82, 0.12], [-0.96, -0.03], [-0.85, -0.09], [-0.87, -0.17], [-0.83, -0.21], [-0.87, -0.26], [-0.83, -0.4], [-0.72, -0.47], [-0.5, -0.47], [-0.44, -0.56], [-0.42, -0.78]]),
    brain: { c: [-0.28, 0.24, 0], r: [0.4, 0.3, 0.3] },
    scr: { c: [0.98, 0.18, 0], w: 0.32, h: 0.23 },
  }
  const WIRES = [[0.04, 0.42, 0.05], [0.1, 0.32, 0], [0.11, 0.17, -0.05]].map((S, k) => {
    const E = [HEAD.scr.c[0] - HEAD.scr.w, 0.3 - 0.11 * k, 0]
    return polyPath(bez(S, add(S, [0.3, 0.14, 0]), add(E, [-0.3, -0.08, 0]), E, 18))
  })
  const headTrace = (x, t) => 0.65 * eegWave((x - 0.66) * 1.6, t, 1)
  function headSignal() {
    const { profile, brain, scr } = HEAD, sc = scr.c
    const ear = Array.from({ length: 17 }, (_, i) => [-0.2 + 0.07 * Math.cos(i / 16 * TAU), 0.02 + 0.12 * Math.sin(i / 16 * TAU), 0])
    const out = [
      paint([polyTube(pts2(profile), 0.016), polyTube(ear, 0.01)], BR.head, 0, 1.25),
      paint(gyri(brain.c, brain.r), BR.brain, 0.35, 1.5),
      paint(keepPart(ellipsoid([0.0, -0.02, 0], [0.13, 0.09, 0.18]), (p) => Math.sin(p[1] * 70) > -0.3), BR.brain, 0.35, 1.5),
      paint(polyTube(pts2(rect(2 * scr.w, 2 * scr.h).map(([x, y]) => [x + sc[0], y + sc[1]])), 0.012, 0.012, true), BR.screen, 0.2, 1.5),
      paint(plate(rect(2 * scr.w, 2 * scr.h), sc), BR.screen, 0, 0.1),
      paint(tube([sc[0], sc[1] - scr.h, 0], [sc[0], sc[1] - scr.h - 0.22, 0], 0.025), BR.screen, 0, 1),
      paint(disc([sc[0], sc[1] - scr.h - 0.22, 0], 0.14, [0, 1, 0]), BR.screen, 0, 0.5),
      paint(polyTube(Array.from({ length: 60 }, (_, i) => { const x = sc[0] - scr.w + 0.04 + (2 * scr.w - 0.08) * i / 59; return [x, sc[1] + headTrace(x, 0), 0.01] }), 0.011), BR.trace, 1, 1.4),
    ]
    WIRES.forEach((w, k) => {
      out.push(paint(polyTube(w.pts, 0.011), BR.wire, 1, 1))
      out.push(paint(ellipsoid(w.pts[0], [0.03, 0.03, 0.03]), BR.dot, 1, 1.5))
      out.push(paint(ellipsoid(w.pts[0], [0.026, 0.026, 0.026]), BR.pulse + k, 1, 1.5))
    })
    return out
  }
  function headMotion(t, base, out, g) {
    for (let i = 0; i < g.length; i++) {
      const id = g[i]
      if (id === BR.trace) { const x = base[i * 3]; out[i * 3 + 1] = base[i * 3 + 1] - headTrace(x, 0) + headTrace(x, t) }
      else if (id >= BR.pulse && id < BR.pulse + 3) {
        const w = WIRES[id - BR.pulse]
        put(out, i, add(get(base, i), sub(w.at(fract(t * 0.55 + (id - BR.pulse) / 3)).p, w.pts[0])))
      }
    }
  }

  // 2: lateral brain, frontal lobe to the left; bold sulci, temporal lobe, ribbed cerebellum, motor strip in front of the central sulcus.
  const CB = { c: [0, 0.06, 0], r: [0.5, 0.375, 0.425] }, TL = { c: [-0.06, -0.17, 0.25], r: [0.3, 0.14, 0.16] }
  const tlC = (sg) => [TL.c[0], TL.c[1], sg * TL.c[2]]
  const inEll = (p, c, r) => ((p[0] - c[0]) / r[0]) ** 2 + ((p[1] - c[1]) / r[1]) ** 2 + ((p[2] - c[2]) / r[2]) ** 2 < 1
  const ellZ = (x, y, c, r) => { const q = 1 - ((x - c[0]) / r[0]) ** 2 - ((y - c[1]) / r[1]) ** 2; return q > 0 ? c[2] + r[2] * Math.sqrt(q) : 0 }
  const sideZ = (x, y) => Math.max(ellZ(x, y, CB.c, CB.r), ellZ(x, y, TL.c, TL.r))
  const SULCI = [
    [[0.06, 0.4], [0.0, 0.25], [-0.04, 0.12], [-0.1, 0.0]],
    [[-0.08, 0.39], [-0.14, 0.24], [-0.18, 0.12], [-0.23, 0.02]],
    [[0.19, 0.37], [0.13, 0.24], [0.09, 0.12], [0.04, 0.03]],
    [[-0.32, -0.08], [-0.15, -0.06], [0.05, -0.02], [0.22, 0.06], [0.3, 0.12]],
    [[-0.45, 0.17], [-0.3, 0.23], [-0.2, 0.25]],
    [[-0.3, -0.2], [-0.1, -0.18], [0.1, -0.13], [0.25, -0.06]],
    [[0.17, 0.22], [0.28, 0.2], [0.4, 0.1]],
  ]
  function dist2D(q, pts) {
    let best = Infinity
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], bx = pts[i][0] - ax, by = pts[i][1] - ay
      const t = clamp(((q[0] - ax) * bx + (q[1] - ay) * by) / (bx * bx + by * by), 0, 1)
      best = Math.min(best, Math.hypot(q[0] - ax - bx * t, q[1] - ay - by * t))
    }
    return best
  }
  const centralX = (y) => { const c = SULCI[0]; for (let i = 1; i < c.length; i++) if (y >= c[i][1]) { const t = (y - c[i][1]) / (c[i - 1][1] - c[i][1]); return c[i][0] + (c[i - 1][0] - c[i][0]) * t } return c[c.length - 1][0] }
  const inMotor = (p) => Math.abs(p[2]) > 0.12 && p[1] > 0 && p[0] < centralX(p[1]) && dist2D(p, SULCI[0]) > 0.02 && dist2D(p, SULCI[0]) < 0.13
  const nearSulcus = (p) => Math.abs(p[2]) > 0.12 && SULCI.some((s) => dist2D(p, s) < 0.022)
  function brainProfile() {
    const cortex = (p) => !inMotor(p) && !nearSulcus(p) && !(Math.abs(p[2]) < 0.03 && p[1] > 0.15) && !inEll(p, tlC(p[2] < 0 ? -1 : 1), TL.r)
    const out = [
      paint(keepPart(ellipsoid(CB.c, CB.r), cortex), BR.cortex, 0, 1),
      paint(keepPart(ellipsoid(CB.c, CB.r), inMotor), BR.motor, 1, 2.6),
      paint(keepPart(ellipsoid([0.34, -0.28, 0], [0.2, 0.13, 0.32]), (p) => Math.sin(p[1] * 70 + 4 * p[0]) > -0.3 && !inEll(p, CB.c, CB.r)), BR.cereb, 0, 1.2),
      paint(tube([0.16, -0.25, 0], [0.22, -0.68, 0], 0.09, 0.07), BR.stem, 0, 0.9),
    ]
    for (const sg of [-1, 1]) {
      out.push(paint(keepPart(ellipsoid(tlC(sg), TL.r), (p) => !inEll(p, CB.c, CB.r) && !nearSulcus(p)), BR.cortex, 0, 1))
      for (const s of SULCI) out.push(paint(polyTube(resample(s, 0.025).map(([x, y]) => [x, y, sg * sideZ(x, y) * 0.99]), 0.017), BR.sulcus, 0.2, 2))
    }
    return out
  }
  function motorMotion(t, base, out, g) {
    const front = fract(t / 1.5) * 1.4 - 0.2
    for (let i = 0; i < g.length; i++) {
      if (g[i] !== BR.motor) continue
      const p = get(base, i), b = Math.exp(-((p[1] / 0.42 - front) ** 2) / 0.015)
      put(out, i, add(p, mul(norm(sub(p, CB.c)), 0.05 * b)))
    }
  }

  // 3: EEG headset — 10–20 electrodes on stems over a dim head; pucks pulse in sequence, each emits a rising ring.
  const SCALP = [0.6, 0.7, 0.66]
  const scalpAt = (el, az) => {
    const d = [Math.sin(el * DEG) * Math.sin(az * DEG), Math.cos(el * DEG), Math.sin(el * DEG) * Math.cos(az * DEG)]
    return { p: [d[0] * SCALP[0], d[1] * SCALP[1], d[2] * SCALP[2]], n: norm([d[0] / SCALP[0], d[1] / SCALP[1], d[2] / SCALP[2]]) }
  }
  const ELECTRODES = [[0, 0], [40, 0], [40, 180], [45, -90], [45, 90], [52, -40], [52, 40], [52, -140], [52, 140]].map(([el, az]) => scalpAt(el, az))
  const ringC = (e, s) => add(e.p, mul(e.n, 0.14 + 0.2 * s))
  function headset() {
    const out = [
      paint(ellipsoid([0, 0, 0], SCALP), BR.scalp, 0, 0.4),
      paint(ellipsoid([0, -0.12, 0.64], [0.06, 0.12, 0.08]), BR.scalp, 0, 0.6),
      paint([ellipsoid([0.6, -0.05, 0], [0.04, 0.12, 0.08]), ellipsoid([-0.6, -0.05, 0], [0.04, 0.12, 0.08])], BR.scalp, 0, 0.6),
      paint(polyTube(Array.from({ length: 33 }, (_, i) => mul(scalpAt(78, i / 32 * 360).p, 1.04)), 0.03), BR.band, 0.3, 1.2),
      paint(polyTube(Array.from({ length: 17 }, (_, i) => mul(scalpAt(-80 + 160 * i / 16, 90).p, 1.05)), 0.03), BR.band, 0.3, 1.2),
    ]
    ELECTRODES.forEach((e, k) => {
      const [u, v] = frame(e.n), top = add(e.p, mul(e.n, 0.09))
      out.push(paint(tube(e.p, top, 0.016), BR.rod, 0.3, 1.5))
      out.push(paint(lathe([[0, 0], [0.075, 0], [0.075, 0.045], [0, 0.045]], top, { axes: [u, e.n, v] }), BR.puck + k, 1, 1.5))
      out.push(paint(torus(ringC(e, 0), 0.08, 0.008, e.n), BR.ring + k, 1, 0.6))
    })
    return out
  }
  function headsetMotion(t, base, out, g, ptr, vis) {
    const N = ELECTRODES.length
    for (let i = 0; i < g.length; i++) {
      const id = g[i], ring = id >= BR.ring && id < BR.ring + N, puck = id >= BR.puck && id < BR.puck + N
      if (!ring && !puck) continue
      const k = id - (ring ? BR.ring : BR.puck), e = ELECTRODES[k], ph = fract(t / 2.7 - k / N), s = clamp(ph / 0.3, 0, 1)
      if (puck) { put(out, i, add(get(base, i), mul(e.n, 0.035 * Math.sin(Math.PI * s)))); continue }
      vis[i] = ph < 0.3 ? 1 : 0
      put(out, i, add(ringC(e, s), mul(sub(get(base, i), ringC(e, 0)), 0.6 + 1.3 * s)))
    }
  }

  // ================= traumagaze: eye tracking (TBI research) =================

  const EG = { eye: 0, iris: 1, pupil: 2, nerve: 3, ray: 4, target: 5, frame: 6, cam: 7, lid: 8, head: 9, brain: 10, occip: 11, path: 12, lamp: 13, beam: 14, axis: 15, curve: 16, ir: 20, pulse: 40, irisR: 50, rayR: 51 }
  const aimAt = (c, P) => { const d = norm(sub(P, c)); return [Math.atan2(d[0], d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2]))] }
  const turn = (q, aim) => rotY(rotX(q, -aim[1]), aim[0])
  const unturn = (q, aim) => rotX(rotY(q, -aim[0]), aim[1])
  // Iris annulus facing +z with radial fibres.
  const irisDisc = (c, R, pup) => custom(Math.PI * (R * R - pup * pup), (r) => {
    let rad = 0, f = 0
    for (let i = 0; i < 40; i++) {
      rad = Math.sqrt(pup * pup + (R * R - pup * pup) * r()); f = TAU * r()
      if (Math.sin(f * 34 + rad * 50) > -0.3 || r() < 0.2) break
    }
    return add(c, [rad * Math.cos(f), rad * Math.sin(f), -0.04 * (rad - pup)])
  })
  // Points on a gaze ray keep their 0..1 position between eye A0 and target T0.
  const rayParam = (p, A0, T0) => { const D = sub(T0, A0); return clamp(dot(sub(p, A0), D) / dot(D, D), 0, 1) }
  const crosshair = (c, R) => [torus(c, R, 0.012), ellipsoid(c, [0.025, 0.025, 0.025]), tube(add(c, [-R * 1.5, 0, 0]), add(c, [-R * 0.6, 0, 0]), 0.008), tube(add(c, [R * 0.6, 0, 0]), add(c, [R * 1.5, 0, 0]), 0.008), tube(add(c, [0, -R * 1.5, 0]), add(c, [0, -R * 0.6, 0]), 0.008), tube(add(c, [0, R * 0.6, 0]), add(c, [0, R * 1.5, 0]), 0.008)]

  // 1: one large anatomical eye in 3/4 — sclera, cornea bulge, iris, pupil, two muscles and the optic nerve; it follows a moving target.
  const AE = { c: [-0.45, 0, 0], R: 0.5, iris: 0.2, pup: 0.08 }
  const aeTarget = (t) => [0.75, 0.05 + 0.28 * Math.sin(t * 0.8), 0.75 + 0.25 * Math.sin(t * 0.5 + 1)]
  const aeAim = (t) => aimAt(AE.c, aeTarget(t))
  function anatomicEye() {
    const { R, iris, pup } = AE, zI = Math.sqrt(R * R - iris * iris)
    const arc = (f) => Array.from({ length: 16 }, (_, i) => { const a = (70 - 150 * i / 15) * DEG; return mul(f(a), R + 0.025) })
    const local = [
      paint(keepPart(ellipsoid([0, 0, 0], [R, R, R]), (p) => !(p[2] > 0 && Math.hypot(p[0], p[1]) < iris + 0.01)), EG.eye, 0, 0.6),
      paint(torus([0, 0, zI], iris, 0.012), EG.eye, 0.3, 2),
      paint(irisDisc([0, 0, zI], iris, pup), EG.iris, 0.35, 2.2),
      paint(torus([0, 0, zI - 0.004], pup, 0.013), EG.pupil, 1, 2.5),
      paint(keepPart(ellipsoid([0, 0, zI - 0.03], [iris + 0.04, iris + 0.04, 0.14]), (p) => p[2] > zI + 0.03), EG.eye, 0.1, 0.5),
      paint([polyTube(arc((a) => [0, Math.cos(a), Math.sin(a)]), 0.035, 0.03), polyTube(arc((a) => [Math.cos(a), 0, Math.sin(a)]), 0.035, 0.03)], EG.eye, 0.1, 0.8),
      paint(polyTube(bez([0.05, -0.02, -R * 0.95], [0.08, -0.04, -R - 0.2], [0.2, -0.08, -R - 0.35], [0.32, -0.1, -R - 0.55], 12), 0.07, 0.055), EG.nerve, 0, 0.9),
    ]
    const aim = aeAim(0), A0 = add(AE.c, turn([0, 0, zI], aim)), T0 = aeTarget(0)
    return [
      flat(local).map((p) => ({ ...p, at: (r) => add(AE.c, turn(p.at(r), aim)) })),
      paint(tube(A0, T0, 0.006, 0.006, false), EG.ray, 0.45, 1.5),
      paint(crosshair(T0, 0.07), EG.target, 1, 2),
    ]
  }
  function anatomicMotion(t, base, out, g) {
    const a0 = aeAim(0), a = aeAim(t), zI = Math.sqrt(AE.R * AE.R - AE.iris * AE.iris)
    const A0 = add(AE.c, turn([0, 0, zI], a0)), A = add(AE.c, turn([0, 0, zI], a)), T0 = aeTarget(0), T = aeTarget(t)
    for (let i = 0; i < g.length; i++) {
      const id = g[i], p = get(base, i)
      if (id === EG.target) put(out, i, add(p, sub(T, T0)))
      else if (id === EG.ray) put(out, i, mix(A, T, rayParam(p, A0, T0)))
      else put(out, i, add(AE.c, turn(unturn(sub(p, AE.c), a0), a)))
    }
  }

  // 2: eye-tracker glasses — rims with IR LEDs and eye cameras, a scene camera on the bridge; both gaze rays meet at the fixation point.
  const GL = { rx: 0.26, ry: 0.19, x: 0.33, eyeZ: -0.2, eyeR: 0.16 }
  const FIXES = [[0.15, 0.12, 1.15], [-0.25, -0.05, 1.05], [0.3, -0.18, 1.1]]
  const fixAt = (t) => { const ph = cyc(t, FIXES.length * 1.2) / 1.2, k = Math.floor(ph); return mix(FIXES[(k + FIXES.length - 1) % FIXES.length], FIXES[k], smooth(0, 0.15, ph - k)) }
  const glEye = (sg) => [sg * GL.x, 0, GL.eyeZ]
  function glasses() {
    const { rx, ry, x } = GL, rim = (sg) => Array.from({ length: 33 }, (_, i) => { const a = i / 32 * TAU; return [sg * x + rx * Math.cos(a), ry * Math.sin(a), 0] })
    const out = [
      paint([polyTube(rim(-1), 0.02), polyTube(rim(1), 0.02)], EG.frame, 0.15, 2),
      paint(polyTube(bez([-x + rx, 0.05, 0], [-0.03, 0.12, 0], [0.03, 0.12, 0], [x - rx, 0.05, 0], 10), 0.018), EG.frame, 0.15, 2),
      [-1, 1].map((sg) => paint(polyTube([[sg * (x + rx), 0.04, 0], [sg * (x + rx + 0.03), 0.05, -0.3], [sg * (x + rx + 0.03), 0.05, -0.8], [sg * (x + rx + 0.02), -0.1, -0.98]], 0.018), EG.frame, 0.1, 1.5)),
      paint([box([0, 0.15, 0.03], [0.12, 0.07, 0.07]), torus([0, 0.15, 0.07], 0.025, 0.008)], EG.cam, 0.4, 2),
    ]
    ;[-1, 1].forEach((sg, e) => {
      const E = glEye(sg)
      out.push(paint([box([sg * x, -ry - 0.05, -0.01], [0.08, 0.05, 0.06]), torus([sg * x, -ry - 0.05, -0.045], 0.018, 0.007)], EG.cam, 0.4, 2))
      out.push(paint(keepPart(ellipsoid(E, [GL.eyeR, GL.eyeR, GL.eyeR]), (p) => p[2] > E[2] - 0.05), EG.eye, 0, 0.35))
      out.push(paint(irisDisc(add(E, [0, 0, GL.eyeR * 0.96]), 0.07, 0.03), e ? EG.irisR : EG.iris, 0.35, 1.2))
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + 0.5; out.push(paint(ellipsoid([sg * x + rx * 0.98 * Math.cos(a), ry * 0.98 * Math.sin(a), -0.02], [0.017, 0.017, 0.017]), EG.ir + e * 6 + k, 1, 2)) }
      out.push(paint(tube(add(E, [0, 0, GL.eyeR]), fixAt(0), 0.006, 0.006, false), e ? EG.rayR : EG.ray, 0.45, 1.3))
    })
    out.push(paint(crosshair(fixAt(0), 0.06), EG.target, 1, 2))
    return out
  }
  function glassesMotion(t, base, out, g, ptr, vis) {
    const F0 = fixAt(0), F = fixAt(t)
    for (let i = 0; i < g.length; i++) {
      const id = g[i], p = get(base, i)
      if (id === EG.target) put(out, i, add(p, sub(F, F0)))
      else if (id === EG.iris || id === EG.irisR) { const E = glEye(id === EG.irisR ? 1 : -1); put(out, i, add(E, turn(sub(p, E), aimAt(E, F)))) }
      else if (id === EG.ray || id === EG.rayR) {
        const E = glEye(id === EG.rayR ? 1 : -1), A0 = add(E, [0, 0, GL.eyeR])
        put(out, i, mix(add(E, turn([0, 0, GL.eyeR], aimAt(E, F))), F, rayParam(p, A0, F0)))
      } else if (id >= EG.ir && id < EG.ir + 12) vis[i] = fract(t * 1.5 - (id - EG.ir) / 12) < 0.55 ? 1 : 0
    }
  }

  // 3: gaze + brain — head profile; the eye tracks a target, signal pulses run along the visual pathway to the occipital cortex.
  const GB = { eye: [-0.69, 0.08, 0.06], brain: { c: [-0.28, 0.24, 0], r: [0.4, 0.3, 0.3] } }
  const gbTarget = (t) => [-1.45, 0.08 + 0.22 * Math.sin(t * 0.9), 0]
  const VPATH = polyPath(bez([-0.66, 0.07, 0.05], [-0.45, 0.0, 0.03], [-0.15, 0.02, 0.06], [0.08, 0.22, 0.05], 24))
  const PULSES = 3
  function gazeBrain() {
    const ear = Array.from({ length: 17 }, (_, i) => [-0.2 + 0.07 * Math.cos(i / 16 * TAU), 0.02 + 0.12 * Math.sin(i / 16 * TAU), 0])
    const T0 = gbTarget(0), { c, r } = GB.brain
    const out = [
      paint([polyTube(pts2(HEAD.profile), 0.016), polyTube(ear, 0.01)], EG.head, 0, 1.25),
      paint(keepPart(gyri(c, r), (p) => p[0] < 0.0), EG.brain, 0.15, 1.3),
      paint(keepPart(gyri(c, r), (p) => p[0] >= 0.0), EG.occip, 1, 1.3),
      paint(keepPart(ellipsoid(GB.eye, [0.06, 0.06, 0.06]), (p) => p[0] < GB.eye[0] + 0.03), EG.eye, 0.2, 2),
      paint(polyTube(VPATH.pts, 0.012), EG.path, 0.3, 1.6),
      paint(tube(GB.eye, T0, 0.006, 0.006, false), EG.ray, 0.45, 1.3),
      paint(crosshair(T0, 0.07), EG.target, 1, 2),
    ]
    for (let k = 0; k < PULSES; k++) out.push(paint(ellipsoid(VPATH.pts[0], [0.03, 0.03, 0.03]), EG.pulse + k, 1, 1.5))
    return out
  }
  function gazeBrainMotion(t, base, out, g) {
    const T0 = gbTarget(0), T = gbTarget(t), glow = Math.pow(Math.max(0, Math.sin(t * Math.PI / 1.2 * 1.5)), 6)
    for (let i = 0; i < g.length; i++) {
      const id = g[i], p = get(base, i)
      if (id === EG.target) put(out, i, add(p, sub(T, T0)))
      else if (id === EG.ray) put(out, i, mix(GB.eye, T, rayParam(p, GB.eye, T0)))
      else if (id === EG.eye) put(out, i, add(p, [0, 0.12 * (T[1] - T0[1]) * (p[0] < GB.eye[0] - 0.03 ? 1 : 0), 0]))
      else if (id >= EG.pulse && id < EG.pulse + PULSES) put(out, i, add(p, sub(VPATH.at(fract(t / 1.8 + (id - EG.pulse) / PULSES)).p, VPATH.pts[0])))
      else if (id === EG.occip) put(out, i, add(p, mul(norm(sub(p, GB.brain.c)), 0.03 * glow)))
    }
  }

  // 4: pupillary light reflex — a penlight flashes, the pupil constricts and recovers while its diameter is plotted below.
  const PR = { c: [-0.15, 0.22, 0], iris: 0.36, P0: 0.17, P1: 0.07, T: 5, gx: [-0.95, 0.95], gy: -0.72 }
  const pupilAt = (ph) => PR.P0 - (PR.P0 - PR.P1) * smooth(0.22, 0.32, ph) * (1 - smooth(0.45, 0.85, ph))
  const LAMP = { tip: [0.95, 0.42, 0.35], back: [1.35, 0.58, 0.5] }
  const almond = (x) => { const u = (x - PR.c[0]) / 0.7; return u * u < 1 ? [PR.c[1] - 0.3 * (1 - u * u), PR.c[1] + 0.42 * (1 - u * u)] : null }
  function pupilReflex() {
    const { c, iris, P0, gx, gy } = PR
    const lid = (k) => Array.from({ length: 25 }, (_, i) => { const x = c[0] - 0.7 + 1.4 * i / 24; return [x, almond(x) ? almond(x)[k] : c[1], 0.06] })
    const inAlmond = (p) => { const a = almond(p[0]); return a && p[1] > a[0] && p[1] < a[1] }
    const graph = (ph) => [gx[0] + (gx[1] - gx[0]) * ph, gy + (pupilAt(ph) - 0.05) * 1.8, 0]
    const out = [
      paint([polyTube(lid(0), 0.014), polyTube(lid(1), 0.018)], EG.lid, 0.15, 2),
      paint(keepPart(ellipsoid(add(c, [0, 0, -0.3]), [0.72, 0.72, 0.34]), (p) => p[2] > -0.05 && inAlmond(p) && Math.hypot(p[0] - c[0], p[1] - c[1]) > iris), EG.eye, 0, 0.5),
      paint(keepPart(irisDisc(add(c, [0, 0, 0.04]), iris, P0), inAlmond), EG.iris, 0.35, 2),
      paint(keepPart(torus(add(c, [0, 0, 0.04]), P0, 0.013), inAlmond), EG.pupil, 1, 1.6),
      paint([tube(LAMP.back, LAMP.tip, 0.05, 0.06), torus(LAMP.tip, 0.06, 0.012, norm(sub(LAMP.tip, LAMP.back)))], EG.lamp, 0.2, 1.5),
      paint([-1, 1].map((sg) => tube(add(LAMP.tip, [0, sg * 0.04, 0]), add(c, [0.05, sg * 0.18, 0.06]), 0.006, 0.006, false)), EG.beam, 0.3, 1.2),
      paint([tube([gx[0], gy - 0.05, 0], [gx[1], gy - 0.05, 0], 0.008), tube([gx[0], gy - 0.05, 0], [gx[0], gy + 0.3, 0], 0.008)], EG.axis, 0.15, 1.5),
      paint(polyTube(Array.from({ length: 80 }, (_, i) => graph(i / 79)), 0.011), EG.curve, 1, 1),
    ]
    return out
  }
  function pupilMotion(t, base, out, g, ptr, vis) {
    const ph = cyc(t, PR.T) / PR.T, pr = pupilAt(ph), on = ph > 0.2 && ph < 0.42, xNow = PR.gx[0] + (PR.gx[1] - PR.gx[0]) * ph
    for (let i = 0; i < g.length; i++) {
      const id = g[i], p = get(base, i)
      if (id === EG.iris || id === EG.pupil) {
        const dx = p[0] - PR.c[0], dy = p[1] - PR.c[1], rad = Math.hypot(dx, dy) || 1
        const nr = id === EG.pupil ? rad * pr / PR.P0 : pr + (rad - PR.P0) * (PR.iris - pr) / (PR.iris - PR.P0)
        out[i * 3] = PR.c[0] + dx * nr / rad; out[i * 3 + 1] = PR.c[1] + dy * nr / rad
      } else if (id === EG.beam) vis[i] = on ? 1 : 0
      else if (id === EG.curve) vis[i] = p[0] <= xNow ? 1 : 0
    }
  }

  // ================= limb-function: gait silhouette + skeleton =================

  const J = {
    head: [-0.37, 0.8, 0], neck: [-0.35, 0.64, 0], chest: [-0.34, 0.42, 0], pelvis: [-0.33, 0.05, 0],
    shL: [-0.33, 0.56, 0.17], elL: [-0.21, 0.31, 0.19], wrL: [-0.13, 0.09, 0.2], haL: [-0.1, 0.0, 0.2],
    shR: [-0.33, 0.56, -0.17], elR: [-0.44, 0.3, -0.19], wrR: [-0.53, 0.09, -0.2], haR: [-0.56, 0.0, -0.2],
    hipL: [-0.33, 0.03, 0.09], knL: [-0.46, -0.42, 0.09], anL: [-0.56, -0.86, 0.09], heelL: [-0.55, -0.93, 0.09], toeL: [-0.74, -0.91, 0.09],
    hipR: [-0.33, 0.03, -0.09], knR: [-0.24, -0.44, -0.09], anR: [-0.08, -0.85, -0.09], heelR: [-0.07, -0.86, -0.09], toeR: [0.06, -0.95, -0.09],
  }
  const BONES = [['head', 'neck'], ['neck', 'chest'], ['chest', 'pelvis'], ['shL', 'shR'], ['shL', 'elL'], ['elL', 'wrL'], ['shR', 'elR'], ['elR', 'wrR'],
    ['hipL', 'hipR'], ['hipL', 'knL'], ['knL', 'anL'], ['anL', 'toeL'], ['hipR', 'knR'], ['knR', 'anR'], ['anR', 'toeR']]
  const JOINTS = ['head', 'shL', 'shR', 'elL', 'elR', 'wrL', 'wrR', 'hipL', 'hipR', 'knL', 'knR', 'anL', 'anR', 'toeL', 'toeR']
  const LG = { body: 0, bone: 1, joint: 2, panel: 3, callout: 4, flow: 20 }
  const CALL = ['elR', 'hipL', 'knL', 'anR']
  const ROWS = [0.38, 0.14, -0.1, -0.34]

  function bodyParts() {
    return [
      ellipsoid(J.head, [0.1, 0.125, 0.1]), tube(J.neck, add(J.neck, [-0.01, 0.1, 0]), 0.045),
      ellipsoid([-0.34, 0.42, 0], [0.13, 0.17, 0.19]), ellipsoid([-0.33, 0.22, 0], [0.11, 0.17, 0.15]), ellipsoid([-0.33, 0.04, 0], [0.12, 0.1, 0.16]),
      ellipsoid(J.shL, [0.06, 0.06, 0.06]), ellipsoid(J.shR, [0.06, 0.06, 0.06]),
      tube(J.shL, J.elL, 0.05, 0.04), tube(J.elL, J.wrL, 0.04, 0.03), ellipsoid(J.haL, [0.035, 0.06, 0.025]),
      tube(J.shR, J.elR, 0.05, 0.04), tube(J.elR, J.wrR, 0.04, 0.03), ellipsoid(J.haR, [0.035, 0.06, 0.025]),
      tube(J.hipL, J.knL, 0.08, 0.055), tube(J.knL, J.anL, 0.055, 0.035), tube(J.heelL, J.toeL, 0.035, 0.025),
      tube(J.hipR, J.knR, 0.08, 0.055), tube(J.knR, J.anR, 0.055, 0.035), tube(J.heelR, J.toeR, 0.035, 0.025),
    ]
  }
  function skeleton(proj) {
    const P = (k) => (proj == null ? J[k] : [J[k][0], J[k][1], proj])
    return [
      BONES.map(([a, b]) => paint(tube(P(a), P(b), 0.014), LG.bone, 1, 1.2)),
      JOINTS.filter((k) => k !== 'head').map((k) => paint(ellipsoid(P(k), [0.028, 0.028, 0.028]), LG.joint, 1, 1.5)),
      paint(torus(P('head'), 0.1, 0.012, [0, 0, 1]), LG.bone, 1, 1.5),
    ]
  }
  function callouts(proj, zp) {
    const P = (k) => (proj == null ? J[k] : [J[k][0], J[k][1], proj])
    const out = [paint(polyTube(pts2([[0.28, -0.5], [0.96, -0.5], [0.96, 0.55], [0.28, 0.55]], zp), 0.012, 0.012, true), LG.panel, 0.2, 1.5)]
    ROWS.forEach((y, k) => {
      out.push(paint(tube([0.36, y + 0.05, zp], [0.52, y + 0.05, zp], 0.01), LG.panel, 0.15, 2))
      out.push(paint(tube([0.36, y - 0.04, zp], [0.36 + [0.42, 0.3, 0.5, 0.24][k], y - 0.04, zp], 0.022), LG.panel, 0.3, 2))
      const A = P(CALL[k]), B = [0.28, y, zp]
      out.push(paint(tube(A, B, 0.006, 0.006, false), LG.callout, 0.3, 1.5))
      out.push(paint(custom(0.004, (r) => mix(A, B, (r() < 0.5 ? 0 : 0.5) + r() * 0.06)), LG.flow + k, 0.45, 1))
    })
    return out
  }
  const limbMotion = (proj, zp) => function (t, base, out, g) {
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - LG.flow
      if (k < 0 || k > 3) continue
      const A = proj == null ? J[CALL[k]] : [J[CALL[k]][0], J[CALL[k]][1], proj], B = [0.28, ROWS[k], zp], D = sub(B, A)
      put(out, i, mix(A, B, fract(dot(sub(get(base, i), A), D) / dot(D, D) + t * 0.35)))
    }
  }

  // 0: port of the «Глубина» gait station — three stride phases (centre one bright), joint glows, a detection box
  // with corner brackets and a scan sweeping down; data callouts lead from three joints to bars beside the box.
  const GAIT = {
    poses: [
      { head: [0.9, 7.7], neck: [0.5, 6.3], sh: [0.5, 5.7], elA: [-0.9, 3.5], wrA: [-1.3, 1.2], elB: [1.7, 3.7], wrB: [2.9, 1.9], hip: [0, 0.4], knA: [1.6, -3], anA: [3, -6.4], toA: [4, -6.2], knB: [-0.9, -3.2], anB: [-2.6, -6], toB: [-1.7, -6.9] },
      { head: [0.6, 8], neck: [0.3, 6.6], sh: [0.3, 6], elA: [0.1, 3.7], wrA: [0.6, 1.4], elB: [0.6, 3.7], wrB: [1.2, 1.5], hip: [0, 0.7], knA: [0.3, -2.9], anA: [0, -6.4], toA: [1.1, -6.9], knB: [1.4, -2.4], anB: [-0.4, -5.3], toB: [0.4, -5.9] },
      { head: [0.9, 7.8], neck: [0.5, 6.4], sh: [0.5, 5.8], elA: [1.8, 3.8], wrA: [3, 2], elB: [-0.8, 3.6], wrB: [-1.3, 1.3], hip: [0, 0.5], knA: [-1, -3], anA: [-2.9, -5.6], toA: [-2.4, -6.8], knB: [2, -2.4], anB: [2.4, -5.8], toB: [3.4, -6.4] },
    ],
    bones: [['neck', 'hip'], ['sh', 'elA'], ['elA', 'wrA'], ['sh', 'elB'], ['elB', 'wrB'], ['hip', 'knA'], ['knA', 'anA'], ['anA', 'toA'], ['hip', 'knB'], ['knB', 'anB'], ['anB', 'toB']],
    offs: [-11, 0, 11], bx: [-4.6, 5.4], by: [-7.6, 9.8],
    call: [['elB', 3.2], ['knB', -1.2], ['anA', -5.2]], barX: 6.1,
  }
  const GG = { line: 40, joint: 41, scan: 42, lead: 43, bar: 44 }
  const gaitTone = (t) => (t >= 1 ? 1 : Math.max(0, (t - 0.24) / 0.75))
  // Straight segments [a, b, tone, weight] as one part each: points spread by length × weight like depth's segSampler.
  const segPart = (a, b, w) => custom(len(sub(b, a)) * w, (r) => mix(a, b, r()))
  const gaussPart = (c, sd, area) => custom(area, (r) => { const u = Math.max(r(), 1e-6), m = Math.sqrt(-2 * Math.log(u)), f = TAU * r(), z = Math.sqrt(-2 * Math.log(Math.max(r(), 1e-6))) * Math.cos(TAU * r()); return add(c, [m * Math.cos(f) * sd, m * Math.sin(f) * sd, z * sd]) })
  function gaitDepth() {
    const { poses, bones, offs, bx, by } = GAIT, segs = [], joints = []
    poses.forEach((P, i) => {
      const ox = offs[i], main = i === 1, tb = main ? 0.55 : 0.24, w = main ? 1.6 : 0.7
      const at = (k) => [P[k][0] + ox, P[k][1], 0]
      bones.forEach(([a, b]) => segs.push([at(a), at(b), tb, w]))
      const hr = Array.from({ length: 29 }, (_, j) => add(at('head'), [1.15 * Math.cos(j / 28 * TAU), 1.15 * Math.sin(j / 28 * TAU), 0]))
      for (let j = 1; j < hr.length; j++) segs.push([hr[j - 1], hr[j], tb, w])
      Object.keys(P).forEach((k) => { if (k !== 'head') joints.push([at(k), main]) })
    })
    segs.push([[-17, -7, 0], [17, -7, 0], 0.2, 0.6])
    for (const x of bx) for (const y of by) {
      const sx = x === bx[0] ? 1 : -1, sy = y === by[0] ? 1 : -1
      segs.push([[x, y, 0], [x + sx * 2.2, y, 0], 1, 0.9], [[x, y, 0], [x, y + sy * 2.2, 0], 1, 0.9])
    }
    const segTotal = segs.reduce((acc, [a, b, , w]) => acc + len(sub(b, a)) * w, 0), k = 1 / segTotal
    const out = segs.map(([a, b, t, w]) => paint(segPart(a, b, w * k * 0.74), GG.line, gaitTone(t), 1))
    joints.forEach(([c, main]) => out.push(paint(gaussPart(c, 0.16, 0.13 / joints.length), GG.joint, main ? 1 : 0.24, 1)))
    out.push(paint(custom(0.05, (r) => [bx[0] + r() * (bx[1] - bx[0]), by[1], 0]), GG.scan, 0.48, 1))
    const P = poses[1]
    GAIT.call.forEach(([j, y], n) => {
      const J = [P[j][0], P[j][1], 0], E = [bx[1] + 0.3, y, 0]
      out.push(paint([segPart(J, mix(J, E, 0.5), 1), segPart(mix(J, E, 0.5), E, 1)].map((q) => ({ ...q, area: q.area * k * 0.6 })), GG.lead, 0.24, 1))
      out.push(paint(custom(0.012, (r) => [GAIT.barX + r() * 1.6, y + (r() - 0.5) * 0.22, 0]), GG.bar + n, 1, 1))
    })
    return out
  }
  function gaitDepthMotion(t, base, out, g) {
    const { by } = GAIT
    for (let i = 0; i < g.length; i++) {
      const id = g[i]
      if (id === GG.scan) { const s = hash(i * 3 + 1); out[i * 3 + 1] = by[1] - (by[1] - by[0]) * fract(t * 0.22 * (0.6 + s) + s * 7) }
      else if (id >= GG.bar && id < GG.bar + 3) {
        const n = id - GG.bar, f = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * (0.9 + 0.3 * n) + n * 2))
        out[i * 3] = GAIT.barX + (base[i * 3] - GAIT.barX) * f
      }
    }
  }

  // ================= industrial-ids: plant / PLC cabinet + network line + shield (round-1 geometry) =================

  const IG = { plant: 0, stack: 1, tank: 3, pipe: 4, shield: 5, edge: 6, server: 7, led: 8, cabinet: 9, module: 10, packet: 20, smoke: 30 }
  const SHIELD = [[0, 0.5], [0.18, 0.44], [0.36, 0.44], [0.35, 0.12], [0.3, -0.12], [0.18, -0.34], [0, -0.5], [-0.18, -0.34], [-0.3, -0.12], [-0.35, 0.12], [-0.36, 0.44], [-0.18, 0.44]]
  const PK = 7
  function idsLine(L) {
    const out = [
      paint(tube([L.xA, L.y, 0], [L.xB, L.y, 0], 0.045, 0.045, false), IG.pipe, 0, 1),
      paint(plate(SHIELD, [L.sx, L.y, 0], { depth: 0.07, s: 0.9 }), IG.shield, 0.25, 1),
      paint(polyTube(pts2(SHIELD.map(([x, y]) => [L.sx + x * 0.9, L.y + y * 0.9]), 0.045), 0.02, 0.02, true), IG.edge, 1, 2),
      paint(box([L.xB + 0.15, L.y, 0], [0.3, 0.6, 0.35]), IG.server, 0, 1),
      [-0.15, 0, 0.15].map((dy) => paint(tube([L.xB + 0.04, L.y + dy, 0.18], [L.xB + 0.22, L.y + dy, 0.18], 0.012), IG.server, 0.2, 2)),
      [-0.15, 0, 0.15].map((dy, k) => paint(ellipsoid([L.xB + 0.25, L.y + dy, 0.18], [0.018, 0.018, 0.018]), IG.led, k === 1 ? 1 : 0.5, 4)),
    ]
    for (let x = L.xA + 0.2; x < L.xB - 0.05; x += 0.36) if (Math.abs(x - L.sx) > 0.15) out.push(paint(torus([x, L.y, 0], 0.055, 0.016, [1, 0, 0]), IG.pipe, 0, 1))
    for (let k = 0; k < PK; k++) out.push(paint(box([L.xA + (L.xB - L.xA) * k / PK, L.y, 0], [0.12, 0.12, 0.12]), IG.packet + k, k === 0 ? 1 : 0.3, 3))
    return out
  }
  // Packet 0 (orange) is the attack: it runs into the centre of the shield and bursts into fading sparks; the others stream through.
  const ATTACK = { T: 5, hit: 0.45, burst: 0.75, R: 0.5 }
  function packetMotion(L, t, base, out, g, vis) {
    const span = L.xB - L.xA, ph = fract(t / ATTACK.T)
    const e = clamp((ph - ATTACK.hit) / (ATTACK.burst - ATTACK.hit), 0, 1), boom = 1 - (1 - e) * (1 - e)
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - IG.packet
      if (k < 0 || k >= PK) continue
      const x0 = L.xA + span * k / PK
      if (k !== 0) { out[i * 3] = base[i * 3] + L.xA + span * fract(k / PK + t * 0.1) - x0; continue }
      const x = L.xA + (L.sx - L.xA) * smooth(0, ATTACK.hit, ph)
      if (ph < ATTACK.hit) {
        out[i * 3] = base[i * 3] + x - x0; out[i * 3 + 2] = base[i * 3 + 2] + 0.08 * smooth(ATTACK.hit - 0.1, ATTACK.hit, ph)
        continue
      }
      const u = hash(i * 3 + 1) * TAU, v = hash(i * 3 + 2) * 2 - 1, w = Math.sqrt(1 - v * v), r = ATTACK.R * (0.35 + 0.65 * hash(i * 3 + 3)) * boom
      out[i * 3] = base[i * 3] - x0 + L.sx + w * Math.cos(u) * r
      out[i * 3 + 1] = base[i * 3 + 1] + w * Math.sin(u) * r - 0.12 * e * e
      out[i * 3 + 2] = base[i * 3 + 2] + 0.08 + Math.abs(v) * r * 0.6
      if (vis) vis[i] = e < hash(i * 7 + 5) * 0.9 + 0.1 && ph < ATTACK.burst ? 1 : 0
    }
  }
  const PLANT_LINE = { xA: -0.65, xB: 1.0, y: -0.45, sx: 0.3 }
  const SMOKE = 4
  function smokeAt(ph) { return { c: [-1.3 + ph * 0.25, 0.92 + ph * 0.45, -0.15], r: 0.07 + ph * 0.1 } }
  function plantParts() {
    const teeth = [0, 1, 2].map((i) => { const x0 = -1.45 + i * 0.8 / 3; return [[x0, -0.25], [x0 + 0.8 / 3, -0.25], [x0 + 0.8 / 3, -0.03]] })
    return [
      paint(box([-1.05, -0.5, 0], [0.8, 0.5, 0.62]), IG.plant, 0, 0.3),
      paint(boxEdges([-1.05, -0.5, 0], [0.8, 0.5, 0.62], 0.012), IG.plant, 0.2, 2.2),
      teeth.map((p) => paint(plate(p, [0, 0, 0], { depth: 0.62 }), IG.plant, 0, 0.3)),
      teeth.map((p) => [-0.31, 0.31].map((z) => paint(polyTube(pts2(p, z), 0.011, 0.011, true), IG.plant, 0.2, 2.2))),
      teeth.map((p) => paint(tube([p[2][0], p[2][1], -0.31], [p[2][0], p[2][1], 0.31], 0.011), IG.plant, 0.2, 2.2)),
      [-1.25, -1.05, -0.85].map((x) => paint(plate(rect(0.1, 0.14), [x, -0.45, 0.312]), IG.plant, 0.6, 1.6)),
      paint(lathe([[0.1, -0.25], [0.07, 0.8], [0, 0.8]], [-1.3, 0, -0.15]), IG.stack, 0, 1.2),
      [0.55, 0.7].map((y) => paint(torus([-1.3, y, -0.15], 0.079, 0.022, [0, 1, 0]), IG.stack, 1, 2)),
      Array.from({ length: SMOKE }, (_, k) => { const s = smokeAt(k / SMOKE); return paint(ellipsoid(s.c, [s.r, s.r, s.r]), IG.smoke + k, 0, 0.45) }),
      paint(lathe([[0, 0], [0.17, 0], [0.17, 0.4], [0.12, 0.5], [0, 0.53]], [-0.4, -0.75, -0.3]), IG.tank, 0, 1),
      idsLine(PLANT_LINE),
    ]
  }
  function plantMotion(t, base, out, g, ptr, vis) {
    packetMotion(PLANT_LINE, t, base, out, g, vis)
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - IG.smoke
      if (k < 0 || k >= SMOKE) continue
      const a = smokeAt(k / SMOKE), b = smokeAt(fract(k / SMOKE + t * 0.15))
      put(out, i, add(b.c, mul(sub(get(base, i), a.c), b.r / a.r)))
    }
  }

  const PLC_LINE = { xA: -0.47, xB: 1.0, y: -0.3, sx: 0.3 }
  function plcParts() {
    const out = [
      paint(box([-0.85, 0, 0], [0.75, 1.4, 0.42], { faces: 'rltbk' }), IG.cabinet, 0, 0.8),
      paint(boxEdges([-0.85, 0, 0], [0.75, 1.4, 0.42], 0.014), IG.cabinet, 0.15, 1.2),
      paint(box([-0.85, -0.6, 0], [0.66, 0.08, 0.3]), IG.cabinet, 0, 1),
    ]
    const th = 100 * DEG, dir = [Math.cos(th), 0, Math.sin(th)], hinge = [-1.225, 0, 0.21]
    const door = (x, y) => add(hinge, add(mul(dir, x), [0, y, 0]))
    out.push(paint(polyTube([[0, -0.7], [0.75, -0.7], [0.75, 0.7], [0, 0.7]].map(([x, y]) => door(x, y)), 0.014, 0.014, true), IG.cabinet, 0.15, 1.2))
    out.push(paint(polyTube([[0.08, -0.6], [0.67, -0.6], [0.67, 0.6], [0.08, 0.6]].map(([x, y]) => door(x, y)), 0.007, 0.007, true), IG.cabinet, 0.1, 1))
    out.push(paint(tube(door(0.68, -0.1), door(0.68, 0.1), 0.014), IG.cabinet, 0.3, 2))
    const widths = [0.13, 0.07, 0.07, 0.07, 0.07, 0.1]
    ;[0.4, 0.0, -0.4].forEach((y, row) => {
      out.push(paint(box([-0.85, y, -0.08], [0.66, 0.035, 0.03]), IG.cabinet, 0, 1))
      let x = -1.15
      widths.forEach((w, k) => {
        out.push(paint(box([x + w / 2, y, 0.04], [w - 0.012, 0.28, 0.2]), IG.module, 0, 1.2))
        out.push(paint(ellipsoid([x + w / 2, y + 0.09, 0.145], [0.014, 0.014, 0.014]), IG.led, (k + row) % 3 === 0 ? 1 : 0.45, 4))
        x += w
      })
    })
    out.push(paint(polyTube([[-0.6, -0.48, 0.05], [-0.52, -0.3, 0], [-0.47, -0.3, 0]], 0.03), IG.pipe, 0, 1))
    out.push(idsLine(PLC_LINE))
    return out
  }

  // ================= oncue / Guessverse =================

  const OG = { tape: 40, cassette: 41, reel: 42, glyph: 10, dot: 9, planet: 0, decal: 1, ring: 2, base: 3, dome: 4, collar: 5, ripple: 6, q: 8 }
  function qPath() {
    const pts = []
    for (let i = 0; i <= 28; i++) { const a = (160 - 215 * i / 28) * DEG; pts.push([0.36 * Math.cos(a), 0.42 + 0.36 * Math.sin(a)]) }
    const p0 = pts[pts.length - 1]
    return { pts: pts.concat(bez(p0, [0.11, 0.06], [0, 0.02], [0, -0.2], 8).slice(1)), dot: [0, -0.48] }
  }
  function note(c, s) {
    const q = (x, y) => add(c, [x * s, y * s, 0])
    return [
      ellipsoid(q(-0.02, -0.04), [0.045 * s, 0.032 * s, 0.03 * s], { axes: [[Math.cos(0.35), Math.sin(0.35), 0], [-Math.sin(0.35), Math.cos(0.35), 0], [0, 0, 1]] }),
      tube(q(0.022, -0.035), q(0.022, 0.075), 0.009 * s),
      polyTube([q(0.022, 0.075), q(0.06, 0.045), q(0.065, 0.005)], 0.008 * s),
    ]
  }
  // Film frame (outline, picture window, 4 perforations top and bottom), scaled by k, along direction d.
  function filmFrame(c, d, g, k = 1) {
    const ax = [[d[0], d[1], 0], [-d[1], d[0], 0], [0, 0, 1]]
    const out = [
      paint(polyTube(pts2(rect(0.22 * k, 0.15 * k)).map(([x, y, z]) => at3(c, ax, x, y, z)), 0.007 * k, 0.007 * k, true), g, 0.1, 2.5),
      paint(plate(rect(0.15 * k, 0.075 * k), c, { axes: ax }), g, 0.15, 0.5),
    ]
    for (const y of [-0.057, 0.057]) for (const x of [-0.075, -0.025, 0.025, 0.075]) out.push(paint(plate(rect(0.024 * k, 0.017 * k), at3(c, ax, x * k, y * k, 0), { axes: ax }), g, 0, 7))
    return out
  }
  function filmReel(c, R) {
    const out = [torus(c, R, R * 0.14), disc(c, R * 0.22, [0, 0, 1])]
    for (let k = 0; k < 5; k++) { const a = k * TAU / 5 + 0.3; out.push(torus(add(c, [Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55, 0]), R * 0.2, R * 0.06)) }
    return out
  }
  // Mini VHS cassette facing +z: body, label strip, two reel holes with hubs and the tape window.
  function miniCassette(c, g) {
    const W = 0.3, H = 0.19, D = 0.045, f = c[2] + D / 2 + 0.003, at = (x, y) => [c[0] + x, c[1] + y, f]
    return [
      paint(boxEdges(c, [W, H, D], 0.008), g, 0.1, 2.2),
      paint(box(c, [W, H, D], { faces: 'f' }), g, 0, 0.12),
      paint(polyTube(pts2(rect(0.22, 0.04), f).map((q) => add(q, [c[0], c[1] + 0.058, 0])), 0.006, 0.006, true), g, 0.1, 1.6),
      [-0.07, 0.07].map((x) => paint([torus(at(x, -0.015), 0.036, 0.008), torus(at(x, -0.015), 0.012, 0.006)], g, 1, 1.4)),
      paint(polyTube([at(-0.03, -0.042), at(0.03, -0.042)], 0.006), g, 0.1, 1.6),
    ]
  }
  // Notes and mini VHS cassettes alternate along the «?», the dot is a film reel.
  function qGlyphs() {
    const S = 1.3, q = qPath(), out = []
    resample(q.pts, 0.25).forEach(([x, y], k) => {
      const c = [x * S, y * S, 0]
      out.push(k % 2 ? miniCassette(c, OG.glyph + k) : paint(note(c, 1.25), OG.glyph + k, k % 4 ? 0.35 : 1, 0.8))
    })
    const rc = [q.dot[0] * S, q.dot[1] * S, 0]
    out.push(paint(filmReel(rc, 0.15), OG.dot, (p) => (len(sub(p, rc)) < 0.035 ? 1 : 0.35), 0.6))
    return out
  }
  // VHS «?»: the curve is a ribbon of unspooled tape (gently twisting), the dot is a cassette with two turning reels.
  const VHS = { S: 1.5, tw: 0.045, c: [0, -0.78, 0], w: 0.78, h: 0.46, d: 0.1, reels: [-0.2, 0.2], R: 0.09 }
  function vhsQ() {
    const q = qPath(), path = polyPath(q.pts.map(([x, y]) => [x * VHS.S, y * VHS.S, 0]))
    const edge = (side, u) => {
      const { p, d } = path.at(u), n = [-d[1], d[0], 0], tw = 0.7 * Math.sin(u * 11)
      return add(p, mul(add(mul(n, Math.cos(tw)), [0, 0, Math.sin(tw)]), side * VHS.tw))
    }
    const N = 90, rim = (side) => Array.from({ length: N + 1 }, (_, i) => edge(side, i / N))
    const { c, w, h, d, R } = VHS, f = c[2] + d / 2 + 0.004, at = (x, y) => [c[0] + x, c[1] + y, f]
    const out = [
      paint(custom(path.total * VHS.tw * 2, (r) => edge(r() * 2 - 1, r())), OG.tape, 0, 0.5),
      paint([polyTube(rim(1), 0.009), polyTube(rim(-1), 0.009)], OG.tape, 0.15, 2.2),
      paint(boxEdges(c, [w, h, d], 0.012), OG.cassette, 0.15, 2),
      paint(box(c, [w, h, d], { faces: 'fk' }), OG.cassette, 0, 0.08),
      paint(polyTube(pts2(roundRect(0.6, 0.15, 0.04), f).map((q) => add(q, [c[0], c[1] + 0.13, 0])), 0.007, 0.007, true), OG.cassette, 0.2, 1.6),
      paint(polyTube(pts2(roundRect(0.56, 0.2, 0.06), f).map((q) => add(q, [c[0], c[1] - 0.04, 0])), 0.008, 0.008, true), OG.cassette, 0.15, 1.6),
      paint(polyTube([at(-0.3, -h / 2), at(-0.24, -h / 2 + 0.07), at(0.24, -h / 2 + 0.07), at(0.3, -h / 2)], 0.008), OG.cassette, 0.15, 1.6),
      paint(tube(at(-0.2 + R, -0.04 - R * 0.6), at(0.2 - R, -0.04 - R * 0.6), 0.01), OG.tape, 0.15, 2),
    ]
    VHS.reels.forEach((x, k) => {
      const rc = at(x, -0.04), parts = [torus(rc, R, 0.012), torus(rc, R * 0.38, 0.012)]
      for (let j = 0; j < 6; j++) { const a = j * TAU / 6; parts.push(tube(add(rc, [Math.cos(a) * R * 0.38, Math.sin(a) * R * 0.38, 0]), add(rc, [Math.cos(a) * R * 0.85, Math.sin(a) * R * 0.85, 0]), 0.008)) }
      out.push(paint(parts, OG.reel + k, (q) => (len(sub(q, rc)) < R * 0.55 ? 1 : 0.35), 2))
    })
    return out
  }
  function vhsMotion(t, base, out, g) {
    for (let i = 0; i < g.length; i++) {
      const id = g[i], p = get(base, i)
      if (id === OG.tape && p[1] > VHS.c[1] + VHS.h / 2) out[i * 3 + 2] = p[2] + 0.05 * Math.sin(t * 1.6 + p[1] * 5 + p[0] * 3)
      else if (id === OG.reel || id === OG.reel + 1) {
        const rc = [VHS.c[0] + VHS.reels[id - OG.reel], VHS.c[1] - 0.04, p[2]]
        put(out, i, add(rc, rotZ(sub(p, rc), -t * 1.8)))
      }
    }
  }
  function glyphMotion(t, base, out, g) {
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - OG.glyph
      if (k < 0) continue
      out[i * 3 + 1] = base[i * 3 + 1] + 0.02 * Math.sin(t * 1.8 + k * 0.7)
      out[i * 3 + 2] = base[i * 3 + 2] + 0.03 * Math.sin(t * 1.3 + k * 1.1)
    }
  }
  const PLANET = { c: [0, -0.05, 0], R: 0.55, n: norm([0.15, 1, 0.3]) }
  function planetParts() {
    const { c, R, n } = PLANET, [u, v] = frame(n), q = qPath().pts
    const segs = weighted(q.slice(1).map((p, i) => ({ a: q[i], b: p, area: Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) })))
    const onFace = (x, y) => add(c, [x, y, Math.sqrt(Math.max(0, R * R - x * x - y * y)) + 0.01])
    return [
      paint(keepPart(ellipsoid(c, [R, R, R]), (p) => Math.sin(p[1] * 22 + 1.5 * Math.sin(p[0] * 3)) > -0.35), OG.planet, 0, 1),
      paint(custom(0.25, (r) => {
        const S = pick(r, segs), t = r(), ang = TAU * r(), rad = 0.03 * Math.sqrt(r())
        return onFace((S.a[0] + (S.b[0] - S.a[0]) * t) * 0.75 + Math.cos(ang) * rad, (S.a[1] + (S.b[1] - S.a[1]) * t - 0.17) * 0.75 + Math.sin(ang) * rad)
      }), OG.decal, 1, 2),
      paint(custom(0.03, (r) => { const ang = TAU * r(), rad = 0.045 * Math.sqrt(r()); return onFace(Math.cos(ang) * rad, (-0.48 - 0.17) * 0.75 + Math.sin(ang) * rad) }), OG.decal, 1, 2),
      paint(custom(Math.PI * (0.95 * 0.95 - 0.68 * 0.68) * 0.6, (r) => {
        let rad = 0, f = 0
        for (let i = 0; i < 40; i++) {
          rad = Math.sqrt(0.68 * 0.68 + (0.95 * 0.95 - 0.68 * 0.68) * r()); f = TAU * r()
          if ((rad < 0.79 || rad > 0.83) && fract(f * 6 / TAU) < 0.72) break
        }
        return add(c, add(mul(u, Math.cos(f) * rad), mul(v, Math.sin(f) * rad)))
      }), OG.ring, 0.35, 0.7),
    ]
  }
  function planetMotion(t, base, out, g) {
    for (let i = 0; i < g.length; i++) if (g[i] === OG.ring) put(out, i, rotAxis(get(base, i), PLANET.c, PLANET.n, t * 0.25))
  }
  const RIPPLES = 2
  function buzzerParts() {
    const q = qPath()
    return [
      paint(lathe([[0, -0.62], [0.8, -0.62], [0.84, -0.56], [0.8, -0.3], [0.66, -0.22], [0.6, -0.22]], [0, 0, 0]), OG.base, 0, 1),
      paint(lathe([[0.56, -0.22], [0.56, -0.12], [0.5, 0.02], [0.38, 0.13], [0.2, 0.19], [0, 0.21]], [0, 0, 0]), OG.dome, (p) => (p[1] > -0.05 ? 1 : 0.3), 0.9),
      paint(torus([0, -0.22, 0], 0.6, 0.03, [0, 1, 0]), OG.collar, 0.2, 1.5),
      Array.from({ length: RIPPLES }, (_, k) => paint(disc([0, -0.2, 0], 1.15, [0, 1, 0], 1.12), OG.ripple + k, 0.3, 0.8)),
      paint(polyTube(q.pts.map(([x, y]) => [x * 0.55, y * 0.55 + 0.55, 0]), 0.035), OG.q, 0.3, 2),
      paint(ellipsoid([q.dot[0] * 0.55, q.dot[1] * 0.55 + 0.55, 0], [0.045, 0.045, 0.045]), OG.q, 0.3, 2),
    ]
  }
  function buzzerMotion(t, base, out, g) {
    const ph = fract(t / 2.4), press = ph < 0.06 ? smooth(0, 0.06, ph) : 1 - smooth(0.06, 0.2, ph)
    for (let i = 0; i < g.length; i++) {
      const id = g[i]
      if (id === OG.dome) out[i * 3 + 1] = base[i * 3 + 1] - 0.06 * press
      else if (id === OG.ripple || id === OG.ripple + 1) {
        const s = 0.55 + 0.45 * fract(t / 1.6 + (id - OG.ripple) * 0.5)
        out[i * 3] = base[i * 3] * s; out[i * 3 + 2] = base[i * 3 + 2] * s
      } else if (id === OG.q) {
        const q = rotY([base[i * 3], 0, base[i * 3 + 2]], 0.6 * Math.sin(t * 0.9))
        out[i * 3] = q[0]; out[i * 3 + 2] = q[2]; out[i * 3 + 1] = base[i * 3 + 1] + 0.02 * Math.sin(t * 2)
      }
    }
  }

  // ================= pillpal =================

  const PG = { capA: 0, capB: 1, phone: 2, screen: 3, notif: 4, row: 5, tick: 10 }
  function capsule(gA, gB, r = 0.16, h = 0.22) {
    const A = [], B = []
    for (let i = 0; i <= 8; i++) { const a = (-90 + 90 * i / 8) * DEG; A.push([r * Math.cos(a), -h + r * Math.sin(a)]) }
    A.push([r, 0.02])
    const rb = r * 1.04
    B.push([rb, -0.03], [rb, h])
    for (let i = 1; i <= 8; i++) { const a = (90 * i / 8) * DEG; B.push([rb * Math.cos(a), h + rb * Math.sin(a)]) }
    return [paint(lathe(A, [0, 0, 0]), gA, 1, 1), paint(lathe(B, [0, 0, 0]), gB, 0.1, 1)]
  }
  function phone(banner) {
    const z = 0.036, out = [
      paint(plate(roundRect(0.64, 1.28, 0.1), [0, 0, 0], { depth: 0.07 }), PG.phone, 0, 0.4),
      paint(polyTube(pts2(roundRect(0.56, 1.14, 0.07), z + 0.004), 0.008, 0.008, true), PG.screen, 0.2, 1.5),
      paint(disc([0, 0.58, z + 0.005], 0.018), PG.screen, 0.2, 2),
      paint(box([0.325, 0.25, 0], [0.012, 0.16, 0.03]), PG.phone, 0, 1),
    ]
    if (banner) {
      out.push(paint(polyTube(pts2(roundRect(0.5, 0.17, 0.04), z + 0.014).map((p) => add(p, [0, 0.4, 0])), 0.011, 0.011, true), PG.notif, 1, 1))
      out.push(paint(plate(roundRect(0.48, 0.15, 0.035), [0, 0.4, z + 0.012]), PG.notif, 0.4, 0.4))
      out.push(paint(move(capsule(PG.notif, PG.notif, 0.025, 0.03), { rz: -0.8, t: [-0.17, 0.4, z + 0.03] }), PG.notif, 1, 1.3))
      out.push(paint(tube([-0.1, 0.43, z + 0.02], [0.18, 0.43, z + 0.02], 0.012), PG.notif, 0.4, 2))
      out.push(paint(tube([-0.1, 0.37, z + 0.02], [0.08, 0.37, z + 0.02], 0.01), PG.notif, 0.4, 2))
      for (const y of [0.1, -0.1, -0.3]) out.push(paint(tube([-0.18, y, z + 0.006], [0.18, y, z + 0.006], 0.012), PG.screen, 0.08, 1.2))
    }
    return out
  }
  function floatCapsule(out, base, i, t, c) {
    const q = rotZ(sub(get(base, i), c), 0.12 * Math.sin(t * 0.9))
    put(out, i, add(add(q, c), [0, 0.04 * Math.sin(t * 1.3), 0]))
  }

  // 1: checklist — ticks are drawn one by one along their stroke, then all fade together.
  const CHECK = { z: 0.05, rows: [0.3, 0.09, -0.12, -0.33], cap: { rz: 0.8, rx: 0.2, s: 0.9, t: [0.5, -0.45, 0.3] } }
  const TICKS = CHECK.rows.map((y) => polyPath([[-0.21, y + 0.005, CHECK.z + 0.012], [-0.18, y - 0.032, CHECK.z + 0.012], [-0.12, y + 0.05, CHECK.z + 0.012]]))
  const TICK = { step: 0.7, draw: 0.4, hold: 3.4, fade: 0.5, T: 4.3 }
  function checklistParts() {
    const z = CHECK.z, out = [phone(false)]
    out.push(paint(move(capsule(PG.row, PG.row, 0.025, 0.03), { rz: -0.8, t: [-0.17, 0.49, z] }), PG.row, 0.3, 2))
    out.push(paint(tube([-0.1, 0.49, z], [0.15, 0.49, z], 0.016), PG.row, 0.3, 2))
    CHECK.rows.forEach((y, k) => {
      out.push(paint(polyTube(pts2(rect(0.12, 0.12), z).map((p) => add(p, [-0.17, y, 0])), 0.008, 0.008, true), PG.row, 0.25, 2))
      out.push(paint(tube([-0.06, y, z], [0.2 - (k % 2) * 0.06, y, z], 0.014), PG.row, 0.15, 2))
      out.push(paint(polyTube(TICKS[k].pts, 0.017), PG.tick + k, 1, 2.6))
    })
    out.push(move(capsule(PG.capA, PG.capB), CHECK.cap))
    return out
  }
  function checklistMotion(t, base, out, g, ptr, vis) {
    const ph = cyc(t, TICK.T), fade = 1 - smooth(TICK.hold, TICK.hold + TICK.fade, ph)
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - PG.tick
      if (k >= 0 && k < TICKS.length) {
        const d = clamp((ph - TICK.step * k) / TICK.draw, 0, 1)
        vis[i] = d > 0 && TICKS[k].param(get(base, i)) <= d + 1e-6 ? fade : 0
      } else if (g[i] === PG.capA || g[i] === PG.capB) floatCapsule(out, base, i, t, CHECK.cap.t)
    }
  }

  // 2: phone receives a reminder, capsule beside it.
  const P1 = { phone: { ry: -0.3, t: [0.3, 0.05, 0] }, cap: { rz: -0.9, rx: 0.3, s: 1.05, t: [-0.5, -0.35, 0.25] } }
  const P1_BANNER = xf(P1.phone)([0, 0.4, 0.05])
  function pill1Parts() { return [move(phone(true), P1.phone), move(capsule(PG.capA, PG.capB), P1.cap)] }
  function pill1Motion(t, base, out, g) {
    const ph = fract(t / 4.5), show = smooth(0.02, 0.12, ph) * (1 - smooth(0.78, 0.88, ph))
    const shake = ph > 0.12 && ph < 0.3 ? 0.012 * Math.sin(t * 70) : 0
    for (let i = 0; i < g.length; i++) {
      const id = g[i]
      if (id === PG.notif) {
        const q = sub(get(base, i), P1_BANNER), s = 0.15 + 0.85 * show
        put(out, i, add(add(P1_BANNER, [0, 0.14 * (1 - show), 0]), [q[0] * s, q[1] * s, q[2]]))
      } else if (id === PG.phone || id === PG.screen) out[i * 3] = base[i * 3] + shake
      else if (id === PG.capA || id === PG.capB) floatCapsule(out, base, i, t, P1.cap.t)
    }
  }

  // ================= vr-hand (units: cm, fitted afterwards) =================

  const HG = { palm: 0, arm: 1, band: 2, finger: 10, electrode: 30 }
  function ellTube(prof, o = {}) {
    const per = (a, b) => Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
    const segs = weighted(prof.slice(1).map((q, i) => { const p = prof[i]; return { p, q, area: Math.abs(q[0] - p[0]) * (per(p[1], p[2]) + per(q[1], q[2])) / 2 } }))
    return custom(segs.total, (r) => {
      const S = pick(r, segs), t = r(), f = TAU * r(), lerp = (k) => S.p[k] + (S.q[k] - S.p[k]) * t
      return [Math.cos(f) * (lerp(1) + (o.grow || 0)), lerp(0), Math.sin(f) * (lerp(2) + (o.grow || 0))]
    })
  }
  const ARM = [[0.5, 2.9, 1.5], [-1.5, 2.7, 1.75], [-6, 3.2, 2.3], [-11, 3.9, 2.9], [-17, 3.8, 3.1]]
  const armAt = (y) => {
    for (let i = 1; i < ARM.length; i++) if (y >= ARM[i][0]) { const p = ARM[i - 1], q = ARM[i], t = (y - p[0]) / (q[0] - p[0]); return [y, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t] }
    return ARM[ARM.length - 1]
  }
  function chain(B, d0, axis, lens, radii, angles) {
    const pts = [B]
    let ang = 0
    lens.forEach((l, j) => { ang += angles[j] * DEG; pts.push(add(pts[j], mul(rotAxis(d0, [0, 0, 0], axis, ang), l))) })
    return { J: pts, axis, radii }
  }
  const FINGERS = [
    { B: [2.75, 9.5, 0], deg: 12, lens: [4.0, 2.4, 1.9], radii: [1.0, 0.9, 0.8, 0.7] },
    { B: [0.9, 9.9, 0], deg: 2, lens: [4.4, 2.8, 2.0], radii: [1.03, 0.93, 0.82, 0.72] },
    { B: [-0.95, 9.6, 0], deg: -7, lens: [4.1, 2.6, 1.9], radii: [0.98, 0.88, 0.78, 0.68] },
    { B: [-2.8, 8.9, 0], deg: -17, lens: [3.2, 2.0, 1.7], radii: [0.85, 0.76, 0.67, 0.58] },
  ]
  function fingerChain(f, angles) {
    const d0 = [Math.sin(f.deg * DEG), Math.cos(f.deg * DEG), 0]
    return chain(f.B, d0, norm(cross(d0, [0, 0, 1])), f.lens, f.radii, angles)
  }
  const thumbChain = () => { const d0 = norm([0.55, 0.72, 0.42]); return chain([3.0, 1.6, 0.4], d0, norm(cross(d0, [-0.6, 0.1, 0.8])), [4.2, 3.2, 2.7], [1.35, 1.15, 1.0, 0.85], [0, 28, 24]) }
  // Palm faces +z (camera); index and thumb half-bent, other fingers relaxed and spread.
  const HAND = { chains: [[25, 35, 22], [8, 10, 6], [10, 12, 8], [12, 14, 9]].map((a, k) => fingerChain(FINGERS[k], a)).concat([thumbChain()]) }
  const ELEC = 10, BAND_Y = -9.1
  function handParts(pose) {
    const out = [
      paint(ellipsoid([0, 5, 0], [4.3, 5.0, 1.45], { e: 0.55 }), HG.palm, 0, 1.1),
      paint(ellipsoid([2.4, 3.2, 0.7], [1.9, 2.8, 1.3]), HG.palm, 0, 1),
      paint(ellipsoid([-2.7, 4.0, 0.4], [1.5, 3.4, 1.15]), HG.palm, 0, 1),
      paint(ellTube(ARM), HG.arm, 0, 0.55),
    ]
    pose.chains.forEach((c, f) => {
      for (let j = 0; j < 3; j++) out.push(paint(tube(c.J[j], c.J[j + 1], c.radii[j], c.radii[j + 1]), HG.finger + f * 3 + j, 0, 2))
      if (f < 4) out.push(paint(ellipsoid(add(c.J[0], [0, 0.2, -0.45]), [1.05, 0.9, 0.8]), HG.palm, 0, 1.4))
    })
    out.push(paint(ellTube([BAND_Y + 1.3, BAND_Y, BAND_Y - 1.3].map(armAt), { grow: 0.3 }), HG.band, 0.3, 1.2))
    for (const y of [BAND_Y + 1.3, BAND_Y - 1.3]) out.push(paint(ellTube([y + 0.2, y - 0.2].map(armAt), { grow: 0.55 }), HG.band, 0.3, 1.6))
    const [, a, b] = armAt(BAND_Y)
    for (let k = 0; k < ELEC; k++) {
      const f = (90 + 36 * k) * DEG, n = norm([Math.cos(f) / (a + 0.3), 0, Math.sin(f) / (b + 0.3)])
      const pos = [(a + 0.3) * Math.cos(f), BAND_Y, (b + 0.3) * Math.sin(f)]
      out.push(paint(ellipsoid(add(pos, mul(n, 0.25)), [0.75, 0.6, 0.3], { axes: [norm(cross([0, 1, 0], n)), [0, 1, 0], n] }), HG.electrode + k, 1, 3))
    }
    return out
  }
  function curl(base, out, g, pose, amount) {
    for (let i = 0; i < g.length; i++) {
      const id = g[i] - HG.finger
      if (id < 0 || id > 14) continue
      const f = Math.floor(id / 3), j = id % 3, c = pose.chains[f], d = amount[f]
      if (!d) continue
      let p = get(base, i)
      for (let m = j; m >= (f === 4 ? 1 : 0); m--) p = rotAxis(p, c.J[m], c.axis, d)
      put(out, i, p)
    }
  }
  // EMG wave runs around the band from the front electrode, then the hand closes into a grip over 0.8 s and opens.
  const GRIP = { T: 4.2, close: [1.3, 2.1], open: [2.6, 3.4] }
  function emgMotion(t, base, out, g) {
    const ph = cyc(t, GRIP.T), grip = smooth(GRIP.close[0], GRIP.close[1], ph) * (1 - smooth(GRIP.open[0], GRIP.open[1], ph))
    curl(base, out, g, HAND, [0.85, 1.0, 1.0, 1.0, 0.45].map((k) => k * grip))
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - HG.electrode
      if (k < 0 || k >= ELEC) continue
      const w = Math.exp(-((ph - 0.2 - 0.1 * Math.min(k, ELEC - k)) ** 2) / 0.008), p = get(base, i)
      put(out, i, add(p, mul(norm([p[0], 0, p[2]]), 0.6 * w)))
    }
  }

  // ================= fantazer =================

  const FG = { base: 0, cup: 1, number: 2, confetti: 3, medal: 5, ribbon: 6, laurel: 7 }
  const CUP_R = 0.42, CUP_Y = 0.45
  // Trophy cup: hemispherical bowl with lip, two side handles, stem with knot, round foot (base at y = -0.48).
  function cup(g, a) {
    const bowl = Array.from({ length: 13 }, (_, i) => { const th = i / 12 * 90 * DEG; return [CUP_R * Math.sin(th), CUP_Y - CUP_R * Math.cos(th)] })
    bowl.push([CUP_R + 0.03, 0.47], [CUP_R - 0.01, 0.49], [CUP_R - 0.04, 0.4])
    const handle = (sg) => keepPart(torus([sg * (CUP_R + 0.02), 0.26, 0], 0.15, 0.03, [0, 0, 1]), (p) => sg * p[0] > CUP_R + 0.01)
    return paint([
      lathe(bowl, [0, 0, 0]), handle(1), handle(-1),
      lathe([[0.07, 0.04], [0.045, -0.06], [0.04, -0.24], [0.08, -0.3]], [0, 0, 0]),
      torus([0, -0.15, 0], 0.05, 0.018, [0, 1, 0]),
      lathe([[0.08, -0.3], [0.24, -0.38], [0.26, -0.44], [0.26, -0.48], [0, -0.48]], [0, 0, 0]),
    ], g, a, 1)
  }
  const CONF = { y0: -0.6, y1: 1.0 }
  function confetti(area, avoid) {
    return paint(custom(area, (r) => {
      let p = [0, 0, 0]
      for (let i = 0; i < 40; i++) {
        p = [(r() - 0.5) * 1.9, CONF.y0 + (CONF.y1 - CONF.y0) * r(), (r() - 0.5) * 1.2]
        if (!avoid(p)) break
      }
      return p
    }), FG.confetti, 1, 1)
  }
  function confettiMotion(t, base, out, g) {
    const H = CONF.y1 - CONF.y0
    for (let i = 0; i < g.length; i++) {
      if (g[i] !== FG.confetti) continue
      const sp = 0.6 + hash(i)
      out[i * 3 + 1] = CONF.y0 + fract((base[i * 3 + 1] - CONF.y0) / H - t * 0.12 * sp) * H
      out[i * 3] = base[i * 3] + 0.04 * Math.sin(t * 2 * sp + i)
    }
  }
  // Thick «1» with a flag serif and a base bar, centred on the front face of the top step.
  function bigOne(c) {
    const at = (x, y) => [c[0] + x, c[1] + y, c[2]]
    return [
      tube(at(0, -0.2), at(0, 0.2), 0.042),
      tube(at(0, 0.2), at(-0.1, 0.11), 0.034),
      tube(at(-0.1, -0.2), at(0.1, -0.2), 0.034),
    ]
  }
  function podium() {
    const out = []
    ;[['2', -0.6, 0.5], ['1', 0, 0.8], ['3', 0.6, 0.36]].forEach(([num, x, h]) => {
      const cy = -0.9 + h / 2
      out.push(paint(box([x, cy, 0], [0.56, h, 0.5]), FG.base, 0, 1))
      out.push(paint(boxEdges([x, cy, 0], [0.56, h, 0.5], 0.012), FG.base, 0.15, 1.5))
      out.push(num === '1' ? paint(bigOne([x, cy + 0.12, 0.262]), FG.number, 1, 2.2) : paint(text(num, [x, cy, 0.26], 1.1, 0.028), FG.number, 1, 2.5))
    })
    out.push(move(cup(FG.cup, 1), { s: 0.5, t: [0, -0.1 + 0.48 * 0.5, 0] }))
    out.push(confetti(0.065, (p) => Math.abs(p[0]) < 0.95 && p[1] < 0.45 && Math.abs(p[2]) < 0.3))
    return out
  }
  // Laurel wreath engraved on the bowl front: leaves are flat ellipses projected onto the bowl surface.
  function laurelCup() {
    const R = CUP_R + 0.006, onBowl = (x, y) => [x, y, Math.sqrt(Math.max(0, R * R - x * x - (y - CUP_Y) * (y - CUP_Y)))]
    const out = [cup(FG.cup, 0), paint(box([0, -0.6, 0], [0.7, 0.22, 0.7]), FG.base, 0, 0.8)]
    for (const sg of [-1, 1]) {
      const arc = Array.from({ length: 13 }, (_, i) => { const a = (-80 + 130 * i / 12) * DEG; return [sg * 0.2 * Math.cos(a), 0.25 + 0.2 * Math.sin(a)] })
      out.push(paint(polyTube(arc.map(([x, y]) => onBowl(x, y)), 0.008), FG.laurel, 1, 2))
      for (let i = 1; i < 12; i++) {
        const [x0, y0] = arc[i], tx = arc[i + 1][0] - arc[i - 1][0], ty = arc[i + 1][1] - arc[i - 1][1], side = i % 2 ? 1 : -1
        const ang = Math.atan2(ty, tx) + side * sg * 0.7, L = 0.05, Wd = 0.02
        const cx = x0 + Math.cos(ang) * L * 0.9, cy = y0 + Math.sin(ang) * L * 0.9
        out.push(paint(custom(Math.PI * L * Wd, (r) => {
          const rr = Math.sqrt(r()), f = TAU * r(), u = rr * Math.cos(f) * L, v = rr * Math.sin(f) * Wd
          return onBowl(cx + u * Math.cos(ang) - v * Math.sin(ang), cy + u * Math.sin(ang) + v * Math.cos(ang))
        }), FG.laurel, 1, 3))
      }
    }
    return out
  }
  const MEDAL_C = [0, -0.25, 0]
  function medal() {
    const ax = [[1, 0, 0], [0, 0, 1], [0, 1, 0]]
    const strip = (sg) => [[-0.56, 0.95], [-0.26, 0.95], [0.05, 0.2], [-0.13, 0.2]].map(([x, y]) => [sg * x, y])
    const out = [
      paint(lathe([[0, 0.04], [0.4, 0.04], [0.4, -0.04], [0, -0.04]], MEDAL_C, { axes: ax }), FG.medal, 0.3, 0.8),
      paint(torus(MEDAL_C, 0.405, 0.02), FG.medal, 1, 1),
      paint(torus(add(MEDAL_C, [0, 0, 0.045]), 0.31, 0.012), FG.medal, 0.4, 1.5),
      paint(text('1', add(MEDAL_C, [0, 0, 0.05]), 1.25, 0.022), FG.medal, 1, 1.1),
      paint(torus([0, 0.19, 0], 0.05, 0.014, [1, 0, 0]), FG.ribbon, 0.2, 2),
    ]
    for (const sg of [-1, 1]) {
      out.push(paint(plate(strip(sg), [0, 0, -0.03 + sg * 0.012]), FG.ribbon, 0, 1.2))
      out.push(paint(polyTube(pts2(strip(sg), -0.03 + sg * 0.012), 0.008, 0.008, true), FG.ribbon, 0.15, 2))
      out.push(paint(tube([sg * -0.41, 0.95, -0.02 + sg * 0.012], [sg * -0.03, 0.2, -0.02 + sg * 0.012], 0.01), FG.ribbon, 0.2, 2))
    }
    return out
  }
  function medalMotion(t, base, out, g) {
    const spin = 0.9 * Math.sin(t * 0.5)
    for (let i = 0; i < g.length; i++) if (g[i] === FG.medal) put(out, i, add(MEDAL_C, rotY(sub(get(base, i), MEDAL_C), spin)))
  }

  // ================= experience =================

  const XG = { rail: 0, tick: 1, bar: 2, node: 3, now: 4, pulse: 5, branch: 6 }
  // The ring around the active point expands, then breaks into points that drift outwards and fade one by one.
  const pulseMotion = (c) => function (t, base, out, g, ptr, vis) {
    const e = fract(t / 2.8), grow = 0.5 + 0.8 * smooth(0, 0.45, e), k = clamp((e - 0.35) / 0.45, 0, 1), born = smooth(0, 0.06, e)
    for (let i = 0; i < g.length; i++) {
      if (g[i] !== XG.pulse) continue
      const q = sub(get(base, i), c), h = hash(i * 5 + 1), drift = k * (0.15 + 0.45 * h), at = 0.1 + 0.7 * hash(i * 5 + 4)
      put(out, i, add(c, add(mul(q, grow + drift * 6), [0, 0.12 * k * (hash(i * 5 + 2) - 0.5), 0.25 * k * (hash(i * 5 + 3) - 0.5)])))
      vis[i] = born * (1 - smooth(at - 0.1, at + 0.1, k))
    }
  }
  // 1: commit graph — thick main line, two branches merging back, commit beads, orange HEAD.
  const HEAD_AT = [0.85, 0, 0]
  function gitGraph() {
    const bead = (x, y, r = 0.065) => paint(ellipsoid([x, y, 0], [r, r, r]), XG.node, 0.25, 1.4)
    const A = bez([-0.62, 0, 0], [-0.52, 0.38, 0], [-0.47, 0.38, 0], [-0.35, 0.38, 0], 10).concat(bez([-0.05, 0.38, 0], [0.06, 0.38, 0], [0.1, 0.3, 0], [0.18, 0, 0], 10))
    const B = bez([0.0, 0, 0], [0.1, -0.38, 0], [0.15, -0.38, 0], [0.25, -0.38, 0], 10).concat(bez([0.45, -0.38, 0], [0.56, -0.38, 0], [0.6, -0.3, 0], [0.66, 0, 0], 10))
    return [
      paint(tube([-1, 0, 0], HEAD_AT, 0.034), XG.rail, 0.2, 1),
      paint([polyTube(A, 0.022), polyTube(B, 0.022)], XG.branch, 0.2, 1),
      [-0.9, -0.62, -0.3, 0.0, 0.18, 0.4, 0.66].map((x) => bead(x, 0)),
      [-0.35, -0.2, -0.05].map((x) => bead(x, 0.38, 0.055)),
      [0.25, 0.45].map((x) => bead(x, -0.38, 0.055)),
      paint(ellipsoid(HEAD_AT, [0.1, 0.1, 0.1]), XG.now, 1, 1.6),
      paint(torus(HEAD_AT, 0.16, 0.012, [0, 0, 1]), XG.pulse, 1, 1),
    ]
  }
  const NOW_X = 0.75
  function timeline() {
    const out = [
      paint(tube([-1, 0, 0], [NOW_X, 0, 0], 0.018), XG.rail, 0.15, 1.2),
      paint(keepPart(tube([NOW_X, 0, 0], [0.95, 0, 0], 0.018, 0.018, false), (p) => fract(p[0] * 12) < 0.5), XG.rail, 0.15, 1.2),
      paint(lathe([[0.06, 0], [0, 0.14]], [0.95, 0, 0], { axes: [[0, 1, 0], [1, 0, 0], [0, 0, 1]] }), XG.rail, 0.15, 1.5),
      paint(tube([NOW_X, -0.55, 0], [NOW_X, 0.7, 0], 0.016), XG.now, 1, 1.5),
      paint(ellipsoid([NOW_X, 0.72, 0], [0.06, 0.06, 0.06]), XG.now, 1, 2),
      paint(torus([NOW_X, 0, 0], 0.12, 0.012, [1, 0, 0]), XG.pulse, 1, 1.5),
    ]
    for (let x = -0.9; x < 0.95; x += 0.2) out.push(paint(tube([x, -0.06, 0], [x, 0.06, 0], 0.008), XG.tick, 0.1, 1.5))
    ;[[-0.85, -0.35, 0.18], [-0.45, 0.15, 0.34], [0.05, NOW_X, 0.18], [0.3, NOW_X, 0.5]].forEach(([x0, x1, y]) => {
      out.push(paint(box([(x0 + x1) / 2, y, 0], [x1 - x0, 0.07, 0.12]), XG.bar, 0.25, 1.4))
      out.push(paint(tube([x0, 0, 0], [x0, y - 0.035, 0], 0.006), XG.tick, 0.15, 1.5))
      out.push(paint(ellipsoid([x0, 0, 0], [0.04, 0.04, 0.04]), XG.node, 0.3, 2.5))
    })
    return out
  }

  // ================= service: how I build a service =================

  const SG = { frame: 0, unit: 1, vent: 2, cable: 3, win: 4, dot: 5, result: 6, cursor: 7, laptop: 8, gear: 9, db: 10, band: 11, link: 12, line: 20, led: 40, packet: 70 }

  // 1: server rack — six units with vent stripes and LEDs blinking in sequence, cables out of the top.
  const RACK = { w: 0.5, h: 1.2, d: 0.5, units: 6, leds: 3 }
  function rack() {
    const { w, h, d } = RACK, uh = 0.16, gap = (h - 0.08 - RACK.units * uh) / (RACK.units - 1), zf = d / 2 - 0.02
    const out = [
      paint(boxEdges([0, 0, 0], [w, h, d], 0.018), SG.frame, 0.1, 1.4),
      paint(box([0, 0, 0], [w, h, d], { faces: 'rltbk' }), SG.frame, 0, 0.3),
    ]
    for (let u = 0; u < RACK.units; u++) {
      const y = h / 2 - 0.04 - uh / 2 - u * (uh + gap)
      out.push(paint(plate(rect(w - 0.06, uh), [0, y, zf]), SG.unit, 0, 0.5))
      out.push(paint(polyTube(pts2(rect(w - 0.06, uh), zf + 0.004).map((p) => add(p, [0, y, 0])), 0.006, 0.006, true), SG.unit, 0.15, 1.5))
      for (let s = 0; s < 7; s++) { const x = -0.19 + s * 0.028; out.push(paint(tube([x, y - 0.045, zf + 0.006], [x, y + 0.045, zf + 0.006], 0.007), SG.vent, 0.1, 1.5)) }
      for (let j = 0; j < RACK.leds; j++) out.push(paint(ellipsoid([0.08 + j * 0.05, y, zf + 0.012], [0.017, 0.017, 0.012]), SG.led + u * RACK.leds + j, 1, 4))
    }
    for (const x of [-0.15, 0, 0.15]) {
      out.push(paint(polyTube(bez([x, h / 2, -0.1], [x, h / 2 + 0.3, -0.1], [x * 1.6, h / 2 + 0.3, -0.3], [x * 1.8, h / 2 + 0.35, -0.55], 12), 0.022), SG.cable, 0, 1))
    }
    return out
  }
  function rackMotion(t, base, out, g, ptr, vis) {
    for (let i = 0; i < g.length; i++) {
      const m = g[i] - SG.led
      if (m < 0 || m >= RACK.units * RACK.leds) continue
      vis[i] = fract(t * 0.9 - Math.floor(m / RACK.leds) * 0.17 - (m % RACK.leds) * 0.06) < 0.4 ? 1 : 0.12
    }
  }

  // 2: terminal — a prompt and three short code lines type in turn, then a large orange «200 OK».
  const TERM = { w: 1.7, h: 1.3, z: 0.012 }
  const CODE = [
    { y: 0.3, x: -0.36, words: [0.3, 0.2], prompt: true },
    { y: 0.1, x: -0.26, words: [0.42] },
    { y: -0.1, x: -0.36, words: [0.22, 0.3] },
  ]
  CODE.forEach((l) => { l.x0 = l.prompt ? -0.81 : l.x; l.x1 = l.x + l.words.reduce((s, w) => s + w + 0.06, -0.06) })
  const OK = { x: -0.72, y: -0.36, s: 0.57 }
  const TYPE = { start: 0.3, step: 0.55, dur: 0.45, ok: 2.2, clear: 5.0, T: 5.8 }
  function terminal() {
    const { w, h, z } = TERM, bar = h / 2 - 0.16
    const out = [
      paint(polyTube(pts2(roundRect(w, h, 0.06), 0), 0.016, 0.016, true), SG.win, 0.2, 1.5),
      paint(plate(roundRect(w, h, 0.06), [0, 0, -0.01]), SG.win, 0, 0.05),
      paint(tube([-w / 2, bar, 0], [w / 2, bar, 0], 0.012), SG.win, 0.15, 1.5),
      [-0.74, -0.65, -0.56].map((x) => paint(disc([x, (h / 2 + bar) / 2, z], 0.03), SG.dot, 0.3, 3)),
      paint(text('200 OK', [OK.x, OK.y, z], OK.s, 0.022), SG.result, 1, 1),
      paint(box([CODE[0].x0, CODE[0].y, z], [0.07, 0.16, 0.02]), SG.cursor, 0.45, 2),
    ]
    CODE.forEach((l, k) => {
      if (l.prompt) out.push(paint(text('>>>', [-0.76, l.y, z], 0.85, 0.022, 0.15), SG.line + k, 0.3, 2))
      let x = l.x
      for (const wd of l.words) { out.push(paint(tube([x, l.y, z], [x + wd, l.y, z], 0.03), SG.line + k, 0.15, 2)); x += wd + 0.06 }
    })
    return out
  }
  function terminalMotion(t, base, out, g, ptr, vis) {
    const ph = cyc(t, TYPE.T), on = ph < TYPE.clear, last = TYPE.start + TYPE.step * (CODE.length - 1) + TYPE.dur
    let cur = CODE[0], front = CODE[0].x0
    const fronts = CODE.map((l, k) => {
      const p = clamp((ph - TYPE.start - TYPE.step * k) / TYPE.dur, 0, 1), f = l.x0 + p * (l.x1 - l.x0)
      if (ph >= TYPE.start + TYPE.step * k) { cur = l; front = f }
      return p > 0 ? f : -Infinity
    })
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - SG.line
      if (k >= 0 && k < CODE.length) vis[i] = on && base[i * 3] <= fronts[k] + 0.01 ? 1 : 0
      else if (g[i] === SG.result) vis[i] = on && ph >= TYPE.ok ? 1 : 0
      else if (g[i] === SG.cursor) {
        const done = ph >= TYPE.ok
        out[i * 3] = base[i * 3] + (done ? OK.x + 6 * 0.22 * OK.s - 0.05 : front + 0.06) - CODE[0].x0
        out[i * 3 + 1] = base[i * 3 + 1] + (done ? OK.y : cur.y) - CODE[0].y
        vis[i] = on && (fract(ph * 2) < 0.6 || (ph > TYPE.start && ph < last)) ? 1 : 0
      }
    }
  }

  // 3: client → API → database with request/response packets.
  const NODE = { laptop: [-0.95, -0.12, 0], api: [0, 0.12, 0], db: [0.95, -0.12, 0] }
  const ROUTE = polyPath([[-0.62, -0.05, 0], [-0.34, 0.1, 0], [0.34, 0.1, 0], [0.68, -0.05, 0]])
  function gearPoly(n, R, r) {
    const out = []
    for (let i = 0; i < n * 4; i++) { const a = i / (n * 4) * TAU, rr = (i % 4) < 2 ? R : r; out.push([Math.cos(a) * rr, Math.sin(a) * rr]) }
    return out
  }
  function apiFlow() {
    const L = NODE.laptop, G = NODE.api, D = NODE.db
    const lid = move([plate(roundRect(0.58, 0.38, 0.03), [0, 0.19, 0], { depth: 0.02 })], { rx: -0.2 })
    const code = move([0.26, 0.19, 0.12].map((y, k) => tube([-0.2, y, 0.012], [-0.2 + [0.3, 0.22, 0.34][k], y, 0.012], 0.012)), { rx: -0.2 })
    const out = [
      move([paint(box([0, -0.02, 0.17], [0.58, 0.03, 0.38]), SG.laptop, 0, 1), paint(lid, SG.laptop, 0, 1), paint(code, SG.laptop, 0.2, 2)], { t: add(L, [0, -0.1, -0.1]) }),
      paint(keepPart(plate(gearPoly(10, 0.3, 0.24), G, { depth: 0.1 }), (p) => Math.hypot(p[0] - G[0], p[1] - G[1]) > 0.08), SG.gear, 0.2, 1),
      paint(torus(G, 0.08, 0.012), SG.gear, 0.2, 2),
      paint(lathe([[0, 0], [0.24, 0], [0.24, 0.5], [0, 0.5]], add(D, [0, -0.25, 0])), SG.db, 0, 1),
      [0.17, 0.33].map((y) => paint(torus(add(D, [0, y - 0.25, 0]), 0.245, 0.012, [0, 1, 0]), SG.band, 0.25, 2)),
      paint(keepPart(polyTube(ROUTE.pts, 0.009)[0], (p) => fract(p[0] * 14) < 0.5), SG.link, 0.15, 2),
      paint(keepPart(polyTube(ROUTE.pts, 0.009)[2], (p) => fract(p[0] * 14) < 0.5), SG.link, 0.15, 2),
      [0, 1].map((k) => paint(box(ROUTE.pts[0], [0.08, 0.08, 0.08]), SG.packet + k, 1, 2)),
    ]
    return out
  }
  function apiMotion(t, base, out, g) {
    const G = NODE.api, spin = -t * 0.8, P0 = ROUTE.pts[0]
    for (let i = 0; i < g.length; i++) {
      const id = g[i]
      if (id === SG.gear) put(out, i, add(G, rotZ(sub(get(base, i), G), spin)))
      else if (id === SG.packet || id === SG.packet + 1) {
        const u = fract(t / 3 + (id - SG.packet) * 0.5), s = id === SG.packet ? u : 1 - u
        put(out, i, add(get(base, i), sub(ROUTE.at(s).p, P0)))
      }
    }
  }

  // ================= contacts =================

  const CG = { body: 0, edge: 1, seam: 2, flap: 3, seal: 4, letter: 5, wing: 6, crease: 7, box: 10, door: 11, flag: 12, mail: 13, post: 14, pulse: 15, trail: 20 }
  // 1: envelope seen from the back. The wax seal on the flap tip cracks and falls away, the flap turns 180° about the
  // top hinge (front panel's top edge) and lies flat above, the letter rises out of the slot (points still in the pocket
  // are hidden), sinks back, the flap closes and a new seal is stamped with a ring pulse.
  const EV = { w: 1.6, h: 1.0, d: 0.03, tip: -0.02, apex: 0.25, sx: 0.12, T: 7 }
  EV.top = EV.h / 2; EV.zb = EV.d / 2; EV.zf = EV.d / 2 + 0.006; EV.zh = -EV.d / 2
  const EL = { w: 1.3, h: 0.8, y: -0.05, rise: 0.52, lines: [[0.3, 0.45], [0.2, 1.0], [0.1, 0.75]] }
  const ESEAL = { c: [0, 0.055, EV.zf + 0.008], r: 0.085 }
  const EPH = { crack: [0.07, 0.1], shatter: [0.1, 0.25], open: [0.17, 0.34], rise: [0.36, 0.52], sink: [0.62, 0.76], close: [0.77, 0.89], stamp: [0.89, 0.925], ring: [0.905, 0.985] }
  const ease = (r, x) => { const t = clamp((x - r[0]) / (r[1] - r[0]), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10) }
  const foldY = (x) => -EV.h / 2 + (EV.apex + EV.h / 2) * (1 - Math.abs(x) / (EV.w / 2))
  // Evenly spaced points along a 2D polyline: a golden-ratio sequence restarted for every sampling pass; zs cycles depth layers.
  function evenPath(pts, zs) {
    const path = polyPath(pts.map(([x, y]) => [x, y, 0]))
    let pass = null, k = 0
    return custom(path.total, (r) => {
      if (r !== pass) { pass = r; k = 0 }
      const q = path.at(fract(0.5 + k * 0.6180339887498949)).p, z = zs[k % zs.length]
      k++
      return [q[0] + (r() - 0.5) * 0.003, q[1] + (r() - 0.5) * 0.003, z]
    })
  }
  const knot = (x, y, z, dz = 0.004) => ellipsoid([x, y, z], [0.016, 0.016, dz])
  function envelope() {
    const { w, h, d, top, zb, zf, tip, apex, sx } = EV, hw = w / 2, hh = h / 2, L = EL, lt = L.y + L.h / 2
    const S = [sx, foldY(sx)], C = ESEAL.c
    return [
      paint(evenPath([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [-hw, -hh]], [-d / 2, d / 2, 0]), CG.edge, 0, 3),
      paint([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => knot(x, y, 0, d / 2)), CG.edge, 0, 60),
      paint(plate(rect(w, h), [0, 0, zb]), CG.body, 0, 1),
      paint(evenPath([[-hw, -hh], [0, apex], [hw, -hh]], [zb + 0.002]), CG.seam, 0, 2.2),
      paint([-1, 1].map((sg) => evenPath([[sg * hw, hh], [sg * S[0], S[1]]], [zb + 0.002])), CG.seam, 0, 2.2),
      paint(evenPath([[-hw, top], [0, tip], [hw, top]], [zf]), CG.flap, 0, 3),
      paint(knot(0, tip, zf), CG.flap, 0, 60),
      paint(tri([-hw, top, zf], [hw, top, zf], [0, tip, zf]), CG.flap, 0, 1.2),
      paint([disc(C, ESEAL.r), torus(C, ESEAL.r, 0.012), torus(add(C, [0, 0, 0.006]), 0.045, 0.006)], CG.seal, 1, 30),
      paint(torus(C, ESEAL.r + 0.01, 0.006), CG.pulse, 1, 30),
      paint(evenPath(rect(L.w, L.h).concat([rect(L.w, L.h)[0]]).map(([x, y]) => [x, y + L.y]), [0]), CG.letter, 0, 2.4),
      paint([-1, 1].map((sg) => knot(sg * L.w / 2, lt, 0)), CG.letter, 0, 50),
      paint(L.lines.map(([y, lw]) => evenPath([[-0.5, L.y + y], [-0.5 + lw, L.y + y]], [0.002])), CG.letter, 0, 2.8),
      paint(plate(rect(L.w, L.h), [0, L.y, 0]), CG.letter, 0, 0.9),
    ]
  }
  function envelopeMotion(t, base, out, g, ptr, vis) {
    const ph = cyc(t, EV.T) / EV.T, P = EPH, { top, zh, zf } = EV, hw = EV.w / 2, [cx, cy] = ESEAL.c
    const th = Math.PI * ease(P.open, ph) * (1 - ease(P.close, ph)), c = Math.cos(th), s = Math.sin(th)
    const tipY = top + (EV.tip - top) * c + (zf - zh) * s
    const lift = EL.rise * (ease(P.rise, ph) - ease(P.sink, ph)), lTop = EL.y + EL.h / 2 + lift
    const crack = ease(P.crack, ph), shat = ease(P.shatter, ph), stamp = ease(P.stamp, ph), ring = ease(P.ring, ph)
    for (let i = 0; i < g.length; i++) {
      const id = g[i], x = base[i * 3], y = base[i * 3 + 1], z = base[i * 3 + 2]
      if (id === CG.flap) {
        const vy = y - top, vz = z - zh, ny = top + vy * c + vz * s
        out[i * 3 + 1] = ny; out[i * 3 + 2] = zh - vy * s + vz * c
        if (th > Math.PI / 2 && lift > 0 && Math.abs(x) < EL.w / 2 && ny < lTop) vis[i] = 0.12
      } else if (id === CG.letter) {
        out[i * 3 + 1] = y + lift
        vis[i] = y + lift >= top ? 1 : 0
      } else if (id === CG.body || id === CG.seam) {
        if (tipY < top && y < top - 0.004 && y > tipY + (top - tipY) * Math.abs(x) / hw) vis[i] = 0
      } else if (id === CG.seal) {
        const dx = x - cx, dy = y - cy
        if (ph >= P.stamp[0]) {
          const k = 1 + 0.35 * (1 - stamp)
          out[i * 3] = cx + dx * k; out[i * 3 + 1] = cy + dy * k; out[i * 3 + 2] = z + 0.14 * (1 - stamp)
          vis[i] = smooth(0, 0.3, stamp)
        } else if (ph < P.shatter[1]) {
          const sec = ((Math.floor((Math.atan2(dy, dx) + Math.PI) / TAU * 5 + 0.3 * Math.sin(Math.hypot(dx, dy) * 55)) % 5) + 5) % 5
          const a0 = (sec + 0.5) / 5 * TAU - Math.PI, ux = Math.cos(a0), uy = Math.sin(a0), fx = ux * ESEAL.r * 0.55, fy = uy * ESEAL.r * 0.55
          const spin = (sec % 2 ? 1 : -1) * 0.9 * shat, sc = Math.cos(spin), sn = Math.sin(spin), rx = dx - fx, ry = dy - fy
          const push = 0.014 * crack + 0.16 * shat
          out[i * 3] = cx + fx + rx * sc - ry * sn + ux * push
          out[i * 3 + 1] = cy + fy + rx * sn + ry * sc + uy * push - 0.22 * shat * shat
          out[i * 3 + 2] = z + 0.06 * shat
          vis[i] = 1 - smooth(0.15 + 0.25 * hash(i * 7 + 3), 1, shat)
        } else vis[i] = 0
      } else if (id === CG.pulse) {
        const k = 1 + 1.6 * ring
        out[i * 3] = cx + (x - cx) * k; out[i * 3 + 1] = cy + (y - cy) * k
        vis[i] = ring > 0 && ring < 1 ? 0.9 * (1 - ring) : 0
      }
    }
  }

  // 3: rural mailbox — the door drops open, an envelope flies in, the door shuts and the orange flag goes up.
  const MBOX = { L: 1.1, R: 0.3, yb: -0.1, T: 5 }
  const DOOR_PIV = [MBOX.L / 2, MBOX.yb, 0]
  const FLAG_PIV = [-0.2, MBOX.yb + 0.12, MBOX.R + 0.02]
  const MAIL = { from: [1.45, 0.55, 0.45], to: [0.15, MBOX.yb + 0.15, 0] }
  function mailbox() {
    const { L, R, yb } = MBOX, yc = yb + 0.12
    const arch = (x, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI * i / n; return [x, yc + R * Math.sin(a), R * Math.cos(a)] })
    const end = (x) => arch(x).concat([[x, yb, -R], [x, yb, R]])
    const out = [
      paint(custom(Math.PI * R * L, (r) => { const a = Math.PI * r(); return [(r() - 0.5) * L, yc + R * Math.sin(a), R * Math.cos(a)] }), CG.box, 0, 0.05),
      paint([polyTube(end(-L / 2), 0.012, 0.012, true), polyTube([[-L / 2, yb, -R], [L / 2, yb, -R]], 0.012), polyTube([[-L / 2, yb, R], [L / 2, yb, R]], 0.012), polyTube([[-L / 2, yb, -R], [-L / 2, yb, R]], 0.012)], CG.box, 0.15, 2.5),
      paint([0.25, 0.5, 0.75].map((f) => polyTube([[-L / 2, yc + R * Math.sin(Math.PI * f), R * Math.cos(Math.PI * f)], [L / 2, yc + R * Math.sin(Math.PI * f), R * Math.cos(Math.PI * f)]], 0.006)), CG.box, 0.1, 2),
      paint([-1, 1].map((sg) => polyTube([[-L / 2, yb, sg * R], [-L / 2, yc, sg * R], [L / 2, yc, sg * R], [L / 2, yb, sg * R]], 0.006)), CG.box, 0.1, 1.2),
      paint(box([-0.05, yb - 0.5, 0], [0.12, 1.0, 0.12]), CG.post, 0, 0.5),
      paint(boxEdges([-0.05, yb - 0.5, 0], [0.12, 1.0, 0.12], 0.01), CG.post, 0.15, 2),
      paint(polyTube(end(L / 2), 0.014, 0.014, true), CG.door, 0.2, 2.5),
      paint(plate(end(L / 2).map(([, y, zz]) => [zz, y]), [L / 2, 0, 0], { axes: [[0, 0, 1], [0, 1, 0], [1, 0, 0]] }), CG.door, 0, 0.05),
      paint(tube([L / 2 + 0.01, yc + R * 0.6, 0], [L / 2 + 0.07, yc + R * 0.6, 0], 0.016), CG.door, 0.3, 2.5),
      paint([tube(FLAG_PIV, add(FLAG_PIV, [-0.42, 0, 0]), 0.012), plate(rect(0.18, 0.12), add(FLAG_PIV, [-0.36, 0.06, 0]), { depth: 0.012 })], CG.flag, 1, 2),
      paint(ellipsoid(FLAG_PIV, [0.03, 0.03, 0.03]), CG.flag, 0.3, 2),
    ]
    const mail = [plate(rect(0.36, 0.24), [0, 0, 0]), polyTube(pts2(rect(0.36, 0.24)), 0.008, 0.008, true), polyTube([[-0.18, 0.12, 0.003], [0, 0, 0.003], [0.18, 0.12, 0.003]], 0.008)]
    out.push(move(paint(mail, CG.mail, 0.15, 1.6), { ry: -Math.PI / 2, rx: 0, t: MAIL.from }))
    return out
  }
  function mailboxMotion(t, base, out, g, ptr, vis) {
    const ph = cyc(t, MBOX.T) / MBOX.T
    const door = 100 * DEG * smooth(0.02, 0.15, ph) * (1 - smooth(0.5, 0.6, ph))
    const fly = smooth(0.12, 0.45, ph), flag = 90 * DEG * smooth(0.6, 0.68, ph) * (1 - smooth(0.92, 1, ph))
    const pos = add(mix(MAIL.from, MAIL.to, fly), [0, 0.35 * Math.sin(Math.PI * fly), 0])
    for (let i = 0; i < g.length; i++) {
      const id = g[i], p = get(base, i)
      if (id === CG.door) put(out, i, add(DOOR_PIV, rotZ(sub(p, DOOR_PIV), -door)))
      else if (id === CG.flag) put(out, i, add(FLAG_PIV, rotZ(sub(p, FLAG_PIV), -flag)))
      else if (id === CG.mail) {
        const q = add(pos, sub(p, MAIL.from))
        put(out, i, q)
        vis[i] = ph < 0.5 && q[0] > MBOX.L / 2 + 0.02 ? 1 : 0
      }
    }
  }
  const PLANE = { rx: 0.85, ry: -0.45, rz: 0.3, t: [0.35, 0.2, 0] }
  const TAIL = xf(PLANE)([-0.75, 0, 0])
  const DASHES = 12
  const trailAt = (u) => add(TAIL, [-1.15 * u, -0.35 * u + 0.22 * Math.sin(u * Math.PI), 0.25 * u * u])
  function paperPlane() {
    const N = [0.85, 0, 0], T = [-0.75, 0, 0], L = [-0.75, 0.08, 0.6], R = [-0.75, 0.08, -0.6], K = [-0.6, -0.22, 0]
    const out = [
      move([paint([tri(N, T, L), tri(N, T, R)], CG.wing, 0, 0.8),
        paint([tri(add(N, [0, 0, 0.014]), add(T, [0, 0, 0.014]), add(K, [0, 0, 0.014])), tri(add(N, [0, 0, -0.014]), add(T, [0, 0, -0.014]), add(K, [0, 0, -0.014]))], CG.wing, 0, 0.6),
        paint([polyTube([N, L, T, R, N], 0.01), polyTube([N, K, T], 0.012)], CG.edge, 0.3, 2),
        paint(tube(N, T, 0.024), CG.crease, 0.35, 2)], PLANE),
    ]
    for (let k = 0; k < DASHES; k++) {
      const u0 = k / DASHES
      out.push(paint(polyTube([0, 1, 2, 3].map((j) => trailAt(u0 + j / 3 * 0.45 / DASHES)), 0.014), CG.trail + k, 1, 2))
    }
    return out
  }
  function planeMotion(t, base, out, g) {
    const dy = 0.035 * Math.sin(1.6 * t), roll = 0.06 * Math.sin(1.6 * t + 1), shift = fract(t * 0.3) / DASHES
    for (let i = 0; i < g.length; i++) {
      const k = g[i] - CG.trail
      if (k >= 0 && k < DASHES) {
        const uc = (k + 0.22) / DASHES
        put(out, i, add(add(get(base, i), sub(trailAt(uc + shift), trailAt(uc))), [0, dy * (1 - uc), 0]))
      } else put(out, i, add(add(PLANE.t, rotX(sub(get(base, i), PLANE.t), roll)), [0, dy, 0]))
    }
  }

  // ================= stack: technology layers =================

  const STG = { plate: 0, icon: 1, link: 2, packet: 3, db: 4, queue: 10 }
  const STK = { ys: [0.6, 0.2, -0.2, -0.6], w: 1.3, d: 0.85, link: [0.52, 0.3], Q: 5 }
  const onPlate = (y) => (x, z) => [x, y + 0.012, z]
  // Four plates from UI to database, each with its icon; a request runs down the stack and back, the queue rolls.
  function stackLayers() {
    const { ys, w, d, link } = STK, flat = [[1, 0, 0], [0, 0, 1], [0, 1, 0]], out = []
    ys.forEach((y) => {
      out.push(paint(polyTube(roundRect(w, d, 0.06).concat([roundRect(w, d, 0.06)[0]]).map(([x, z]) => [x, y, z]), 0.014), STG.plate, 0.2, 2.4))
      out.push(paint(plate(roundRect(w, d, 0.06), [0, y, 0], { axes: flat }), STG.plate, 0, 0.08))
    })
    const ui = onPlate(ys[0])
    out.push(paint([polyTube(roundRect(0.62, 0.42, 0.03).concat([roundRect(0.62, 0.42, 0.03)[0]]).map(([x, z]) => ui(x - 0.1, z)), 0.01), tube(ui(-0.41, -0.11), ui(0.21, -0.11), 0.008)], STG.icon, 0.3, 2))
    ;[-0.36, -0.3, -0.24].forEach((x) => out.push(paint(ellipsoid(ui(x, -0.16), [0.014, 0.008, 0.014]), STG.icon, 0.3, 3)))
    const api = onPlate(ys[1]), brace = (sg) => [[0.06, -0.17], [0.11, -0.14], [0.11, -0.04], [0.16, 0], [0.11, 0.04], [0.11, 0.14], [0.06, 0.17]].map(([x, z]) => api(sg * x - 0.1, z))
    out.push(paint([polyTube(brace(-1), 0.012), polyTube(brace(1).map(([x, yy, z]) => [-0.2 - x, yy, z]), 0.012), tube(api(-0.18, 0), api(-0.02, 0), 0.01)], STG.icon, 0.3, 2))
    const q = onPlate(ys[2])
    out.push(paint(tube(q(-0.45, 0.1), q(0.25, 0.1), 0.006), STG.icon, 0.15, 1.5))
    for (let k = 0; k < STK.Q; k++) out.push(paint(boxEdges(add(q(-0.4 + 0.14 * k, 0), [0, 0.05, 0]), [0.1, 0.1, 0.1], 0.008), STG.queue + k, 0.3, 2))
    const db = [-0.1, ys[3] + 0.012, 0]
    out.push(paint([0.02, 0.12, 0.22].map((h) => torus(add(db, [0, h, 0]), 0.2, 0.01, [0, 1, 0])), STG.db, (p) => (p[1] > db[1] + 0.2 ? 1 : 0.3), 2))
    out.push(paint(lathe([[0.2, 0.02], [0.2, 0.22]], db), STG.db, 0, 0.3))
    for (let k = 0; k < 3; k++) { const y0 = ys[k] - 0.02, y1 = ys[k + 1] + 0.02; for (let u = 0; u < 4; u++) out.push(paint(tube([link[0], y0 - (y0 - y1) * u / 4, link[1]], [link[0], y0 - (y0 - y1) * (u + 0.55) / 4, link[1]], 0.008), STG.link, 0.2, 2)) }
    out.push(paint(ellipsoid([link[0], ys[0], link[1]], [0.035, 0.035, 0.035]), STG.packet, 1, 3))
    return out
  }
  // Queue: every box steps one slot along; the first fades in and the last fades out, so the reset is seamless.
  function stackMotion(t, base, out, g, ptr, vis) {
    const ph = cyc(t, 4) / 4, tri = ph < 0.5 ? smooth(0, 0.5, ph) : 1 - smooth(0.5, 1, ph), dy = (STK.ys[3] - STK.ys[0]) * tri
    const u = fract(t * 0.5), step = smooth(0, 0.6, u)
    for (let i = 0; i < g.length; i++) {
      const id = g[i], k = id - STG.queue
      if (id === STG.packet) out[i * 3 + 1] = base[i * 3 + 1] + dy
      else if (k >= 0 && k < STK.Q) {
        out[i * 3] = base[i * 3] + 0.14 * step
        if (k === 0) vis[i] = step
        else if (k === STK.Q - 1) vis[i] = 1 - step
      }
    }
  }

  // ================= education: graduation cap and diploma =================

  const EDG = { board: 0, crown: 1, cord: 2, tassel: 3, scroll: 4, ribbon: 5 }
  const CAP = { y: 0.3, half: 0.78, corner: [0.78, 0.3, 0] }
  function gradCap() {
    const { y, half } = CAP, dia = [[half, 0], [0, half], [-half, 0], [0, -half]], flat = [[1, 0, 0], [0, 0, 1], [0, 1, 0]]
    const out = [
      [y + 0.02, y - 0.02].map((yy) => paint(polyTube(dia.concat([dia[0]]).map(([x, z]) => [x, yy, z]), 0.014), EDG.board, 0.2, 2.4)),
      dia.map(([x, z]) => paint(tube([x, y - 0.02, z], [x, y + 0.02, z], 0.012), EDG.board, 0.2, 2.4)),
      paint(plate(dia, [0, y + 0.02, 0], { axes: flat }), EDG.board, 0, 0.12),
      paint(lathe([[0.38, y - 0.02], [0.38, y - 0.24], [0.33, y - 0.3]], [0, 0, 0]), EDG.crown, 0, 0.5),
      paint([torus([0, y - 0.24, 0], 0.38, 0.012, [0, 1, 0]), torus([0, y - 0.3, 0], 0.33, 0.012, [0, 1, 0])], EDG.crown, 0.2, 2),
      paint(ellipsoid([0, y + 0.04, 0], [0.04, 0.025, 0.04]), EDG.tassel, 1, 3),
      paint(polyTube([[0, y + 0.04, 0], [0.4, y + 0.035, 0], [half - 0.02, y + 0.03, 0]], 0.009), EDG.cord, 0.3, 2),
      paint(polyTube([[half, y + 0.02, 0], [half + 0.01, y - 0.2, 0.01]], 0.009), EDG.tassel, 0.5, 2),
      paint(lathe([[0.012, 0], [0.045, -0.16], [0, -0.17]], [half + 0.01, y - 0.2, 0.01]), EDG.tassel, 1, 2),
    ]
    const sc = [0, -0.62, 0.15]
    out.push(paint([tube(add(sc, [-0.6, 0, 0]), add(sc, [0.6, 0, 0]), 0.085, 0.085, false), torus(add(sc, [-0.6, 0, 0]), 0.085, 0.012, [1, 0, 0]), torus(add(sc, [0.6, 0, 0]), 0.085, 0.012, [1, 0, 0]), torus(add(sc, [0.6, 0, 0]), 0.04, 0.008, [1, 0, 0])], EDG.scroll, 0.15, 1.2))
    out.push(paint([torus(sc, 0.095, 0.02, [1, 0, 0]), polyTube([add(sc, [0, -0.09, 0.03]), add(sc, [-0.08, -0.25, 0.06])], 0.016), polyTube([add(sc, [0, -0.09, 0.03]), add(sc, [0.07, -0.26, 0.05])], 0.016)], EDG.ribbon, 1, 2))
    return out
  }
  function gradMotion(t, base, out, g) {
    const sw = 0.18 * Math.sin(t * 1.6), bob = 0.02 * Math.sin(t * 0.9)
    for (let i = 0; i < g.length; i++) {
      const id = g[i], p = get(base, i)
      if (id === EDG.scroll || id === EDG.ribbon) continue
      if (id === EDG.tassel && p[0] > CAP.half - 0.05) put(out, i, add(add(CAP.corner, rotZ(sub(p, CAP.corner), sw)), [0, bob, 0]))
      else out[i * 3 + 1] = p[1] + bob
    }
  }

  // ================= voxels: shared by renderers =================
  // cells(): occupied grid cells of visible points (accent = any accent point in the cell);
  // close(): fills pinholes of thin shells — an empty cell whose opposite face neighbours are filled along two or three axes;
  // shell(): drops interior cells, adds AO from 26 neighbours (a flat sheet stays unshaded), a 0..1 height and a 0..1 radius.
  // Pass reusable `into` / `scratch` / `out` objects to avoid per-frame allocations.

  const VKEY = (x, y, z) => ((x + 128) * 256 + (y + 128)) * 256 + (z + 128)
  const KX = (k) => Math.floor(k / 65536) - 128, KY = (k) => (Math.floor(k / 256) % 256) - 128, KZ = (k) => (k % 256) - 128
  const STEP = [65536, 256, 1]
  function cells(p, a, vis, cell, into) {
    const m = into || new Map()
    for (let i = 0; i < a.length; i++) {
      if (vis && vis[i] < 0.5) continue
      const k = VKEY(Math.round(p[i * 3] / cell), Math.round(p[i * 3 + 1] / cell), Math.round(p[i * 3 + 2] / cell)), acc = a[i] >= 0.5 ? 1 : 0
      if (!(m.get(k) >= acc)) m.set(k, acc)
    }
    return m
  }
  function close(m, scratch) {
    const cand = scratch || []
    cand.length = 0
    m.forEach((_, k) => { for (const d of STEP) { if (!m.has(k + d)) cand.push(k + d); if (!m.has(k - d)) cand.push(k - d) } })
    for (const k of cand) {
      if (m.has(k)) continue
      let axes = 0, acc = 1
      for (const d of STEP) {
        const u = m.get(k + d), w = m.get(k - d)
        if (u !== undefined && w !== undefined) { axes++; acc = Math.min(acc, u, w) }
      }
      if (axes >= 2) m.set(k, acc)
    }
    return m
  }
  function shell(m, out) {
    const n = m.size
    const o = out && out.x.length >= n ? out : { x: new Int16Array(n), y: new Int16Array(n), z: new Int16Array(n), acc: new Uint8Array(n), ao: new Float32Array(n), h: new Float32Array(n), r: new Float32Array(n), count: 0 }
    let c = 0, lo = Infinity, hi = -Infinity, rmax = 0
    m.forEach((a, k) => {
      if (m.has(k + 65536) && m.has(k - 65536) && m.has(k + 256) && m.has(k - 256) && m.has(k + 1) && m.has(k - 1)) return
      const cx = KX(k), cy = KY(k), cz = KZ(k)
      let nb = 0
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if ((dx || dy || dz) && m.has(k + dx * 65536 + dy * 256 + dz)) nb++
      o.x[c] = cx; o.y[c] = cy; o.z[c] = cz; o.acc[c] = a; o.ao[c] = Math.max(0.45, 1 - 0.07 * Math.max(0, nb - 6))
      o.r[c] = Math.hypot(cx, cy, cz); rmax = Math.max(rmax, o.r[c])
      lo = Math.min(lo, cy); hi = Math.max(hi, cy); c++
    })
    for (let i = 0; i < c; i++) { o.h[i] = hi > lo ? (o.y[i] - lo) / (hi - lo) : 0.5; o.r[i] = rmax > 0 ? o.r[i] / rmax : 0 }
    o.count = c
    return o
  }
  // Voxels are built from a sample ~5 points per cube; the grid is fitted per figure so the closed shell
  // lands on the requested cube count (e.g. 800 / 1600 / 2800).
  const sampleN = (target) => Math.round(target * 5)
  const gridFit = new WeakMap()
  function cellFor(v, target) {
    let fits = gridFit.get(v)
    if (!fits) gridFit.set(v, (fits = new Map()))
    if (!fits.has(target)) {
      const s = v.sample(sampleN(target), 3), scratch = [], m = new Map()
      let lo = Math.log(0.12), hi = Math.log(3)
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2
        m.clear()
        if (shell(close(cells(s.p, s.a, null, 2 / 26 * Math.exp(mid), m), scratch)).count > target) lo = mid
        else hi = mid
      }
      fits.set(target, 2 / 26 * Math.exp((lo + hi) / 2))
    }
    return fits.get(target)
  }

  // ================= registry (owner's pick first) =================

  const SHAPES = {
    'bci-samara': [
      variant('Голова и сигнал', 'Профиль головы, внутри светится мозг; три провода от затылочно-теменной области идут к экрану с бегущей ЭЭГ.', headSignal, headMotion, BR, { sway: 0.22 }),
      variant('Мозг в профиль', 'Мозг сбоку: борозды, височная доля, ребристый мозжечок и ствол. Оранжевым — моторная кора, по ней вверх бежит импульс.', brainProfile, motorMotion, BR, { sway: 0.44 }),
      variant('BCI-гарнитура', 'Гарнитура на голове: электроды по схеме 10–20 на ножках, по очереди дают импульс и выпускают кольцо.', headset, headsetMotion, BR, { view: { yaw: 0.55, pitch: 0.3 }, still: 0.15 }),
    ],
    traumagaze: [
      variant('Зрачковый рефлекс', 'Фонарик вспыхивает, зрачок сужается и медленно восстанавливается, а его диаметр рисуется графиком внизу — пупиллометрия при ЧМТ.', pupilReflex, pupilMotion, EG, { picked: true, sway: 0.2 }),
      variant('Анатомический глаз', 'Крупный глаз в три четверти: склера, роговица, радужка, зрачок, мышцы и зрительный нерв сзади; глаз поворачивается за движущейся целью, луч взгляда идёт от зрачка.', anatomicEye, anatomicMotion, EG, { view: { yaw: -0.35, pitch: 0.15 } }),
      variant('Очки-айтрекер', 'Оправа с ИК-светодиодами и камерами глаз, на переносице камера сцены; лучи взгляда обоих глаз сходятся в точке фиксации, которая перескакивает.', glasses, glassesMotion, EG, { view: { yaw: 0.65, pitch: 0.2 } }),
      variant('Взгляд и мозг', 'Голова в профиль: глаз следит за целью, импульсы бегут по зрительному пути к затылочной коре — айтрекинг при черепно-мозговой травме.', gazeBrain, gazeBrainMotion, EG, { sway: 0.22 }),
    ],
    'limb-function': [
      variant('Походка как в «Глубине»', 'Три фазы шага, центральная яркая: суставы светятся, рамка детекции с уголками, скан сверху вниз; от локтя, колена и голеностопа выноски к столбикам метрик.', gaitDepth, gaitDepthMotion, LG, { picked: true, view: { yaw: 0, pitch: 0 }, sway: 0.1, tone: [0.24, 0.75], flat: { hide: [GG.scan], boost: 1 } }),
      variant('Скан-срезы + скелет внутри', 'Тело — десяток тонких срезов, внутри оранжевый скелет с суставами; от суставов данные уходят в панель отчёта.', () => [paint(bodyParts().map((p) => keepPart(p, (q) => fract(q[1] / 0.19) < 0.26)), LG.body, 0, 2), skeleton(null), callouts(null, 0)], limbMotion(null, 0), LG, { view: { yaw: -0.25, pitch: 0.08 } }),
      variant('Силуэт + скелет поверх', 'Человек в шаге, поверх — 2D-скелет как в разметке видео; от суставов данные уходят в панель отчёта.', () => [paint(bodyParts(), LG.body, 0, 1), skeleton(0.34), callouts(0.34, 0.34)], limbMotion(0.34, 0.34), LG),
    ],
    'industrial-ids': [
      variant('Завод → щит', 'Цех с трубой, трафик идёт по линии через щит к серверу; оранжевый пакет-атака долетает до центра щита и взрывается искрами.', plantParts, plantMotion, IG, { picked: true, tone: [0.38, 0.62], dens: 1.6 }),
      variant('Шкаф ПЛК → щит', 'Открытый шкаф с контроллерами и модулями, сеть Modbus через щит к серверу; оранжевый пакет-атака взрывается в центре щита.', plcParts, (t, b, o, g, p, v) => packetMotion(PLC_LINE, t, b, o, g, v), IG),
    ],
    oncue: [
      variant('Вопрос из нот и кассет', 'Знак «?» собран из нот и мини-кассет VHS (корпус, наклейка, две бобины), точка — катушка плёнки.', qGlyphs, glyphMotion, OG, { picked: true, sway: 0.2 }),
      variant('Видеокассета-вопрос', 'Крупный знак «?» из размотанной ленты VHS, которая чуть колышется; точка — сама кассета с вращающимися бобинами.', vhsQ, vhsMotion, OG, { sway: 0.25 }),
      variant('Планета-вопрос', 'Guess + universe: планета с кольцом и светящимся «?» на лицевой стороне.', planetParts, planetMotion, OG),
      variant('Кнопка-баззер', 'Игровая кнопка: нажатие, волны, над ней крутится «?».', buzzerParts, buzzerMotion, OG, { view: { yaw: 0, pitch: 0.35 } }),
    ],
    pillpal: [
      variant('Телефон с чек-листом', 'Галочки рисуются по одной, затем вместе плавно гаснут и всё повторяется; капсула рядом.', checklistParts, checklistMotion, PG, { picked: true, view: { yaw: -0.25, pitch: 0.05 }, still: 2.95, tone: [0.38, 0.62], dens: 1.6 }),
      variant('Капсула + телефон', 'Телефон получает напоминание о приёме, рядом капсула.', pill1Parts, pill1Motion, PG, { tone: [0.38, 0.62], dens: 1.6 }),
    ],
    'vr-hand': [
      variant('Кисть + ЭМГ-браслет', 'Ладонь к зрителю, пальцы чуть разведены. Браслет с десятью электродами охватывает предплечье по кругу; по нему бежит ЭМГ-волна — и кисть сжимается в хват и раскрывается.', () => handParts(HAND), emgMotion, HG, { picked: true, view: { yaw: -35 * DEG, pitch: 15 * DEG }, sway: 0.2, tone: [0.38, 0.62], dens: 1.6 }),
    ],
    fantazer: [
      variant('Пьедестал', 'Пьедестал 2-1-3 с крупными оранжевыми цифрами на ступенях, на первом месте кубок, сверху падает конфетти.', podium, confettiMotion, FG, { picked: true, view: { yaw: 0.12, pitch: 0.12 }, tone: [0.38, 0.62], dens: 1.6, flat: { hide: [], boost: 1.6 } }),
      variant('Кубок с лавровым венком', 'Большой кубок, на чаше выгравирован оранжевый лавровый венок.', laurelCup, null, FG, { view: { yaw: 0.2, pitch: 0.12 }, tone: [0.38, 0.62], dens: 1.6 }),
      variant('Медаль на ленте', 'Медаль с рельефной «1» на V-образной ленте медленно поворачивается, по ребру — оранжевый блик.', medal, medalMotion, FG, { tone: [0.38, 0.62], dens: 1.6 }),
    ],
    experience: [
      variant('Git-ветки', 'Основная ветка, две ветки отходят и вливаются обратно, бусины — коммиты, оранжевая пульсирующая бусина HEAD — «сейчас».', gitGraph, pulseMotion(HEAD_AT), XG, { picked: true, sway: 0.3 }),
      variant('Таймлайн с «сейчас»', 'Ось времени с отрезками работы, оранжевая отметка «сейчас» пульсирует.', timeline, pulseMotion([NOW_X, 0, 0]), XG),
    ],
    stack: [
      variant('Слои стека', 'Четыре слоя от интерфейса до базы: окно, фигурные скобки API, очередь сообщений, цилиндр БД; запрос пробегает по стеку вниз и обратно, очередь катится.', stackLayers, stackMotion, STG, { picked: true, view: { yaw: 0.55, pitch: 0.42 }, sway: 0.15 }),
    ],
    education: [
      variant('Шапка выпускника', 'Квадратная академическая шапка с кисточкой на шнуре, под ней свиток диплома с оранжевой лентой; кисточка покачивается.', gradCap, gradMotion, EDG, { picked: true, view: { yaw: 0.35, pitch: 0.38 }, sway: 0.15 }),
    ],
    service: [
      variant('Серверная стойка', 'Стойка из шести серверов: решётки вентиляции, индикаторы по очереди мигают оранжевым, сверху уходят кабели.', rack, rackMotion, SG, { view: { yaw: 0.55, pitch: 0.15 } }),
      variant('Терминал', 'Окно терминала: после «>>>» по очереди печатаются три строки кода, затем крупно появляется оранжевый ответ «200 OK».', terminal, terminalMotion, SG, { sway: 0.2, still: 3.5 }),
      variant('Клиент → API → БД', 'Ноутбук, шестерёнка API и база данных; оранжевые пакеты бегут запросом и ответом.', apiFlow, apiMotion, SG, { view: { yaw: 0.15, pitch: 0.2 }, still: 0.7 }),
    ],
    contacts: [
      variant('Конверт', 'Конверт с обратной стороны: сургучная печать трескается и осыпается, клапан поворачивается на петле и ложится над конвертом, из щели поднимается письмо с тремя строками, возвращается обратно, клапан закрывается и ставится новая печать.', envelope, envelopeMotion, CG, { picked: true, view: { yaw: 0.12, pitch: 0.06 }, sway: 0.06, still: 4 }),
      variant('Бумажный самолётик', 'Самолётик с толщиной по центральному сгибу, за ним пунктирный след из 12 штрихов по дуге.', paperPlane, planeMotion, CG),
      variant('Почтовый ящик', 'Почтовый ящик на столбе: дверца откидывается, письмо влетает внутрь, дверца закрывается и поднимается оранжевый флажок.', mailbox, mailboxMotion, CG, { view: { yaw: 0.7, pitch: 0.15 } }),
    ],
  }

  window.SHAPES = SHAPES
  window.SHAPE_VOXELS = { cells, close, shell, cellFor, sampleN }
})()
