// Night scale model of Sydney Harbour. Data: city.json and tex/*.webp (made by scripts/export_city.py).
// Units are metres from the middle of the Harbour Bridge: x east, y north, h up. three.js position = (x, h, -y).
// the score as a colour: dim plum for the weakest spot on show, through coral, to a pale hot glow for the best
window.heatColour = t => { const S = [[0, 96, 52, 84], [.3, 138, 60, 84], [.6, 222, 70, 58], [.82, 255, 112, 70], [1, 255, 206, 160]]; let i = 1; while (i < 4 && t > S[i][0]) i++; const a = S[i - 1], b = S[i], k = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))); return [1, 2, 3].map(j => a[j] + (b[j] - a[j]) * k); };
window.initModel = async function (box, pinsEl, { onPick, onProgress, onPad, onView, small, calm }) {
  if (!window.THREE) throw Error('three.js did not load');
  const V = (x, y, h) => new THREE.Vector3(x, h, -y), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, mixN = (a, b, t) => a + (b - a) * t;
  const rn = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  if (!rn.capabilities.isWebGL2) throw Error('WebGL 2 is needed');
  rn.autoClear = false; rn.setClearColor('#150d1c', 1); box.prepend(rn.domElement);

  // ---- load, with real progress (sizes in bytes, only used for the progress bar)
  const got = {}, SIZE = { city: 2263656, shore: 87000, streets: 566000, green: 287000, sees: 88000, shade: 959000 }, total = Object.values(SIZE).reduce((a, b) => a + b);
  const load = async (k, url) => {
    const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status);
    if (!r.body) { const b = await r.blob(); got[k] = SIZE[k]; return b; }
    const rd = r.body.getReader(), parts = [];
    for (let n = 0; ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; got[k] = Math.min(n, SIZE[k]); onProgress(Object.values(got).reduce((a, b) => a + b, 0) / total); }
    return new Blob(parts, { type: url.endsWith('webp') ? 'image/webp' : 'application/json' });
  };
  const tex = async k => {
    const b = await load(k, 'tex/' + k + '.webp'), o = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }, half = small && k != 'shore' && k != 'green';
    const im = await createImageBitmap(b, half ? { ...o, resizeWidth: 1800, resizeHeight: 1473, resizeQuality: 'high' } : o), t = new THREE.Texture(im);
    t.format = THREE.LuminanceFormat; t.flipY = false; t.unpackAlignment = 1; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = small ? 2 : 8; t.needsUpdate = true; return t;
  };
  const unzip = async b => new Response(new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const [C, shore, streets, green, sees, shade] = await Promise.all([load('city', 'city.json').then(b => b.text()).then(JSON.parse), tex('shore'), tex('streets'), tex('green'), tex('sees'), tex('shade')]);
  const m = C.meta, [tb, cb, hb, gb, xb, yb] = await Promise.all([C.terrain, C.count, C.high, C.ground, C.px, C.py].map(unzip));
  const N = m.nx * m.ny, T = new Uint8Array(tb), hgt = T.subarray(0, N), tree = T.subarray(N, 2 * N), land = T.subarray(2 * N), count = new Uint8Array(cb), high = new Uint16Array(hb), base = new Uint16Array(gb), px = new Int16Array(xb), py = new Int16Array(yb);
  const at = (x, y) => { // ground height at a point
    const k = clamp((x - m.x0) / m.cell - .5, 0, m.nx - 1.01), j = clamp((m.y1 - y) / m.cell - .5, 0, m.ny - 1.01), a = k | 0, b = j | 0, u = k - a, v = j - b, i = b * m.nx + a;
    return ((hgt[i] * (1 - u) + hgt[i + 1] * u) * (1 - v) + (hgt[i + m.nx] * (1 - u) + hgt[i + m.nx + 1] * u) * v) / 2;
  };
  const cellAt = (x, y) => clamp(Math.floor((m.y1 - y) / m.cell), 0, m.ny - 1) * m.nx + clamp(Math.floor((x - m.x0) / m.cell), 0, m.nx - 1);

  // ---- shared light: a soft lamp from the upper left, up to three firework flashes, and a pool of light around what you are looking at
  const U = {
    time: { value: 0 }, eye: { value: new THREE.Vector3() }, pool: { value: new THREE.Vector4(0, 0, 5200, 1) }, hide: { value: new THREE.Vector3(0, 0, -1) }, street: { value: 0 }, gain: { value: 1 },
    flashP: { value: [0, 1, 2].map(() => new THREE.Vector3(0, 300, 0)) }, flashC: { value: [0, 1, 2].map(() => new THREE.Color(0, 0, 0)) }
  };
  const LIGHT = `uniform float time, street, gain; uniform vec3 eye, flashP[3], flashC[3]; uniform vec4 pool;
    const vec3 LAMP = vec3(-.623, .623, -.472), PLUM = vec3(.082, .051, .11);
    float poolAt(vec2 p){ float d = length(p - pool.xy) / pool.z; return mix(1., (.34 + .66 * exp(-d * d)) * gain, pool.w); }
    vec3 flashes(vec3 p, vec3 n){ vec3 s = vec3(0.); for (int i = 0; i < 3; i++) { vec3 d = flashP[i] - p; float q = length(d); s += flashC[i] * (max(dot(n, d / q), 0.) * .8 + .2) / (1. + q * q / 420000.); } return s; }
    vec3 air(vec3 c, float d, float far){ return mix(c, mix(PLUM, vec3(.2, .11, .17), street), (1. - exp(-d * d / (far * far))) * .82); }
  `;
  const FAR = 'mix(21000., 9000., street)';
  const geo = (attrs, index) => { const g = new THREE.BufferGeometry(); for (const k in attrs) g.setAttribute(k, attrs[k]); if (index) g.setIndex(new THREE.BufferAttribute(index, 1)); return g; };
  const sc = new THREE.Scene(), still = new THREE.Group(), root = new THREE.Group(); sc.add(still, root); // root is drawn a second time upside down for the water
  const add = (g, mt, to = still, order = 0) => { const e = new THREE.Mesh(g, mt); e.frustumCulled = false; e.renderOrder = order; to.add(e); return e; };
  const ORG = { value: new THREE.Vector4(m.x0, -m.y1, m.w, m.h) };

  // ---- ground
  {
    const pos = new Float32Array(N * 3), ix = new Uint32Array((m.nx - 1) * (m.ny - 1) * 6); let q = 0;
    for (let j = 0, i = 0; j < m.ny; j++) for (let k = 0; k < m.nx; k++, i++) {
      pos[i * 3] = m.x0 + (k == 0 ? 0 : k == m.nx - 1 ? m.w : (k + .5) * m.cell); pos[i * 3 + 1] = hgt[i] / 2; pos[i * 3 + 2] = -(m.y1 - (j == 0 ? 0 : j == m.ny - 1 ? m.h : (j + .5) * m.cell));
    }
    for (let j = 0; j < m.ny - 1; j++) for (let k = 0; k < m.nx - 1; k++) { const a = j * m.nx + k; if (!(hgt[a] | hgt[a + 1] | hgt[a + m.nx] | hgt[a + m.nx + 1])) continue; ix.set([a, a + m.nx, a + 1, a + 1, a + m.nx, a + m.nx + 1], q); q += 6; }
    const g = geo({ position: new THREE.BufferAttribute(pos, 3) }, ix.slice(0, q)); g.computeVertexNormals();
    add(g, new THREE.ShaderMaterial({
      transparent: true, uniforms: { ...U, shore: { value: shore }, streets: { value: streets }, green: { value: green }, sees: { value: sees }, shade: { value: shade }, org: ORG },
      vertexShader: 'varying vec3 w, n; void main(){ w = position; n = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `precision highp float; varying vec3 w, n; uniform sampler2D shore, streets, green, sees, shade; uniform vec4 org;` + LIGHT + `
      void main(){
        vec2 q = (w.xz - org.xy) / org.zw; float s = (texture2D(shore, q).r * 255. - 128.) / 4., fw = max(fwidth(s), .4), a = smoothstep(-fw, fw, s); if (a < .02) discard;
        vec3 nn = normalize(n); float g = texture2D(green, q).r, sh = texture2D(shade, q).r, st = texture2D(streets, q).r, see = texture2D(sees, q).r, d = distance(eye, w);
        vec3 card = mix(vec3(.42, .33, .36), vec3(.24, .31, .27), smoothstep(.12, .7, g));
        float c = w.y / 8., f = fwidth(c), line = 1. - smoothstep(0., max(f * 1.4, .05), abs(fract(c + .5) - .5)); card *= 1. - line * .2 * (1. - smoothstep(.15, .5, f)); // stepped like layers of card
        float lit = .4 + .88 * max(dot(nn, LAMP), 0.); lit *= mix(1., .55, street); vec3 col = card * lit * sh * mix(vec3(1.), vec3(.72, .7, 1.05), .35) * poolAt(w.xz);
        col += card * flashes(w, nn) * sh;
        col += vec3(1., .56, .24) * (st * st * .5 + st * .42) * mix(1., .16, street) * mix(.75, 1., sh) * mix(.55, 1., poolAt(w.xz)); // streets
        col += vec3(1., .2, .3) * see * (.2 + .1 * sin(time * 1.4 - length(w.xz) * .004)); // public land that can see the Bridge
        col += vec3(.5, .38, .42) * (1. - smoothstep(1., 9., s)) * .16;
        gl_FragColor = vec4(air(col, d, ${FAR}), a);
      }`
    }), still, 2);
  }

  // ---- buildings: real outlines, extruded. Most visible first, so fewer can be drawn when needed
  const n = m.n, P = m.pts, va = new Int16Array(P * 8), vb = new Int16Array(P * 8), tri = new Uint32Array(P * 6 + (P - 2 * n) * 3), cut = new Uint32Array(n + 1), shape = []; let q = 0;
  for (let i = 0, p = 0, x = 0, y = 0; i < n; i++) {
    const c = count[i], s = p * 2, seed = (i * 7919) % 30011; let mx = 0, my = 0; shape.length = 0;
    for (let k = 0; k < c; k++) { x = (x + px[p + k]) << 16 >> 16; y = (y + py[p + k]) << 16 >> 16; mx += x; /* steps were stored in 16 bits and wrap round */ my += y; shape.push(new THREE.Vector2(x, y)); va.set([x, y, 0, base[i], x, y, high[i], base[i]], (p + k) * 8); }
    mx = Math.round(mx / c / 4); my = Math.round(my / c / 4);
    for (let k = 0; k < c; k++) vb.set([mx, my, high[i], seed, mx, my, high[i], seed], (p + k) * 8);
    for (let k = 0; k < c; k++) { const a = s + k * 2, b = s + (k + 1) % c * 2; tri[q++] = a; tri[q++] = b; tri[q++] = a + 1; tri[q++] = b; tri[q++] = b + 1; tri[q++] = a + 1; }
    for (const f of THREE.ShapeUtils.triangulateShape(shape, [])) { tri[q++] = s + f[0] * 2 + 1; tri[q++] = s + f[1] * 2 + 1; tri[q++] = s + f[2] * 2 + 1; }
    cut[i + 1] = q; p += c;
  }
  const bg = geo({ a: new THREE.BufferAttribute(va, 4), b: new THREE.BufferAttribute(vb, 4) }, tri.slice(0, q)), DRAW = cut[small ? Math.round(n * .62) : n], MIRROR = cut[small ? 2200 : 7000];
  add(bg, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: U,
    vertexShader: `attribute vec4 a, b; uniform vec3 hide, eye; varying vec3 w, v, e; varying vec2 c;
    void main(){ float top = a.z / 10., g = a.w / 10.; w = vec3(a.x / 4., g - (top > 0. ? 0. : 3.) + top, -a.y / 4.); v = vec3(top, b.z / 10., b.w); e = w - eye; c = w.xz - vec2(b.x, -b.y); // small numbers near the viewer keep the windows sharp
      vec3 p = distance(b.xy, hide.xy) < hide.z ? vec3(0., -50., 0.) : w; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `precision highp float; varying vec3 w, v, e; varying vec2 c;` + LIGHT + `
    float h1(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main(){
      vec3 n = normalize(cross(dFdx(e), dFdy(e))), to = -e; float d = length(to); if (dot(n, to) < 0.) n = -n;
      float seed = floor(v.z + .5), tall = smoothstep(18., 70., v.y), r = h1(vec2(seed, 3.)), p0 = poolAt(w.xz); vec3 card = mix(vec3(.93, .82, .7), vec3(.82, .74, .74), r) * (.86 + .14 * h1(vec2(seed, 9.)));
      float up = smoothstep(0., 14., v.x), lit = .33 + .6 * max(dot(n, LAMP), 0.) + (n.y > .5 ? .1 : 0.);
      lit *= mix(1., .42, street); vec3 col = card * lit * mix(.5, 1., up) * mix(vec3(1.), vec3(.74, .7, 1.04), .3) * p0 + card * flashes(w, n) * .8;
      if (n.y < .5) { // walls: street glow at the foot, then rows of windows, some of them lit
        col += vec3(1., .5, .22) * (1. - up) * .1;
        vec2 t = normalize(vec2(-n.z, n.x) + 1e-5), g = vec2(dot(c, floor(t * 256. + .5) / 256.) / mix(3.4, 2.6, tall), v.x / 3.3), id = floor(g), f = fract(g), fw = fwidth(g), q = fw * .7 + .02;
        float share = mix(.26, .42, tall) * (.35 + 1.5 * r), row = step(.88, h1(vec2(id.y, seed))) * tall, on = max(step(1. - share, h1(id + seed)), row * step(.25, h1(id * 1.7 + seed)));
        float pane = smoothstep(.16 - q.x, .16 + q.x, f.x) * (1. - smoothstep(.84 - q.x, .84 + q.x, f.x)) * smoothstep(.24 - q.y, .24 + q.y, f.y) * (1. - smoothstep(.78 - q.y, .78 + q.y, f.y)), far = smoothstep(.28, .85, max(fw.x, fw.y));
        float tone = h1(id + seed * 1.3), glow = mix(on * pane * (.65 + .7 * tone), (share * .5 + row * .2) * mix(1., .75, street), far); vec3 warm = mix(vec3(1., .66, .34), tone > .86 ? vec3(.75, .86, 1.) : vec3(1., .82, .58), tone);
        col *= 1. - pane * .32 * (1. - far); col += mix(warm, vec3(1., .72, .44), far) * glow * 1.7 * step(v.x, v.y - .6) * mix(.6, 1., p0);
      }
      gl_FragColor = vec4(air(col, d, ${FAR}), 1.);
    }`
  }), root, 1);
  bg.setDrawRange(0, DRAW);

  // ---- little round model trees
  let trees;
  {
    const pt = [], rr = []; let s = 1; const R = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < N; i++) if (tree[i] > 34 && land[i]) for (let k = 0; k < (small ? 1 : 2); k++) if (R() < tree[i] / 110) { const x = m.x0 + (i % m.nx + R()) * m.cell, y = m.y1 - ((i / m.nx | 0) + R()) * m.cell, r = 2.6 + tree[i] * .024 + R() * 1.6; pt.push(x, at(x, y) + r * .9, -y); rr.push(r); }
    trees = new THREE.Points(geo({ position: new THREE.Float32BufferAttribute(pt, 3), r: new THREE.Float32BufferAttribute(rr, 1) }), new THREE.ShaderMaterial({
      uniforms: { ...U, ph: { value: 900 } },
      vertexShader: `attribute float r; uniform float ph; uniform vec3 hide; varying vec3 w; varying float k;
      void main(){ w = position; k = fract(r * 7.3); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); float z = r * ph * projectionMatrix[1][1] / gl_Position.w; gl_PointSize = clamp(z, 1., 90.);
        if (z < 1.2 || distance(position.xz, vec2(hide.x, -hide.y)) < hide.z * .7) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: 'precision highp float; varying vec3 w; varying float k;' + LIGHT + `
      void main(){ vec2 p = gl_PointCoord * 2. - 1.; if (dot(p, p) > 1.) discard; vec3 n = normalize(vec3(p.x * .7, .55 - p.y, .5)); float l = .16 + .6 * max(0., dot(vec3(-.62, .72, .31), n)); vec3 c = mix(vec3(.2, .3, .25), vec3(.34, .38, .28), k);
        gl_FragColor = vec4(air(c * l * poolAt(w.xz) + c * flashes(w, vec3(0., 1., 0.)), distance(eye, w), ${FAR}), 1.); }`
    })); trees.frustumCulled = false; trees.renderOrder = 1; still.add(trees);
  }

  // ---- harbour: dark glossy resin that mirrors the model
  const mirror = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType }), res = { value: new THREE.Vector2(1, 1) };
  const sea = add(new THREE.PlaneGeometry(m.w, m.h), new THREE.ShaderMaterial({
    uniforms: { ...U, mir: { value: mirror.texture }, res, shore: { value: shore }, org: ORG },
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `precision highp float; varying vec3 w; uniform sampler2D mir, shore; uniform vec2 res; uniform vec4 org;` + LIGHT + `
    float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + 1.), f.x), f.y); }
    void main(){
      vec3 to = eye - w; float d = length(to), low = 1. - clamp(to.y / d, 0., 1.), near = exp(-d / 2600.); vec2 p = w.xz; float a = ns(p / 34. + time * .16), b = ns(p.yx / 13. - time * .22), c = ns(p / 5. + time * .3);
      vec2 rip = (vec2(a, b) - .5) * 1.1 + (vec2(b, c) - .5) * near, uv = gl_FragCoord.xy / res, sp = vec2(.0035, .012 + .03 * low); vec3 r = vec3(0.); float tot = 0.;
      for (int i = 0; i < 6; i++) { float f = float(i), k = exp(-f * .34); r += min(texture2D(mir, uv + rip * sp * (.5 + f * .45) + vec2(0., -f * .0055 * low)).rgb, vec3(3.)) * k; tot += k; } r /= tot;
      float fres = .22 + .78 * pow(low, 2.4); vec3 col = mix(vec3(.036, .045, .07), vec3(.075, .07, .11), a * .6 + low * .3) * mix(.6, 1.15, poolAt(p)); col += r * fres * 1.15;
      vec3 n = normalize(vec3(rip.x * .35, 1., rip.y * .35)); for (int i = 0; i < 3; i++) { vec3 l = flashP[i] - w; float q = length(l); l /= q; col += flashC[i] * (pow(max(dot(reflect(-l, n), to / d), 0.), 60.) * .8 + .03) / (1. + q * q / 2600000.); }
      float s = (texture2D(shore, (p - org.xy) / org.zw).r * 255. - 128.) / 4.; col += vec3(1., .55, .32) * smoothstep(-26., -1., s) * (.045 + .05 * a);
      gl_FragColor = vec4(air(col, d, ${FAR}), 1.);
    }`
  }), still, 0);
  sea.rotation.x = -Math.PI / 2; sea.position.set(m.x0 + m.w / 2, .2, -(m.y1 - m.h / 2));

  // ---- the block the model sits on, with a title on its front edge
  {
    const D = 420, cv = document.createElement('canvas'); cv.width = 2048; cv.height = 64;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.font = '600 38px "Schibsted Grotesk", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Sydney Harbour, New Year’s Eve 2026', 1024, 34);
    const t = new THREE.CanvasTexture(cv), pos = [], edge = [], front = [], ix = [], X = k => m.x0 + (k <= 0 ? 0 : k >= m.nx - 1 ? m.w : (k + .5) * m.cell), Y = j => m.y1 - (j <= 0 ? 0 : j >= m.ny - 1 ? m.h : (j + .5) * m.cell), hh = (k, j) => hgt[j * m.nx + k] / 2; t.anisotropy = 8;
    const side = (cnt, f, face) => { for (let i = 0; i < cnt; i++) { const [x, y, h] = f(i), o = pos.length / 3; pos.push(x, Math.max(h, .3), -y, x, -D, -y); edge.push(0, 1); front.push(face, face); if (i) ix.push(o - 2, o - 1, o, o, o - 1, o + 1); } };
    side(m.nx, k => [X(k), m.y1 - m.h, hh(k, m.ny - 1)], 1); side(m.nx, k => [X(k), m.y1, hh(k, 0)], 0); side(m.ny, j => [m.x0, Y(j), hh(0, j)], 0); side(m.ny, j => [m.x0 + m.w, Y(j), hh(m.nx - 1, j)], 0);
    add(geo({ position: new THREE.Float32BufferAttribute(pos, 3), e: new THREE.Float32BufferAttribute(edge, 1), q: new THREE.Float32BufferAttribute(front, 1) }, new Uint32Array(ix)), new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...U, tx: { value: t } },
      vertexShader: 'attribute float e, q; varying float fr; varying vec3 w; void main(){ fr = q; w = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: `precision highp float; varying float fr; varying vec3 w; uniform sampler2D tx;` + LIGHT + `
      void main(){ float y = -w.y; vec3 c = mix(vec3(.2, .13, .17), vec3(.1, .062, .12), smoothstep(-20., 420., y)) * (.5 + .5 * poolAt(w.xz * .55)); c += vec3(1., .62, .46) * .34 * exp(-max(y, 0.) / 9.);
        if (fr > .5) { float s = (w.x - ${(m.x0 + m.w / 2).toFixed(1)}) / 7600. + .5, v = (y - 90.) / 237.; if (s > 0. && s < 1. && v > 0. && v < 1.) c = mix(c, vec3(.8, .7, .64), texture2D(tx, vec2(s, 1. - v)).r); }
        gl_FragColor = vec4(air(c, distance(eye, w), 30000.), 1.); }`
    }));
  }

  // ---- background: a dark room around the model, or the night sky when you stand at a spot
  add(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: U,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `precision highp float; varying vec3 d;` + LIGHT + `
    float h(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    void main(){ vec3 q = normalize(d), room = mix(vec3(.052, .03, .07), vec3(.15, .085, .15), smoothstep(-.75, .25, q.y)); float e = max(q.y, 0.); vec3 sky = mix(vec3(.2, .11, .17), vec3(.052, .04, .1), 1. - exp(-e * 5.));
      vec3 g = floor(q * 190.), f = fract(q * 190.) - .5; sky += vec3(.95, .9, 1.) * step(.9972, h(g)) * (1. - smoothstep(0., .34, length(f))) * smoothstep(.06, .4, e) * .75;
      vec3 fl = vec3(0.); for (int i = 0; i < 3; i++) fl += flashC[i] * pow(max(dot(q, normalize(flashP[i] - eye)), 0.), 9.) * .035; gl_FragColor = vec4(mix(room, sky, street) + fl, 1.); }`
  }), still, -5);

  // ---- landmarks and fireworks (their own files)
  const lm = window.Landmarks ? Landmarks(THREE) : null; if (lm) root.add(lm.group);
  const fw = window.Fireworks ? Fireworks(THREE, { calm, small }) : null; if (fw) { fw.object.renderOrder = 6; root.add(fw.object); }

  // ---- a beam of light on every spot: taller means a better score
  const MAXB = 120, bi = new THREE.InstancedBufferGeometry(), BP = new THREE.InstancedBufferAttribute(new Float32Array(MAXB * 4), 4), BK = new THREE.InstancedBufferAttribute(new Float32Array(MAXB * 4), 4);
  bi.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); bi.setIndex([0, 1, 2, 0, 2, 3]); bi.setAttribute('p', BP); bi.setAttribute('k', BK); bi.instanceCount = 0;
  const bu = { ...U, rise: { value: calm ? 1 : 0 }, scale: { value: 1 } }; // p = x, height, z, beam length. k = red, green, blue, chosen
  const glowMat = (vs, fs) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: bu, vertexShader: 'attribute vec4 p, k; uniform float rise, scale; uniform vec3 eye; varying vec2 u; varying vec4 c; void main(){ c = k;' + vs + '}', fragmentShader: 'precision highp float; varying vec2 u; varying vec4 c; uniform float time;' + fs });
  const beams = add(bi, glowMat(`u = position.xy; float L = p.w * scale * rise, d = distance(eye, p.xyz), r = max(d * .0046, 2.) * (1. + k.w * .7); vec3 to = normalize(vec3(eye.x - p.x, 0., eye.z - p.z)), s = vec3(to.z, 0., -to.x); gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xyz + s * position.x * r + vec3(0., position.y * L, 0.), 1.);`,
    `void main(){ float x = abs(u.x), core = exp(-x * x * 60.), halo = exp(-x * x * 7.) * (1. - x), y = mix(.35, 1., u.y), cap = smoothstep(.93, 1., u.y) * .8; gl_FragColor = vec4((c.rgb * (halo * .38 + core * (.9 + cap)) * (1. + c.w * .7) + vec3(1., .85, .75) * core * .34 * min(1., c.r * c.r)) * y, 1.); }`), root, 4);
  const rings = add(bi, glowMat(`u = position.xy * vec2(1., 2.) - vec2(0., 1.); float d = distance(eye, p.xyz), r = max(d * .013, 14.) * (1. + k.w * .9); gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xyz + vec3(u.x, 0., u.y) * r + vec3(0., 3. + d * .0012, 0.), 1.); gl_Position.z -= .0006 * gl_Position.w;`,
    `void main(){ float r = length(u); if (r > 1.) discard; float w = fract(time * .45), ring = c.w * exp(-pow(abs(r - w) * 14., 2.)) * (1. - w); gl_FragColor = vec4(c.rgb * (exp(-r * r * 7.) * .75 + ring * .9) * (1. - r), 1.); }`), root, 3);
  const beamLen = s => 90 + 1750 * Math.pow(s / 100, 1.9), TINT = { walk: [1, .3, .19], ticket: [.36, .8, .86], shut: [.36, .3, .4], none: [.3, .26, .34] };

  // ---- sight line from the chosen spot to the Bridge
  const ln = add(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { time: U.time, len: { value: 1 } },
    vertexShader: 'varying float y; void main(){ y = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'precision highp float; varying float y; uniform float time, len; void main(){ float d = fract(y * len / 260. - time * .5); gl_FragColor = vec4(vec3(1., .56, .6) * (.34 + .6 * smoothstep(.55, 1., d)), 1.); }'
  }), still, 5); ln.visible = false;

  // ---- camera. controls.js reads the mouse, trackpad, fingers and keys
  const cam = new THREE.PerspectiveCamera(36, 1, 20, 60000), el = rn.domElement, ct = { target: new THREE.Vector3() };
  let fly = null, want = null, slide = null, clean = false, cur = null, look = null, film = null, inset = [0, 0], prevT = 0, pins = [], scale = 1, slow = 0, bad = 0, cutAt = 0, full = 1, enough = false, dead = false, W = 0, H = 0;
  // a view is: target, compass angle, tilt from straight down, distance
  const view = () => { const d = cam.position.clone().sub(ct.target), r = d.length(); return { x: ct.target.x, y: ct.target.y, z: ct.target.z, a: Math.atan2(d.x, d.z), p: Math.acos(clamp(d.y / r, -1, 1)), r }; };
  const place = v => { ct.target.set(v.x, v.y, v.z); cam.position.set(v.x + Math.sin(v.p) * Math.sin(v.a) * v.r, v.y + Math.cos(v.p) * v.r, v.z + Math.sin(v.p) * Math.cos(v.a) * v.r); cam.lookAt(ct.target); };
  const go = (to, secs = 1.9, keep = false) => {
    want = slide = null;
    const a = view(), b = { ...a, ...to }; let t = (b.a - a.a) % (2 * Math.PI); if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; b.a = a.a + t; // turn the short way
    if (calm) { place(b); fly = null; return; }
    if (b.p < .03) b.p = .03;
    const hop = Math.hypot(b.x - a.x, b.z - a.z); fly = { a, b, t: 0, s: secs * clamp(.7 + hop / 7000, .7, 1.5), lift: clamp(hop / Math.max(a.r, b.r) * .22, 0, .5), keep };
  };
  const HOME = () => (cam.aspect < 1 ? { x: -350, y: 0, z: -500, a: -.12, p: .8, r: 12900 * clamp(1.5 / cam.aspect, 1, 1.9) } : { x: 250, y: 0, z: 150, a: -.2, p: .9, r: 12900 * clamp(1.5 / cam.aspect, 1, 1.75) });
  const stopFilm = () => { if (!film) return; const f = film; film = null; if (f.done) f.done(); };

  // where the hand wants the camera; every frame the real one glides there
  const ghost = new THREE.PerspectiveCamera(), hitV = new THREE.Vector3(), posed = v => { ghost.position.set(v.x + Math.sin(v.p) * Math.sin(v.a) * v.r, v.y + Math.cos(v.p) * v.r, v.z + Math.sin(v.p) * Math.cos(v.a) * v.r); ghost.up.set(0, 1, 0); ghost.lookAt(v.x, v.y, v.z); ghost.updateMatrixWorld(true); ghost.projectionMatrix.copy(cam.projectionMatrix); ghost.projectionMatrixInverse.copy(cam.projectionMatrixInverse); };
  const ground = (x, y) => { hitV.set(x / W * 2 - 1, 1 - y / H * 2, .5).unproject(ghost).sub(ghost.position).normalize(); const t = Math.min(ghost.position.y / Math.max(-hitV.y, .04), want.r * 2.6); return [ghost.position.x + hitV.x * t, ghost.position.z + hitV.z * t]; };
  const hand = () => { if (!want) { want = view(); fly = null; } want.y = 0; return want; };
  const bound = () => { want.x = clamp(want.x, -6000, 7600); want.z = clamp(want.z, -4900, 6200); want.p = clamp(want.p, .03, 1.46); want.r = clamp(want.r, 260, 25000); };
  const shift = (x0, y0, x1, y1) => { hand(); posed(want); const a = ground(x0, y0), b = ground(x1, y1), m = want.r * .8; want.x += clamp(a[0] - b[0], -m, m); want.z += clamp(a[1] - b[1], -m, m); bound(); };
  const gaze = (dx, dy) => { const k = look.f / H / 57.3; look.y += dx * k; look.p = clamp(look.p - dy * k, -.4, .9); aim(); };
  const to = {
    start: kind => { if (film) { stopFilm(); return false; } if (fly && fly.keep) return false; if (kind !== 'press') { slide = null; if (fly && !look) { fly = null; } } return true; },
    grab: (x0, y0, x1, y1) => look ? gaze(x0 - x1, y0 - y1) : shift(x0, y0, x1, y1),
    swipe: (dx, dy) => { if (look) return gaze(dx, dy); const x = W / 2 - inset[0], y = H * .56 - inset[1]; shift(x, y, x - dx, y - dy); },
    zoom: (f, x, y) => { if (look) return lookZoom(f); hand(); posed(want); const [gx, gz] = ground(x, y), r = want.r, k = clamp(r * f, 260, 25000) / r; want.x = gx + (want.x - gx) * k; want.z = gz + (want.z - gz) * k; want.r = r * k; bound(); },
    orbit: (a, p) => { if (look) return gaze(-a * 190, p * 190); hand(); want.a += a; want.p += p; bound(); },
    tap: (x, y) => { // a tap on a beam counts as a tap on its number
      if (look || film || clean) return; let best = null, bd = small ? 18 : 12;
      for (const p of pins) { const h = Math.max(at(p.r.x, p.r.y), 1), a = proj(V(p.r.x, p.r.y, h)), b = proj(V(p.r.x, p.r.y, h + p.len * bu.scale.value * bu.rise.value)); if (!a || !b) continue; const u = b[0] - a[0], v = b[1] - a[1], k = clamp(((x - a[0]) * u + (y - a[1]) * v) / (u * u + v * v || 1), 0, 1), d = Math.hypot(a[0] + u * k - x, a[1] + v * k - y); if (d < bd) { bd = d; best = p.r; } }
      if (best) onPick(best);
    },
    fling: (x, y) => { if (!calm && Math.hypot(x, y) > 180) slide = { x: clamp(x, -3200, 3200), y: clamp(y, -3200, 3200) }; }
  };
  const pads = window.MapControls(box, to, { onPad });
  const select = r => {
    cur = r; paint(); ln.visible = !!r && !look && !clean; if (!r) return;
    const a = V(r.x, r.y, Math.max(r.z, 0) + 6), d = V(0, 0, 118), v = d.clone().sub(a), l = v.length(); ln.position.copy(a).add(d).multiplyScalar(.5); ln.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); ln.userData.l = ln.material.uniforms.len.value = l;
  };
  const pick = (r, move = true) => {
    select(r); if (!move) return; stopFilm(); leave();
    const d = Math.hypot(r.x, r.y), fx = -r.x / d, fy = -r.y / d, k = Math.min(d * .42, 1500); // look past the spot towards the Bridge
    go({ x: r.x + fx * k, y: 0, z: -(r.y + fy * k), a: Math.atan2(-fx, fy) + .34, p: 1.06, r: (1500 + d * .62) * Math.max(1, 1.25 / cam.aspect) });
  };
  const home = keep => { stopFilm(); leave(); go(HOME(), 2.2, keep === true); };
  const zoomBy = f => { if (look) return lookZoom(f); stopFilm(); go({ r: clamp((want || (fly ? fly.b : view())).r * f, 280, 25000) }, .7); }, turn = a => { stopFilm(); go({ a: (want || (fly ? fly.b : view())).a + a }, 1.1); };
  const tilt = () => { stopFilm(); go({ p: view().p > .55 ? .12 : 1.12 }, 1.2); }, north = () => { if (look) { look.y = Math.atan2(-cam.position.x, cam.position.z); look.p = .06; return aim(); } stopFilm(); go({ a: 0 }, 1); };

  // stand at the spot and look at the Bridge
  const aim = () => cam.lookAt(cam.position.x + Math.sin(look.y) * Math.cos(look.p), cam.position.y + Math.sin(look.p), cam.position.z - Math.cos(look.y) * Math.cos(look.p));
  const lens = () => { cam.near = look ? 3 : 20; frameUp(); }, lookZoom = f => { look.f = clamp(look.f * f, 5, 70); lens(); };
  // how far you can see from a point in a straight line before a building, a landmark or a hill is in the way
  const eyes = new Map(), caster = new THREE.Raycaster(), free = (x, y, h, tx, ty, th, far) => {
    const L = Math.hypot(tx - x, ty - y), ux = (tx - x) / L, uy = (ty - y) / L, up = (th - h) / L; let best = Math.min(L, far);
    for (let d = 20; d < best; d += 10) if (at(x + ux * d, y + uy * d) > h + up * d) { best = d; break; }
    for (let i = 0, p = 0; i < n; p += count[i++]) {
      const o = p * 8, dx = vb[o] - x, dy = vb[o + 1] - y, al = dx * ux + dy * uy; if (al < -150 || al > best + 150 || Math.abs(dx * uy - dy * ux) > 220) continue;
      const roof = (base[i] + high[i]) / 10; if (Math.hypot(dx, dy) < 48 || roof < h + up * Math.max(0, al) || Math.hypot(vb[o] - tx, vb[o + 1] - ty) < 50) continue;
      let cross = 0; for (let k = 0, c = count[i]; k < c; k++) {
        const a = (p + k) * 8, b = (p + (k + 1) % c) * 8, ax = va[a] / 4 - x, ay = va[a + 1] / 4 - y, ex = va[b] / 4 - x - ax, ey = va[b + 1] / 4 - y - ay, q = ux * ey - uy * ex; if (Math.abs(q) < 1e-6) continue;
        const d = (ax * ey - ay * ex) / q, s = (ax * uy - ay * ux) / q; if (d > 0 && s >= 0 && s < 1) { cross++; if (d < best && roof > h + up * d) best = d; }
      }
      if (cross % 2 && roof > h - 1) return 0; // standing inside it
    }
    if (lm && far < 1000) { caster.set(V(x, y, h), V(ux, uy, up).normalize()); caster.far = best; lm.group.updateMatrixWorld(true); for (const c of lm.group.children) if (c.isMesh) { const hit = caster.intersectObject(c)[0]; if (hit) best = Math.min(best, hit.distance); } }
    return best;
  };
  // Map points can sit against a wall. Where the spot is known to have a view, step to the nearest clear place.
  const eyeFor = r => {
    if (eyes.has(r)) return eyes.get(r);
    const h0 = (x, y) => Math.max(at(x, y), 1.5) + 8 + tree[cellAt(r.x, r.y)] * .05, first = [r.x, r.y, h0(r.x, r.y)]; let best = first;
    if (r.v < 5 && free(...best, 0, 0, 60, 70) < 60) { near: for (const k of [20, 40, 60, 90, 120]) for (let j = 0; j < 12; j++) { const x = r.x + Math.cos(j * Math.PI / 6) * k, y = r.y + Math.sin(j * Math.PI / 6) * k, h = h0(x, y); if (land[cellAt(x, y)] && free(x, y, h, 0, 0, 60, 200) >= 90) { best = [x, y, h]; break near; } } }
    if (r.v >= 5) { const D = Math.hypot(r.x, r.y), want = Math.min(170, D * .55), ok = (x, y, h) => { const d = Math.hypot(x, y), s = Math.min(60, d * .12); return free(x, y, h, 0, 0, 60, 200) >= want && free(x, y, h, -y / d * s, x / d * s, 45, 200) >= want * .6 && free(x, y, h, y / d * s, -x / d * s, 45, 200) >= want * .6; };
      find: for (const up of [0, 6]) for (const k of [0, 25, 50, 75, 100, 130]) for (let j = 0; j < (k ? 12 : 1); j++) { const x = r.x + Math.cos(j * Math.PI / 6) * k, y = r.y + Math.sin(j * Math.PI / 6) * k; if (k && !land[cellAt(x, y)]) continue; const h = h0(x, y) + up; if (ok(x, y, h)) { best = [x, y, h]; break find; } } }
    eyes.set(r, best); return best;
  };
  const stand = r => {
    stopFilm(); const back = look ? look.back : want || (fly ? fly.b : view()), d = Math.hypot(r.x, r.y); fly = want = slide = null;
    const [ex, ey, eh] = eyeFor(r); look = { back, y: Math.atan2(-ex, -ey), p: .06, f: clamp(1250 / d * 57.3 * 1.1, 16, 46) }; ln.visible = false;
    cam.position.copy(V(ex, ey, eh)); U.hide.value.set(ex, ey, 48);
    marks.forEach((p, i) => { const [tx, ty, th] = i ? [430, -505, 60] : [0, 0, 120]; p.hid = free(ex, ey, eh, tx, ty, th, 1e5) < Math.hypot(tx - ex, ty - ey) - 130; }); // no name on a wall that hides the place
    lens(); aim();
  };
  function leave() { if (!look) return; const b = look.back; look = null; ln.visible = !!cur && !clean; U.hide.value.z = -1; lens(); place(b); }

  // films: the opening flight, and the midnight show. Each key is [camera x, y, h], [target x, y, h]
  const path = (keys, secs, done) => { const c = i => new THREE.CatmullRomCurve3(keys.map(k => V(...k[i])), false, 'centripetal'); film = { P: c(0), Q: c(1), t: 0, s: secs, done }; frameUp(); };
  const intro = done => {
    const h = HOME(); place(h); const e = cam.position; if (calm) return done(); ln.visible = false;
    path([[[2350, -620, 38], [0, 0, 70]], [[1150, -330, 95], [0, -20, 80]], [[560, 900, 330], [60, -300, 60]], [[-2300, 900, 1500], [100, -700, 20]], [[e.x * .6 - 900, -e.z * .62, e.y * .5], [200, -900, 0]], [[e.x, -e.z, e.y], [h.x, -h.z, 0]]], 8.5, () => { ln.visible = !!cur && !clean; frameUp(); done(); });
  };
  const show = done => {
    if (!fw) return; leave(); const back = want || (fly ? fly.b : view()); fly = want = slide = null; ln.visible = false; fw.show(U.time.value);
    const end = () => { fw.stop(); fw.idle(true); ln.visible = !!cur && !clean; frameUp(); go(back, 2, true); done(); };
    if (calm) { place({ x: 0, y: 120, z: 0, a: 1.15, p: 1.36, r: 2300 }); film = { hold: true, t: 0, s: 33.5, done: end }; return frameUp(); }
    path([[[1330, -470, 9], [60, -60, 95]], [[1130, -330, 11], [20, -20, 125]], [[960, -180, 26], [0, 0, 150]], [[1180, -330, 120], [0, 0, 165]], [[1750, -560, 330], [0, -20, 170]], [[2500, -700, 640], [-60, -60, 140]]], 33.5, end);
  };

  // ---- pins: the number floats at the top of its beam
  const label = (t, v) => { const e = document.createElement('span'); e.className = 'pin land'; e.textContent = t; pinsEl.append(e); return { e, v }; }, marks = [label('Harbour Bridge', V(0, 0, 160)), label('Opera House', V(430, -500, 92))];
  function paint() {
    pins.forEach((p, i) => { const r = p.r, t = p.t, c = r.g == 'walk' ? heatColour(t).map(v => Math.pow(v / 255, 1.7)) : TINT[r.g], on = r === cur ? 1 : 0, dim = (r.g == 'walk' ? .5 + .95 * t * t : .8) * (on ? 1.05 : 1); BP.array.set([r.x, Math.max(at(r.x, r.y), 1), -r.y, p.len], i * 4); BK.array.set([c[0] * dim, c[1] * dim, c[2] * dim, on], i * 4); });
    bi.instanceCount = pins.length; BP.needsUpdate = BK.needsUpdate = true;
  }
  const setPins = list => { // list of { r: spot, i: rank, s: score, t: colour 0-1, u: may be shut }
    const keep = new Map(pins.map(p => [p.r, p]));
    pins = list.map(({ r, i, s, t = 1, u }) => {
      let p = keep.get(r); keep.delete(r); if (!p) { const e = document.createElement('button'); e.type = 'button'; e.tabIndex = -1; e.onclick = () => onPick(r); pinsEl.append(e); p = { e, r, len: 0 }; }
      const off = r.g == 'shut' || r.g == 'none'; p.i = i; p.t = t; p.to = beamLen(off ? s * .45 : u ? s * .6 : s); if (calm || !p.len) p.len = p.to; p.on = p.dot = null; p.e.className = 'pin' + (off ? ' off' : r.g == 'ticket' ? ' tix' : ''); p.e.textContent = i; p.e.setAttribute('aria-label', i + '. ' + r.n + ', score ' + s + ' out of 100. ' + r.e); p.e.style.zIndex = 200 - i; const c = r.g == 'walk' ? heatColour(t) : null; p.e.style.setProperty('--c', c ? `rgb(${c.map(Math.round)})` : ''); p.e.style.setProperty('--on', c && t < .5 ? '#fff4ea' : ''); return p;
    });
    keep.forEach(p => p.e.remove()); paint();
  };

  const post = Post(THREE, rn, small);
  function size() {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; W = w; H = h;
    const dpr = Math.min(devicePixelRatio || 1, small ? 1.75 : 2) * scale, a = Math.round(w * dpr), b = Math.round(h * dpr);
    rn.setPixelRatio(dpr); rn.setSize(w, h); post.size(a, b); mirror.setSize(Math.max(2, a >> 1), Math.max(2, b >> 1)); res.value.set(a, b); trees.material.uniforms.ph.value = b;
    frameUp();
  }
  function frameUp() { cam.aspect = W / H; cam.fov = look ? look.f : film ? (cam.aspect < 1 ? 62 : 42) : 36; look || film ? cam.clearViewOffset() : cam.setViewOffset(W, H, inset[0], inset[1], W, H); cam.updateProjectionMatrix(); }
  const setInset = (x, y) => { inset = [x, y]; if (W) frameUp(); };
  new ResizeObserver(size).observe(box); size(); place(HOME());
  const tmp = new THREE.Vector3(), tip = new THREE.Vector3(), proj = v => { tmp.copy(v).project(cam); return tmp.z < 1 && Math.abs(tmp.x) < 1.04 && Math.abs(tmp.y) < 1.04 ? [(tmp.x + 1) / 2 * W, (1 - tmp.y) / 2 * H] : null; };
  const put = (e, q) => { const s = q ? 'visible' : 'hidden'; if (e.style.visibility != s) e.style.visibility = s; if (q) e.style.transform = `translate(-50%,-100%) translate(${q[0].toFixed(1)}px,${q[1].toFixed(1)}px)`; };
  el.addEventListener('webglcontextlost', e => { e.preventDefault(); dead = true; }); el.addEventListener('webglcontextrestored', () => dead = false);

  let seenA = 9, seenP = 9;
  const frame = ms => {
    requestAnimationFrame(frame); if (dead) return;
    const t = ms / 1000, raw = t - prevT, dt = Math.min(.05, raw); prevT = t; U.time.value += dt; const now = U.time.value;
    if (raw > 0 && raw < .4) { slow = slow * .95 + raw * .05; if (now > 4 && !enough && slow > .042) { if (++bad > 45) { if (cutAt && slow > cutAt * .9) { scale = full; enough = true; } else if (scale > .55) { cutAt = slow; full = scale; scale = Math.max(.55, scale * .82); } else enough = true; bad = 0; slow = .016; size(); } } else bad = 0; } // slow frames for a while: draw fewer pixels, and take that back if it did not help (a 30 a second limit, say)
    const keys = pads.held(); if (keys && !film) { const s = 760 * dt; if (keys.x || keys.y) to.swipe(keys.x * s, keys.y * s); if (keys.turn || keys.tilt) to.orbit(keys.turn * dt * 1.3, keys.tilt * dt * .8); if (keys.zoom) to.zoom(Math.exp(keys.zoom * dt * 1.5), W / 2 - inset[0], H / 2 - inset[1]); }
    if (film) {
      film.t += dt; const k = film.t / film.s;
      if (k >= 1) stopFilm(); else if (!film.hold) { film.P.getPoint(ease2(k), cam.position); film.Q.getPoint(ease2(k), ct.target); cam.lookAt(ct.target); }
    } else if (fly) {
      fly.t = Math.min(1, fly.t + dt / fly.s); const e = ease(fly.t), a = fly.a, b = fly.b, v = {}; for (const k of ['x', 'y', 'z', 'a', 'p']) v[k] = mixN(a[k], b[k], e);
      v.r = Math.exp(mixN(Math.log(a.r), Math.log(b.r), e)) * (1 + fly.lift * Math.sin(Math.PI * e)); place(v); if (fly.t >= 1) fly = null;
    } else if (!look) {
      if (slide) { const f = Math.exp(-dt * 4.2); to.swipe(-slide.x * dt, -slide.y * dt); slide.x *= f; slide.y *= f; if (Math.hypot(slide.x, slide.y) < 25) slide = null; }
      if (want) {
        const v = view(), k = calm ? 1 : 1 - Math.exp(-dt * 17), d = want.a - v.a; v.a += Math.atan2(Math.sin(d), Math.cos(d)) * k; for (const c of ['x', 'y', 'z', 'p']) v[c] += (want[c] - v[c]) * k; v.r *= Math.pow(want.r / v.r, k);
        const left = Math.hypot(want.x - v.x, want.z - v.z) / want.r + Math.abs(Math.sin(d)) * (1 - k) + Math.abs(want.p - v.p) + Math.abs(Math.log(want.r / v.r)) + Math.abs(want.y - v.y) / want.r; if (left < 4e-5) { place(want); want = null; } else place(v);
      }
      const low = at(cam.position.x, -cam.position.z) + 25; if (cam.position.y < low) { cam.position.y = low; cam.lookAt(ct.target); }
    }
    if (onView) { const d = look ? -look.y : Math.atan2(cam.position.x - ct.target.x, cam.position.z - ct.target.z), p = look ? 1.2 : Math.acos(clamp((cam.position.y - ct.target.y) / Math.max(1, cam.position.distanceTo(ct.target)), -1, 1)); if (Math.abs(d - seenA) + Math.abs(p - seenP) > .004) onView(seenA = d, seenP = p); }
    if (!film && bu.rise.value < 1) bu.rise.value = Math.min(1, bu.rise.value + dt / 1.6 * (1.15 - bu.rise.value)); // beams grow once the opening flight lands
    const dist = cam.position.distanceTo(ct.target), away = look || film; bu.scale.value = clamp(Math.pow(dist / 9500, .85), .16, 1.15);
    let moving = false; for (const p of pins) if (Math.abs(p.to - p.len) > 1) { p.len += (p.to - p.len) * Math.min(1, dt * 7); moving = true; } if (moving) paint();
    beams.visible = rings.visible = !away; U.eye.value.copy(cam.position); U.street.value = look ? 1 : U.street.value + ((film ? clamp((6500 - dist) / 3500, 0, 1) : 0) - U.street.value) * Math.min(1, dt * 2.5);
    U.gain.value = 1 + .75 * clamp((dist - 3500) / 8000, 0, 1); U.pool.value.set(ct.target.x * .8, ct.target.z * .8, clamp(dist * .72, 3200, 11000), away ? .3 : 1);
    if (ln.visible) { const w = dist * .0007; ln.scale.set(w, ln.userData.l, w); }
    if (fw) { fw.update(now, cam, post.target.height); const L = fw.lights || [fw.light]; for (let i = 0; i < 3; i++) if (L[i]) { U.flashP.value[i].copy(L[i].pos); U.flashC.value[i].copy(L[i].color); } else U.flashC.value[i].setRGB(0, 0, 0); }
    if (lm && lm.update) lm.update(now, fw ? fw.light : null);
    // first the model upside down for the water, then the real picture
    root.scale.y = -1; still.visible = false; bg.setDrawRange(0, MIRROR); rn.setRenderTarget(mirror); rn.setClearColor(away ? '#1c101c' : '#0d0813', 1); rn.clear(); rn.render(sc, cam);
    root.scale.y = 1; still.visible = true; bg.setDrawRange(0, DRAW); rn.setClearColor('#150d1c', 1);
    post.u.time.value = now % 10; post.u.tilt.value = away ? 0 : clamp((dist - 1500) / 5000, 0, 1) * 5.5 * post.target.height / 900; post.u.focus.value = .5 + inset[1] / H; post.render(sc, cam);
    // best-ranked pins keep their number; ones they would cover shrink to a dot until you zoom in
    const used = [];
    [...pins].sort((p, q) => (q.r === cur) - (p.r === cur) || p.i - q.i).forEach(p => {
      const on = p.r === cur; tip.set(p.r.x, Math.max(at(p.r.x, p.r.y), 1) + p.len * bu.scale.value * bu.rise.value, -p.r.y);
      const q = away ? null : proj(tip), dot = !!(!on && q && used.some(u => Math.abs(u[0] - q[0]) < 14 + u[2] && Math.abs(u[1] - q[1]) < 29));
      if (on && q) { const h = p.hw || 80, l = Math.max(0, -2 * inset[0]) + h + 8; q[0] = clamp(q[0], l, Math.max(l, W - h - 8)); q[1] = Math.max(q[1], 44); q[2] = h; } // the chosen name stays fully on screen
      else if (q) q[2] = 15; if (q && !dot) used.push(q);
      if (on !== p.on) { p.on = on; p.e.classList.toggle('on', on); p.e.textContent = on ? p.i + '  ' + p.r.n : p.i; p.hw = on ? p.e.offsetWidth / 2 : 0; } if (dot !== p.dot) { p.dot = dot; p.e.classList.toggle('dot', dot); } put(p.e, q);
    });
    marks.forEach(p => { const q = film ? null : proj(p.v); put(p.e, q && !used.some(u => Math.abs(u[0] - q[0]) < 57 + u[2] && Math.abs(u[1] - q[1]) < 27) && !(look && p.hid) ? q : null); if (q && p.e.style.visibility == 'visible') used.push([q[0], q[1], 48]); });
  };
  const ease2 = k => clamp(k * k * (3 - 2 * k) * .55 + k * .45, 0, 1);
  requestAnimationFrame(frame); if (fw) fw.idle(true);
  return {
    setPins, pick, select, stand, leave, home, zoomBy, turn, tilt, north, orbit: (a, p) => { if (to.start('move')) to.orbit(a, p); }, push: pads.push, setScroll: pads.setScroll, lookAt: () => look && { y: look.y, p: look.p, f: look.f }, eyeOf: r => eyeFor(r).map(Math.round).concat(marks.map(p => !p.hid)), setClean: on => { clean = on; ln.visible = !!cur && !look && !film && !on; }, setInset, intro, show, stopFilm, looking: () => !!look, filming: () => !!film, filmTime: () => film ? film.t : 0,
    info: () => ({ scale, ms: +(slow * 1000).toFixed(1), calls: rn.info.render.calls, film: film && film.t, view: view(), cam: cam.position.toArray() })
  };
};
