// Sydney landmarks for the night scale model: Harbour Bridge, Opera House, Sydney Tower, the western bridges, Fort Denison, Luna Park.
// window.Landmarks(THREE) -> { group, update(t, light), marks, axis, clear, stats }
// Everything is built here from measured plan positions (Overture map data and NSW aerial imagery) and merged into three draw calls:
//   1. all solid parts (one shader: vertex colour x baked light + fine procedural detail + own glow + firework light)
//   2. thin lines (stay cables, spokes, railings), one pixel wide, fading with distance
//   3. lamps (soft round points that never drop below about two pixels)
// Local coordinates in this file are [x east, y north, h up] in metres from the centre of the Harbour Bridge.
window.Landmarks = function (THREE) {
  const { PI, sin, cos, abs, sqrt, hypot, min, max, exp, acos, atan2, round, sign } = Math;

  // ---------- small vector helpers on plain arrays ----------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => hypot(a[0], a[1], a[2]), unit = a => mul(a, 1 / (len(a) || 1)), lerp = (a, b, t) => a + (b - a) * t, mix = (a, b, t) => add(a, mul(sub(b, a), t));
  const clamp = (x, a = 0, b = 1) => min(b, max(a, x)), step = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };

  // ---------- mesh builder ----------
  // ink = { c: colour, lit: baked light (array, or function of point and normal), k: detail kind, e: own glow }
  const TILE = 1, GRANITE = 2, GLASS = 3, ROAD = 4, LATTICE = 5, SLOTS = 6, BANDS = 7, RIBS = 8;
  const P = [], N = [], C = [], L = [], D = [], I = []; let nv = 0;
  function vert(p, n, ink, u = 0, v = 0) {
    const l = typeof ink.lit == 'function' ? ink.lit(p, n) : ink.lit;
    P.push(p[0], max(p[2], -.5), -p[1]); N.push(n[0] * 127, n[2] * 127, -n[1] * 127, 0);
    C.push(ink.c[0] * 255, ink.c[1] * 255, ink.c[2] * 255, 255); L.push(clamp(l[0] / 2) * 255, clamp(l[1] / 2) * 255, clamp(l[2] / 2) * 255, 255);
    D.push(u, v, ink.k || 0, typeof ink.e == 'function' ? ink.e(p) : ink.e || 0); return nv++;
  }
  // corners run anticlockwise seen from outside
  function quad(a, b, c, d, ink, uv) {
    const n = unit(cross(sub(c, a), sub(d, b)));
    uv = uv || [[0, 0], [len(sub(b, a)), 0], [len(sub(c, d)), len(sub(c, b))], [0, len(sub(d, a))]];
    const i = vert(a, n, ink, ...uv[0]); vert(b, n, ink, ...uv[1]); vert(c, n, ink, ...uv[2]); vert(d, n, ink, ...uv[3]); I.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function tri(a, b, c, ink) { const n = unit(cross(sub(b, a), sub(c, a))), i = vert(a, n, ink); vert(b, n, ink, len(sub(b, a)), 0); vert(c, n, ink, 0, len(sub(c, a))); I.push(i, i + 1, i + 2); }
  // smooth grid: f(i, j) -> { p, n, u, v }
  function grid(nu, nw, ink, f) {
    const s = nv, w = nw + 1; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nw; j++) { const q = f(i / nu, j / nw); vert(q.p, q.n, ink, q.u, q.v); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nw; j++) { const a = s + i * w + j; I.push(a, a + w, a + w + 1, a, a + w + 1, a + 1); }
  }
  // straight member from a to b: w across (along sv), h deep
  function beam(a, b, w, h, ink, sv, caps) {
    const t = unit(sub(b, a)), l = len(sub(b, a)); sv = sv ? unit(sub(sv, mul(t, dot(sv, t)))) : unit(cross(t, [0, 0, 1]));
    const x = mul(sv, w / 2), y = mul(cross(sv, t), h / 2), A = [add(add(a, x), y), add(sub(a, x), y), sub(sub(a, x), y), sub(add(a, x), y)], B = A.map(p => add(p, sub(b, a)));
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, q = l / (i % 2 ? h : w); quad(A[j], A[i], B[i], B[j], ink, ink.k == LATTICE ? [[0, -1], [0, 1], [q, 1], [q, -1]] : undefined); }
    if (caps) { quad(A[0], A[1], A[2], A[3], ink); quad(B[3], B[2], B[1], B[0], ink); }
  }
  // upright prism from a flat outline, with an optional different top outline
  const area = o => o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  function prism(o, z0, z1, ink, topInk = ink, o2 = o) {
    if (area(o) < 0) { o = [...o].reverse(); o2 = [...o2].reverse(); }
    let u = 0; for (let i = 0; i < o.length; i++) { const j = (i + 1) % o.length, l = hypot(o[j][0] - o[i][0], o[j][1] - o[i][1]); quad([...o[i], z0], [...o[j], z0], [...o2[j], z1], [...o2[i], z1], ink, [[u, z0], [u + l, z0], [u + l, z1], [u, z1]]); u += l; }
    if (topInk) { const f = THREE.ShapeUtils.triangulateShape(o2.map(p => new THREE.Vector2(p[0], p[1])), []), s = nv; o2.forEach(p => vert([...p, z1], [0, 0, 1], topInk, p[0], p[1])); f.forEach(t => I.push(s + t[0], s + t[1], s + t[2])); }
  }
  // rectangle in plan: centre, direction of its length, length and width
  const rect = (x, y, d, l, w) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + d[0] * i * l / 2 - d[1] * j * w / 2, y + d[1] * i * l / 2 + d[0] * j * w / 2]);
  const block = (x, y, d, l, w, z0, z1, ink, top, l2 = l, w2 = w) => prism(rect(x, y, d, l, w), z0, z1, ink, top, rect(x, y, d, l2, w2));
  // turned shape: profile = [radius, height, ink] going up
  function lathe(x, y, prof, seg, ink) {
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, z0, k] = prof[i], [r1, z1] = prof[i + 1], sl = unit([z1 - z0, 0, r0 - r1]);
      grid(seg, 1, k || ink, (a, b) => { const t = a * 2 * PI, r = lerp(r0, r1, b); return { p: [x + cos(t) * r, y + sin(t) * r, lerp(z0, z1, b)], n: [cos(t) * sl[0], sin(t) * sl[0], sl[2]], u: t * max(r0, r1), v: lerp(z0, z1, b) }; });
    }
  }

  // ---------- lines and lamps ----------
  const LP = [], LC = [], QP = [], QC = [], QS = [];
  // reach: distance at which a line has faded by half; a negative reach does the opposite, the line only comes in from afar
  const line = (a, b, c, reach) => { for (const p of [a, b]) { LP.push(p[0], p[2], -p[1]); LC.push(c[0], c[1], c[2], reach); } };
  // size in metres; mode 0 steady, 1 slow red pulse, 2 running lights, 3 lighthouse sweep
  const lamp = (p, c, size, power = 1, mode = 0, phase = 0) => { QP.push(p[0], p[2], -p[1]); QC.push(c[0] * power, c[1] * power, c[2] * power); QS.push(size, mode, phase); };
  const WARM = [1, .74, .42], FLOOD = [1, .85, .64], SOFT = [1, .86, .66], RED = [1, .16, .1], CORAL = [1, .42, .28], WHITE = [1, .95, .86];

  // ---------- light and card colours ----------
  const NIGHT = [.21, .165, .215];                                   // faint plum room light, on everything
  const glow = (c, k) => [NIGHT[0] + c[0] * k, NIGHT[1] + c[1] * k, NIGHT[2] + c[2] * k];
  const side = n => .78 + .22 * (n[0] * -.55 + n[1] * .35);          // keeps neighbouring faces apart
  const IVORY = [.93, .88, .79], STONE = [.84, .77, .67], STEEL = [.80, .755, .69], CONC = [.78, .73, .66], TAR = [.25, .235, .25];

  // ---------- roads and decks ----------
  // smooth path through [x, y, deck height]: evenly spaced stations with tangent t and right hand side r
  function path(pts, gap) {
    const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'centripetal'), o = []; c.arcLengthDivisions = 400; const l = c.getLength(), n = max(1, round(l / gap));
    for (let i = 0; i <= n; i++) { const p = c.getPointAt(i / n), t = c.getTangentAt(i / n), k = hypot(t.x, t.y); o.push({ p: [p.x, p.y, p.z], t: [t.x / k, t.y / k, 0], r: [t.y / k, -t.x / k, 0], s: l * i / n }); }
    return o;
  }
  const off = (q, l, dz = 0) => [q.p[0] + q.r[0] * l, q.p[1] + q.r[1] * l, q.p[2] + dz];
  const nearest = (S, p) => { let b = S[0], d = 1e9; for (const q of S) { const e = hypot(q.p[0] - p[0], q.p[1] - p[1]); if (e < d) { d = e; b = q; } } return b; };
  // deck slab with fascia, underside and parapets
  function deck(S, hw, thick, o = {}) {
    const road = { c: TAR, k: ROAD, lit: o.road || (() => glow(WARM, .95)) }, edge = { c: o.c || CONC, lit: o.edge || ((p, n) => glow(WARM, .62 * side(n))) }, under = { c: o.c || CONC, lit: o.under || (() => glow(WARM, .16)) }, W = typeof hw == 'function' ? hw : () => hw;
    for (let i = 0; i < S.length - 1; i++) {
      const a = S[i], b = S[i + 1], w = W(a.s), x = W(b.s);
      quad(off(a, -w), off(a, w), off(b, x), off(b, -x), road, [[-w, a.s], [w, a.s], [x, b.s], [-x, b.s]]);
      quad(off(a, w, -thick), off(b, x, -thick), off(b, x, 1.1), off(a, w, 1.1), edge); quad(off(b, -x, -thick), off(a, -w, -thick), off(a, -w, 1.1), off(b, -x, 1.1), edge);
      quad(off(a, w, -thick), off(a, -w, -thick), off(b, -x, -thick), off(b, x, -thick), under);
    }
  }
  const lampRow = (S, l, dz, every, c = WARM, size = 2.6, power = 1) => { for (let i = 0; i < S.length; i += every) lamp(off(S[i], l, dz), c, size, power); };

  // ====================================================================
  // 1. Sydney Harbour Bridge
  // ====================================================================
  // Measured centre line: middle of the pylon footprints and of the two outer paths. bu runs north, br points east.
  const bc = [-2.5, 1.5], bu = [.4465, .8948], br = [.8948, -.4465], R3 = [br[0], br[1], 0], U3 = [bu[0], bu[1], 0];
  const at = (s, l, h) => [bc[0] + bu[0] * s + br[0] * l, bc[1] + bu[1] * s + br[1] * l, h];
  const SPAN = 503, PAN = 28, HALF = SPAN / 2, GAUGE = 15, ks = i => -HALF + SPAN * i / PAN, ka = i => abs(2 * i / PAN - 1);
  const deckH = s => 53 + 5.5 * (1 - min(1, (s / 300) ** 2));
  const topH = i => { const a = ka(i); return 134 - 66 * (1.12 * a * a - .12 * a ** 8); }, lowH = i => 116 - 106 * ka(i) ** 2;
  // floodlights stand along the deck and wash up the steel, so it is brightest near the roadway
  const steelLit = (p, n) => {
    const s = (p[0] - bc[0]) * bu[0] + (p[1] - bc[1]) * bu[1], d = p[2] - deckH(s), k = d > 0 ? .33 + 1.4 * exp(-d / 32) + .12 * exp(-(134 - p[2]) / 12) : .17 + .8 * exp(d / 13) + .36 * exp(-p[2] / 12);
    return glow(FLOOD, k * 1.08 * (.66 - .36 * n[2] * (d > 0 ? 1 : .4) + .42 * abs(dot(n, R3))));
  };
  const steel = { c: STEEL, lit: steelLit }, lattice = { c: STEEL, lit: steelLit, k: LATTICE };
  function harbourBridge() {
    const T = (i, l) => at(ks(i), l, topH(i)), B = (i, l) => at(ks(i), l, lowH(i));
    for (const l of [-GAUGE, GAUGE]) for (let i = 0; i <= PAN; i++) {
      if (i < PAN) {
        beam(T(i, l), T(i + 1, l), 1.5, 2.1, steel, R3); beam(B(i, l), B(i + 1, l), 1.9, 3, steel, R3);
        const down = i < PAN / 2; beam(down ? T(i, l) : B(i, l), down ? B(i + 1, l) : T(i + 1, l), 1.15, 1.25, lattice, R3);   // diagonals lean towards the centre
      }
      beam(B(i, l), T(i, l), i % PAN ? 1.15 : 2.4, i % PAN ? 1.2 : 3, lattice, R3);                                              // posts
      const d = deckH(ks(i)); if (lowH(i) > d + 4) beam(at(ks(i), l, d - 1), B(i, l), .7, .8, steel, R3);                        // hangers
    }
    for (let i = 0; i <= PAN; i++) {
      // sideways bracing in the planes of both chords, and cross frames between the two trusses
      beam(T(i, -GAUGE), T(i, GAUGE), .9, 1.2, lattice, U3); beam(B(i, -GAUGE), B(i, GAUGE), 1, 1.5, steel, U3);
      if (i < PAN) for (const k of [-1, 1]) { beam(T(i, k * GAUGE), T(i + 1, -k * GAUGE), .7, .8, steel); beam(B(i, k * GAUGE), B(i + 1, -k * GAUGE), .8, .9, steel); }
      const lo = max(lowH(i), deckH(ks(i)) + 9), hi = topH(i); if (hi - lo > 4 && i % PAN) for (const k of [-1, 1]) beam(at(ks(i), k * GAUGE, lo), at(ks(i), -k * GAUGE, hi), .55, .65, steel, U3);
      if (lowH(i) < lo - 2) beam(at(ks(i), -GAUGE, lo), at(ks(i), GAUGE, lo), 1, 1.8, lattice, U3);
    }
    // from across the harbour the steel is thinner than a pixel: fine lines on the chords keep the arch readable
    for (const l of [-GAUGE, GAUGE]) for (let i = 0; i < PAN; i++) { line(add(T(i, l), [0, 0, 1.5]), add(T(i + 1, l), [0, 0, 1.5]), [1.55, 1.42, 1.2], -1); line(add(B(i, l), [0, 0, 1.9]), add(B(i + 1, l), [0, 0, 1.9]), [1.25, 1.02, .74], -1); }
    // roadway: cross girders, stringers, slab, railings
    const S = [], n = PAN * 2; for (let i = 0; i <= n; i++) { const s = lerp(-300, 300, i / n); S.push({ p: at(s, 0, deckH(s)), t: U3, r: R3, s: s + 300 }); }
    const lit = { road: () => glow(FLOOD, 1.1), edge: () => glow(FLOOD, .7), under: () => glow(WARM, .16), c: STEEL }, dim = { c: STEEL, lit: () => glow(WARM, .3) }, girder = { c: STEEL, lit: (p, n) => glow(WARM, .42 + .2 * abs(n[2])) };
    deck(S, s => 15.5 + 9 * step(32, 48, min(s, 600 - s)), 2.2, lit);                                                            // squeezes in between the pylons
    for (let i = 0; i <= PAN; i++) { const d = deckH(ks(i)) - 3.2; beam(at(ks(i), -24.3, d), at(ks(i), 24.3, d), 1.1, 2.6, girder, U3); }
    for (const l of [-9, -3, 3, 9, -20, 20]) for (const e of [-1, 1]) beam(at(e * HALF, l, deckH(HALF) - 2.6), at(0, l, deckH(0) - 2.6), .8, 1.4, dim, R3);
    for (const l of [-24.4, 24.4]) for (let i = 5; i < n - 5; i++) { const a = S[i], b = S[i + 1]; line(off(a, l, 3), off(b, l, 3), [.9, .68, .42], 900); line(off(a, l, 1.1), off(a, l, 3), [.8, .6, .38], 600); }
    // lamps: rows on the footways and over the roadway, tiny ones along the top chords, red beacons on the crown
    for (let i = 0; i <= 33; i++) { const s = lerp(-290, 290, i / 33); if (abs(s) < 254) for (const l of [-23.4, 23.4]) lamp(at(s, l, deckH(s) + 4.6), WARM, 2.7, 1.05); for (const l of [-12.4, 12.4]) lamp(at(s, l, deckH(s) + 8), SOFT, 2.2, .75); }
    for (const l of [-GAUGE, GAUGE]) { for (let i = 0; i <= PAN; i++) lamp(add(T(i, l), [0, 0, 1.8]), SOFT, 1.3, .55); beam(at(0, l, 134), at(0, l, 146), .35, .35, steel, R3); lamp(at(0, l, 146.6), RED, 4.2, 1.2, 1); }

    // granite pylons: a shared abutment below the deck, two tapering towers above it, stepped tops
    for (const e of [-1, 1]) {
      const s = e * 282.4, g = e < 0 ? 8 : 4;
      const pl = (p, n) => { const h = p[2], k = h > 52 ? .4 + .9 * exp(-(h - 52) / 22) : .2 + .6 * exp(-(h - g) / 17) + .16 * exp((h - 52) / 8); return glow(SOFT, k * (.86 + .14 * (n[0] * -.6 + n[1] * .5) - .25 * n[2])); };
      const G = { c: STONE, k: GRANITE, lit: pl }, cap = { c: STONE, lit: () => glow(SOFT, .3) }, slot = { c: [.34, .24, .18], lit: () => glow(WARM, .3) }, warm = { c: [1, .7, .38], lit: NIGHT, e: .72 };
      const c = at(s, 0, 0); block(c[0], c[1], bu, 22, 32, g - 8, 50.6, G, cap);
      const k = at(s - e * 20, 0, 0); block(k[0], k[1], bu, 24, 42, -.5, 5, G, cap); block(k[0], k[1], bu, 21, 39, 5, 7.4, G, cap);      // stone footing that takes the thrust of the arch
      for (const l of [-GAUGE, GAUGE]) { beam(at(e * 256, l, 7), at(e * 250, l, 10.6), 3.6, 4.4, steel, R3, true); beam(at(e * 262, l, 9), at(e * 255, l, 9), 5, 4, { c: STONE, lit: pl }, R3, true); }
      for (const q of [-1, 1]) {
        const p = at(s, q * 22.2, 0), b = (l, w, z0, z1, l2, w2) => block(p[0], p[1], bu, l, w, z0, z1, G, cap, l2, w2);
        b(29.5, 15.5, g - 8, 14); b(28, 14.8, 14, 50, 25.4, 14.2); b(26.6, 15.2, 50, 53); b(24.4, 13.4, 53, 79, 22.6, 12.4);
        b(24.6, 14.2, 79, 80.6); b(22, 12, 80.6, 85.2); b(22.8, 12.8, 85.2, 86.2); b(18.6, 9, 86.2, 87.8); b(15.4, 6.4, 87.8, 89);
        // openings sit just proud of the tapering faces: long dark slots, lit lookout windows, an arch at footway level
        const on = (wide, sg, a, w, z0, z1, ink) => {
          const f = (o, z) => { const t = (z - 53) / 26, d = sg * ((wide ? lerp(6.7, 6.2, t) : lerp(12.2, 11.3, t)) + .08); return wide ? at(s + a + o, q * 22.2 + d, z) : at(s + d, q * 22.2 + a + o, z); }, h = w / 2, c = [f(-h, z0), f(h, z0), f(h, z1), f(-h, z1)];
          (sg > 0) == wide ? quad(c[1], c[0], c[3], c[2], ink) : quad(...c, ink);
        };
        for (const k of [-1, 1]) { for (const a of [-5.6, 0, 5.6]) { on(true, k, a, 1.5, 59, 72.5, slot); on(true, k, a, 1.5, 74.4, 77.2, warm); } on(false, k, 0, 1.7, 63, 72.5, slot); on(false, k, 0, 1.7, 74.4, 77.2, warm); on(false, k, 0, 3.4, 53, 59.5, { ...warm, e: .5 }); }
        for (const i of [-1, 1]) for (const j of [-1, 1]) lamp(at(s + i * 12.9, q * 22.2 + j * 7.4, 54), SOFT, 2.6, .5);
        lamp(at(s, q * 22.2, 90), RED, 2.4, .7, 1, q);
      }
    }

    // approach spans: five steel spans on paired stone piers each side, then solid viaduct down to the streets
    const a0 = at(-294, 0, 53), a1 = at(294, 0, 53);
    const ways = [[-1, [a0, [-181, -354, 50.5], [-236, -461, 47], [-290, -566, 43.5], [-335, -655, 41], [-365, -714, 40.2], [-391, -768, 41], [-402, -791, 40.4]]], [1, [a1, [153, 324, 51], [167.5, 390, 49], [173, 447, 47.4], [170.5, 500, 45.8], [163, 548, 44.4], [148, 605, 42.6], [131, 648, 42.4], [114, 696, 42.3], [104, 728, 41.6]]]];
    for (const [e, pts] of ways) {
      const S = path(pts, 47 / 6), hw = s => lerp(24.5, 21, clamp(s / 300)), ground = q => e < 0 ? 9 + 20 * clamp((q.s - 20) / 330) + 6 * clamp((q.s - 400) / 120) : 5 + 29 * clamp(q.s / 350) ** 1.1;
      const soft = { c: STEEL, lit: (p, n) => glow(WARM, .42 + .12 * abs(n[2]) + .18 * exp(-max(0, 46 - p[2]) / 5)) }, stone = { c: STONE, k: GRANITE, lit: (p, n) => glow(SOFT, (.2 + .5 * exp(-max(0, p[2] - 18) / 12)) * side(n)) };
      deck(S, hw, 1.8, lit); for (const l of [-21, 21]) lampRow(S, l, 4.6, 2, WARM, 2.7); lampRow(S, 0, 8, 3, SOFT, 2.2, .7);
      const lo = -11.5, hi = -2.6;
      for (let i = 0; i < 30; i++) {
        const a = S[i], b = S[i + 1];
        for (const l of [-14, 14]) { beam(off(a, l, hi), off(b, l, hi), .9, 1.3, soft, a.r); beam(off(a, l, lo), off(b, l, lo), .9, 1.3, soft, a.r); beam(off(a, l, i % 2 ? hi : lo), off(b, l, i % 2 ? lo : hi), .7, .8, soft, a.r); beam(off(a, l, lo), off(a, l, hi), .6, .7, soft, a.r); }
        beam(off(a, -14, lo), off(a, 14, lo), .6, .8, soft, a.t); beam(off(a, i % 2 ? -14 : 14, lo), off(b, i % 2 ? 14 : -14, lo), .5, .5, soft);
      }
      for (let i = 6; i <= 30; i += 6) for (const l of [-14, 14]) { const q = S[i], c = off(q, l), z = ground(q) - 14; block(c[0], c[1], q.t, 6.4, 9, z, c[2] - 13.6, stone, stone, 5, 7.6); block(c[0], c[1], q.t, 6, 8.8, c[2] - 13.6, c[2] - 12.2, stone, stone); }
      for (let i = 30; i < S.length - 1; i++) for (const k of [-1, 1]) {
        const a = S[i], b = S[i + 1], A = off(a, k * (hw(a.s) - 1), -1.8), B = off(b, k * (hw(b.s) - 1), -1.8), A0 = [A[0], A[1], ground(a) - 14], B0 = [B[0], B[1], ground(b) - 14], uv = [[a.s, A0[2]], [b.s, B0[2]], [b.s, B[2]], [a.s, A[2]]];
        k > 0 ? quad(A0, B0, B, A, stone, uv) : quad(B0, A0, A, B, stone, [uv[1], uv[0], uv[3], uv[2]]);
      }
      for (const i of [30, S.length - 1]) { const q = S[i], w = hw(q.s) - 1, z = ground(q) - 14 - q.p[2], k = i == 30 ? 1 : -1; quad(off(q, -w * k, z), off(q, w * k, z), off(q, w * k, -1.8), off(q, -w * k, -1.8), stone); }
    }
  }

  // ====================================================================
  // 2. Sydney Opera House
  // ====================================================================
  // Every shell is cut from one sphere of 75.2 m radius. A half shell is the fan of great circles from its foot to the ridge;
  // its mirror image closes the vault. a = metres along the hall (seaward positive), l = sideways, h = height above the sea.
  const RS = 75.2;
  function halfShell(peak, foot, tail) {
    const p = [peak[0], 0, peak[1]], f = foot, q = [tail[0], 0, tail[1]], a = sub(p, f), b = sub(q, f), n = cross(a, b);
    // circle through the three points, then back along its axis to the centre of the sphere, on the inner side
    const cc = add(f, mul(cross(sub(mul(b, dot(a, a)), mul(a, dot(b, b))), n), 1 / (2 * dot(n, n)))); let m = unit(n); if (m[1] + m[2] > 0) m = mul(m, -1);
    const c = add(cc, mul(m, sqrt(max(0, RS * RS - dot(sub(f, cc), sub(f, cc)))))), rr = sqrt(RS * RS - c[1] * c[1]), A = atan2(q[2] - c[2], q[0] - c[0]); let d = atan2(p[2] - c[2], p[0] - c[0]) - A; d = atan2(sin(d), cos(d));
    const ridge = t => [c[0] + rr * cos(A + d * t), 0, c[2] + rr * sin(A + d * t)], e = mul(sub(f, c), 1 / RS);
    // t: 0 tail .. 1 mouth, s: 0 foot .. 1 ridge, inset: metres inside the outer face
    const pt = (t, s, inset = 0) => { const g = mul(sub(ridge(t), c), 1 / RS), w = acos(clamp(dot(e, g), -1, 1)), k = sin(w), v = k < 1e-5 ? e : add(mul(e, sin((1 - s) * w) / k), mul(g, sin(s * w) / k)); const o = add(c, mul(v, RS - inset)); if (inset) o[1] = max(0, o[1]); return { p: o, n: v, arc: w * RS * s }; };
    return { pt, ridge, length: abs(d) * rr };
  }
  // light on the sails: soft white floods from the west and north, a weaker one from the east, brighter near the base
  const sailLit = (n, h, ao) => {
    const a = max(0, n[0] * -.8 + n[1] * .24 + n[2] * .16 + .06) ** 1.5 * .84, b = max(0, n[0] * .8 + n[1] * .16 + n[2] * .1) ** 1.4 * .7, up = .12 + .3 * max(0, n[2]) ** 1.5, k = ao * (.72 + .46 * exp(-(h - 16) / 18));
    return [.2 + (a + b + up) * k, .172 + (a * .95 + b * .93 + up * .95) * k, .2 + (a * .85 + b * .84 + up * .96) * k];
  };
  function operaHouse() {
    const SAIL = [.97, .945, .9], Z = 16;
    // one row of sails: origin = saddle where the two tallest meet, brg = compass bearing of the row
    function hall(o, brg, shells, opt) {
      const u = [sin(brg * PI / 180), cos(brg * PI / 180)], r = [u[1], -u[0]], Wn = (q, k) => [u[0] * q[0] + r[0] * q[1] * k, u[1] * q[0] + r[1] * q[1] * k, q[2]], W = (q, k) => { const p = Wn(q, k); return [p[0] + o[0], p[1] + o[1], p[2]]; };
      const H = shells.map(s => halfShell(s.peak, s.foot, s.tail));
      shells.forEach((s, i) => {
        const g = H[i], ribs = max(6, round(g.length / 3.4)), cover = s.cover, sg = sign(s.peak[0] - s.tail[0]);
        // the part that runs in under the next sail falls into shade
        const ao = q => cover ? lerp(.2, 1, step(-9, 7, q[0] - cover[0] + abs(q[1]) * .62 + max(0, cover[1] - 10 - q[2]) * .12)) : 1;
        for (const k of [-1, 1]) {
          let cur = 1; const ink = { c: SAIL, k: TILE, lit: (p, n) => sailLit(n, p[2], cur) }, inner = { c: [.86, .74, .6], k: RIBS, lit: p => glow([1, .66, .36], .2 + .62 * exp(-max(0, p[2] - 18) / 15)) }, rim = { c: SAIL, lit: () => glow(WHITE, .66) };
          grid(opt.seg || 14, opt.rows || 12, ink, (t, v) => { const q = g.pt(t, v); cur = ao(q.p); return { p: W(q.p, k), n: Wn(q.n, k), u: t * ribs, v: q.arc }; });
          grid(8, 7, inner, (t, v) => { const q = g.pt(t, v, 1.5); return { p: W(q.p, k), n: mul(Wn(q.n, k), -1), u: t * ribs, v: q.arc }; });                  // ribbed concrete underside
          for (const t of cover ? [1] : [0, 1]) grid(1, 12, rim, (w, v) => ({ p: W(g.pt(t, v, w * 1.5).p, k), n: Wn([(t ? .8 : -.5) * sg, .2, .4], k) }));        // thick edge
        }
        for (let j = 0; j < 10; j++) { const a = g.ridge(j / 10), q = ao(a); beam(W(a, 1), W(g.ridge((j + 1) / 10 * .997), 1), .7, .5, { c: SAIL, lit: () => glow(WHITE, .52 * q) }, [...r, 0]); }
        // glass (foyers) or bronze louvres set back inside the mouth; foyer glass flares out over the terrace
        const back = s.back || .88, pane = { c: [1, .7, .42], k: GLASS, lit: [0, 0, 0], e: p => s.dim ? .24 + .5 * exp(-max(0, p[2] - 22) / 16) : .3 + .72 * exp(-max(0, p[2] - 17) / 12) }, col = [];
        for (let j = 0; j <= 16; j++) { const x = j / 8 - 1, k = x < 0 ? -1 : 1, q = g.pt(back, 1 - abs(x) * .97, 1.6).p, z = min(q[2], Z + 6 + max(0, q[2] - Z) * .18); col.push([W(q, k), W([q[0], q[1], z], k), W([q[0] + sg * (s.flare || 0) * (1 - .55 * x * x) * clamp((z - Z) / 5), q[1] * (s.flare ? 1.04 : 1), Z - .3], k), x * 30]); }
        for (let j = 0; j < 16; j++) for (let m = 0; m < 2; m++) { const A = col[j], B = col[j + 1]; quad(B[m + 1], A[m + 1], A[m], B[m], pane, [[B[3], B[m + 1][2]], [A[3], A[m + 1][2]], [A[3], A[m][2]], [B[3], B[m][2]]]); }
      });
      // small side shells that close the valleys between the big sails
      const patch = (ca, cb, bulge, ao = 1) => {
        const f = (a, b) => { const m = sin(a * PI) * bulge * sin(min(1, b * 1.02) * PI / 2) * (1 - b * .6); return add(mix(ca(b), cb(b), a), [0, m * .9, m * .5]); }, e = .02;
        for (const k of [-1, 1]) grid(5, 9, { c: SAIL, k: TILE, lit: (p, n) => sailLit(n, p[2], ao) }, (a, b) => {
          const bb = min(b, .97); let n = unit(cross(sub(f(min(1, a + e), bb), f(max(0, a - e), bb)), sub(f(a, min(1, b + e)), f(a, max(0, b - e))))); if (n[1] + n[2] < 0) n = mul(n, -1); return { p: W(f(a, b), k), n: Wn(n, k), u: a * 5, v: b * 24 };
        });
      };
      for (const [i, j, corner] of opt.sides) {
        if (corner) { // between the two back to back sails: two facets meeting on a crease from the saddle down to a corner foot
          const top = H[i].pt(0, 1).p, crease = b => add(mix(corner, top, b), [0, sin(b * PI) * 2.6, sin(b * PI) * 3.4]);
          patch(b => H[i].pt(0, b).p, crease, 1.6); patch(b => H[j].pt(0, b).p, crease, 1.2);
        } else { // between a sail and the taller one leaning over it: find where their edges pass closest
          let best = 1e9, sa = 0, sb = 0; for (let a = .3; a < 1; a += .02) for (let b = .3; b < 1; b += .02) { const d = len(sub(H[i].pt(0, a).p, H[j].pt(1, b, 1).p)); if (d < best) { best = d; sa = a; sb = b; } }
          const mid = mix(H[i].pt(0, sa).p, H[j].pt(1, sb, 1).p, .86), foot = mix(H[i].pt(0, 0).p, H[j].pt(1, 0).p, .5), crease = b => add(mix(foot, mid, b), [0, sin(b * PI) * 2, sin(b * PI) * .4]);
          // low roof that runs back from the tail of this sail to the louvres of the next one
          const edge = []; for (let k = 0; k <= 40; k++) edge.push(H[j].pt(.88, k / 40, 1.6).p); const back = q => { let b = edge[0]; for (const p of edge) if (abs(p[1] - q[1]) < abs(b[1] - q[1])) b = p; return [b[0] - .4, min(b[1], q[1]), q[2]]; };
          patch(b => H[i].pt(0, .12 + b * .88).p, b => back(H[i].pt(0, .12 + b * .88).p), 0, .5);
          patch(b => mix(H[i].pt(0, b * sa).p, mid, b ** 1.5), crease, .2, .92); patch(b => mix(H[j].pt(1, b * sb, .6).p, mid, b ** 1.5), crease, .2, .74);
        }
      }
      return W;
    }
    // plan positions read from the aerial photo; peak heights set so the tallest sail is 67 m above the sea
    const concert = hall([404, -524.5], 1, [
      { peak: [84.5, 45], foot: [65.5, 24, Z], tail: [50, 24], cover: [62, 56.5], flare: 9, back: .8 },
      { peak: [62, 56.5], foot: [47, 27.6, Z], tail: [30, 30], cover: [44, 67.4], dim: true },
      { peak: [44, 67.4], foot: [27.5, 24.4, Z], tail: [0, 30.5], dim: true },
      { peak: [-37.5, 47], foot: [-21.5, 14.6, Z], tail: [0, 30.5], flare: 3.5, back: .84 }], { sides: [[0, 1], [1, 2], [2, 3, [.5, 21.1, Z]]] });
    const theatre = hall([445.3, -524.8], 23.2, [
      { peak: [68.2, 37.5], foot: [52.8, 19.2, Z], tail: [40, 22], cover: [48.6, 46.5], flare: 7.5, back: .8 },
      { peak: [48.6, 46.5], foot: [38.5, 21.8, Z], tail: [23, 25], cover: [35, 54.5], dim: true },
      { peak: [35, 54.5], foot: [25, 19.4, Z], tail: [0, 26.5], dim: true },
      { peak: [-29.2, 39.5], foot: [-17.4, 10.9, Z], tail: [0, 26.5], flare: 3, back: .84 }], { sides: [[0, 1], [1, 2], [2, 3, [.5, 16.9, Z]]] });
    hall([379.3, -566.5], 11.8, [   // the restaurant
      { peak: [16.7, 26.5], foot: [6.1, 11.1, Z - 2], tail: [0, 21], flare: 2, back: .8 },
      { peak: [-26.7, 32], foot: [-8.5, 14, Z - 2], tail: [0, 21], flare: 2.5, back: .82 }], { sides: [[0, 1, [-1, 13.2, Z - 2]]], rows: 9, seg: 9 });

    // podium: the surveyed outline, a raised base under each hall, and the great southern steps
    const PINK = [.78, .64, .54], near = p => exp(-min(hypot(p[0] - 404, (p[1] + 495) * .5), hypot(p[0] - 458, (p[1] + 492) * .55), hypot(p[0] - 379, p[1] + 570)) / 26);
    const wall = { c: PINK, k: SLOTS, lit: (p, n) => glow(SOFT, (.22 + .46 * exp(-(p[2] - 3) / 6)) * side(n)) };
    prism([[365.5, -553.5], [355.4, -598.6], [439.5, -616.9], [444.9, -594.3], [454.3, -596.3], [459.8, -573.7], [473, -514.1], [482.2, -500.8], [488.5, -472], [485.1, -468.3], [477.3, -463.5], [467.5, -459.5], [453.4, -457.7], [438.7, -477.6], [434.3, -476.4], [432.1, -462.5], [435.6, -461.9], [432.7, -442.9], [424.4, -440.2], [414.2, -437.9], [401.2, -437.3], [389, -438.9], [378, -441.9], [374.1, -460.5], [379.3, -461.5], [374.8, -479.9], [378.1, -495.6], [371.6, -525.5]],
      -.5, 13.4, wall, { c: PINK, k: GRANITE, lit: p => glow(SOFT, .26 + .42 * near(p)) });
    const tier = (W, pts) => prism([...pts, ...pts.slice().reverse().map(p => [p[0], -p[1]])].map(p => W([p[0], p[1], 0], 1).slice(0, 2)), 13.3, Z, { c: PINK, lit: (p, n) => glow(SOFT, .5 * side(n)) }, { c: PINK, k: GRANITE, lit: p => glow(SOFT, .3 + .5 * near(p)) });
    tier(concert, [[-34, 13], [-24, 17.4], [0, 23.8], [27, 27.4], [47, 30.2], [66, 27], [77, 26], [83, 14], [86, 4]]); tier(theatre, [[-27, 10], [-19, 13.4], [0, 19.6], [25, 22], [38, 24], [53, 21.6], [62, 20.5], [67.5, 12], [70.5, 3]]);
    const A = [355.4, -598.6], B = [439.5, -616.9], sd = unit([B[0] - A[0], B[1] - A[1], 0]), n = 20, plain = { c: PINK, lit: (p, n) => glow(SOFT, .4 * side(n)) };
    for (let i = 0; i < n; i++) {
      const y0 = i * 1.65, y1 = y0 + 1.65, hp = lerp(13.4, 3.6, i / n), h = lerp(13.4, 3.6, (i + 1) / n), q = (p, d, z) => [p[0] + sd[1] * d, p[1] - sd[0] * d, z];
      quad(q(A, y0, h), q(B, y0, h), q(B, y0, hp), q(A, y0, hp), { c: PINK, lit: () => glow(SOFT, .2) }); quad(q(A, y1, h), q(B, y1, h), q(B, y0, h), q(A, y0, h), { c: PINK, lit: () => glow(SOFT, .66 - .015 * i) });
      quad(q(B, y1, 0), q(B, y0, 0), q(B, y0, h), q(B, y1, h), plain); quad(q(A, y0, 0), q(A, y1, 0), q(A, y1, h), q(A, y0, h), plain);
    }
    // globes along the waterfront walk and on the podium
    for (const q of path([[345, -563, 0], [358, -500, 0], [370, -442, 0], [379, -432, 0], [415, -426, 0], [440, -425, 0], [457, -429, 0], [470, -441, 0], [480, -460, 0]], 15)) { lamp(off(q, 0, 7.4), WHITE, 1.9, .62); line(off(q, 0, 3), off(q, 0, 7.2), [.7, .6, .5], 260); }
    for (const p of [[384, -548], [424, -548], [430, -560], [372, -600], [400, -606], [428, -612], [445, -590]]) lamp([p[0], p[1], 15.5], WARM, 2, .6);
  }

  // ====================================================================
  // 3. Sydney Tower (centred on its square roof in the aerial photo, street level 18 m)
  // ====================================================================
  function sydneyTower() {
    const x = -132.5, y = -2015.5, z = h => 18 + h, GOLD = [.98, .77, .45];
    const shaft = { c: IVORY, lit: (p, n) => glow(WARM, (.22 + .5 * exp(-(z(236) - p[2]) / 34) + .3 * exp(-(p[2] - z(30)) / 40)) * side(n)) }, gold = { c: GOLD, k: BANDS, lit: (p, n) => glow([1, .8, .5], (.62 - .34 * n[2]) * (.84 + .16 * (n[1] - n[0]))) };
    const win = { c: [1, .73, .44], k: BANDS, lit: [.14, .12, .1], e: p => .78 + .16 * sin(p[2] * 1.9) }, dish = { c: [.95, .84, .66], k: BANDS, lit: (p, n) => glow(SOFT, (.3 + .34 * exp(-(p[2] - z(264)) / 10)) * side(n)) };
    block(x, y, [1, -.02], 42, 42, 10, z(34), { c: CONC, k: SLOTS, lit: (p, n) => glow(WARM, .3 * side(n)) }, { c: CONC, lit: () => glow(WARM, .3) });
    lathe(x, y, [[3.5, z(30)], [3.4, z(237)]], 14, shaft); for (let h = 50; h < 235; h += 23) lathe(x, y, [[3.5, z(h)], [4.3, z(h + .6)], [4.3, z(h + 1.6)], [3.5, z(h + 2.2)]], 14, shaft);
    lathe(x, y, [[3.5, z(234), gold], [6, z(238), gold], [12.6, z(245), gold], [13.6, z(246), win], [14.6, z(250), gold], [14.8, z(251.2), win], [14.8, z(254.6), gold], [14.4, z(255.8), win], [13.6, z(259.4), gold], [13.2, z(260.6), gold], [10.4, z(261.4), win], [10.2, z(264), gold], [10.8, z(264.8), gold], [9.4, z(266), dish],
      [9, z(269.4), win], [8.9, z(270.4), dish], [8.8, z(271), dish], [6.6, z(272.2), dish], [6.4, z(274.4), dish], [4.7, z(275), dish], [4.5, z(278.2), win], [4.4, z(279), dish], [2.2, z(280.4), dish], [1.8, z(284.6), dish], [1.2, z(293), dish], [.6, z(294), dish], [.35, z(309), dish], [0, z(309.2)]], 28);
    // the net of stay cables that gives the shaft its waist
    for (let i = 0; i < 28; i++) for (const d of [-1, 1]) { let a = null; for (let j = 0; j <= 10; j++) { const t = j / 10, r = lerp(16, 12.4, t) - 7.3 * sin(t * PI), q = i / 28 * 2 * PI + d * t * 1.9, p = [x + cos(q) * r, y + sin(q) * r, z(lerp(34, 245, t))]; if (a) line(a, p, [.72, .55, .36], 420); a = p; } }
    for (let i = 0; i < 20; i++) { const q = i / 20 * 2 * PI; lamp([x + cos(q) * 15, y + sin(q) * 15, z(250.6)], WARM, 2, .8); }
    lamp([x, y, z(309.5)], RED, 7, 1.5, 1); lamp([x, y, z(294)], RED, 4, .8, 1, .5);
  }

  // ====================================================================
  // 4. Western bridges
  // ====================================================================
  const paleLit = (h0, k) => (p, n) => glow(SOFT, (.16 + k * exp(-abs(p[2] - h0) / 30)) * (.84 + .16 * (n[0] * -.6 + n[1] * .6)));
  function anzacBridge() {
    // both towers stand where the survey marks them, 344 m apart
    const S = path([[-2666, -1795, 21], [-2560, -1826, 24], [-2438, -1861, 28], [-2273, -1909.5, 31], [-2108, -1958, 28], [-2044, -1979, 24], [-1966, -2010, 18], [-1912, -2036, 14]], 13), H = p => nearest(S, p).p[2];
    deck(S, 16, 2.4, { edge: () => glow(SOFT, .6), under: () => glow(SOFT, .2) }); for (const l of [-15.4, 15.4]) lampRow(S, l, 7, 2, WARM, 2.4);
    const t = unit([330, -97, 0]), r = [t[1], -t[0], 0], conc = { c: IVORY, lit: (p, n) => glow(SOFT, (.24 + .62 * exp(-abs(p[2] - 34) / 34) + .2 * exp(-abs(p[2] - 120) / 12)) * (.84 + .16 * (n[0] * -.6 + n[1] * .6))) };
    [[-2438, -1861], [-2108, -1958]].forEach((c, ti) => {
      const f = (s, l, h) => [c[0] + t[0] * s + r[0] * l, c[1] + t[1] * s + r[1] * l, h];
      for (const k of [-1, 1]) {
        beam(f(0, k * 13, -2), f(0, k * 20, 27), 5.2, 6, conc, r); beam(f(0, k * 20, 26), f(0, k * 3.4, 92), 4, 5.2, conc, r); beam(f(0, k * 3.2, 90), f(0, k * 2.7, 120), 3.6, 5, conc, r, true);
        // two leaning fans of stays, sixteen each way: long ones over the main span, shorter ones over the side span
        for (const d of [-1, 1]) for (let i = 0; i < 16; i++) { const q = (i + 1) / 16, e = f(d * (16 + q * (d * (ti ? -1 : 1) > 0 ? 150 : 118)), k * 15.2, 0); e[2] = H(e) + .6; line(f(d * 1.6, k * 2.9, 84 + 33 * q), e, [.96, .82, .62], 620); }
        lamp(f(0, k * 2.8, 121.5), RED, 3, .9, 1, ti); lamp(f(0, k * 21, 30), SOFT, 4, .6);
      }
      for (const [z, w, b, h] of [[24, 21, 5, 3.6], [106, 3, 3.4, 3], [90, 4, 4, 3.4]]) beam(f(0, -w, z), f(0, w, z), b, h, conc, t);
      beam(f(0, 0, 106), f(0, 0, 134), .4, .4, conc, r); block(c[0], c[1], t, 14, 40, -.5, 2.6, conc, conc);
    });
    for (const p of [[-2610, -1811], [-2560, -1826], [-2505, -1842], [-2040, -1980], [-1990, -2000]]) block(...p, t, 3, 20, -.5, H(p) - 2, conc, conc);
  }
  function gladesvilleBridge() {
    const S = path([[-6018, 1246, 33], [-5968, 1192, 38.5], [-5937, 1153, 41.5], [-5841, 1035, 46.5], [-5745, 916, 41.5], [-5650, 797, 33]], 12), c = [-5833.5, 1025.5], t = unit([-192, 237, 0]), r = [t[1], -t[0], 0];
    deck(S, 13.4, 1.9, { edge: () => glow(SOFT, .6), under: () => glow(SOFT, .24) }); for (const l of [-12.6, 12.6]) lampRow(S, l, 7, 3, WARM, 2.5);
    const conc = { c: IVORY, lit: paleLit(6, .56) }, f = (x, l, h) => [c[0] + t[0] * x + r[0] * l, c[1] + t[1] * x + r[1] * l, h], lo = x => 2 + 38.8 * (1 - (x / 152.5) ** 2), hi = x => lo(x) + 4.3 + 2.7 * (x / 152.5) ** 2, n = 26;
    // the great arch: paired box ribs, 305 m clear
    for (const l of [-6.4, 6.4]) for (let i = 0; i < n; i++) {
      const a = -152.5 + 305 * i / n, b = -152.5 + 305 * (i + 1) / n, x = l - 5, y = l + 5;
      quad(f(a, y, lo(a)), f(b, y, lo(b)), f(b, y, hi(b)), f(a, y, hi(a)), conc); quad(f(b, x, lo(b)), f(a, x, lo(a)), f(a, x, hi(a)), f(b, x, hi(b)), conc); quad(f(a, x, hi(a)), f(a, y, hi(a)), f(b, y, hi(b)), f(b, x, hi(b)), conc); quad(f(a, y, lo(a)), f(a, x, lo(a)), f(b, x, lo(b)), f(b, y, lo(b)), conc);
    }
    for (let x = -270; x <= 270; x += 30) { const q = nearest(S, f(x, 0, 0)), z = abs(x) < 152 ? hi(x) - 1 : lerp(4, 22, (abs(x) - 152) / 118) - 6, top = q.p[2] - 1.8; if (top - z > 1.5) for (const l of [-7, 7]) { const p = off(q, l); block(p[0], p[1], q.t, 1.4, 9, z, top, conc, conc); } }
    for (const s of [-157, 157]) { const p = f(s, 0, 0); block(p[0], p[1], t, 17, 27, -.5, 9, conc, conc, 12, 25); }
  }
  // plain girder bridge on piers, with optional trusses under the deck
  function girder(pts, hw, o) {
    const S = path(pts, o.gap || 13), pier = { c: CONC, lit: paleLit(3, .42) }, ink = { c: STEEL, lit: () => glow(WARM, .4) }; deck(S, hw, o.thick || 1.6, { edge: () => glow(SOFT, .55), under: () => glow(SOFT, .18), c: o.c });
    for (const l of [-1, 1]) lampRow(S, l * (hw - .6), 5.5, o.every || 2, WARM, o.size || 2.1, .9);
    for (const p of o.piers || []) { const b = nearest(S, p); block(p[0], p[1], b.t, 3, hw * 1.7, -.5, b.p[2] - (o.truss || 0) - 1.2, pier, pier); }
    if (o.truss) for (let i = 0; i < S.length - 1; i++) for (const l of [-hw * .72, hw * .72]) { const a = S[i], b = S[i + 1], z = -1.4 - o.truss; beam(off(a, l, z), off(b, l, z), .6, .8, ink, a.r); beam(off(a, l, -1.4), off(a, l, z), .5, .5, ink, a.r); beam(off(a, l, i % 2 ? -1.4 : z), off(b, l, i % 2 ? z : -1.4), .5, .5, ink, a.r); }
  }
  function otherBridges() {
    // Iron Cove: the 1955 steel truss bridge and its 2011 neighbour
    girder([[-4632, -652, 14.5], [-4588, -688, 15], [-4445, -841, 16], [-4337, -955, 15], [-4290, -1002, 14.5]], 9.5, { gap: 8.7, every: 3, truss: 4.6, piers: [[-4337, -955], [-4373, -917], [-4408, -879], [-4445, -841], [-4480, -803], [-4516, -765], [-4552, -727], [-4588, -688]] });
    girder([[-4645, -656, 14], [-4604, -718, 14.5], [-4559, -783, 15], [-4491, -863, 15.6], [-4413, -937, 15], [-4371, -972, 14.5], [-4299, -1023, 14]], 8, { thick: 3, piers: [[-4371, -972], [-4413, -937], [-4450, -904], [-4491, -863], [-4525, -824], [-4559, -783], [-4585, -748]] });
    // Pyrmont Bridge: timber trusses each side of the swing span on its round stone pier
    girder([[-1080, -2009, 8], [-1029, -2019, 10], [-946, -2034, 11.4], [-840, -2054, 10], [-741, -2073, 7.5]], 8, { c: [.7, .56, .42], gap: 8.5, truss: 3, every: 2, size: 1.8, piers: [[-1054, -2015], [-1029, -2019], [-1005, -2023], [-980, -2028], [-914, -2041], [-889, -2045], [-864, -2049], [-840, -2054], [-815, -2059], [-791, -2063], [-766, -2068]] });
    lathe(-946, -2034, [[7, -.5], [6.4, 6.4], [6.8, 7], [6.8, 7.8], [0, 7.9]], 18, { c: STONE, k: GRANITE, lit: paleLit(2, .5) });
    block(-946, -2034, unit([66, -13, 0]), 6, 5, 16, 19.4, { c: IVORY, lit: () => glow(SOFT, .5) }, { c: STONE, lit: () => glow(SOFT, .3) }); block(-946, -2034, unit([66, -13, 0]), 6.1, 5.1, 17, 18.6, { c: [1, .74, .42], lit: NIGHT, e: .8 }, null);
    for (const a of [-2.6, 2.6]) for (const b of [-2.1, 2.1]) beam([-946 + a, -2034 + b, 11], [-946 + a, -2034 + b, 16], .4, .4, { c: IVORY, lit: () => glow(SOFT, .4) }, [1, 0, 0]);
    // Glebe Island Bridge, swing span left open
    girder([[-2500, -1742, 6], [-2400, -1771, 6.5], [-2306, -1799, 7]], 7, { gap: 24, every: 1, size: 1.6, piers: [[-2331, -1791], [-2306, -1799]] }); girder([[-2232, -1823, 7], [-2160, -1848, 6.5]], 7, { gap: 24, every: 1, size: 1.6, piers: [[-2232, -1823]] });
    girder([[-2289, -1846, 7], [-2268, -1772, 7]], 7.5, { gap: 9.5, every: 4, truss: 2.6, size: 1.6, c: STEEL }); lathe(-2278.5, -1809, [[6, -.5], [5.6, 3], [0, 3.1]], 16, { c: STONE, lit: paleLit(2, .4) });
  }

  // ====================================================================
  // 5. Fort Denison, Luna Park, lighthouses
  // ====================================================================
  function fortDenison() {
    const S = { c: [.86, .71, .52], k: GRANITE, lit: (p, n) => glow(FLOOD, (.23 + .62 * exp(-max(0, p[2] - 3) / 8)) * side(n)) }, top = { c: [.5, .45, .36], lit: () => glow(WARM, .28) }, dark = { c: [.1, .06, .05], lit: NIGHT }, win = { c: [1, .68, .34], lit: NIGHT, e: .9 };
    const isle = [[1419, -246], [1418, -255], [1404, -279], [1379, -295], [1366, -302], [1356, -301], [1338, -299], [1334, -293], [1341, -286], [1346, -277], [1361, -262], [1374, -251], [1398, -235], [1413, -234]], c = [1378, -267];
    prism(isle, -.5, 1.4, { c: [.5, .42, .33], lit: () => glow(WARM, .3) }, { c: [.42, .36, .3], lit: () => glow(WARM, .26) }); prism(isle.map(p => [lerp(c[0], p[0], .9), lerp(c[1], p[1], .88)]), 1.2, 4, S, top);
    const d = unit([54, 37, 0]), x = 1379.5, y = -262.5; block(x, y, d, 63, 6.4, 3.8, 9, S, null);            // barracks with a hipped roof
    const R = rect(x, y, d, 64, 7.2).map(p => [...p, 9]), e1 = [x - d[0] * 29, y - d[1] * 29, 11.6], e2 = [x + d[0] * 29, y + d[1] * 29, 11.6], roof = { c: [.6, .56, .52], lit: (p, n) => glow(WARM, .26 + .1 * n[1]) };
    quad(R[0], R[1], e2, e1, roof); quad(R[2], R[3], e1, e2, roof); tri(R[1], R[2], e2, roof); tri(R[3], R[0], e1, roof);
    for (let i = -6; i <= 6; i++) for (const s of [-1, 1]) { const f = (o, z) => [x + d[0] * (i * 4.6 - o * s) - d[1] * 3.26 * s, y + d[1] * (i * 4.6 - o * s) + d[0] * 3.26 * s, z]; quad(f(-.6, 5.4), f(.6, 5.4), f(.6, 7.6), f(-.6, 7.6), win); }
    for (const [a, b, l, w] of [[1401, -238.5, 12, 5.2], [1350.5, -279.6, 13, 7.4]]) { block(a, b, [d[1], -d[0]], l, w, 1, 9.4, S, null); block(a, b, [d[1], -d[0]], l + .6, w + .6, 9.4, 11, roof, roof, l - w * .9, .4); }
    // the Martello tower: thick, round, slightly tapered, with a small light on top
    const tx = 1411.5, ty = -247.5; lathe(tx, ty, [[8.3, -.5], [7.4, 13], [7.9, 13.3], [7.9, 14.2], [7.5, 14.4], [7.5, 15.8, top], [6, 15.8, S], [6, 14.6, top], [0, 14.6]], 30, S);
    for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * PI + .3, f = (o, z) => { const r = 8.3 - .9 * (z + .5) / 13.5 + .06; return [tx + cos(a) * r - sin(a) * o, ty + sin(a) * r + cos(a) * o, z]; }; quad(f(-.45, 8), f(.45, 8), f(.45, 10), f(-.45, 10), i % 2 ? win : dark); }
    lathe(tx, ty, [[1.3, 14.5], [1.2, 17.6], [1.6, 17.8], [0, 19.2]], 10, { c: IVORY, lit: () => glow(WHITE, .6) }); beam([tx, ty + 4.5, 14], [tx, ty + 4.5, 25], .25, .25, { c: IVORY, lit: () => glow(WARM, .4) }, [1, 0, 0]); lamp([tx, ty, 18.4], WHITE, 3.4, 1.1);
    for (const p of [[1361, -262], [1374, -251], [1398, -237], [1369, -300], [1392, -287], [1410, -268], [1345, -281]]) lamp([...p, 6.4], WARM, 2, .9);
  }
  function lunaPark() {
    // gateway between two stepped towers: a glowing disc with a crown of rays. A simplified stand-in, no artwork copied.
    const c = [-63, 403], d = unit([22, 19.5, 0]), f = [d[1], -d[0], 0], g = 3.5, A = (a, o, z) => [c[0] + d[0] * a + f[0] * o, c[1] + d[1] * a + f[1] * o, g + z];
    const card = { c: IVORY, lit: (p, n) => glow(WARM, (.3 + .5 * exp(-(p[2] - g) / 14)) * (.8 + .3 * max(0, dot(n, f)))) }, hot = (c, e) => ({ c, lit: NIGHT, e });
    for (const k of [-1, 1]) {
      const p = A(k * 13.4, 0, 0); let w = 5.4; for (const [z0, z1] of [[-4, 12], [12, 20], [20, 26], [26, 30]]) { block(p[0], p[1], d, w, w, g + z0, g + z1, card, card); for (const s of [-1, 0, 1]) { const o = w / 2 + .06, a = k * 13.4 + s * w * .28, lo = max(1, z0 + .8), hi = z1 - .8; quad(A(a - .22, o, lo), A(a + .22, o, lo), A(a + .22, o, hi), A(a - .22, o, hi), hot(s ? CORAL : [1, .82, .5], .95)); } w *= .76; }
      beam(A(k * 13.4, 0, 30), A(k * 13.4, 0, 36), .7, .7, card, d); lamp(A(k * 13.4, 0, 36.5), WARM, 3.4, 1.2); for (let z = 13; z < 30; z += 4) lamp(A(k * 13.4, 3, z), SOFT, 1.3, .6);
    }
    const cz = 12, pol = (r, t, o) => A(cos(t) * r, o, cz + sin(t) * r), ring = (r0, r1, o, ink, n = 40) => { for (let i = 0; i < n; i++) { const a = i / n * 2 * PI, b = (i + 1) / n * 2 * PI; quad(pol(r0, a, o), pol(r1, a, o), pol(r1, b, o), pol(r0, b, o), ink); } };
    for (let i = 0; i < 48; i++) { const a = i / 24 * PI, b = a + PI / 24; quad(pol(.01, a, .8), pol(8.2, a, .8), pol(8.2, b, .8), pol(.01, b, .8), hot([1, .78, .48], i % 2 ? .66 : .52)); } ring(8.2, 9, 1.1, hot([1, .86, .6], 1.15)); ring(5.6, 5.9, .9, hot(CORAL, .95)); ring(2.6, 2.8, .9, hot(CORAL, .8)); ring(.01, 9, -.8, card);
    for (let i = 0; i <= 12; i++) { const a = PI * (.06 + .88 * i / 12), r = i % 2 ? 12.6 : 14.4; quad(pol(9.4, a - .037, .4), pol(r, a - .022, .4), pol(r, a + .022, .4), pol(9.4, a + .037, .4), hot(i % 2 ? CORAL : [1, .78, .44], .85)); lamp(pol(r + .7, a, .5), WARM, 1.5, .8, 2, i / 12); }
    for (const k of [-1, 1]) beam(A(k * 11, 0, 1), A(k * 3.4, 0, 1), 2, 8, card, f, true); for (let i = 0; i < 12; i++) { const q = t => A(cos(t) * 4, 1.25, 1 + sin(t) * 4.2), a = i / 12 * PI, b = (i + 1) / 12 * PI; tri(A(0, 1.25, 1), q(a), q(b), hot([.8, .44, .26], .78)); } quad(A(-4, 1.25, -3), A(4, 1.25, -3), A(4, 1.25, 1), A(-4, 1.25, 1), hot([.8, .44, .26], .78));
    // ferris wheel on the boardwalk, seen broadside from the water
    const w = [-107, 527], e = unit([.2, -.98, 0]), m = [e[1], -e[0], 0], R = 17, hz = g + 20, Q = (a, r, o) => [w[0] + e[0] * cos(a) * r + m[0] * o, w[1] + e[1] * cos(a) * r + m[1] * o, hz + sin(a) * r], rim = { c: IVORY, lit: () => glow(CORAL, .9) };
    for (let i = 0; i < 36; i++) {
      const a = i / 18 * PI, b = (i + 1) / 18 * PI; for (const o of [-1.2, 1.2]) { beam(Q(a, R, o), Q(b, R, o), .45, .45, rim, m); if (i % 2 == 0) line(Q(a, 0, o * .5), Q(a, R, o), [1, .6, .4], 500); }
      lamp(Q(a, R + .5, 0), i % 3 ? CORAL : WARM, 1.8, 1, 2, i / 36); if (i % 3 == 0) { const p = Q(a, R + .4, 0); beam(add(p, [0, 0, -2.4]), add(p, [0, 0, -.4]), 1.5, 1.5, hot([1, .7, .4], .7), m, true); }
    }
    for (const o of [-2.6, 2.6]) for (const s of [-1, 1]) beam([w[0] + e[0] * 8 * s + m[0] * o, w[1] + e[1] * 8 * s + m[1] * o, g - 1], Q(0, 0, o * .7), .6, .6, card, m); beam(Q(0, 0, -2.4), Q(0, 0, 2.4), 1.4, 1.4, rim, e, true);
    for (const p of [[-116, 480], [-110, 460], [-104, 440], [-97, 420], [-86, 402], [-122, 498], [-56, 384], [-40, 370]]) lamp([...p, g + 4.5], WARM, 2, .8);
  }
  function lighthouses() {
    const white = { c: IVORY, lit: (p, n) => glow(WHITE, .62 * side(n)) }, mac = [6895, -64.5], g = 85, hor = [6470, 2189], brad = [3336, -88];
    const beacon = { c: [1, .93, .8], lit: NIGHT, e: .85 }; const md = unit([.17, .985, 0]), mw = { c: [1, .74, .44], lit: NIGHT, e: .72 }; block(...mac, md, 24, 8.4, g - 9, g + 4.4, white, white); block(...mac, md, 24.8, 9.2, g + 4.2, g + 5, white, white);
    for (const k of [-1, 1]) { const c = [mac[0] + md[0] * 8.6 * k, mac[1] + md[1] * 8.6 * k]; lathe(...c, [[2.9, g + 4.6], [2.8, g + 6], [2.3, g + 7.2], [1.3, g + 8], [0, g + 8.3]], 14, white); for (const o of [-2, 2]) for (const e of [-1, 1]) block(c[0] + md[0] * o + md[1] * 4.24 * e, c[1] + md[1] * o - md[0] * 4.24 * e, md, 1, .1, g + .8, g + 3.2, mw, null); } lathe(...mac, [[3.4, g], [2.6, g + 19], [3.6, g + 19.6], [3.6, g + 20.6], [2, g + 20.7, beacon], [2, g + 23.6], [0, g + 25.8]], 14, white); lamp([...mac, g + 22.4], WHITE, 12, 2.2, 3);
    lathe(...hor, [[2.2, 16], [1.7, 26], [2.3, 26.4], [2.3, 27], [1.2, 27.1], [1.2, 29], [0, 30]], 12, white); lamp([...hor, 28.4], WHITE, 6, 1.2, 3, .4);
    lathe(...brad, [[2.4, -.5], [2.1, 4], [1.3, 4.1], [1.1, 9], [1.6, 9.2], [0, 11]], 12, white); lamp([...brad, 10.6], [.5, 1, .7], 4.5, 1, 3, .7);
  }

  harbourBridge(); operaHouse(); sydneyTower(); anzacBridge(); gladesvilleBridge(); otherBridges(); fortDenison(); lunaPark(); lighthouses();

  // ---------- shaders (they follow scene.fog if the scene has one) ----------
  const time = { value: 0 }, lp = { value: new THREE.Vector3(0, 300, 0) }, lc = { value: new THREE.Color(0, 0, 0) }, vh = { value: 900 };
  const mat = o => { o.uniforms = Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), { uTime: time, uLightPos: lp, uLight: lc, uView: vh }); o.fog = true; return new THREE.ShaderMaterial(o); };
  const solid = mat({
    side: THREE.DoubleSide, extensions: { derivatives: true },
    vertexShader: `
      attribute vec3 tint; attribute vec3 lit; attribute vec4 det; // det = detail u, detail v, detail kind, emit
      varying vec3 vTint, vLit, vPos, vNor; varying vec4 vDet;
      #include <common>
      #include <fog_pars_vertex>
      void main(){
        // up: in the reflection pass the model is upside down, but it is lit as it really stands
        vTint = tint; vLit = lit * 2.; vDet = det; float up = modelMatrix[1][1] < 0. ? -1. : 1.; vNor = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.); vPos = w.xyz; vPos.y *= up; vNor.y *= up; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 uLightPos, uLight; varying vec3 vTint, vLit, vPos, vNor; varying vec4 vDet;
      #include <common>
      #include <fog_pars_fragment>
      // anti-aliased line at every whole number of x; w = half width; fades to its average when too small to see
      float rule(float x, float w){ float f = fwidth(x), d = abs(fract(x - .5) - .5); return mix(1. - smoothstep(w, w + f, d), min(1., 2. * w + f * .5), smoothstep(.35, .9, f)); }
      void main(){
        float kind = floor(vDet.z + .5), glow = vDet.w; vec2 q = vDet.xy; vec3 c = vTint, l = vLit, add = vec3(0.);
        if (kind == 1.) {          // sail: tile lids between ribs, with a faint chevron
          c *= 1. - .09 * rule(q.x, .03) - .05 * rule(q.y / 4.6 - abs(fract(q.x) - .5) * .8, .02);
        } else if (kind == 2.) {   // coursed stone
          float row = floor(q.y / 1.5); c *= 1. - .11 * rule(q.y / 1.5, .03) - .06 * rule(q.x / 3.2 + mod(row, 2.) * .5, .012);
        } else if (kind == 3.) {   // glass wall: mullions and floor lines over a warm room
          glow *= 1. - .5 * max(rule(q.x / 1.6, .05), .7 * rule(q.y / 3.8, .04)); c = mix(c, c * vec3(1., .78, .58), clamp(1. - glow * 1.3, 0., 1.));
        } else if (kind == 4.) {   // roadway: lane lines, kerbs, pools of lamp light
          float a = abs(q.x), lane = rule(q.x / 3.5, .02) * step(a, 14.) * step(.42, fract(q.y / 12. + floor(q.x / 3.5 + .5) * .37)), kerb = 1. - smoothstep(.2, .2 + fwidth(a), abs(a - 14.4));
          l *= .95 + .05 * cos(q.y / 17.6 * 6.2832); float far = smoothstep(.15, 1.6, fwidth(q.x)); c = mix(c, vec3(.95, .86, .7), (.42 * lane + .3 * kerb) * (1. - far));
          add = vec3(1., .57, .28) * mix(.06, .46, far) * (1. - .55 * smoothstep(8., 24., a));   // from far away the lit road glows like the streets it joins
        } else if (kind == 5.) {   // laced steel member
          float x = q.x * .62, v = q.y * .5 + .5, t = abs(fract(x) * 2. - 1.), d = min(abs(v - t), abs(v - 1. + t)), f = fwidth(v) + fwidth(x) * 2.;
          float bar = max(1. - smoothstep(.12, .12 + f, d), smoothstep(.6, .6 + fwidth(q.y), abs(q.y))); c *= mix(.16 + .84 * bar, .72, smoothstep(.4, 1.2, f));
        } else if (kind == 6.) {   // podium and office walls: panel joints and long lit slots
          float y = abs(fract(q.y / 9.6) - .86), f = fwidth(q.y / 9.6), slot = (1. - smoothstep(.07, .07 + f, y)) * (1. - rule(q.x / 2.4, .07)) * (.55 + .45 * sin(floor(q.x / 2.4) * 12.9)); c *= 1. - .1 * rule(q.x / 4.8, .02); glow += slot * .5; c = mix(c, vec3(1., .7, .4), slot * .8);
        } else if (kind == 7.) {   // curved window bands and gold panels on the tower
          c *= 1. - .16 * rule(q.x / 1.9, .03);
          glow *= (1. - .42 * rule(q.x / 1.9, .06)) * (.9 + .1 * sin(floor(q.x / 1.9 + .5) * 7.3 + floor(q.y / 4.) * 2.));
        } else if (kind == 8.) {   // ribs on the inside of the sails
          c *= 1. - .34 * rule(q.x, .16);
        }
        // firework light: soft wrap, easy falloff, so a burst tints everything on its side
        vec3 d = uLightPos - vPos; float r = length(d), w = dot(normalize(vNor), d / r) * .62 + .38;
        vec3 fire = uLight * max(w, 0.) * .85 / (1. + r * r / 130000.); fire /= 1. + .3 * max(fire.r, max(fire.g, fire.b));   // never burns out the model
        float f = max(fire.r, max(fire.g, fire.b)), wide = kind == 1. || kind == 2. || kind == 6. ? 1. : 0., top = mix(1., .86, wide) + .06 * wide * min(1., f), knee = mix(.66, .5, wide);   // big pale surfaces burn out once bloom is added, thin steel may sparkle
        vec3 col = c * (l / (1. + 1.1 * f) + fire); float m = max(col.r, max(col.g, col.b)); if (m > knee) col *= (knee + (top - knee) * (1. - exp((knee - m) / (top - knee)))) / m;   // floodlight steps back while a burst colours the model; a soft shoulder keeps the form
        gl_FragColor = vec4(col + c * glow + add, 1.);
        #include <fog_fragment>
      }`
  });
  const thin = mat({
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec4 tint; varying vec4 vC; uniform vec3 uLightPos, uLight;
      #include <common>
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.), mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; vec3 d = uLightPos - vec3(w.x, abs(w.y), w.z); float far = -mvPosition.z;
        vC = vec4(tint.rgb * .72 + uLight * .5 / (1. + dot(d, d) / 130000.), tint.w < 0. ? .85 * smoothstep(700., 2600., far) : clamp(tint.w / far, 0., .85));
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec4 vC;
      #include <common>
      #include <fog_pars_fragment>
      void main(){
        gl_FragColor = vC;
        #include <fog_fragment>
      }`
  });
  const lamps = mat({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 tint; attribute vec3 info; varying vec3 vC; uniform float uTime, uView; // info = size in metres, mode, phase
      #include <common>
      #include <fog_pars_vertex>
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.); float k = .94 + .06 * sin(uTime * 1.7 + position.x * 3.1);
        if (info.y == 1.) k = .35 + .65 * smoothstep(-.2, .9, sin(uTime * 2.1 + info.z * 3.));
        else if (info.y == 2.) k = .55 + .75 * pow(.5 + .5 * sin(6.2832 * (info.z - uTime * .22)), 4.);
        else if (info.y == 3.) k = .3 + .9 * pow(.5 + .5 * sin(uTime * .8 + info.z * 6.2832), 12.);
        mvPosition.z += max(1.2, info.x * .36); gl_Position = projectionMatrix * mvPosition;                        // nudge clear of its own pole
        float px = info.x * .75 * uView * projectionMatrix[1][1] / max(1., -mvPosition.z), s = clamp(px, 2.2, 90.);
        gl_PointSize = s; vC = tint * k * (px < 2.2 ? clamp(px / s * 1.5, .2, 1.) : 1.);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vC;
      #include <common>
      #include <fog_pars_fragment>
      void main(){
        float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; vec3 c = vC * (smoothstep(.42, .12, r) * 1.5 + (1. - r) * (1. - r) * .42);
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            c *= exp(-fogDensity * fogDensity * fogDepth * fogDepth);
          #else
            c *= 1. - smoothstep(fogNear, fogFar, fogDepth);
          #endif
        #endif
        gl_FragColor = vec4(c, 1.);
      }`
  });

  // ---------- three meshes ----------
  // drop the empty triangles at the poles of domes and at the feet of the sails
  const same = (a, b) => abs(P[a * 3] - P[b * 3]) + abs(P[a * 3 + 1] - P[b * 3 + 1]) + abs(P[a * 3 + 2] - P[b * 3 + 2]) < 1e-3, K = [];
  for (let i = 0; i < I.length; i += 3) if (!same(I[i], I[i + 1]) && !same(I[i + 1], I[i + 2]) && !same(I[i], I[i + 2])) K.push(I[i], I[i + 1], I[i + 2]);
  const geo = list => { const g = new THREE.BufferGeometry(); for (const [name, data, size, norm] of list) g.setAttribute(name, new THREE.BufferAttribute(data, size, !!norm)); return g; }, F = a => new Float32Array(a);
  const g1 = geo([['position', F(P), 3], ['normal', new Int8Array(N), 4, true], ['tint', new Uint8Array(C), 4, true], ['lit', new Uint8Array(L), 4, true], ['det', F(D), 4]]); g1.setIndex(new THREE.BufferAttribute(new Uint32Array(K), 1));
  const body = new THREE.Mesh(g1, solid), wires = new THREE.LineSegments(geo([['position', F(LP), 3], ['tint', F(LC), 4]]), thin), bulbs = new THREE.Points(geo([['position', F(QP), 3], ['tint', F(QC), 3], ['info', F(QS), 3]]), lamps), view = new THREE.Vector4();
  wires.renderOrder = 3; bulbs.renderOrder = 4; bulbs.onBeforeRender = rn => { rn.getCurrentViewport(view); vh.value = view.w || 900; lamps.uniformsNeedUpdate = true; };   // lamp size follows the picture height, also in the reflection
  const group = new THREE.Group(); group.name = 'landmarks'; group.add(body, wires, bulbs); group.children.forEach(o => { o.frustumCulled = false; });

  const V = (x, y, h) => new THREE.Vector3(x, h, -y);
  const marks = [['Harbour Bridge', 0, 0, 150], ['Opera House', 428, -500, 76], ['Sydney Tower', -132.5, -2015.5, 336], ['Anzac Bridge', -2273, -1909, 138], ['Gladesville Bridge', -5833, 1025, 58], ['Iron Cove Bridge', -4460, -850, 30], ['Pyrmont Bridge', -946, -2034, 28], ['Glebe Island Bridge', -2278, -1809, 18],
    ['Fort Denison', 1390, -262, 28], ['Luna Park', -80, 450, 48], ['Bradleys Head', 3336, -88, 18], ['Macquarie Lighthouse', 6895, -64.5, 117]].map(([name, x, y, h]) => ({ name, pos: V(x, y, h) }));
  return {
    group, marks,
    // measured bridge centre line, so fireworks can sit exactly on the arch: along(s metres north of centre, l metres east, h), arch(s) = height of the top chord
    axis: { centre: V(bc[0], bc[1], 0), dir: new THREE.Vector3(bu[0], 0, -bu[1]), along: (s, l, h) => { const p = at(s, l, h); return V(p[0], p[1], p[2]); }, arch: s => topH((s + HALF) / SPAN * PAN) },
    // plan circles [x, y, radius] where ordinary buildings should be left out
    clear: [[430, -505, 112], [1384, -266, 60], [-132.5, -2015.5, 24], [-63, 403, 17], [6895, -64.5, 12], [6470, 2189, 8], [3336, -88, 8]],
    stats: { triangles: K.length / 3, vertices: nv, lamps: QS.length / 3, lines: LP.length / 6, drawCalls: 3 },
    update(t, light) { time.value = t; if (light && light.pos) { lp.value.copy(light.pos); lc.value.copy(light.color); } else lc.value.setRGB(0, 0, 0); }
  };
};
