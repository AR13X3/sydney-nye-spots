// Final picture: renders the scene to a texture, adds glow to bright things, softens the top and bottom like a photo of a small model, then outputs.
window.Post = function (THREE, rn, small) {
  const gl2 = rn.capabilities.isWebGL2, hf = gl2 && !!rn.extensions.get('EXT_color_buffer_float') || gl2 && !!rn.extensions.get('EXT_color_buffer_half_float');
  const type = hf ? THREE.HalfFloatType : THREE.UnsignedByteType, opt = { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
  const scene = gl2 ? new THREE.WebGLMultisampleRenderTarget(4, 4, { ...opt, depthBuffer: true, stencilBuffer: false }) : new THREE.WebGLRenderTarget(4, 4, opt);
  if (gl2) scene.samples = small ? 2 : 4;
  const LEVELS = small ? 4 : 6, down = [], up = [];
  for (let i = 0; i < LEVELS; i++) { down.push(new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: false })); up.push(new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: false })); }
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(); quad.frustumCulled = false; qs.add(quad);
  const vs = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
  const mat = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: 'varying vec2 u;' + fs, uniforms, depthTest: false, depthWrite: false });
  const first = mat(`uniform sampler2D t; uniform vec2 px;
    vec3 g(vec2 o){ vec3 c = min(texture2D(t, u + o * px).rgb, vec3(6.)); float l = max(c.r, max(c.g, c.b)); return c * smoothstep(.62, 1.15, l) / (1. + l * .25); }
    void main(){ gl_FragColor = vec4((g(vec2(-1.)) + g(vec2(1., -1.)) + g(vec2(-1., 1.)) + g(vec2(1.))) * .25, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
  const half = mat(`uniform sampler2D t; uniform vec2 px; vec3 g(float x, float y){ return texture2D(t, u + vec2(x, y) * px).rgb; }
    void main(){ gl_FragColor = vec4(g(0.,0.) * .25 + (g(-1.,-1.) + g(1.,-1.) + g(-1.,1.) + g(1.,1.)) * .125 + (g(-2.,0.) + g(2.,0.) + g(0.,-2.) + g(0.,2.)) * .0625, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
  const grow = mat(`uniform sampler2D t, b; uniform vec2 px; uniform float k; vec3 g(float x, float y){ return texture2D(t, u + vec2(x, y) * px).rgb; }
    void main(){ vec3 c = g(0.,0.) * .25 + (g(-1.,0.) + g(1.,0.) + g(0.,-1.) + g(0.,1.)) * .125 + (g(-1.,-1.) + g(1.,-1.) + g(-1.,1.) + g(1.,1.)) * .0625; gl_FragColor = vec4(texture2D(b, u).rgb + c * k, 1.); }`, { t: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() }, k: { value: .85 } });
  const last = mat(`uniform sampler2D t, b; uniform vec2 px; uniform float glow, tilt, focus, time, veil;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      float r = tilt * smoothstep(.16, .62, abs(u.y - focus)); vec3 c = texture2D(t, u).rgb;
      if (r > .3) { vec3 s = min(c, vec3(3.)); float n = 1.; for (int i = 0; i < ${small ? 8 : 18}; i++) { float f = float(i) + .5, a = f * 2.39996, q = sqrt(f / ${small ? 8 : 18}.) * r; s += min(texture2D(t, u + vec2(cos(a), sin(a)) * q * px).rgb, vec3(3.)); n += 1.; } c = s / n; }
      c += texture2D(b, u).rgb * glow;
      c = c / (1. + max(c.r, max(c.g, c.b)) * .22) * 1.12;                       // keep highlights coloured instead of clipping to white
      vec2 v = u - .5; c *= 1. - dot(v, v) * .62;
      c = mix(c, vec3(.082, .051, .11), veil) + (h(u + fract(time)) - .5) / 190.;  // fine grain hides banding in the dark
      gl_FragColor = vec4(c, 1.);
    }`, { t: { value: scene.texture }, b: { value: null }, px: { value: new THREE.Vector2() }, glow: { value: .5 }, tilt: { value: 0 }, focus: { value: .5 }, time: { value: 0 }, veil: { value: 0 } });
  const pass = (m, to) => { quad.material = m; rn.setRenderTarget(to); rn.render(qs, cam); };
  return {
    u: last.uniforms, target: scene,
    size(w, h) { scene.setSize(w, h); last.uniforms.px.value.set(1 / w, 1 / h); for (let i = 0, a = w, b = h; i < LEVELS; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); down[i].setSize(a, b); up[i].setSize(a, b); } },
    render(sc, c) {
      rn.setRenderTarget(scene); rn.clear(); rn.render(sc, c);
      first.uniforms.t.value = scene.texture; first.uniforms.px.value.set(1 / scene.width, 1 / scene.height); pass(first, down[0]);
      for (let i = 1; i < LEVELS; i++) { half.uniforms.t.value = down[i - 1].texture; half.uniforms.px.value.set(1 / down[i - 1].width, 1 / down[i - 1].height); pass(half, down[i]); }
      let prev = down[LEVELS - 1]; for (let i = LEVELS - 2; i >= 0; i--) { grow.uniforms.t.value = prev.texture; grow.uniforms.b.value = down[i].texture; grow.uniforms.px.value.set(1 / prev.width, 1 / prev.height); pass(grow, up[i]); prev = up[i]; }
      last.uniforms.b.value = prev.texture; pass(last, null);
    }
  };
};
