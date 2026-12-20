// New Year's Eve fireworks over Sydney Harbour, simulated on the graphics card.
// window.Fireworks(THREE, { sites, calm, small }) -> { object, update, idle, show, stop, light, lights, showing }
// The processor only writes a shell's particles once, when it is fired. After that the vertex shader
// works out where each spark is from its launch time, with air drag and gravity.
// Bright light covers what is behind it, so crowded skies keep their colour. Follows the object's matrix, so it can be mirrored.
// Two draw calls: "sparks" (one stretched quad each) and "trails" (curved ribbons).
window.Fireworks = function (THREE, { sites, calm = false, small = false, seed = 2027 } = {}) {
  const PALETTE = { coral: '#ff5a3c', white: '#fff1d6', gold: '#ffc46b', rose: '#ff8fb0', aqua: '#7fe3e6' };
  const WIND = [3.2, 0, 1.4];          // metres per second, three.js axes
  const MAX_SPARKS = small ? 14000 : 48000, MAX_TRAILS = small ? 3600 : 11000;
  const DENSITY = small ? .42 : 1;     // share of the particles per shell
  const STRIDE = 20, TRAIL_STEPS = 10, SHOW_LENGTH = 32, DECK_HALF_WIDTH = 25;
  const deckHeight = u => 51.5 + 5 * (1 - (2 * u - 1) ** 2);    // the roadway rises a little towards the middle
  const KIND = { star: 0, glitter: 1, strobe: 2, glow: 3, fall: 4 };

  // ---------- small helpers ----------
  let rs = seed >>> 0;                  // repeatable random numbers
  const rnd = () => { rs = rs + 0x6D2B79F5 | 0; let z = Math.imul(rs ^ rs >>> 15, 1 | rs); z = z + Math.imul(z ^ z >>> 7, 61 | z) ^ z; return ((z ^ z >>> 14) >>> 0) / 4294967296; };
  const between = (a, b) => a + (b - a) * rnd(), pick = list => list[Math.floor(rnd() * list.length)];
  const count = n => Math.max(1, Math.round(n * DENSITY));
  const pack = hex => parseInt(hex.slice(1), 16);          // a colour as one number, unpacked in the shader
  const at = (x, y, h) => [x, h, -y];                      // map metres to three.js axes

  // ---------- launch sites ----------
  if (!sites || !sites.length) {
    sites = [];
    for (let i = 0; i <= 10; i++) { const u = i / 10; sites.push({ x: -116 + 250 * u, y: -241 + 479 * u, h: 134 - 65 * (2 * u - 1) ** 2, kind: 'bridge' }); }
    for (const [x, y] of [[-813, -55], [998, -233], [2895, -732], [-3050, 699], [520, -244]]) sites.push({ x, y, h: 0, kind: 'barge' });
    sites.push({ x: 425, y: -499, h: 67, kind: 'opera' });
  }
  const bridge = sites.filter(s => s.kind === 'bridge').sort((a, b) => a.y - b.y);   // south to north
  const barges = sites.filter(s => s.kind === 'barge').sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  const opera = sites.filter(s => s.kind === 'opera');
  // Point on the arch, u = 0 at the south end and 1 at the north end
  const arch = u => {
    if (bridge.length < 2) return { x: -116 + 250 * u, y: -241 + 479 * u, h: 134 - 65 * (2 * u - 1) ** 2 };
    const f = Math.min(.9999, Math.max(0, u)) * (bridge.length - 1), i = Math.floor(f), a = bridge[i], b = bridge[i + 1], w = f - i;
    return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, h: a.h + (b.h - a.h) * w };
  };
  const south = arch(0), north = arch(1), span = Math.hypot(north.x - south.x, north.y - south.y);
  const along = [(north.x - south.x) / span, 0, -(north.y - south.y) / span], across = [-along[2], 0, along[0]];

  // ---------- shaders ----------
  const common = /* glsl */`
    attribute vec4 a0; // start point, launch time
    attribute vec4 a1; // start velocity, life
    attribute vec4 a2; // drag, gravity, radius, tail seconds
    attribute vec4 a3; // first colour, second colour, when it changes (share of life), brightness
    attribute vec4 a4; // kind, seed, delay, extra
    uniform float uTime, uHeight, uFade, uBusy;
    const vec3 ACROSS = vec3(${across.map(v => v.toFixed(4))}); // sideways to the deck
    const vec3 WIND = vec3(${WIND.map(v => v.toFixed(2))});
    float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
    vec3 hash3(float n) { return vec3(hash(n), hash(n + 17.13), hash(n + 41.71)) * 2. - 1.; }
    vec3 unpack(float c) { return vec3(floor(c / 65536.), floor(mod(c, 65536.) / 256.), mod(c, 256.)) / 255.; }
    vec3 deep(float c) { return pow(unpack(c), vec3(1.28)); }   // bright stars wash out, so start from a richer tone
    // Exact motion with drag proportional to speed
    vec3 place(vec3 p, vec3 v, float k, float g, float t) { vec3 end = WIND - vec3(0., g / k, 0.); return p + end * t + (v - end) * (1. - exp(-k * t)) / k; }
    vec3 speed(vec3 v, float k, float g, float t) { vec3 end = WIND - vec3(0., g / k, 0.); return end + (v - end) * exp(-k * t); }
    float pixelsPerMetre(float depth) { return projectionMatrix[1][1] * uHeight * .5 / depth; }
    float smallest() { return max(1.05, uHeight / 560.); }     // least radius on screen, pixels
    // Close to the break hundreds of sparks share a few pixels: dim them there so the middle does not turn white
    float crowd(vec3 p, float ppm, float least) {
      return clamp(length(p - a0.xyz) * ppm / (least * 11.), .1, 1.) * mix(uBusy, 1., min(1., ppm * 1.2));   // and from far away a busy sky overlaps too
    }
    const vec4 HIDE = vec4(2., 2., 2., 1.);
  `;
  const sparkVertex = common + /* glsl */`
    varying vec2 vAt; varying float vLong, vSoft, vHot; varying vec3 vColour;
    vec3 spot(float own, float seed) {
      if (a4.x > .5 && a4.x < 1.5) {                 // glitter: dropped by a parent star on its way
        vec3 p = place(a0.xyz, a1.xyz, a2.x, a2.y, a4.z), v = speed(a1.xyz, a2.x, a2.y, a4.z) * .22 + hash3(seed * 311.) * a4.w;
        return place(p, v, 2.4, 11., own);
      }
      if (a4.x > 3.5) return place(a0.xyz + hash3(seed * 97.) * vec3(1.2, .4, 1.2), a1.xyz + hash3(seed * 173.) * vec3(2.6, 2., 2.6), a2.x, a2.y, own);
      return place(a0.xyz, a1.xyz, a2.x, a2.y, own);
    }
    void main() {
      float kind = a4.x, seed = a4.y, life = a1.w, own = uTime - a0.w - a4.z;
      gl_Position = HIDE; vAt = vec2(0.); vLong = vSoft = vHot = 0.; vColour = vec3(0.);
      if (own < 0.) return;
      if (kind > 3.5) {                              // curtain: the same spark falls again and again
        float turn = floor(own / life); if (turn * life > a4.w) return;
        own -= turn * life; seed = fract(seed + turn * .61803);
      }
      if (own > life) return;
      float u = own / life;
      vec3 p = spot(own, seed), q = spot(max(0., own - a2.w), seed);
      vec3 A = (modelViewMatrix * vec4(p, 1.)).xyz, B = (modelViewMatrix * vec4(q, 1.)).xyz;   // the page also draws us upside down for the water
      if (A.z > -3. || B.z > -3.) return;            // behind the camera
      // colour: white-hot, then the colour, then a dying ember
      vec3 colour = kind > 2.5 && kind < 3.5 ? unpack(a3.x) : mix(deep(a3.x), deep(a3.y), smoothstep(a3.z - .05, a3.z + .05, u));
      float light = a3.w;
      if (kind < .5) {
        vHot = 1. - smoothstep(.02, .17, u);
        light *= (.3 + .7 * smoothstep(0., .22, own)) * (1. - smoothstep(.55, 1., u));
        light *= mix(1., .35 + 1.1 * hash(seed * 77. + floor(own * 24.)), smoothstep(.5, .85, u));
        light *= 1. + .9 * exp(-pow((u - a3.z) * 18., 2.));
        colour = mix(colour, vec3(.95, .34, .13) * .8, smoothstep(.72, 1., u) * .7);
      } else if (kind < 1.5) {
        vHot = .55 * (1. - u);
        light *= (1. - u) * (.25 + 1.3 * step(.45, hash(seed * 53. + floor(own * 21.))));
      } else if (kind < 2.5) {                       // strobe: short white blinks
        float beat = own * mix(3.2, 5.4, hash(seed * 9.)) + seed * 7.;
        vHot = .8; light *= (.08 + 1.6 * step(fract(beat), .22)) * smoothstep(0., .25, own) * (1. - smoothstep(.8, 1., u));
      } else if (kind < 3.5) {
        vSoft = 1.; vHot = step(.6, a3.w); light *= exp(-u * 4.2) * (1. - u);   // bright ones are flashes, dim ones are smoke
      } else {
        vHot = .5 * (1. - smoothstep(0., .35, u));
        float jet = hash(floor(dot(a0.xz, vec2(.31, .37))));                 // uneven jets along the deck
        light *= (.45 + .75 * jet) * mix(.55, 1., smoothstep(0., .25, u)) * (1. - smoothstep(.62, 1., u)) * (.45 + .9 * hash(seed * 31. + floor(own * 16.)));
        light *= mix(.3, 1., abs(dot(normalize(cameraPosition - p), ACROSS)));   // seen along the deck the sheet is many sparks deep
        colour = mix(colour, vec3(1., .47, .16), u * .75);
      }
      light *= smoothstep(0., 4., p.y);              // goes out at the water
      float ppm = pixelsPerMetre(-A.z), want = a2.z * ppm, least = smallest(), px = want;
      if (vSoft < .5) { px = clamp(want, least, max(least, uHeight * .012)); light *= mix(kind > 3.5 ? .06 : .72, 1., min(1., want / least));
        if (kind < 3.5) light *= crowd(p, ppm, least);
        if (kind > .5 && kind != 2. && a4.y > clamp(ppm * 2., .3, 1.)) return; }   // far away, fewer fine sparks
      else px = min(px, uHeight * .6);
      float r = px / ppm;
      vec3 eye = normalize(A), line = A - B; line -= eye * dot(line, eye);
      float len = length(line); vec3 dir = len > r * .05 ? line / len : normalize(cross(eye, vec3(.123, 1., .05)));
      vec3 side = cross(dir, eye);
      vLong = len / r;
      bool head = position.x > 0.;
      vAt = vec2(head ? 1. : -1. - vLong, position.y);
      vec3 w = (head ? A + dir * r : B - dir * r) + side * r * position.y;
      vColour = colour * light * uFade;
      gl_Position = projectionMatrix * vec4(w, 1.);
    }`;
  const sparkFragment = /* glsl */`
    varying vec2 vAt; varying float vLong, vSoft, vHot; varying vec3 vColour;
    float peak(vec3 c) { return max(c.r, max(c.g, c.b)); }
    void main() {
      if (vSoft > .5) {                              // burst flash and the lit smoke around it
        float r = length(vAt); if (r > 1.) discard;
        float f = (1. - r * r); f *= f; f *= vHot > .5 ? 1. / (1. + r * r * 60.) : .6;
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
        vec3 g = max(vec3(0.), vColour * f + grain * .006 * f); gl_FragColor = vec4(g, min(1., peak(g) * .4)); return;
      }
      float back = clamp(vAt.x, -vLong, 0.);
      vec2 d = vec2(vAt.x - back, vAt.y); float e = dot(d, d); if (e > 1.) discard;
      float body = exp(-e * 3.4) * (1. - e), tail = vLong > .01 ? 1. + back / vLong : 1.;
      float f = body * mix(.12, 1., tail * tail);
      vec3 c = mix(vColour, vec3(1., .95, .86) * peak(vColour), vHot * body * .85) * f * 2.5;
      gl_FragColor = vec4(c, min(1., peak(c) * .8));
    }`;
  const trailVertex = common + /* glsl */`
    varying float vSide, vLight, vFlown, vSeed, vHot; varying vec3 vColour;
    void main() {
      float life = a1.w, age = uTime - a0.w - a4.z, tail = a2.w;
      gl_Position = HIDE; vSide = vLight = vFlown = vHot = 0.; vSeed = a4.y; vColour = vec3(0.);
      if (age < 0. || age > life + tail) return;
      // "when" is the moment this piece of the trail left the star
      float newest = min(age, life), oldest = max(0., age - tail), when = mix(newest, oldest, position.x), old = (age - when) / tail;
      vec3 p = place(a0.xyz, a1.xyz, a2.x, a2.y, when); p.y -= 2.5 * (age - when) * (age - when);
      vec3 A = (modelViewMatrix * vec4(p, 1.)).xyz;
      vec3 H = (modelViewMatrix * vec4(place(a0.xyz, a1.xyz, a2.x, a2.y, newest), 1.)).xyz, T = (modelViewMatrix * vec4(place(a0.xyz, a1.xyz, a2.x, a2.y, oldest), 1.)).xyz;
      if (A.z > -3. || H.z > -3. || T.z > -3.) return;
      vec3 v = mat3(modelViewMatrix) * (speed(a1.xyz, a2.x, a2.y, when) - vec3(0., 5. * (age - when), 0.)), side = cross(v, normalize(A));
      float n = length(side); side = n > .001 ? side / n : vec3(1., 0., 0.);
      float u = when / life;
      vColour = mix(deep(a3.x), deep(a3.y), smoothstep(a3.z - .08, a3.z + .08, u));
      vColour = mix(vColour, vec3(1., .42, .15) * .75, smoothstep(.35, 1., old) * a4.w);
      vHot = (1. - smoothstep(0., .2, old)) * (1. - smoothstep(.15, .7, when));
      vLight = a3.w * pow(max(0., 1. - old), 1.6) * (1. - smoothstep(.6, 1., u)) * smoothstep(0., .1, u + .02) * smoothstep(0., 4., p.y) * uFade;
      float ppm = pixelsPerMetre(-A.z), want = a2.z * ppm * mix(1., .55, old), least = smallest();
      vLight *= mix(.6, 1., min(1., want / least)) * crowd(p, ppm, least);
      float r = clamp(want, least, max(least, uHeight * .012)) / ppm * mix(.45, 1., smoothstep(0., .04, position.x));
      vSide = position.y; vFlown = length(a1.xyz) * (1. - exp(-a2.x * when)) / a2.x + a2.y / a2.x * when;   // metres flown, so the grain keeps its size when the star slows
      gl_Position = projectionMatrix * vec4(A + side * r * position.y, 1.);
    }`;
  const trailFragment = /* glsl */`
    varying float vSide, vLight, vFlown, vSeed, vHot; varying vec3 vColour;
    float dust(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233)) + vSeed * 437.1) * 43758.5453); }
    void main() {
      float e = vSide * vSide, f = exp(-e * 3.2) * (1. - e) * vLight;
      // grain fixed in the air, so the trail looks like burning dust and not a drawn line
      vec2 c = vec2(vFlown * .6 + vSeed * 53., vSide * 1.4 + 7.), i = floor(c), w = fract(c); w *= w * (3. - 2. * w);
      float n = mix(mix(dust(i), dust(i + vec2(1., 0.)), w.x), mix(dust(i + vec2(0., 1.)), dust(i + 1.), w.x), w.y);
      f *= 2.3 * mix(1., .25 + 1.9 * n * n, 1. - vHot);
      vec3 col = mix(vColour, vec3(1., .95, .86), vHot * .6) * f;
      gl_FragColor = vec4(col, min(1., max(col.r, max(col.g, col.b)) * .8));
    }`;

  // ---------- particle stores ----------
  const uniforms = { uTime: { value: 0 }, uHeight: { value: 900 }, uFade: { value: 1 }, uBusy: { value: 1 } };
  const object = new THREE.Group(); object.name = 'fireworks';
  let epoch = 0;                        // times are stored from here, to keep them exact in 32 bits
  let calmDown = 1;                     // the busier the sky, the dimmer each new spark
  function Store(max, corners, index, vertexShader, fragmentShader) {
    const data = new Float32Array(max * STRIDE), buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1); buffer.setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3)); geo.setIndex(index);
    for (let i = 0; i < 5; i++) geo.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
    // Dim light adds up. Bright light also covers what is behind it (alpha = its brightness), so a hundred coral sparks on one spot stay coral.
    const mat = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 20; geo.instanceCount = 1;
    // Draw one unseen particle in the very first frame, so the graphics card prepares the shader while the page loads and not at the first shell
    let ready = false; data[3] = 1e9;
    // The reflection may be drawn at another size, so read the real height for each pass
    const view = new THREE.Vector4(); mesh.onBeforeRender = renderer => { renderer.getCurrentViewport(view); if (view.w > 0) uniforms.uHeight.value = view.w; mat.uniformsNeedUpdate = true; ready = true; };
    object.add(mesh);
    let taken = [], next = 0, limit = 0;
    return {
      dropped: 0,
      // Reserve n neighbouring places in the first free gap. Never overwrites a live particle.
      open(n, now, dead) {
        taken = taken.filter(b => b.dead > now);
        let a = 0, i = 0; for (; i < taken.length; i++) { if (taken[i].a - a >= n) break; a = taken[i].a + taken[i].n; }
        if (a + n > max) { this.dropped += n; return false; }
        taken.splice(i, 0, { a, n, dead }); next = a; limit = a + n;
        const r = buffer.updateRange, from = a * STRIDE, to = limit * STRIDE;      // join with what still waits to be sent
        if (r.count > 0) { const end = Math.max(to, r.offset + r.count); r.offset = Math.min(r.offset, from); r.count = end - r.offset; } else { r.offset = from; r.count = to - from; }
        buffer.needsUpdate = true; return true;
      },
      put(p, v, time, life, o) {
        if (next >= limit) return; const i = next++ * STRIDE, d = data;
        d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = time - epoch;
        d[i + 4] = v[0]; d[i + 5] = v[1]; d[i + 6] = v[2]; d[i + 7] = life;
        d[i + 8] = o.drag; d[i + 9] = o.gravity; d[i + 10] = o.size; d[i + 11] = o.tail || 0;
        d[i + 12] = o.a; d[i + 13] = o.b === undefined ? o.a : o.b; d[i + 14] = o.change === undefined ? 2 : o.change; d[i + 15] = o.lum * calmDown;
        d[i + 16] = o.kind || 0; d[i + 17] = rnd(); d[i + 18] = o.delay || 0; d[i + 19] = o.extra || 0;
      },
      tidy(now) { taken = taken.filter(b => b.dead > now); const l = taken[taken.length - 1]; geo.instanceCount = l ? l.a + l.n : 1; mesh.visible = !!l || !ready; return taken.length; },
      live: () => taken.reduce((s, b) => s + b.n, 0),
      clear() { taken = []; mesh.visible = !ready; },
    };
  }
  const sparks = Store(MAX_SPARKS, [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [0, 1, 2, 0, 2, 3], sparkVertex, sparkFragment);
  const strip = [], links = []; for (let i = 0; i <= TRAIL_STEPS; i++) { const s = (i / TRAIL_STEPS) ** 1.25; strip.push(s, -1, 0, s, 1, 0); if (i) { const k = i * 2; links.push(k - 2, k - 1, k, k, k - 1, k + 1); } }
  const trails = Store(MAX_TRAILS, strip, links, trailVertex, trailFragment);

  // ---------- timetable ----------
  let queue = [], now = 0, started = false, idling = false, nextIdle = 0, showStart = null, fading = null;
  const later = (time, run, part) => { let i = queue.length; while (i && queue[i - 1].time > time) i--; queue.splice(i, 0, { time, run, part }); };

  // ---------- light on the city ----------
  const glows = [], black = () => ({ pos: new THREE.Vector3(0, 200, 0), color: new THREE.Color(0, 0, 0) });
  const light = black(), lights = [black(), black(), black()];
  const shine = (time, p, hex, power, fall, hold = 0) => { glows.push({ time, p, c: new THREE.Color(hex), power, fall, hold, now: 0 }); if (glows.length > 60) glows.shift(); };
  function updateLights() {
    light.color.setRGB(0, 0, 0); let sum = 0, x = 0, y = 0, z = 0;
    for (let i = glows.length; i--;) {
      const g = glows[i], age = now - g.time; if (age < 0) { g.now = 0; continue; }
      g.now = g.hold && age < g.hold ? g.power * Math.min(1, age * 1.5) * (.9 + .1 * Math.sin(age * 23) * Math.sin(age * 37)) : g.power * Math.min(1, age * 30 + .2) * Math.exp(-(age - g.hold) / g.fall);
      if (g.now < .01 && age > .2) { glows.splice(i, 1); continue; }
      sum += g.now; x += g.p[0] * g.now; y += g.p[1] * g.now; z += g.p[2] * g.now;
      light.color.r += g.c.r * g.now; light.color.g += g.c.g * g.now; light.color.b += g.c.b * g.now;
    }
    if (sum > 0) light.pos.set(x / sum, y / sum, z / sum);
    const f = uniforms.uFade.value, most = Math.max(light.color.r, light.color.g, light.color.b); light.color.multiplyScalar(f * (most > 1.5 ? 1.5 / most : 1));
    const top = glows.slice().sort((a, b) => b.now - a.now);
    for (let i = 0; i < 3; i++) { const g = top[i], l = lights[i]; if (g && g.now > 0) { l.pos.fromArray(g.p); l.color.copy(g.c).multiplyScalar(g.now * f); } else l.color.setRGB(0, 0, 0); }
  }

  // ---------- building blocks ----------
  const drift = (g, k) => [WIND[0], -g / k, WIND[2]];
  const where = (p, v, k, g, t) => { const e = drift(g, k), f = (1 - Math.exp(-k * t)) / k; return p.map((c, i) => c + e[i] * t + (v[i] - e[i]) * f); };
  const speedAt = (v, k, g, t) => { const e = drift(g, k), f = Math.exp(-k * t); return v.map((c, i) => e[i] + (c - e[i]) * f); };
  const aim = (from, to, k, g, t) => { const e = drift(g, k), f = k / (1 - Math.exp(-k * t)); return from.map((c, i) => e[i] + (to[i] - c - e[i] * t) * f); };
  // n directions spread evenly over a ball, turned at random
  function ball(n, jitter = .06) {
    const q = new THREE.Quaternion(rnd() - .5, rnd() - .5, rnd() - .5, rnd() - .5).normalize(), v = new THREE.Vector3(), out = [];
    for (let i = 0; i < n; i++) { const z = 1 - 2 * (i + .5) / n, w = Math.sqrt(1 - z * z), a = i * 2.399963; v.set(Math.cos(a) * w + between(-jitter, jitter), z + between(-jitter, jitter), Math.sin(a) * w + between(-jitter, jitter)).normalize().applyQuaternion(q); out.push([v.x, v.y, v.z]); }
    return out;
  }
  const times = (v, s) => [v[0] * s, v[1] * s, v[2] * s];
  // Flash at the break, then coloured light in the smoke
  function flash(t, p, R, hex, power = 1) {
    const crowd = 1 / (1 + glows.length * .04);             // many bursts together: less smoke light each
    if (sparks.open(2, now, t + 2.6)) {
      const still = { drag: 1, gravity: 0, kind: KIND.glow };
      sparks.put(p, WIND, t, .32, { ...still, size: R * .62, a: pack(PALETTE.white), lum: 1.5 * power });
      sparks.put(p, WIND, t, 2.6, { ...still, size: R * 2.1, a: pack(hex), lum: .42 * power * crowd });
    }
    shine(t, p, hex, power * Math.min(1.2, R / 110), .55);
  }

  const few = n => sparks.live() > MAX_SPARKS * .6 ? Math.ceil(n / 2) : n;       // less fine glitter when the sky is already full

  // ---------- shell types: (time of break, place, radius, first colour, second colour) ----------
  const shells = {
    // A clean ball of stars; with a second colour the stars change on the way
    peony(t, p, R, a, b) {
      const n = count(210), heart = count(44), k = 1.9; flash(t, p, R, a); if (!sparks.open(n + heart, now, t + 2.7)) return;
      const o = { drag: k, gravity: 11, size: 1.9, tail: .1, a: pack(a), b: pack(b || a), change: b ? .42 : 2, lum: 1.15 };
      for (const d of ball(n)) sparks.put(p, times(d, R * k * between(.95, 1.05)), t, between(1.9, 2.5), o);
      for (const d of ball(heart, .2)) sparks.put(p, times(d, R * .42 * k * between(.85, 1.1)), t, between(1.3, 1.8), { ...o, a: pack(b || PALETTE.white), change: 2, lum: .9 });
    },
    // Every star draws a trail of sparks behind it
    chrysanthemum(t, p, R, a, b) {
      const n = count(150), bits = few(small ? 2 : 4), k = 1.55, g = 12; flash(t, p, R, a);
      const ok = trails.open(n, now, t + 3.6), ok2 = sparks.open(n * (1 + bits), now, t + 3.8);
      for (const d of ball(n)) {
        const v = times(d, R * k * between(.94, 1.06)), life = between(2.1, 2.7);
        if (ok) trails.put(p, v, t, life, { drag: k, gravity: g, size: 1.5, tail: .8, a: pack(a), b: pack(b || a), change: b ? .5 : 2, lum: .9, extra: .5 });
        if (!ok2) continue;
        sparks.put(p, v, t, life, { drag: k, gravity: g, size: 1.7, tail: .05, a: pack(a), b: pack(b || a), change: b ? .5 : 2, lum: .95 });
        for (let i = 0; i < bits; i++) sparks.put(p, v, t, between(.35, .9), { drag: k, gravity: g, size: 1, tail: .05, a: pack(PALETTE.gold), lum: .6, kind: KIND.glitter, delay: between(.35, life * .9), extra: 3 });
      }
    },
    // Long golden branches that hang and fall
    willow(t, p, R, a = PALETTE.gold) {
      const n = count(140), bits = few(small ? 4 : 7), k = 1.0, g = 18; flash(t, p, R, a, .85); shine(t + .4, p, a, .35, 1.6);
      const ok = trails.open(n, now, t + 8), ok2 = sparks.open(n * bits, now, t + 7);
      for (const d of ball(n, .1)) {
        const v = times(d, R * k * between(.8, 1.12)); v[1] += 16; const life = between(4, 5.4);
        if (ok) trails.put(p, v, t, life, { drag: k, gravity: g, size: 1.35, tail: 2.9, a: pack(PALETTE.white), b: pack(a), change: .05, lum: .85, extra: .7 });
        if (ok2) for (let i = 0; i < bits; i++) sparks.put(p, v, t, between(.5, 1.5), { drag: k, gravity: g, size: 1.05, tail: .06, a: pack(a), lum: .75, kind: KIND.glitter, delay: between(.6, life), extra: 3.5 });
      }
    },
    // A few thick fronds, like a palm tree
    palm(t, p, R, a, b) {
      const n = small ? 9 : 14, strands = small ? 3 : 5, bits = few(small ? 14 : 34), k = 1.15, g = 17, turn = rnd() * 6.28; flash(t, p, R, a);
      const ok = trails.open(n * strands, now, t + 5.4), ok2 = sparks.open(n * bits, now, t + 5);
      for (let i = 0; i < n; i++) {
        const top = i >= n - 4, ang = turn + i * 6.283 / (top ? 4 : n - 4) + between(-.12, .12), up = top ? between(.72, .97) : between(-.12, .5), w = Math.sqrt(1 - up * up), life = between(2.7, 3.3);
        const d = [Math.cos(ang) * w, up, Math.sin(ang) * w], s = R * k * between(1.05, 1.2);
        if (ok) for (let j = 0; j < strands; j++) trails.put(p, d.map(c => c * s * between(.93, 1.02) + between(-8, 8)), t, life * between(.85, 1), { drag: k, gravity: g, size: 1.7, tail: 1.5, a: pack(a), b: pack(b || a), change: .55, lum: .55, extra: .8 });
        if (ok2) for (let j = 0; j < bits; j++) sparks.put(p, times(d, s), t, between(.4, 1.3), { drag: k, gravity: g, size: 1.1, tail: .05, a: pack(PALETTE.gold), lum: .8, kind: KIND.glitter, delay: between(.15, life), extra: 8 });
      }
    },
    // Two hoops, one inside the other
    ring(t, p, R, a, b) {
      const outer = small ? 30 : 46, inner = small ? 18 : 28, k = 1.8; flash(t, p, R, a, .7); if (!sparks.open(outer + inner, now, t + 2.8)) return;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(between(.6, 1.2) * pick([-1, 1]), between(0, 6), between(-.4, .4))), v = new THREE.Vector3();
      for (const [n, size, c] of [[outer, 1, a], [inner, .56, b || PALETTE.white]]) for (let i = 0; i < n; i++) {
        const ang = (i + between(-.12, .12)) * 6.2832 / n; v.set(Math.cos(ang), between(-.04, .04), Math.sin(ang)).applyQuaternion(q).multiplyScalar(R * size * k * between(.97, 1.03));
        sparks.put(p, [v.x, v.y, v.z], t, between(2, 2.5), { drag: k, gravity: 10, size: 2.1, tail: .1, a: pack(c), lum: 1.2 });
      }
    },
    // Comets that each break into four
    crossette(t, p, R, a, b) {
      const n = small ? 12 : 20, k = 1.3, g = 11, split = .95, k2 = 2.2; flash(t, p, R, a, .8);
      const ok = trails.open(n * 5, now, t + 3.8), ok2 = sparks.open(n * 5, now, t + 2.8);
      for (const d of ball(n, .05)) {
        const v = times(d, R * 1.15 * k); if (ok) trails.put(p, v, t, split + .25, { drag: k, gravity: g, size: 1.8, tail: .6, a: pack(a), lum: .95, extra: .6 });
        const q = where(p, v, k, g, split), w = speedAt(v, k, g, split), u = new THREE.Vector3(...w).normalize(), s1 = new THREE.Vector3(.31, 1, .17).cross(u).normalize(), s2 = u.clone().cross(s1);
        if (ok2) sparks.put(q, w, t + split, .22, { drag: 1, gravity: 0, size: 11, a: pack(PALETTE.white), lum: .75, kind: KIND.glow });
        for (let i = 0; i < 4; i++) {
          const c = Math.cos(i * 1.5708 + .785) * 88, s = Math.sin(i * 1.5708 + .785) * 88, vv = [w[0] * .6 + s1.x * c + s2.x * s, w[1] * .6 + s1.y * c + s2.y * s, w[2] * .6 + s1.z * c + s2.z * s], life = between(1.2, 1.5);
          if (ok) trails.put(q, vv, t + split, life, { drag: k2, gravity: g, size: 1.5, tail: .55, a: pack(b || a), lum: .85, extra: .5 });
          if (ok2) sparks.put(q, vv, t + split, life, { drag: k2, gravity: g, size: 1.8, tail: .05, a: pack(b || a), lum: 1 });
        }
      }
    },
    // A slow cloud of blinking white stars
    strobe(t, p, R, a = PALETTE.white) {
      const n = count(170), k = 2.1; flash(t, p, R, a, .7); if (!sparks.open(n, now, t + 4.6)) return;
      for (const d of ball(n, .3)) sparks.put(p, times(d, R * k * between(.45, 1)), t, between(3, 4.5), { drag: k, gravity: 12, size: 2, a: pack(a), lum: 1.2, kind: KIND.strobe });
    },
    // Golden stars that end in hundreds of tiny pops
    crackle(t, p, R, a = PALETTE.gold) {
      const n = count(110), bits = few(small ? 5 : 9), k = 1.7, g = 11; flash(t, p, R, a);
      const ok = trails.open(n, now, t + 2.8), ok2 = sparks.open(n * bits, now, t + 3.6); shine(t + 1.7, p, PALETTE.white, .4, .5);
      for (const d of ball(n, .1)) {
        const v = times(d, R * k * between(.85, 1.05)); if (ok) trails.put(p, v, t, 2, { drag: k, gravity: g, size: 1.3, tail: .5, a: pack(a), lum: .65, extra: .5 });
        if (ok2) for (let i = 0; i < bits; i++) sparks.put(p, v, t, between(.09, .26), { drag: k, gravity: g, size: 1.8, tail: .03, a: pack(PALETTE.white), lum: 1.6, kind: KIND.glitter, delay: 1.45 + between(0, 1) * between(.5, 1.8), extra: 48 });
      }
    },
  };

  // Send a shell up from a site: a small climbing ember with a faint tail, then the break
  function launch(t, from, name, o = {}) {
    const R = o.R || between(95, 130), T = o.rise || between(1.6, 2.2), k = .55, g = 9.8;
    const p = at(from.x, from.y, from.h + 2), lean = o.lean || [between(-35, 35), between(-35, 35)];
    const burst = at(from.x + lean[0], from.y + lean[1], o.height || Math.min(320, Math.max(from.h + R * 1.05 + 25, between(170, 280)))), v = aim(p, burst, k, g, T);
    if (trails.open(1, now, t + T + .6)) trails.put(p, v, t, T, { drag: k, gravity: g, size: 1.5, tail: .55, a: pack(PALETTE.gold), lum: .8, extra: .8 });
    const n = small ? 8 : 20; if (sparks.open(n + 1, now, t + T + .7)) {
      sparks.put(p, v, t, T, { drag: k, gravity: g, size: 1.5, tail: .04, a: pack(PALETTE.white), lum: .55 });
      for (let i = 0; i < n; i++) sparks.put(p, v, t, between(.25, .7), { drag: k, gravity: g, size: .9, tail: .04, a: pack(PALETTE.gold), lum: .4, kind: KIND.glitter, delay: between(.05, T * .94), extra: 2 });
    }
    later(t + T, time => shells[name](time, burst, R, o.a, o.b), o.part);
  }
  // Comets from one point, spread in the plane of the Bridge so the fan is seen from both sides
  function fan(t, u, n, spread, reach, colours, tilt = 0) {
    const s = arch(u), p = at(s.x, s.y, s.h + 2), k = .8, g = 13, bits = few(small ? 8 : 20);
    const ok = trails.open(n * 2, now, t + 3.6), ok2 = sparks.open(n * (bits + 1) + 1, now, t + 3.6); shine(t, at(s.x, s.y, s.h + 30), colours[0], .35, .4);
    if (ok2) sparks.put(p, [0, 0, 0], t, .4, { drag: 1, gravity: 0, size: 26, a: pack(colours[0]), lum: .8, kind: KIND.glow });
    for (let i = 0; i < n; i++) {
      const ang = (n > 1 ? (i / (n - 1) - .5) * 2 : 0) * spread + tilt, side = between(-.07, .07), go = reach * k * 1.45 * between(.97, 1.03), c = colours[i % colours.length], life = between(1.7, 2);
      const v = [0, 1, 2].map(j => (along[j] * Math.sin(ang) + across[j] * side + (j === 1 ? Math.cos(ang) : 0)) * go);
      if (ok) for (let j = 0; j < 2; j++) trails.put(p, j ? v.map(q => q * .985 + between(-1.5, 1.5)) : v, t, life, { drag: k, gravity: g, size: j ? 1.4 : 2.1, tail: j ? 1.3 : .8, a: pack(j ? PALETTE.gold : c), lum: j ? .45 : .85, extra: .8 });
      if (!ok2) continue;
      sparks.put(p, v, t, life, { drag: k, gravity: g, size: 2.4, tail: .04, a: pack(c), lum: 1.1 });
      for (let j = 0; j < bits; j++) sparks.put(p, v, t, between(.3, 1), { drag: k, gravity: g, size: 1, tail: .05, a: pack(PALETTE.gold), lum: .65, kind: KIND.glitter, delay: between(.08, life), extra: 4 });
    }
  }
  // Golden curtain from both edges of the deck. Each spark falls again and again until the end.
  function curtain(t, seconds) {
    const n = count(10500), fall = 4.1; if (!sparks.open(n, now, t + seconds + fall * 1.15)) return;
    for (let i = 0; i < n; i++) {
      const u = (i + rnd()) / n, edge = i % 2 ? DECK_HALF_WIDTH : -DECK_HALF_WIDTH, x = south.x + (north.x - south.x) * u + across[0] * edge, y = south.y + (north.y - south.y) * u - across[2] * edge;
      const wait = Math.abs(u - .5) * 1.3;          // opens from the middle outwards
      sparks.put(at(x, y, deckHeight(u)), [0, 1, 0], t, fall * between(.62, 1.1), { drag: .8, gravity: 15.5, size: .8, tail: .42, a: pack(PALETTE.gold), lum: .72, kind: KIND.fall, delay: wait + between(0, fall), extra: seconds - wait - fall });
    }
    for (const u of [.2, .5, .8]) { const s = arch(u); shine(t, at(s.x, s.y, 30), PALETTE.gold, .55, .9, seconds); }
  }

  // ---------- the finale ----------
  function writeShow(t0) {
    const C = PALETTE, part = 'show', cue = (s, run) => later(t0 + s, run, part);
    const shoot = (s, from, name, o = {}) => cue(s, t => launch(t, from, name, { part, ...o }));
    const near = barges.slice(0, 3).concat(opera), far = barges.slice(3), all = near.concat(far), spot = (list, i) => list.length ? list[i % list.length] : arch(.5);
    const wave = (s, seconds, n, o) => { for (let i = 0; i < n; i++) cue(s + seconds * i / (n - 1), t => fan(t, .03 + .94 * i / (n - 1), o.n, o.spread, o.reach, o.colours, o.tilt || 0)); };

    // 5 s: midnight. The whole arch fires at once and every barge answers.
    for (let i = 0; i < 9; i++) cue(5 + Math.abs(i - 4) * .03, t => fan(t, .04 + .115 * i, 5, .5, 150, [C.white, C.coral]));
    all.forEach((b, i) => shoot(5.05 + i * .04, b, 'chrysanthemum', { a: C.coral, b: C.gold, R: 135, height: 250, rise: 1.6 }));
    [.15, .5, .85].forEach((u, i) => shoot(5.1, arch(u), 'peony', { a: C.white, b: C.coral, R: i === 1 ? 135 : 110, height: i === 1 ? 315 : 265, rise: 1.5, lean: [(u - .5) * 60, (u - .5) * 160] }));
    // 6 to 12.5 s: colour changes, left and right in turn
    for (let i = 0; i < 9; i++) {
      const pair = [[C.rose, C.aqua], [C.coral, C.white], [C.aqua, C.rose]][i % 3], kind = ['peony', 'ring', 'peony', 'chrysanthemum'][i % 4], palm = i % 3 === 2;
      shoot(6 + i * .55, arch(i % 2 ? .82 - i * .03 : .18 + i * .03), kind, { a: pair[0], b: pair[1], R: 100 + i * 3 });
      shoot(6.2 + i * .55, spot(all, i), palm ? 'palm' : 'peony', { a: palm ? C.gold : pair[1], b: palm ? C.coral : pair[0], R: 115 });
    }
    // 12 to 16 s: two running waves of comets along the arch, south to north
    wave(12.2, 1.9, 19, { n: 3, spread: .32, reach: 125, colours: [C.gold, C.white], tilt: .18 });
    wave(14.1, 1.7, 19, { n: 5, spread: .55, reach: 150, colours: [C.coral, C.rose, C.white] });
    for (let i = 0; i < 4; i++) shoot(12.6 + i * .8, spot(near, i), 'crossette', { a: C.white, b: i % 2 ? C.aqua : C.rose, R: 115 });
    for (let i = 0; i < 4; i++) shoot(12.3 + i * .8, arch([.8, .25, .65, .4][i]), 'chrysanthemum', { a: [C.rose, C.coral][i % 2], b: C.gold, R: 120, height: 290 });
    // 16 to 24 s: the golden curtain, with willows hanging above it
    cue(16, t => curtain(t, 8.2));
    [.5, .2, .8, .38, .64].forEach((u, i) => shoot(15.3 + i * 1.1, arch(u), 'willow', { R: 145, height: 285 + (i % 2) * 30, rise: 1.9, lean: [(u - .5) * 40, (u - .5) * 120] }));
    for (let i = 0; i < 6; i++) shoot(16.4 + i * .95, spot(all, i), i % 2 ? 'strobe' : 'willow', { R: 130, a: i % 2 ? C.white : C.gold });
    // 21.6 to 25.5 s: quicker and quicker
    for (let i = 0; i < 16; i++) shoot(21.6 + 3.6 * Math.sqrt(i / 16), i % 2 ? spot(all, i >> 1) : arch(.1 + .8 * ((i * .382) % 1)), ['palm', 'ring', 'crackle', 'peony', 'crossette'][i % 5], { a: [C.gold, C.aqua, C.gold, C.rose, C.coral][i % 5], b: [C.coral, C.rose, C.white, C.aqua, C.white][i % 5], R: between(100, 130) });
    wave(24.9, .9, 13, { n: 3, spread: .3, reach: 130, colours: [C.white, C.gold] });
    // 25 s to the end: everything. Three volleys of fans, stacked breaks, then one last crown of gold.
    for (const s of [25.9, 26.9, 27.9]) for (let i = 0; i < 11; i++) cue(s + Math.abs(i - 5) * .035, t => fan(t, .04 + .092 * i, 5, .6, 165, s > 27.5 ? [C.gold, C.white] : s > 26.5 ? [C.rose, C.white] : [C.coral, C.white]));
    for (let i = 0; i < 26; i++) shoot(24.8 + i * .11, i % 5 < 3 ? arch(.06 + .88 * ((i * .618) % 1)) : spot(all, i), ['chrysanthemum', 'peony', 'crackle', 'peony'][i % 4], { a: [C.coral, C.rose, C.gold, C.aqua][i % 4], b: [C.gold, C.white, undefined, C.coral][i % 4], R: between(115, 155), rise: 1.5 });
    [.5, .08, .92, .29, .71].forEach((u, i) => shoot(26.6 + i * .06, arch(u), 'willow', { R: i ? 155 : 160, height: i ? 285 : 320, rise: 1.6, lean: [(u - .5) * 90, (u - .5) * 200] }));
    all.forEach((b, i) => shoot(26.7 + i * .05, b, 'willow', { R: 155, height: 280, rise: 1.7 }));
    [.24, .76].forEach((u, i) => shoot(27.5 + i * .05, arch(u), 'chrysanthemum', { a: C.coral, b: C.gold, R: 125, height: 215, rise: 1.5, lean: [0, 0] }));
    [.3, .7].forEach(u => shoot(27.5, arch(u), 'strobe', { R: 150, height: 270, rise: 1.6 }));
  }

  // ---------- quiet display ----------
  let lastQuiet = -1;
  function quietShell(t) {
    const r = rnd(), C = PALETTE, from = r < .68 || !barges.length ? arch(between(.1, .9)) : r < .8 && opera.length ? opera[0] : rnd() < .7 ? pick(barges.slice(0, 3)) : pick(barges);
    const choice = [['peony', C.coral, C.white], ['peony', C.rose, C.aqua], ['peony', C.aqua, C.rose], ['chrysanthemum', C.coral, C.gold], ['chrysanthemum', C.rose, C.white], ['willow', C.gold], ['palm', C.gold, C.coral], ['ring', C.aqua, C.rose], ['peony', C.coral], ['crossette', C.rose, C.white], ['strobe', C.white], ['chrysanthemum', C.aqua]];
    let i = Math.floor(rnd() * choice.length); if (i === lastQuiet) i = (i + 5) % choice.length; lastQuiet = i; const [name, a, b] = choice[i];      // never the same twice in a row
    launch(t, from, name, { a, b, R: between(90, 130) });
  }

  // ---------- public ----------
  const busy = () => showStart !== null && now < showStart + SHOW_LENGTH;
  const clearAll = () => { queue = []; glows.length = 0; sparks.clear(); trails.clear(); };
  return {
    object, light, lights,
    update(t, camera, viewportHeightPx) {
      if (!started) { started = true; epoch = t; nextIdle = t + .3; }
      if (started && t < now - .5) { clearAll(); showStart = null; epoch = t; nextIdle = t + .3; }     // the clock was set back
      const step = Math.max(0, t - now); now = t; calmDown = 1 / (1 + trails.live() / (MAX_TRAILS * 1.6));
      uniforms.uBusy.value += (calmDown * calmDown - uniforms.uBusy.value) * Math.min(1, step * 3);     // eased, so live sparks do not jump in brightness
      if (viewportHeightPx) uniforms.uHeight.value = viewportHeightPx;
      if (fading !== null) { const f = 1 - (t - fading) / .7; if (f <= 0) { clearAll(); fading = null; uniforms.uFade.value = 1; nextIdle = t + .3; } else uniforms.uFade.value = f; }
      if (showStart !== null && !busy()) { showStart = null; nextIdle = t + 2.5; }
      // Fire what is due. Anything long overdue (the tab was hidden) is dropped, so nothing piles up.
      while (queue.length && queue[0].time <= t) { const e = queue.shift(); if (t - e.time < .35) e.run(e.time); }
      if (idling && !calm && !busy() && fading === null && t >= nextIdle) { quietShell(t); nextIdle = t + between(1, 1.6); }
      const left = sparks.tidy(t) + trails.tidy(t); if (!left) epoch = t;
      uniforms.uTime.value = t - epoch;
      updateLights();
    },
    idle(on) { if (on && !idling) nextIdle = Math.max(nextIdle, now + .3); idling = !!on; },
    show(t0 = now) { if (fading !== null) { clearAll(); fading = null; uniforms.uFade.value = 1; } queue = queue.filter(e => e.part !== 'show'); showStart = t0; writeShow(t0); },
    stop() { queue = []; showStart = null; if (fading === null && sparks.live() + trails.live()) fading = now; },
    showing: () => busy(),
    stats: () => ({ sparks: sparks.live(), trails: trails.live(), dropped: sparks.dropped + trails.dropped }),
  };
};
