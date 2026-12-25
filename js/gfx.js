'use strict';
/* ===== Графика: материалы, небо, рельеф, вода, трава, деревья, частицы, постобработка ===== */
const GU = { // общие юниформы всех материалов
  uTime: { value: 0 }, uSunDir: { value: V3(0, 1, 0) }, uFogSun: { value: new THREE.Color() }, uFogP: { value: new THREE.Vector4(.002, .02, .15, 6) },
  uNoise: { value: null }, uWind: { value: 1 }, uPl: { value: V3() }, uCam: { value: V3() }, uMap: { value: null }, uSize: { value: 500 }, uCloud: { value: .3 }, uRim: { value: new THREE.Color(0x223344) },
  uBB: { value: 0 }, uWA: { value: null }, uWN: { value: null }, uCA: { value: null }, uCN: { value: null },
};
THREE.ShaderChunk.fog_pars_vertex = `varying vec3 vFogW;`;
THREE.ShaderChunk.fog_vertex = `vFogW = mvPosition.xyz * mat3(viewMatrix);`;
THREE.ShaderChunk.fog_pars_fragment = `
varying vec3 vFogW; uniform vec3 fogColor; uniform vec3 uSunDir; uniform vec3 uFogSun; uniform vec4 uFogP;
vec4 fogCalc(vec3 fr){ float d=length(fr); vec3 rd=fr/max(d,1e-4); float b=uFogP.z;
  float ry=rd.y*b; float hi=abs(ry)<1e-4? d : (1.-exp(-clamp(d*ry,-30.,30.)))/ry;
  float dens=uFogP.x*d + uFogP.y*exp(-b*max(cameraPosition.y,0.))*max(hi,0.);
  float f=1.-exp(-dens); float s=pow(max(dot(rd,uSunDir),0.),uFogP.w);
  return vec4(mix(fogColor,uFogSun,s*.85),f); }`;
THREE.ShaderChunk.fog_fragment = `vec4 fgc=fogCalc(vFogW); gl_FragColor.rgb=mix(gl_FragColor.rgb,fgc.rgb,fgc.a);`;

// тени мягко сходят на нет у края карты теней, без прямой границы
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace('return shadow;', 'vec2 sEd = abs(shadowCoord.xy - .5) * 2.; return mix(shadow, 1., smoothstep(.72, .98, max(sEd.x, sEd.y)));');

const GLSL_TBN = `
vec3 tbnN(vec3 N, vec3 p, vec2 uv, vec2 nxy){ vec3 dp1=dFdx(p),dp2=dFdy(p); vec2 a=dFdx(uv),b=dFdy(uv); vec3 q1=cross(dp2,N),q2=cross(N,dp1); vec3 T=q1*a.x+q2*b.x, B=q1*a.y+q2*b.y; float k=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20)); return normalize(T*k*nxy.x+B*k*nxy.y+N*sqrt(max(1.-dot(nxy,nxy),.05))); }`;
const hookId = { n: 0 };
function M(p = {}, o = {}) {
  const m = o.lambert ? new THREE.MeshLambertMaterial(p) : new THREE.MeshStandardMaterial(Object.assign({ roughness: .9, metalness: 0 }, p));
  const id = 'h' + (o.key || (Object.keys(o).length ? ++hookId.n : 0));
  m.customProgramCacheKey = () => id;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, GU, o.uniforms || {}); if (o.key === 'tree') s.vertexShader = s.vertexShader.replace('#include <project_vertex>', 'vec4 mvPosition=viewMatrix*modelMatrix*vec4(ip+transformed,1.); gl_Position=projectionMatrix*mvPosition;').replace('#include <worldpos_vertex>', 'vec4 worldPosition=modelMatrix*vec4(ip+transformed,1.);');
    s.vertexShader = `uniform float uTime; uniform sampler2D uNoise; uniform float uWind; uniform vec3 uPl; uniform vec3 uCam; uniform sampler2D uMap; uniform float uSize; varying vec3 vWP; varying vec3 vWN;\n${o.vPars || ''}\n` + s.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vNorm || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vPos || ''}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n vWP=cameraPosition+vFogW; vWN=transformedNormal*mat3(viewMatrix);`);
    s.fragmentShader = `precision highp sampler2DArray; uniform sampler2DArray uWA,uWN,uCA,uCN; ${GLSL_TBN} uniform float uTime; uniform sampler2D uNoise; uniform sampler2D uMap; uniform float uSize; uniform float uCloud; uniform vec3 uRim; varying vec3 vWP; varying vec3 vWN;\n${o.fPars || ''}\n` + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.fCol || ''}\n diffuseColor.rgb*=1.-uCloud*smoothstep(.42,.62,texture2D(uNoise,vWP.xz*.0035+uTime*.0022).r);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.fRough || ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.fMetal || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.fNorm || ''}`)
      .replace('#include <opaque_fragment>', `${o.fOut || ''}\n#include <opaque_fragment>`);
  };
  return m;
}

function noiseTex() {
  const N = 256, d = new Uint8Array(N * N * 4), pn = (x, y, p, s) => { let r = 0, a = .5, n = 0; for (let o = 0; o < 5; o++) { r += a * noise2(x * p + s * 31, y * p + s * 17, 0); n += a; a *= .5; p *= 2; } return r / n; };
  const per = (x, y, p, s) => { let r = 0, a = .5, n = 0; for (let o = 0; o < 5; o++) { const xx = x * p, yy = y * p, xi = Math.floor(xx), yi = Math.floor(yy), xf = xx - xi, yf = yy - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), h = (a, b) => hash2(((a % p) + p) % p + s * 101, ((b % p) + p) % p + s * 57); r += a * lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v); n += a; a *= .5; p *= 2; } return r / n; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4, u = x / N, v = y / N; d[i] = 255 * per(u, v, 4, 1); d[i + 1] = 255 * per(u, v, 6, 2); d[i + 2] = 255 * per(u, v, 16, 3); d[i + 3] = 255 * hash2(x, y); }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
function canvasTex(w, h, fn, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const Tex = {
  init() {
    GU.uNoise.value = noiseTex(); const R = RNG(5);
    for (const k in FTEX) { const t = this[k] = new THREE.Texture(), i = new Image(); i.onload = () => { t.image = i; t.needsUpdate = true; }; i.src = FTEX[k]; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; }
    for (const k in TTEX) { const t = new THREE.Texture(); TTEX_[k] = { t }; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; }
    const im = (k) => { const t = new THREE.Texture(), i = new Image(); i.onload = () => { t.image = i; t.needsUpdate = true; }; i.src = ART[k]; t.colorSpace = THREE.SRGBColorSpace; return t; };
    this.icon = im('icon'); this.icon2 = im('icon2'); this.ban = im('ban'); this.apse = im('apse');
  },
  /* сборка массивов текстур: [альбедо] и [нормаль XY + шероховатость] */
  async arrays(progress) {
    const total = WTEX.length + CTEX.length; let done = 0; await Promise.all(Object.keys(TTEX).map(k => new Promise(ok => { const i = new Image(); i.onload = () => { TTEX_[k].t.image = i; TTEX_[k].t.needsUpdate = true; ok(); }; i.onerror = ok; i.src = TTEX[k][0]; }))); const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
    const mk = async (list, N) => { const A = new Uint8Array(N * N * 4 * list.length), B = new Uint8Array(N * N * 4 * list.length), c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true });
      for (let k = 0; k < list.length; k++) { for (const [q, D] of [[0, A], [1, B]]) { const im = await load(list[k][q]); g.drawImage(im, 0, 0, N, N); D.set(g.getImageData(0, 0, N, N).data, N * N * 4 * k); } list[k] = null; progress(++done / total); await new Promise(r => setTimeout(r)); }
      const T = (D, srgb) => { const t = new THREE.DataArrayTexture(D, N, N, list.length); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }; return [T(A, true), T(B, false)]; };
    [GU.uWA.value, GU.uWN.value] = await mk(WTEX, G.settings.quality === 'low' ? 512 : 1024); [GU.uCA.value, GU.uCN.value] = await mk(CTEX, 512);
  },
};

/* ---------- Темы освещения ---------- */
const THEMES = {
  winter: { az: 205, el: 5, sun: 0xffa070, si: 1.5, hs: 0x6f86b8, hg: 0x6a7490, hi: 1.25, zen: 0x1c2b52, hor: 0x8d8fae, fs: 0xe59a78, vol: .0014, hz: .9, fog: [.0018, .006, .12, 6], cloud: .55, cc: 0xb99aa6, cs: 0x3c4466, stars: .35, exp: 1.05, ray: .5, sat: 1.0, tint: [.97, 1, 1.08], g: [0xdfe6f2, 0xc9d4e8, 0x8f8a8c, 0xb8c0d0], leaf: [0x8a6a4a], dim: .8, grass: 0xd8d0b8, grassD: .42, snow: 1, water: 0x223349 },
  summer: { az: 140, el: 42, sun: 0xfff0d4, si: 3.4, hs: 0x9cc4f2, hg: 0x6c7a44, hi: 1.25, zen: 0x2b66b8, hor: 0xb6d4ea, fs: 0xfff1d2, vol: .0006, hz: .45, fog: [.0006, .0014, .12, 10], cloud: .5, cc: 0xffffff, cs: 0x9fb2cc, stars: 0, exp: .9, ray: .35, sat: 1.12, tint: [1.02, 1.01, .97], g: [0x5f8a2c, 0x83a03c, 0x9a7a52, 0xb9a67c], leaf: [0x5f8f2e, 0x76a338, 0x4c7d2a], grass: 0x8fb344, grassD: 1, snow: 0, water: 0x1d4a55, flowers: .16 },
  neva: { az: 250, el: 12, sun: 0xffd4a4, si: 3.5, hs: 0xa0b6d8, hg: 0x5d6038, hi: 1.05, zen: 0x35629f, hor: 0xd4cabc, fs: 0xffdcae, vol: .0016, hz: .7, fog: [.0009, .0042, .12, 7], cloud: .58, cc: 0xffe6cc, cs: 0x868e9e, stars: 0, exp: 1.0, ray: .4, sat: 1.04, tint: [1.02, 1, .97], g: [0x56762a, 0x7b8a35, 0x7d6546, 0x9f8f70], leaf: [0x55802c, 0x6d8f33, 0x47702a], grass: 0x8fa03f, grassD: 1, snow: 0, water: 0x1c3a48, flowers: .1 },
  oka: { az: 75, el: 22, sun: 0xffd2a0, si: 3.6, hs: 0xa8c4ea, hg: 0x6b5a34, hi: 1.0, zen: 0x2f66a8, hor: 0xc4d0dc, fs: 0xffdcb0, vol: .0007, hz: .5, fog: [.0006, .0016, .10, 9], cloud: .36, cc: 0xfff0dc, cs: 0x8b97aa, stars: 0, exp: 1.08, ray: .28, sat: 1.12, tint: [1.02, 1, .97], g: [0x64742c, 0x8c8a3a, 0x7a5f40, 0xa3906c], leaf: [0xd08a24, 0xb85a1c, 0xe0a832, 0x9f8a2c, 0xa53c1a], grass: 0xa8a24a, grassD: 1, snow: 0, water: 0x1f3d4a, autumn: 1, leaves: .9 },
  kulikovo: { az: 95, el: 8, sun: 0xffcc98, si: 3.6, hs: 0xa4b0d0, hg: 0x70603c, hi: 1.05, zen: 0x44689e, hor: 0xd8c6b0, fs: 0xffd6a4, vol: .0016, hz: 1.45, fog: [.0022, .016, .16, 5], cloud: .62, cc: 0xffdfc4, cs: 0x848894, stars: 0, exp: 1.0, ray: .5, sat: 1.02, tint: [1.03, 1, .96], g: [0x857d3c, 0xa0904a, 0x7c6444, 0x9c8a66], leaf: [0xb8862c, 0x8f7a2c, 0xa05a22], grass: 0xc0a858, grassD: 1, snow: 0, water: 0x1f3d4a, autumn: 1, leaves: .15 },
  ugra: { az: 60, el: 24, sun: 0x9db8ff, si: 1.5, hs: 0x44598c, hg: 0x20283a, hi: 1.15, zen: 0x070d20, hor: 0x24365a, fs: 0x5672a8, vol: .002, hz: .8, fog: [.0024, .009, .14, 5], cloud: .5, cc: 0x4b5b80, cs: 0x131a30, stars: 1, exp: 1.45, ray: .35, sat: .92, tint: [.93, .99, 1.12], g: [0x9aa6b8, 0x6c7466, 0x5a4a3a, 0x7b7a78], leaf: [0x8a6428, 0x6d5424], dim: .42, grass: 0x8a8874, grassD: .5, snow: .6, water: 0x0d1828, autumn: 1, leaves: .6 },
  dawn: { az: 100, el: 5, sun: 0xffc08a, si: 2.9, hs: 0x9aaedc, hg: 0x5c5244, hi: 1.05, zen: 0x32508a, hor: 0xe4bea2, fs: 0xffc894, vol: .0012, hz: .8, fog: [.0011, .0075, .2, 7], cloud: .5, cc: 0xffd6ba, cs: 0x7c8096, stars: .08, exp: 1.05, ray: .6, sat: 1.0, tint: [1.02, 1, .98], g: [0x7f7d30, 0xa08a38, 0x7a5f40, 0xa3906c], leaf: [0xd08a24, 0xb85a1c, 0xe0a832, 0x9f8a2c, 0xa53c1a], grass: 0xb99c48, grassD: 1, snow: 0, water: 0x22404c, autumn: 1, leaves: .9 },
  izba: { az: 205, el: 20, sun: 0x88a0ff, si: .25, hs: 0x5a6080, hg: 0x4a2a18, hi: .5, zen: 0x101830, hor: 0x28304a, fs: 0x33405c, fog: [.004, 0, .1, 4], cloud: .3, cc: 0x444a66, cs: 0x141a2e, stars: 1, exp: 1.35, ray: 0, sat: 1.05, tint: [1.06, 1, .92], g: [0x3a2a1c, 0x3a2a1c, 0x3a2a1c, 0x3a2a1c], leaf: [0x555555], grass: 0, grassD: 0, snow: 0, water: 0x111111 },
};

/* ---------- Мир ---------- */
class World {
  constructor(o) {
    this.o = o; const T = this.T = Object.assign({}, THEMES[o.theme], o.themeX || {}); this.size = o.size || 480; this.N = 321;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(T.hor, .001);
    this.colliders = []; this.grid = new Map(); this.platforms = []; this.updaters = []; this.R = RNG(o.seed || 7); this.interior = !!o.interior;
    this.light(); if (!this.interior) { this.sky(); this.terrain(); if (o.water !== false) this.water(); this.hills(); if (T.grassD > 0) { this.grass(); if (G.settings.quality !== 'low') this.grass(1); } }
    this.parts = new Particles(this); if (o.weather) this.weather(o.weather);
  }
  light() {
    const T = this.T, s = this.scene, a = T.az * Math.PI / 180, e = T.el * Math.PI / 180, dir = this.sunDir = V3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    this.fill = new THREE.PointLight(0xffe2c4, 0, 9, 1.1); this.scene.add(this.fill); const sun = this.sun = new THREE.DirectionalLight(T.sun, T.si); sun.castShadow = G.settings.quality !== 'low'; const q = G.settings.quality === 'high' ? 2048 : 1024; sun.shadow.mapSize.set(q, q); const c = sun.shadow.camera, r = this.o.shadowR || 34; c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 240; sun.shadow.bias = -.0006; sun.shadow.normalBias = .05;
    s.add(sun, sun.target); s.add(new THREE.HemisphereLight(T.hs, T.hg, T.hi * (this.interior ? 1.6 : .75)));
    GU.uSunDir.value.copy(dir); GU.uFogSun.value.set(T.fs); GU.uFogP.value.set(...T.fog); GU.uCloud.value = this.interior || T.stars > .5 ? 0 : T.cloud * .75; GU.uRim.value.set(T.hs).multiplyScalar(.25);
  }
  sky() {
    const T = this.T, m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, transparent: false, blending: THREE.NoBlending,
      uniforms: { uTime: GU.uTime, uNoise: GU.uNoise, uSunDir: GU.uSunDir, zen: { value: new THREE.Color(T.zen) }, hor: { value: new THREE.Color(T.hor) }, fs: { value: new THREE.Color(T.fs) }, sunc: { value: new THREE.Color(T.sun) }, cc: { value: new THREE.Color(T.cc) }, cs: { value: new THREE.Color(T.cs) }, cov: { value: T.cloud }, stars: { value: T.stars }, env: { value: 0 }, gnd: { value: new THREE.Color(T.hg) } },
      vertexShader: `varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
      fragmentShader: `varying vec3 d; uniform float uTime,cov,stars,env; uniform vec3 gnd; uniform sampler2D uNoise; uniform vec3 uSunDir,zen,hor,fs,sunc,cc,cs;
      float cl(vec2 p){ return texture2D(uNoise,p).r*.6+texture2D(uNoise,p*2.7+.3).g*.28+texture2D(uNoise,p*7.1).b*.12; }
      void main(){ vec3 r=normalize(d); float h=max(r.y,0.); float s=max(dot(r,uSunDir),0.);
        vec3 c=mix(hor,zen,1.-exp(-h*3.6)); c=mix(c,fs,pow(s,5.)*.75*exp(-h*2.2));
        float st=0.; if(stars>0.){ vec2 q=r.xz/(1.+r.y)*90.; vec2 iq=floor(q); vec4 n=texture2D(uNoise,(iq+.5)/256.); float k=step(.985,n.a); vec2 f=fract(q)-.5; st=k*smoothstep(.28,.0,length(f))*(.6+.4*sin(uTime*2.+n.r*60.))*smoothstep(.02,.3,r.y); }
        vec2 p=r.xz/(r.y+.13)*.075+uTime*.0009; float n=cl(p); float a=smoothstep(1.-cov-.12,1.-cov+.2,n+.06); float n2=cl(p+uSunDir.xz*.025);
        float lit=clamp(.55+(n-n2)*5.,0.,1.); vec3 cloud=mix(cs,cc,lit)+sunc*pow(s,12.)*.9*(1.-a*.6);
        c+=st*stars*2.*(1.-a); float disc=smoothstep(.99965,.9999,s); c+=sunc*(pow(s,420.)*2.+pow(s,40.)*.35);
        c=mix(c,cloud,a*smoothstep(.0,.16,r.y)*.92); c+=sunc*disc*(stars>.5?3.:22.)*(1.-a*.7)*(1.-env);
        c=mix(c,mix(hor,fs,pow(s,5.)*.85),exp(-h*16.)*.9); if(env>.5&&r.y<0.) c=mix(c,gnd*.55,smoothstep(0.,-.18,r.y));
        gl_FragColor=vec4(c,0.); }` });
    const sk = this.skyM = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), m); sk.frustumCulled = false; sk.renderOrder = -10; this.scene.add(sk);
    const es = new THREE.Scene(), e2 = new THREE.Mesh(sk.geometry, m); e2.frustumCulled = false; es.add(e2); m.uniforms.env.value = 1; const pg = new THREE.PMREMGenerator(Gfx.r); this.envRT = pg.fromScene(es, .02, .1, 2000); pg.dispose(); m.uniforms.env.value = 0; this.scene.environment = this.envRT.texture;
  }
  terrain() {
    const N = this.N, S = this.size, o = this.o, T = this.T, H = this.H = new Float32Array(N * N), D = new Float32Array(N * N), P = new Float32Array(N * N);
    const flats = o.flats || [], paths = o.paths || [];
    const seg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
    for (const f of flats) if (f.y === undefined) f.y = o.h(f.x, f.z);
    const hf = (x, z) => { let h = o.h(x, z); for (const f of flats) { const d = Math.hypot(x - f.x, z - f.z), k = 1 - sstep(f.r, f.r * 1.7 + 3, d); if (k > 0) h = lerp(h, f.y, k); } return h; };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i / (N - 1) - .5) * S, z = (j / (N - 1) - .5) * S, k = j * N + i, h = hf(x, z); H[k] = h;
      let p = 0; for (const w of paths) for (let q = 1; q < w.p.length; q++) p = Math.max(p, 1 - sstep(w.w * .5, w.w * 1.25, seg(x, z, w.p[q - 1], w.p[q])));
      for (const f of flats) if (f.dirt) p = Math.max(p, f.dirt * (1 - sstep(f.r * .6, f.r * 1.05, Math.hypot(x - f.x, z - f.z))));
      P[k] = p; const rd = this.o.reeds === false ? 0 : sstep(-.42, -.2, h) * (1 - sstep(.12, .3, h)) * sstep(.44, .6, noise2(x * .09 + 5, z * .09)) * (1 - p) * .95; D[k] = rd > .1 ? rd : clamp((1 - p * 1.5) * sstep(.25, .9, h) * (o.grassFn ? o.grassFn(x, z, h) : 1) * (.45 + .8 * noise2(x * .06, z * .06)));
    }
    const g = new THREE.PlaneGeometry(S, S, N - 1, N - 1); g.rotateX(-Math.PI / 2); const pa = g.attributes.position; for (let i = 0; i < N * N; i++) pa.setY(i, H[i]); g.computeVertexNormals();
    const na = g.attributes.normal, tex = new Uint16Array(N * N * 4), hfl = THREE.DataUtils.toHalfFloat; for (let i = 0; i < N * N; i++) { tex[i * 4] = hfl(H[i]); tex[i * 4 + 1] = hfl(D[i] * (na.getY(i) > .8 ? 1 : 0)); tex[i * 4 + 2] = hfl(P[i]); tex[i * 4 + 3] = hfl(1); }
    const mt = this.map = new THREE.DataTexture(tex, N, N, THREE.RGBAFormat, THREE.HalfFloatType); mt.magFilter = mt.minFilter = THREE.LinearFilter; mt.needsUpdate = true; GU.uMap.value = mt; GU.uSize.value = S;
    const C = h => ({ value: new THREE.Color(h) });
    const mat = M({ color: 0xffffff }, {
      uniforms: { gT: C(T.grass || T.g[1]), gA: C(T.g[0]), gB: C(T.g[1]), gD: C(T.g[2]), gS: C(T.g[3]), snow: { value: T.snow }, lvs: { value: T.leaves || 0 }, pud: { value: T.pud === undefined ? .22 : T.pud } },
      fPars: `uniform vec3 gT,gA,gB,gD,gS; uniform float snow,lvs,pud; float gRg; vec2 gN;`,
      fCol: `vec2 w=vWP.xz; vec3 wn=normalize(vWN); float vd=length(vFogW); vec3 a1=texture2D(uNoise,w*.011).rgb,a2=texture2D(uNoise,w*.09).rgb,a3=texture2D(uNoise,w*.55).rgb; vec4 mm=texture2D(uMap,w/uSize+.5); float pth=mm.b;
        vec2 u1=w*.42, u2=mat2(.8,.6,-.6,.8)*w*.13+.37; float fk=smoothstep(8.,45.,vd)*.75;
        #define SM(L) mix(texture(uWA,vec3(u1,L)),texture(uWA,vec3(u2,L)),fk)
        #define SN(L) mix(texture(uWN,vec3(u1,L)),texture(uWN,vec3(u2,L)),fk)
        float wD=smoothstep(.35,.62,pth+(a2.r-.5)*.8+(a3.g-.5)*.35), wR=smoothstep(.88,.74,wn.y+(a2.g-.5)*.12), wS=smoothstep(1.0,.3,vWP.y+(a2.r-.5)*.9), wL=lvs*smoothstep(.42,.58,a1.g*.6+a2.b*.4);
        vec3 alb=SM(0.).rgb; vec3 nn=SN(0.).rgb; float lg=dot(alb,vec3(.33)); alb=mix(gA,gB,smoothstep(.3,.7,a1.r*.6+a2.g*.4))*(.35+lg*3.6)*.8; { vec3 rt=SM(0.).rgb; vec3 tn=gB/max(dot(gB,vec3(.33)),.05); alb=mix(alb*.85,rt*1.7*mix(vec3(1.),tn,.6),snow>.5?0.:.5); }
        if(wL>.01){ alb=mix(alb,SM(1.).rgb*2.2*mix(vec3(1.),gB*3.,.45),wL); nn=mix(nn,SN(1.).rgb,wL); }
        if(wD>.01){ alb=mix(alb,SM(2.).rgb*(gD*5.2),wD); nn=mix(nn,SN(2.).rgb,wD); }
        if(wR>.01){ alb=mix(alb,SM(4.).rgb*1.1,wR); nn=mix(nn,SN(4.).rgb,wR); }
        if(wS>.01){ alb=mix(alb,SM(5.).rgb*(gS*2.6),wS); nn=mix(nn,SN(5.).rgb,wS); }
        float wet=smoothstep(.36,.02,vWP.y); wet=max(wet,wD*smoothstep(.55,.72,a1.b*.5+a2.g*.5)*.8*pud); 
        if(snow>0.){ float sn=smoothstep(.35,.6,snow*(1.15-wD*.75)-wR*.7+(a2.g-.5)*.6*(1.6-snow)+(a3.r-.5)*.25)*(1.-wet)*smoothstep(.22,.75,vWP.y+(a1.g-.5)*.35); alb=mix(alb,SM(3.).rgb*vec3(1.02,1.08,1.2)*1.25,sn); nn=mix(nn,SN(3.).rgb,sn); }
        alb*=1.-.5*wet; gN=(nn.xy*2.-1.)*(1.-wet*.75)*mix(1.,.62,max(wD,wS)); gRg=mix(clamp(nn.z,.5,1.),.34,wet); if(vWP.y<0.){ vec2 cp=w*.21+gN*.05; float c1=texture2D(uNoise,cp+uTime*vec2(.021,.013)).r,c2=texture2D(uNoise,cp*1.3-uTime*vec2(.017,.02)+.5).r; float cs=pow(1.-abs(c1-c2)*3.2,8.); alb*=1.+max(cs,0.)*2.2*smoothstep(-2.2,-.05,vWP.y)*smoothstep(0.,-.12,vWP.y); } { float yl=dot(alb,vec3(.3,.6,.1)); alb=mix(vec3(yl),alb,.72); alb=mix(alb,mix(alb,vec3(yl)*vec3(1.05,.95,.72),.5*smoothstep(.2,.6,mm.g)*smoothstep(60.,20.,vd))*mix(.72,.30,smoothstep(.2,.6,mm.g)*smoothstep(60.,20.,vd)),(1.-wD)*(1.-wR)*(1.-wS)*(snow>.5?0.:1.)); } { float gf=smoothstep(16.,48.,vd)*(1.-wD)*(1.-wR)*(1.-wS)*(1.-min(snow*1.6,1.)); vec3 gc=gT*mix(vec3(.72,.92,.62),vec3(1.16,1.02,.80),smoothstep(.35,.65,texture2D(uNoise,w*.017+.2).g)); float yy=dot(gc,vec3(.3,.6,.1)); gc=mix(vec3(yy)*vec3(1.08,1.,.8),gc,.60); float st=texture2D(uNoise,w*vec2(.9,.35)).r*.6+texture2D(uNoise,w*.23).b*.5; alb=mix(alb,gc*(.30+.62*st),gf*.9); gN*=1.-gf*.4; } diffuseColor.rgb=alb;`,
      fRough: `roughnessFactor=mix(max(gRg,mix(.72,.42,smoothstep(.30,.04,vWP.y))),1.,smoothstep(.03,-.03,vWP.y));`,
      fNorm: `{ vec3 wn=normalize(vWN); vec3 q=normalize(vec3(wn.x+gN.x*1.2,wn.y,wn.z-gN.y*1.2)); normal=normalize((viewMatrix*vec4(q,0.)).xyz); }`,
    });
    const m = this.ground = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m);
  }
  h(x, z) { if (!this.H) return 0; const N = this.N, S = this.size, u = clamp((x / S + .5) * (N - 1), 0, N - 1.001), v = clamp((z / S + .5) * (N - 1), 0, N - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, H = this.H, k = j * N + i; return lerp(lerp(H[k], H[k + 1], a), lerp(H[k + N], H[k + N + 1], a), b); }
  /* высота с учётом помостов */
  gy(x, z, cur = 1e9) { let h = this.interior ? 0 : this.h(x, z); for (const p of this.platforms) { const dx = x - p.x, dz = z - p.z, c = Math.cos(p.r || 0), s = Math.sin(p.r || 0), lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < p.hx && Math.abs(lz) < p.hz && p.y > h && p.y < cur + .75) h = p.y; } return h; }
  hills() {
    const T = this.T, S = this.size, bw = 150, bh = 20, rt = this.hillRT = new THREE.WebGLRenderTarget(3072, 320, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 }); rt.texture.wrapS = THREE.RepeatWrapping; rt.texture.anisotropy = 4;
    const kinds = this.o.farKinds || (T.leaf.length > 1 ? ['spruce', 'spruce', 'birch', 'pine', 'spruce', 'birch', 'oak'] : ['spruce', 'spruce', 'spruce', 'pine']), rr = RNG(31);
    const bake = () => { const sc = new THREE.Scene(), L0 = new THREE.DirectionalLight(T.sun, T.si), keep = this.scene, ct = [this.colliders, this.grid]; L0.position.set(.5, .7, .8); sc.add(L0, new THREE.HemisphereLight(T.hs, T.hg, T.hi * 1.2)); this.colliders = []; this.grid = new Map(); const hh = this.h; this.h = () => 0; this.scene = sc; const list = []; for (let i = 0; i < 120; i++) { const x = rr.r(0, bw), k = rr.pick(kinds), s = rr.r(.75, 1.25), z = -rr.r(0, 22); list.push({ x, z, k, s, nc: 1 }); if (x < 16) list.push({ x: x + bw, z, k, s, nc: 1 }); if (x > bw - 16) list.push({ x: x - bw, z, k, s, nc: 1 }); } this.trees(list); this.scene = keep; delete this.h; [this.colliders, this.grid] = ct; const cam = new THREE.OrthographicCamera(0, bw, bh, 0, .1, 100); cam.position.set(0, 0, 40); cam.updateMatrixWorld(); const r = Gfx.r, sa = r.shadowMap.enabled; const cl = GU.uCloud.value; const fp = GU.uFogP.value.clone(); GU.uFogP.value.set(0, 0, .15, 6); GU.uCloud.value = 0; GU.uBB.value = 1; r.setClearColor(0, 0); r.setRenderTarget(rt); r.clear(); r.render(sc, cam); r.setRenderTarget(null); GU.uCloud.value = cl; GU.uFogP.value.copy(fp); GU.uBB.value = 0; sc.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); };
    bake(); [[S * .53, 6, .06, 1], [S * .7, 26, .38, 1.15], [S * 1.0, 52, .62, 1.3]].forEach(([rad, ht, k, sc], li) => {
      const n = 480, pos = [], uv = [], idx = [], rep = Math.round(rad * 6.283 / (bw * sc)); for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), q = Math.min(1 / Math.max(Math.abs(ca), Math.abs(sa)), 1.25), x = ca * rad * (li ? 1 : q), z = sa * rad * (li ? 1 : q); let b = ht * fbm(ca * 3 + li * 9 + 20, sa * 3 + 20, 3) * 1.3; if (!li) b = Math.max(-.2, this.h(clamp(x, -S * .49, S * .49), clamp(z, -S * .49, S * .49))) - .4; const wet = false; for (const [y, v] of [[-4, -.3], [b, .004], [b + (wet ? .02 : bh * sc), 1]]) { pos.push(x, y, z); uv.push(i / n * rep + li * .37, v); } if (i < n) { const o = i * 3; for (const e of [0, 1]) idx.push(o + e, o + e + 3, o + e + 1, o + e + 1, o + e + 3, o + e + 4); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); const c = new THREE.Color(T.g[0]).multiplyScalar(.42); { const l = new THREE.Color(T.sun).multiplyScalar(T.si * Math.max(.12, Math.sin(T.el * Math.PI / 180)) * .55).add(new THREE.Color(T.hs).multiplyScalar(T.hi * .42)); c.multiply(l); }
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, fog: true, uniforms: { fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, fogNear: { value: 1 }, fogFar: { value: 2 }, uFogSun: GU.uFogSun, uFogP: GU.uFogP, t: { value: rt.texture }, c: { value: c }, h: { value: new THREE.Color(T.hor) }, f: { value: new THREE.Color(T.fs) }, k: { value: k * (T.hz || 1) }, bz: { value: .3 * (T.hz || 1) }, uSunDir: GU.uSunDir }, vertexShader: `varying vec3 w; varying vec2 u; void main(){ u=uv; w=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`, fragmentShader: THREE.ShaderChunk.fog_pars_fragment + `\nvarying vec3 w; varying vec2 u; uniform sampler2D t; uniform vec3 c,h,f; uniform float k,bz; void main(){ vec4 q=texture2D(t,vec2(u.x,clamp(u.y,.0,.998))); vec3 a=mix(texture2D(t,vec2(u.x*.7+w.y*.013,.10+.10*fract(w.y*.05+u.x*3.))).rgb,c,.55); if(u.y>.004){ float aw=max(fwidth(q.a),.12); if(q.a<.5-aw*.5) discard; a=q.rgb/q.a; } a*=min(1.,.8*(dot(h,vec3(.33))+.01)/(dot(a,vec3(.33))+.001)); vec3 r=normalize(w-cameraPosition); float kk=u.y>.004?k:k+.16; vec3 hz=mix(h,f,pow(max(dot(r,uSunDir),0.),5.)*.85); float K=clamp(kk+exp(-max(w.y+2.,0.)*.09)*bz,0.,1.); vec4 fq=fogCalc(w-cameraPosition); float F=min(fq.a,.93); gl_FragColor=vec4(F>K?mix(a,fq.rgb,F):mix(a,mix(hz,fq.rgb,F/max(K,.001)),K),1.); }` })); m.frustumCulled = false; this.scene.add(m); });
  }
  water() {
    const T = this.T, q = G.settings.quality; this.rt = q === 'low' ? null : new THREE.WebGLRenderTarget(q === 'high' ? 1024 : 640, q === 'high' ? 640 : 400, { type: THREE.HalfFloatType });
    this.rCam = new THREE.PerspectiveCamera(); this.rMat = new THREE.Matrix4(); const L = this.lights = [];
    const m = new THREE.ShaderMaterial({
      transparent: true, fog: true, uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), { uTime: GU.uTime, uNoise: GU.uNoise, uSunDir: GU.uSunDir, uFogSun: GU.uFogSun, uFogP: GU.uFogP, uMap: GU.uMap, uSize: GU.uSize, tR: { value: this.rt ? this.rt.texture : null }, tM: { value: this.rMat }, deep: { value: new THREE.Color(T.water) }, sunc: { value: new THREE.Color(T.sun).multiplyScalar(T.si) }, hor: { value: new THREE.Color(T.hor) }, zen: { value: new THREE.Color(T.zen) }, useR: { value: this.rt ? 1 : 0 }, flow: { value: this.o.flow === undefined ? 1 : this.o.flow }, uCam: GU.uCam, rip: { value: this.rip = Array.from({ length: 16 }, () => new THREE.Vector4(0, 0, -99, 0)) } }),
      vertexShader: `varying vec4 vR; varying vec3 vW; uniform mat4 tM; ${THREE.ShaderChunk.fog_pars_vertex} void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vR=tM*w; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition; ${THREE.ShaderChunk.fog_vertex} }`,
      fragmentShader: `varying vec4 vR; varying vec3 vW; uniform sampler2D tR,uNoise,uMap; uniform float uTime,uSize,useR,flow; uniform vec3 deep,sunc,hor,zen,uCam; uniform vec4 rip[16]; ${THREE.ShaderChunk.fog_pars_fragment}
      vec2 gr(vec2 p,float s,vec2 v,float e){ vec2 q=p*s+v*uTime; float a=texture2D(uNoise,q).r; return vec2(a-texture2D(uNoise,q+vec2(e,0.)).r,a-texture2D(uNoise,q+vec2(0.,e)).r)/e; }
      void main(){ vec3 V=normalize(-vFogW); float dist=length(vFogW); vec2 p=vW.xz; float f=flow, lod=1./(1.+dist*.02), lod2=1./(1.+dist*.09);
        vec2 g=gr(p,.021,vec2(.0050,.0016)*f,.006)*.030+gr(p,.062,vec2(.013,-.006)*f,.006)*.026*lod+gr(p.yx*vec2(1.,-1.),.17,vec2(.031,.022)*f,.008)*.020*lod+gr(p,.47,vec2(-.055,.06)*f,.012)*.013*lod2;
        float gust=smoothstep(.38,.7,texture2D(uNoise,p*.006-uTime*.008).g); g*=.55+.95*gust;
        float rf0=0.; for(int i=0;i<16;i++){ vec4 q=rip[i]; if(q.w<=0.) continue; float t=uTime-q.z; if(t<0.||t>3.2) continue; vec2 d=p-q.xy; float r=length(d), R=t*1.35; float w=exp(-pow((r-R)*(3.2-t*.5),2.))*q.w*(1.-t/3.2); g-=d/max(r,.05)*sin((r-R)*13.)*w*.42; rf0+=w*.25*smoothstep(1.2,0.,t); }
        vec3 n=normalize(vec3(g.x,1.,g.y)); float hgt=(abs(p.x)<uSize*.5&&abs(p.y)<uSize*.5)?texture2D(uMap,p/uSize+.5).r:-3.; float dep=max(-hgt,0.);
        vec3 nv=normalize(n+V*vec3(1.,0.,1.)*.10*smoothstep(.35,.0,V.y)); float cv=max(dot(nv,V),0.); float fr=.025+.975*pow(1.-cv,4.2); vec3 rd=reflect(-V,nv); vec2 uv=vR.xy/vR.w+vec2(n.x*.13,n.z*.17*(.4+V.y)); uv.y+=.012;
        vec3 rs=mix(hor,zen,clamp(rd.y*2.2,0.,1.)); vec3 rf=mix(rs,texture2D(tR,uv).rgb,useR); rf=mix(rf,rf*mix(vec3(1.),zen*2.2+.25,.35),1.-V.y);
        vec3 absb=exp(-dep*vec3(1.35,.62,.55)); vec3 body=mix(deep*.75,deep*1.4+vec3(.045,.05,.02),absb.g); body+=sunc*vec3(.010,.022,.018)*pow(max(dot(V,-uSunDir)*.5+.5,0.),3.)*(g.x+g.y+.3);
        vec3 c=mix(body,rf,clamp(fr*.94,0.,1.)); vec3 H=normalize(uSunDir+V); float nh=max(dot(normalize(vec3(g.x*1.6,1.,g.y*1.6)),H),0.); float gl=min(pow(nh,620.)*3.,1.6)+pow(nh,90.)*.05; float sp=smoothstep(.50,.78,texture2D(uNoise,p*3.1-uTime*vec2(.17,.13)).r*.5+texture2D(uNoise,p*5.3+uTime*vec2(.12,.21)).b*.5); float tw=smoothstep(.52,.75,texture2D(uNoise,p*1.7+uTime*.11).g+.12*gust); c=min(c,vec3(1.15))+min(sunc*gl*(.03+.35*tw+1.6*sp)*(1.-exp(-dist*.4)),vec3(3.));
        float wv=sin(uTime*.9+texture2D(uNoise,p*.05).r*14.)*.07; float ns=texture2D(uNoise,p*.31+uTime*.012*f).g, nf=texture2D(uNoise,p*1.35-uTime*vec2(.03,.02)).b; float ed=smoothstep(.20,.0,abs(dep-.10-wv)-.02)*smoothstep(.30,.95,nf*.8+ns*.4-.06)*.8; float ln=smoothstep(.030,.0,abs(dep-.28-wv*1.4+(ns-.5)*.18))*smoothstep(.45,.6,ns)*.5; float fo=clamp((ed*.55+ln*.5+rf0)*(.7+.5*gust),0.,.8)*(1.-smoothstep(40.,130.,dist)); c=mix(c,mix(hor,vec3(1.),.3)*.95,fo);
        float a=1.-absb.g*.86; a=max(a*smoothstep(0.,.05,dep),fr); a=max(a,fo)*smoothstep(-.002,.03,dep+.02); gl_FragColor=vec4(c,clamp(a,0.,1.)); ${THREE.ShaderChunk.fog_fragment} }` });
    const g = new THREE.PlaneGeometry(1500, 1500); g.rotateX(-Math.PI / 2); const w = this.waterM = new THREE.Mesh(g, m); w.renderOrder = 1; this.scene.add(w);
  }
  ripple(x, z, a = 1) { if (!this.rip || this.h(x, z) > .05) return; const r = this.rip[this.ri = ((this.ri || 0) + 1) % 16]; r.set(x, z, G.time, a); }
  reflect(renderer, cam) {
    if (!this.rt || !this.waterM.visible) return; const v = this.rCam, cp = V3().setFromMatrixPosition(cam.matrixWorld); if (cp.y < .05) return;
    const rot = new THREE.Matrix4().extractRotation(cam.matrixWorld), tgt = V3(0, 0, -1).applyMatrix4(rot).add(cp); v.position.set(cp.x, -cp.y, cp.z); v.up.set(0, 1, 0).applyMatrix4(rot); v.up.y *= -1; v.up.negate(); v.up.multiplyScalar(-1);
    v.up.set(0, 1, 0).applyMatrix4(rot).reflect(V3(0, 1, 0)); v.lookAt(tgt.x, -tgt.y, tgt.z); v.projectionMatrix.copy(cam.projectionMatrix); v.updateMatrixWorld();
    // Reflector: зеркальный up даёт перевёрнутую картинку, её выравнивает матрица проекции на текстуру
    this.rMat.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    const pl = new THREE.Plane(V3(0, 1, 0), .04).applyMatrix4(v.matrixWorldInverse), c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), P = v.projectionMatrix.elements, qv = new THREE.Vector4((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); c.multiplyScalar(2 / c.dot(qv)); P[2] = c.x; P[6] = c.y; P[10] = c.z + 1; P[14] = c.w;
    this.waterM.visible = false; const sa = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, v); renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = sa; this.waterM.visible = true;
  }
  /* far: дальний ярус из крупных куртин, чтобы луг не обрывался */
  grass(far = 0) {
    const T = this.T, q = G.settings.quality, n = (far ? { high: 44000, mid: 20000 }[q] : { high: 72000, mid: 34000, low: 10000 }[q]) * Math.min(1, T.grassD + .2) | 0, R0 = q === 'high' ? 42 : 32, Rr = far ? 125 : R0, g = new THREE.InstancedBufferGeometry(), pos = [], idx = [], uv = [];
    for (let b = 0; b < 2; b++) { const a = b * 1.57 + .3, s = pos.length / 3, c = Math.cos(a), d = Math.sin(a); for (const [w, y] of [[-.5, 0], [.5, 0], [-.5, .5], [.5, .5], [-.5, 1], [.5, 1]]) { pos.push(w * c, y, w * d); uv.push(w * .84 + .5, .085 + y * .87); } idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2, s + 2, s + 3, s + 4, s + 3, s + 5, s + 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
    const of = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) of[i] = Math.random(); g.setAttribute('aO', new THREE.InstancedBufferAttribute(of, 3)); g.instanceCount = n;
    const m = M({ color: 0xffffff, side: THREE.DoubleSide }, {
      lambert: true, key: 'grass' + Rr + (far ? 'f' : ''), uniforms: { gT: { value: new THREE.Color(T.grass) }, gR: { value: new THREE.Color(T.g[0]) }, gK: { value: T.snow }, tG: { value: Tex.grass }, tF: { value: Tex.flowers }, fl: { value: T.flowers || 0 } },
      vPars: `attribute vec3 aO; varying float vH; varying vec3 vO; varying vec2 vU;`,
      vNorm: `objectNormal=normalize(vec3(position.x*.3,1.,position.z*.3));`,
      vPos: `float RR=${Rr}.; vec2 cc=uCam.xz; vec2 wp=cc+mod(aO.xy*2.*RR-cc,vec2(2.*RR))-RR; float ds=length(wp-cc)/RR; vec4 md=texture2D(uMap,wp/uSize+.5); float den=md.g; float cl=texture2D(uNoise,wp*.045).g; 
        float sc=smoothstep(.7,1.9,length(wp-cameraPosition.xz)+max(0.,cameraPosition.y-md.r-1.2)*1.5)*step(aO.z,den*1.1)*(1.-smoothstep(.7,1.,ds))${far ? `*smoothstep(${(R0 * .62).toFixed(1)},${(R0 * .95).toFixed(1)},ds*RR)*1.18*step(-.05,md.r)*(1.-smoothstep(.0,.35,.32-md.r)*.6)` : ''}; float ht=(.3+.38*fract(aO.z*17.3))*(.45+1.15*cl)*sc; float rdk=smoothstep(.32,.05,md.r); ht*=1.+rdk*2.1; vH=position.y; vO=vec3(aO.z,cl,fract(aO.z*91.7)); vU=uv;
        float wd=(texture2D(uNoise,wp*.012-uTime*.045).r-.42)*uWind*1.3+sin(uTime*2.3+wp.x*.8+aO.z*9.)*.06; vec2 pv=wp-uPl.xz; float pd=length(pv); float ps=smoothstep(1.,.15,pd)*step(abs(uPl.y-md.r),1.5);
        float y=position.y*ht; vec2 bend=(vec2(.8,.45)*wd+normalize(pv+1e-3)*ps*1.1)*position.y*position.y*ht; float an=aO.z*40.; mat2 ro=mat2(cos(an),sin(an),-sin(an),cos(an)); vec2 ofs=ro*position.xz*(1.-rdk*.62)*(.55+.5*vO.z)*step(.01,sc)*(.6+ht)${far ? '*2.5' : ''}; transformed=vec3(wp.x+ofs.x+bend.x,md.r+y*(1.-ps*.55)-.04,wp.y+ofs.y+bend.y);`,
      fPars: `uniform vec3 gT,gR; uniform float gK,fl; uniform sampler2D tG,tF; varying float vH; varying vec3 vO; varying vec2 vU;`,
      fCol: `vec4 gt=vO.z<fl?texture2D(tF,vU):texture2D(tG,vU); if(gt.a<.36) discard; float gl=dot(gt.rgb,vec3(.3,.6,.1)); vec3 c=vO.z<fl?gt.rgb*1.4:mix(mix(gR,gT,.35+.65*vH)*(gl*4.2+.12),gt.rgb*1.5,.28); c*=(.42+.58*smoothstep(0.,.55,vH))*(.62+.55*vO.y); { float gw=texture2D(uNoise,vWP.xz*.012-uTime*.045).r; float g2=texture2D(uNoise,vWP.xz*.017+.2).g; c*=mix(vec3(.72,.92,.62),vec3(1.16,1.02,.80),smoothstep(.35,.65,g2)); c*=1.+smoothstep(.42,.68,gw)*vH*.55; { float yl=dot(c,vec3(.3,.6,.1)); c=mix(vec3(yl)*vec3(1.08,1.,.80),c,.60); } c=mix(c,vec3(.32,.27,.13)*(.35+vH),smoothstep(.30,.05,vWP.y-vH*.9)*.55); } if(gK>0.) c=mix(c,vec3(.8,.86,.95)*(.35+.65*vH),gK*.72); diffuseColor.rgb=c;`,
      fNorm: `normal=normalize((viewMatrix*vec4(normalize(normalize(vWN)+vec3(uSunDir.x,0.,uSunDir.z)*(.25+.6*vH)*smoothstep(.75,.1,uSunDir.y)),0.)).xyz);`,
      fOut: `outgoingLight*=1.+1.5*vH*pow(max(dot(normalize(vFogW),uSunDir),0.),4.);`,
    });
    const me = new THREE.Mesh(g, m); if (!far) this.grassM = me; me.frustumCulled = false; me.receiveShadow = !far; me.layers.set(1); this.scene.add(me);
  }
  birds(n = 26, y = 34, wedge = false) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .5, 0, 0, -.4, -.45, 0, .05, 0, 0, .5, .45, 0, .05, 0, 0, -.4, -.45, 0, .05, 0, 0, -.25, -1.05, 0, -.28, .45, 0, .05, 1.05, 0, -.28, 0, 0, -.25], 3)); const o = new Float32Array(n * 4); for (let i = 0; i < n; i++) { if (wedge) { const r = Math.ceil(i / 2), s = i % 2 ? 1 : -1; o.set([s * r * 1.5 + Math.random() * .3, Math.random() * .4, -r * 1.7, Math.random()], i * 4); } else o.set([Math.random() * 26 - 13, Math.random() * 9, Math.random() * 26 - 13, Math.random()], i * 4); } g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = n;
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: GU.uTime, y: { value: y }, w: { value: wedge ? 1 : 0 }, h: { value: new THREE.Color(this.T.hor) } }, vertexShader: `attribute vec4 aO; uniform float uTime,y,w; varying float f; void main(){ float t=uTime*(w>.5?.035:.11)+(w>.5?0.:aO.w*.25); float R=w>.5?150.:46.; vec3 c=vec3(cos(t)*R,y+sin(t*2.3+aO.w*6.)*(w>.5?.6:4.),sin(t)*R*.8+30.); vec3 fw=normalize(vec3(-sin(t),0.,cos(t)*.8)); vec3 rt=vec3(fw.z,0.,-fw.x); vec3 p=position*(w>.5?1.1:.55); float fl=sin(uTime*(w>.5?5.:9.)+aO.w*20.); float gl=smoothstep(-.2,.5,sin(uTime*.7+aO.w*30.)); p.y+=abs(p.x)*fl*.75*mix(1.,.15,gl*(1.-w))+abs(p.x)*.12; vec3 q=c+rt*(aO.x+p.x)+fw*(aO.z+p.z)+vec3(0.,aO.y+p.y,0.); vec4 mv=viewMatrix*vec4(q,1.); f=1.-exp(-length(mv.xyz)*.003); gl_Position=projectionMatrix*mv; }`, fragmentShader: `varying float f; uniform vec3 h; void main(){ gl_FragColor=vec4(mix(vec3(.03,.03,.035),h,f),1.); }` }); const me = new THREE.Mesh(g, m); me.frustumCulled = false; this.scene.add(me); return me; }
  weather(kind) {
    const snow = kind === 'snow', n = snow ? 5000 : 500, R = 26, g = new THREE.InstancedBufferGeometry(), p = [-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]; g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const o = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) o[i] = Math.random(); g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = n;
    const cols = (snow ? [0xffffff] : this.T.leaf).map(c => new THREE.Color(c)); while (cols.length < 3) cols.push(cols[0]); const lum = snow ? (this.T.stars > .5 ? .35 : .75) : 1;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: GU.uTime, uCam: GU.uCam, c: { value: cols.slice(0, 3) }, lum: { value: lum } }, vertexShader: `attribute vec4 aO; uniform float uTime; uniform vec3 uCam; varying vec2 u; varying float k; void main(){ u=position.xy; k=aO.w; float t=uTime*(${snow ? '.9+aO.w*.7' : '.5+aO.w*.4'}); vec3 b=aO.xyz*${2 * R}.; b.y-=t; b.x+=t*${snow ? '.55' : '.9'}+sin(t*1.3+aO.w*40.)*${snow ? '.4' : '1.2'}; b.z+=cos(t*1.1+aO.w*30.)*.6; vec3 w=uCam+mod(b-uCam,vec3(${2 * R}.))-${R}.; vec3 q=position*${snow ? '(.025+.035*aO.w)' : '(.075+.06*aO.w)'}; ${snow ? '' : 'float a=t*3.+aO.w*50.; q=vec3(q.x*cos(a),q.y*1.1+q.x*.4*sin(a*.7),q.x*sin(a));'} vec4 mv=viewMatrix*vec4(w,1.); ${snow ? 'mv.xyz+=q;' : 'mv=viewMatrix*vec4(w+q,1.);'} if(length(w-uCam)<1.6) mv.z=10.; gl_Position=projectionMatrix*mv; }`, fragmentShader: `varying vec2 u; varying float k; uniform vec3 c[3]; uniform float lum; void main(){ float r=length(u)*2.; float a=${snow ? 'smoothstep(1.,.2,r)*.85' : 'step(abs(u.x+.10*u.y*u.y*4.-.05),(.30+.10*sin(k*60.))*(1.-pow(abs(u.y+.06)*2.,1.7)))'}; if(a<.02) discard; vec3 q=k<.33?c[0]:k<.66?c[1]:c[2]; ${snow ? '' : 'q*=(.62+.5*smoothstep(0.,.06,abs(u.x+.10*u.y*u.y*4.-.05)))*(.75+.5*fract(k*17.));'} gl_FragColor=vec4(q*lum,a); }` });
    const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.layers.set(1); me.renderOrder = 6; this.scene.add(me);
  }
  /* ---------- столкновения ---------- */
  addCol(c) { c.b = c.r || Math.hypot(c.hx, c.hz); this.colliders.push(c); const x0 = Math.floor((c.x - c.b - 1) / 8), x1 = Math.floor((c.x + c.b + 1) / 8), z0 = Math.floor((c.z - c.b - 1) / 8), z1 = Math.floor((c.z + c.b + 1) / 8); for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = i * 1000 + j; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(c); } return c; }
  collide(p, r) {
    const L = this.grid.get(Math.floor(p.x / 8) * 1000 + Math.floor(p.z / 8)); let hit = false; if (L) for (const c of L) {
      if (c.off || (c.top !== undefined && p.y > c.top)) continue; const dx = p.x - c.x, dz = p.z - c.z;
      if (c.hx === undefined) { const d = Math.hypot(dx, dz), m = c.r + r; if (d < m && d > 1e-4) { p.x = c.x + dx / d * m; p.z = c.z + dz / d * m; hit = c; } }
      else { const a = c.rot || 0, cs = Math.cos(a), sn = Math.sin(a); let lx = dx * cs - dz * sn, lz = dx * sn + dz * cs; const ox = c.hx + r - Math.abs(lx), oz = c.hz + r - Math.abs(lz); if (ox > 0 && oz > 0) { if (ox < oz) lx += Math.sign(lx || 1) * ox; else lz += Math.sign(lz || 1) * oz; p.x = c.x + lx * cs + lz * sn; p.z = c.z - lx * sn + lz * cs; hit = c; } }
    } return hit;
  }
  /* ---------- лес ---------- */
  trees(list) {
    const T = this.T, by = {}, W0 = T.snow > .8; const V = { birch: W0 ? ['bare1'] : T.autumn || T.leaf.length > 3 ? ['birch_a', 'birch_a2', 'aspen_a'] : ['birch_s'], oak: W0 ? ['bare1'] : T.autumn || T.leaf.length > 3 ? ['oak_a'] : ['oak_s'], bush: W0 ? ['bare1'] : T.autumn || T.leaf.length > 3 ? ['willow_a'] : ['willow_s'], spruce: W0 ? ['spruce_w'] : ['spruce1', 'spruce1', 'spruce2'], pine: ['pine1'], bare: ['bare1'] };
    const mx = new THREE.Matrix4(), c = new THREE.Color(); for (const t of list) { const a = V[t.k]; const k = a ? a[(Math.abs(t.x * 13 + t.z * 29) | 0) % a.length] : t.k; (by[k] = by[k] || []).push(t); if (t.k !== 'bush' && !t.nc) this.addCol({ x: t.x, z: t.z, r: (t.k === 'oak' ? .5 : .26) * (t.s || 1) }); }
    for (const k in by) { const L = by[k]; if (!TTEX_[k]) { const [g, l] = treeGeo(k); const im = new THREE.InstancedMesh(g, matTrunk(k), L.length); L.forEach((t, i) => im.setMatrixAt(i, mx.makeTranslation(t.x, this.h(t.x, t.z) - .1, t.z))); im.castShadow = true; im.frustumCulled = false; this.scene.add(im); continue; }
      const m = treeMat(k), im = new THREE.InstancedMesh(BBG, m, L.length); L.forEach((t, i) => { const s = t.s || 1, h = (t.k === 'bush' ? (W0 ? 2 : 2.7) : t.k === 'oak' ? 12 : t.k === 'spruce' ? 16.5 : t.k === 'pine' ? 17 : t.k === 'bare' ? 8 : 13.5) * s, w = h * TTEX[k][1] * (((t.x * 7 | 0) & 1) ? -1 : 1); mx.makeScale(w, h, 1); mx.setPosition(t.x, this.h(t.x, t.z) - (t.k === 'bush' && !W0 ? h * .27 : .12), t.z); im.setMatrixAt(i, mx); const q = (.78 + (Math.abs(t.z * 7.3) % 1) * .42) * (T.dim || 1); c.setRGB(q * (.94 + (Math.abs(t.x * 3.7) % 1) * .14), q, q * .96); im.setColorAt(i, c); }); im.castShadow = true; im.customDepthMaterial = m.dep; im.frustumCulled = false; this.scene.add(im); }
  }
  forest(n, fn, kinds, minD = 3.2) { const R = this.R, out = [], S = this.size * .5 - 6; let tries = n * 14; while (out.length < n && tries--) { const x = R.r(-S, S), z = R.r(-S, S), h = this.h(x, z); if (h < .9) continue; const p = fn(x, z, h); if (R() > p) continue; if (out.some(t => Math.abs(t.x - x) < minD && Math.abs(t.z - z) < minD)) continue; if ((this.o.paths || []).some(w => w.p.some((a, i) => i && (() => { const b = w.p[i - 1], dx = a[0] - b[0], dz = a[1] - b[1], t = clamp(((x - b[0]) * dx + (z - b[1]) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - b[0] - dx * t, z - b[1] - dz * t) < w.w + 1.2; })()))) continue; if ((this.o.flats || []).some(f => Math.hypot(x - f.x, z - f.z) < f.r)) continue; out.push({ x, z, k: R.pick(kinds), s: R.r(.75, 1.3) }); } this.trees(out); return out; }
  rocks(n, fn) { const R = this.R, B = new Builder(), g = new THREE.IcosahedronGeometry(1, 1); let t = n * 20, c = 0; while (c < n && t--) { const x = R.r(-this.size * .45, this.size * .45), z = R.r(-this.size * .45, this.size * .45), h = this.h(x, z); if (R() > fn(x, z, h)) continue; const s = R.r(.2, .95), gg = g.clone(), p = gg.attributes.position; for (let i = 0; i < p.count; i++) { const k = .75 + .5 * noise2(p.getX(i) * 2 + c, p.getY(i) * 2 + p.getZ(i) * 3); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .7, p.getZ(i) * k); } gg.computeVertexNormals(); B.add(gg, tr(x, h + s * .1, z, 0, R() * 6, 0, s * 1.3, s, s), R.pick([0xffffff, 0xd8d4cc, 0xeae6de]), 4); if (s > .5) this.addCol({ x, z, r: s * .95 }); c++; } if (c) this.scene.add(B.mesh()); }
  add(o) { this.scene.add(o); return o; }
  update(dt, foc) {
    const s = this.sun; if (!this.interior) { const st = 2; const fx = Math.round(foc.x / st) * st, fz = Math.round(foc.z / st) * st; s.target.position.set(fx, foc.y, fz); s.position.copy(s.target.position).addScaledVector(this.sunDir, 110); }
    for (const u of this.updaters) u(dt); this.parts.update(dt);
  }
  dispose() { if (this.envRT) this.envRT.dispose(); this.scene.traverse(o => { if (o.geometry && !o.geometry.keep) o.geometry.dispose(); if (o.skeleton) o.skeleton.dispose(); if (o.dispose && o.isInstancedMesh) o.dispose(); }); if (this.rt) this.rt.dispose(); if (this.map) this.map.dispose(); if (this.hillRT) this.hillRT.dispose(); if (this.sun.shadow.map) this.sun.shadow.map.dispose(); }
}

/* ---------- Геометрия деревьев ---------- */
const TTEX_ = {}, BBG = new THREE.PlaneGeometry(1, 1, 1, 4); BBG.translate(0, .5, 0); BBG.keep = true;
const BBV = main => `vec3 ip=instanceMatrix[3].xyz; float bw=instanceMatrix[0][0],bh=instanceMatrix[1][1]; vec3 bR=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); ${main ? 'if(uBB<.5){ vec2 tc=normalize(cameraPosition.xz-ip.xz); bR=vec3(tc.y,0.,-tc.x); }' : ''} transformed=bR*position.x*bw+vec3(0.,position.y*bh,0.); float bk=position.y*position.y; float bwd=(texture2D(uNoise,ip.xz*.012-uTime*.045).r-.35)*uWind; transformed+=vec3(.5,0.,.3)*bk*(bwd*bh*.085+sin(uTime*1.1+ip.x)*.010*bh*uWind+sin(uTime*2.7+ip.z*2.+position.y*3.)*.004*bh*uWind);`;
const treeMat = k => { if (TTEX_[k].m) return TTEX_[k].m; const m = M({ map: TTEX_[k].t, side: THREE.DoubleSide }, { lambert: true, key: 'tree', vPars: 'uniform float uBB; varying vec3 vTN; varying vec3 vFl;', uniforms: {}, vPos: BBV(true) + ` vFl=vec3(position.y,(texture2D(uNoise,ip.xz*.012-uTime*.045).r-.2)*uWind,fract(ip.x*3.7+ip.z*1.3)*9.); vec3 bF=cross(bR,vec3(0.,1.,0.)); vTN=normalize(bR*position.x*2.1*sign(bw)*sign(bw)+vec3(0.,(position.y-.45)*1.3+.25,0.)+bF*.75);`, fPars: 'varying vec3 vTN; varying vec3 vFl;', fCol: `{ vec2 fu=vMapUv*vec2(5.,7.)+vFl.z; vec2 fl=vec2(texture2D(uNoise,fu*.16+vec2(uTime*.11,uTime*.05)).r-.5,texture2D(uNoise,fu*.16+vec2(-uTime*.07,uTime*.09)+.4).g-.5)+.5*vec2(texture2D(uNoise,fu*.6+uTime*.23).b-.5,texture2D(uNoise,fu*.6-uTime*.19).r-.5); float fk=smoothstep(.06,.32,vFl.x)*(.35+max(vFl.y,0.)*1.5)*.022; vec4 tx=texture2D(map,vMapUv+fl*fk); if(length(vFogW)<2.4) discard; diffuseColor=vec4(tx.rgb*vColor,tx.a); vec2 du=fwidth(vMapUv)*1024.; float lod=log2(max(max(du.x,du.y),1.)); float a=diffuseColor.a*(1.+lod*.32); if(a<.42) discard; diffuseColor.a=1.; { float yl=dot(diffuseColor.rgb,vec3(.3,.6,.1)); diffuseColor.rgb=mix(vec3(yl),diffuseColor.rgb,.80)*1.42; ${/^pine/.test(k) ? 'float rd=smoothstep(1.08,1.5,diffuseColor.r/max(diffuseColor.g,.001)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(yl)*vec3(1.12,.96,.82)*.95,rd*.9);' : ''} } }`, fNorm: `normal=normalize((viewMatrix*vec4(normalize(vTN),0.)).xyz);`, fOut: `outgoingLight*=1.+.9*pow(max(dot(normalize(vFogW),uSunDir),0.),4.);` });
  const d = m.dep = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: TTEX_[k].t, alphaTest: .4, side: THREE.DoubleSide }); d.onBeforeCompile = s => { Object.assign(s.uniforms, GU); s.vertexShader = 'uniform float uTime,uWind; uniform sampler2D uNoise;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + BBV(false)).replace('#include <project_vertex>', 'vec4 mvPosition=viewMatrix*modelMatrix*vec4(ip+transformed,1.); gl_Position=projectionMatrix*mvPosition;'); s.fragmentShader = s.fragmentShader.replace('#include <alphatest_fragment>', 'if(diffuseColor.a<.36) discard;'); }; d.customProgramCacheKey = () => 'treedep2'; m.customProgramCacheKey = () => 'htree' + (/^pine/.test(k) ? 'p' : ''); return TTEX_[k].m = m; };
const treeCache = {};
function treeGeo(k) {
  if (treeCache[k]) return treeCache[k]; const R = RNG(k.length * 77 + k.charCodeAt(0)), B = new Builder(), lp = [], ln = [], lu = [], li = [], lc = [];
  const card = (c, s, n, ax, ay) => { const i = lp.length / 3, z = V3().crossVectors(ax, ay); for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = c.clone().addScaledVector(ax, u * s).addScaledVector(ay, v * s); lp.push(p.x, p.y, p.z); ln.push(n.x, n.y, n.z); lu.push(u * .5 + .5, v * .5 + .5); } li.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const rv = () => V3(R.r(-1, 1), R.r(-1, 1), R.r(-1, 1)).normalize();
  const branch = (a, b, r0, r1, col) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 6, 1); const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize()), V3(1, 1, 1)); B.add(g, m, col, k === 'birch' && r0 > .05 ? 11 : 10, 'cyl'); };
  const crown = (cs, per, s, cy) => { for (const [x, y, z, r] of cs) for (let i = 0; i < per; i++) { const d = rv(), c = V3(x, y, z).addScaledVector(d, r * (.55 + .5 * R())), ax = rv(), ay = rv().cross(ax).normalize(); card(c, s * R.r(.7, 1.2), c.clone().sub(V3(0, cy, 0)).normalize().add(V3(0, .35, 0)).normalize(), ax, ay); } };
  if (k === 'birch') { const c = 0xffffff; let p = V3(), q; for (let i = 0; i < 6; i++) { q = V3(Math.sin(i * 1.3) * .12, (i + 1) * 1.55, Math.cos(i * 1.7) * .1); branch(p, q, .17 - i * .022, .17 - (i + 1) * .022, c); p = q; } const cs = []; for (let i = 0; i < 22; i++) { const a = i * 2.4, y = 2.9 + i * .3, r = 1.9 * Math.sin((i + 3) / 26 * Math.PI) + .15, e = V3(Math.cos(a) * r, y + .5, Math.sin(a) * r); branch(V3(0, y - .5, 0), e, .045, .015, 0xb0a090); cs.push([e.x, y + .2, e.z, .95]); } crown(cs, 15, .5, 5.5); }
  else if (k === 'oak') { const c = 0xc8b8a8; branch(V3(), V3(.1, 2.4, 0), .42, .3, c); const cs = [[0, 6.6, 0, 1.7]]; for (let i = 0; i < 15; i++) { const a = i * 2.4 + .3, r = 1.3 + R() * 1.9, y = 3.6 + R() * 3, e = V3(Math.cos(a) * r, y, Math.sin(a) * r); branch(V3(.1, 2.2 + R() * .5, 0), e, .17, .05, c); cs.push([e.x, e.y + .3, e.z, 1.35]); } crown(cs, 24, .62, 4.6); }
  else if (k === 'bush') { const cs = []; for (let i = 0; i < 6; i++) { const a = i * 1.05, e = V3(Math.cos(a) * .55, .6 + R() * .4, Math.sin(a) * .55); branch(V3(), e, .03, .012, 0x9a8870); cs.push([e.x, e.y, e.z, .42]); } crown(cs, 16, .3, .2); }
  else if (k === 'spruce') { branch(V3(), V3(0, 11, 0), .22, .015, 0xa89880); for (let l = 0; l < 27; l++) { const y = .75 + l * .385, r = 2.5 * (1 - l / 28.5) * (.86 + .28 * R()), n = Math.max(4, 10 - (l / 4 | 0)); for (let i = 0; i < n; i++) { const a = i / n * 6.283 + l * 1.7 + R() * .5, dr = -.30 - .3 * (1 - l / 27) - R() * .15, L = r * (.8 + .35 * R()), out = V3(Math.cos(a), dr, Math.sin(a)).normalize(), s0 = V3(-Math.sin(a), 0, Math.cos(a)), up = V3().crossVectors(s0, out).normalize(); if (up.y < 0) up.negate(); for (const tl of [.45, -.45]) { const side = s0.clone().multiplyScalar(Math.cos(tl)).addScaledVector(up, Math.sin(tl)), c = V3(0, y, 0).addScaledVector(out, L * .5), j = lp.length / 3, nn = V3(out.x, .8, out.z).normalize(); for (const [u, v] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { const p = c.clone().addScaledVector(side, u * L * .36).addScaledVector(out, -v * L * .52); lp.push(p.x, p.y, p.z); ln.push(nn.x, nn.y, nn.z); lu.push(u * .5 + .5, v * .5 + .5); } li.push(j, j + 1, j + 2, j, j + 2, j + 3); } } } }
  else if (k === 'pine') { branch(V3(), V3(.1, 6, 0), .24, .16, 0xe0b090); branch(V3(.1, 6, 0), V3(0, 10.4, 0), .16, .05, 0xffb080); const cs = [[0, 10.6, 0, .9]]; for (let i = 0; i < 9; i++) { const a = i * 2.4, y = 7 + i * .4, r = 1.9 - i * .13; const e = V3(Math.cos(a) * r, y + .3, Math.sin(a) * r); branch(V3(0, y - .1, 0), e, .06, .02, 0xe0a070); cs.push([e.x, e.y, e.z, .8]); } crown(cs, 20, .46, 8); }
  else if (k === 'bare') { const c = 0xa89c90; branch(V3(), V3(.05, 2.5, 0), .16, .12, c); const rec = (p, d, l, r, n) => { const e = p.clone().addScaledVector(d, l); branch(p, e, r, r * .6, c); if (n) for (let i = 0; i < 3; i++) rec(e, d.clone().multiplyScalar(.9).add(rv().multiplyScalar(.62)).normalize(), l * .72, r * .6, n - 1); }; for (let i = 0; i < 4; i++) rec(V3(.05, 1.9 + i * .3, 0), V3(Math.cos(i * 1.7) * .6, .9, Math.sin(i * 1.7) * .6).normalize(), 1.7, .08, 3); }
  else if (k === 'burnt') { const c = 0x3a3230; branch(V3(), V3(.1, 3.4, 0), .2, .08, c); for (let i = 0; i < 4; i++) branch(V3(.05, 1.6 + i * .45, 0), V3(Math.cos(i * 2) * .8, 2.4 + i * .5, Math.sin(i * 2) * .8), .05, .015, c); }
  const tg = B.geo(); tg.keep = true; let lg = null; if (lp.length) { lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setAttribute('normal', new THREE.Float32BufferAttribute(ln, 3)); lg.setAttribute('uv', new THREE.Float32BufferAttribute(lu, 2)); { let mr = 0, cy = 0, n = lp.length / 3, y1 = 0; for (let i = 0; i < n; i++) { cy += lp[i * 3 + 1] / n; y1 = Math.max(y1, lp[i * 3 + 1]); } for (let i = 0; i < n; i++) mr = Math.max(mr, Math.hypot(lp[i * 3], lp[i * 3 + 2])); for (let i = 0; i < n; i++) { const x = lp[i * 3], y = lp[i * 3 + 1], z = lp[i * 3 + 2], q = Math.hypot(x, z), e = k === 'spruce' ? clamp(q / (2.5 * (1 - y / 11.5) + .15)) : clamp(Math.hypot(q / mr, (y - cy) / Math.max(.5, y1 - cy)) * 1.05), a = lerp(.28, 1.08, e * e) * lerp(.78, 1.08, clamp((y - .5) / y1)); lc.push(a, a, a); } } lg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3)); lg.setIndex(li); lg.keep = true; }
  return treeCache[k] = [tg, lg];
}
const tm = {};
function matTrunk() { return Mat.world(); }
function matLeaf(k, T) {
  const nd = k === 'spruce', aut = !nd && k !== 'pine' && T.autumn, key = 'l' + nd + aut + (k === 'pine') + T.snow; if (tm[key]) return tm[key];
  return tm[key] = M({ map: nd ? Tex.spruce : aut ? Tex.autumn : Tex.birch, alphaTest: .33, side: THREE.DoubleSide, vertexColors: true }, {
    lambert: true, uniforms: { snw: { value: T.snow } },
    vPos: `{ vec3 ip=vec3(instanceMatrix[3][0],0.,instanceMatrix[3][2]); float w=(texture2D(uNoise,ip.xz*.012-uTime*.045).r-.35)*uWind; float hk=position.y*.1; transformed.xz+=vec2(.55,.3)*w*hk*hk*2.2; transformed+=vec3(sin(uTime*2.1+position.x*3.+ip.x),sin(uTime*1.7+position.z*3.),cos(uTime*1.9+position.y*3.))*.03*(.6+uWind); }`,
    fPars: `uniform float snw;`,
    fCol: `diffuseColor.rgb*=1.5*(.7+.6*texture2D(uNoise,vWP.xz*.3).g); if(snw>0.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.86,.96),snw*.75*smoothstep(.35,.75,texture2D(uNoise,vWP.xz*.21+vWP.y*.1).r+.12));`,
    fNorm: `normal=normalize((viewMatrix*vec4(normalize(vWN),0.)).xyz);`,
    fOut: `outgoingLight*=1.+1.6*pow(max(dot(normalize(vFogW),uSunDir),0.),4.);`,
  });
}

/* ---------- Частицы ---------- */
class Particles {
  constructor(w) {
    this.w = w; this.n = 1400; this.p = []; this.em = [];
    const mk = add => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 4), 4), c = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 4), 4); a.setUsage(THREE.DynamicDrawUsage); c.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', a); g.setAttribute('aC', c); g.instanceCount = 0;
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uNoise: GU.uNoise, uTime: GU.uTime }, vertexShader: `attribute vec4 aP,aC; varying vec2 u; varying vec4 c; varying float s; void main(){ u=position.xy; c=aC; s=aP.x*3.1+aP.z*1.7; vec4 mv=viewMatrix*vec4(aP.xyz,1.); mv.xy+=position.xy*aP.w; gl_Position=projectionMatrix*mv; }`, fragmentShader: `varying vec2 u; varying vec4 c; varying float s; uniform sampler2D uNoise; void main(){ float r=length(u)*2.; float n=texture2D(uNoise,u*.35+fract(s*.01)).r; float a=smoothstep(1.,${add ? '.0' : '.1'},r+(n-.5)*${add ? '.3' : '.9'}); gl_FragColor=vec4(c.rgb,c.a*a); }` });
      const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.layers.set(1); me.renderOrder = add ? 9 : 7; w.scene.add(me); return { a, c, g }; };
    this.A = mk(true); this.B = mk(false);
  }
  /* o: pos vel life s0 s1 col a grav add drag */
  spawn(o) { if (this.p.length > this.n - 5) return; const c = o.c || (o.c = new THREE.Color(o.col || 0xffffff)); this.p.push({ x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, t: 0, l: o.life || 1, s0: o.s0 || .2, s1: o.s1 === undefined ? o.s0 : o.s1, r: c.r * (o.k || 1), g: c.g * (o.k || 1), b: c.b * (o.k || 1), a: o.a === undefined ? 1 : o.a, gr: o.grav || 0, add: !!o.add, dr: o.drag || 0 }); }
  burst(kind, p, n = 10, dir) {
    for (let i = 0; i < n; i++) { const a = rnd(6.28), u = rnd(), d = dir || V3();
      if (kind === 'spark') this.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * rnd(1, 4) + d.x * 2, vy: rnd(0, 4), vz: Math.sin(a) * rnd(1, 4) + d.z * 2, life: rnd(.15, .45), s0: .07, s1: .01, col: 0xffb050, k: 6, grav: 9, add: true });
      else if (kind === 'dust') this.spawn({ x: p.x + rnd(-.3, .3), y: p.y + .1, z: p.z + rnd(-.3, .3), vx: rnd(-.8, .8) + d.x, vy: rnd(.1, .7), vz: rnd(-.8, .8) + d.z, life: rnd(.6, 1.5), s0: .3, s1: rnd(.9, 1.7), c: this.dustC, a: .28, drag: 1.5 });
      else if (kind === 'splash') this.spawn({ x: p.x + rnd(-.2, .2), y: Math.max(p.y, .05), z: p.z + rnd(-.2, .2), vx: Math.cos(a) * rnd(.4, 1.8), vy: rnd(1.2, 3.4), vz: Math.sin(a) * rnd(.4, 1.8), life: rnd(.3, .7), s0: .06, s1: .14, col: 0xdcecf4, a: .6, grav: 9 });
      else if (kind === 'cloth') this.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * rnd(.5, 2) + d.x * 2, vy: rnd(.5, 2), vz: Math.sin(a) * rnd(.5, 2) + d.z * 2, life: rnd(.2, .5), s0: .12, s1: .3, col: 0x9a8468, a: .5, grav: 4 });
      else if (kind === 'chip') this.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * rnd(.6, 2.6), vy: rnd(1, 3.5), vz: Math.sin(a) * rnd(.6, 2.6), life: rnd(.4, .9), s0: .08, s1: .06, col: 0xd9b27c, grav: 9 }); }
  }
  emit(kind, pos, rate = 1) { const e = { kind, pos, rate, t: rnd(), on: true }; this.em.push(e); return e; }
  update(dt) {
    if (!this.dustC) this.dustC = new THREE.Color(this.w.T.g[2]).lerp(new THREE.Color(this.w.T.hor), .45); const cp = GU.uCam.value;
    for (const e of this.em) { if (!e.on || d2(e.pos, cp) > 130) continue; e.t += dt * e.rate * (e.kind === 'fire' ? 34 : e.kind === 'smoke' ? 5 : e.kind === 'ember' ? 7 : e.kind === 'dustW' ? 9 : 3); while (e.t > 1) { e.t--; const p = e.pos, s = e.s || 1;
      if (e.kind === 'fire') this.spawn({ x: p.x + rnd(-.2, .2) * s, y: p.y, z: p.z + rnd(-.2, .2) * s, vx: rnd(-.12, .12), vy: rnd(.7, 1.7) * s, vz: rnd(-.12, .12), life: rnd(.3, .75), s0: .42 * s, s1: .05, col: pick([0xff7a20, 0xff9a30, 0xff5010]), k: 2.2, a: .55, add: true });
      else if (e.kind === 'smoke') this.spawn({ x: p.x + rnd(-.1, .1), y: p.y, z: p.z + rnd(-.1, .1), vx: rnd(.2, .7), vy: rnd(.7, 1.3), vz: rnd(-.1, .25), life: rnd(4, 7), s0: .5 * s, s1: rnd(3, 5) * s, c: e.c || (e.c = new THREE.Color(this.w.T.hor).multiplyScalar(e.dark ? .22 : .62)), a: e.dark ? .4 : .2 });
      else if (e.kind === 'ember') this.spawn({ x: p.x + rnd(-.3, .3) * s, y: p.y + .3, z: p.z + rnd(-.3, .3) * s, vx: rnd(-.3, .6), vy: rnd(.8, 2), vz: rnd(-.3, .3), life: rnd(1, 2.6), s0: .035, s1: .01, col: 0xff8a30, k: 5, add: true });
      else if (e.kind === 'dustW') this.spawn({ x: p.x + rnd(-9, 9) * s, y: this.w.h(p.x, p.z) + rnd(.2, 2), z: p.z + rnd(-9, 9) * s, vx: rnd(.4, 1.6), vy: rnd(.05, .4), vz: rnd(-.3, .5), life: rnd(3, 6), s0: 3, s1: rnd(6, 11), c: this.dustC, a: .17 });
      else if (e.kind === 'mist') this.spawn({ x: p.x + rnd(-14, 14), y: .3 + rnd(0, .8), z: p.z + rnd(-9, 9), vx: rnd(.1, .5), vy: .02, vz: 0, life: rnd(6, 10), s0: 5, s1: 10, c: e.c || (e.c = new THREE.Color(this.w.T.hor)), a: .1 }); } }
    let na = 0, nb = 0; const P = this.p, A = this.A, B = this.B; for (let i = P.length - 1; i >= 0; i--) { const q = P[i]; q.t += dt; if (q.t >= q.l) { P[i] = P[P.length - 1]; P.pop(); continue; } const dr = Math.exp(-q.dr * dt); q.vx *= dr; q.vz *= dr; q.vy = q.vy * dr - q.gr * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; }
    for (const q of P) { const T = q.add ? A : B, i = q.add ? na++ : nb++, k = q.t / q.l; T.a.setXYZW(i, q.x, q.y, q.z, lerp(q.s0, q.s1, k)); T.c.setXYZW(i, q.r, q.g, q.b, q.a * (q.add ? 1 - k : Math.min(k * 6, 1) * (1 - k) * 1.3)); }
    A.g.instanceCount = na; B.g.instanceCount = nb; A.a.needsUpdate = A.c.needsUpdate = B.a.needsUpdate = B.c.needsUpdate = true;
  }
}

/* ---------- Рендер и постобработка ---------- */
const Gfx = {
  init(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.info.autoReset = false;
    this.cam = new THREE.PerspectiveCamera(58, 1, .12, 1400); this.cam.layers.enable(1);
    this.fsS = new THREE.Scene(); this.fsC = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.fsQ = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.fsQ.frustumCulled = false; this.fsS.add(this.fsQ);
    const sh = (u, f) => new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`, fragmentShader: `varying vec2 v;\n${f}` });
    this.mBright = sh({ t: { value: null } }, `uniform sampler2D t; void main(){ vec4 c=texture2D(t,v); c.rgb=min(c.rgb,vec3(12.)); float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c.rgb*smoothstep(.75,1.7,l),(1.-c.a)); }`);
    this.mBlur = sh({ t: { value: null }, d: { value: new THREE.Vector2() } }, `uniform sampler2D t; uniform vec2 d; void main(){ vec4 c=texture2D(t,v)*.227; c+=(texture2D(t,v+d*1.385)+texture2D(t,v-d*1.385))*.316; c+=(texture2D(t,v+d*3.231)+texture2D(t,v-d*3.231))*.0703; gl_FragColor=c; }`);
    this.mRay = sh({ t: { value: null }, s: { value: new THREE.Vector2() }, k: { value: 0 }, c: { value: new THREE.Color() }, asp: { value: 1.7 } }, `uniform sampler2D t; uniform vec2 s; uniform float k,asp; uniform vec3 c; float hs(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); } void main(){ float a=0.; vec2 d=(s-v)/36.; vec2 p=v+d*hs(gl_FragCoord.xy); float w=1.; for(int i=0;i<36;i++){ float m=texture2D(t,clamp(p,0.,1.)).a; vec2 q=(p-s)*vec2(asp,1.); a+=m*w*exp(-dot(q,q)*9.); w*=.972; p+=d; } gl_FragColor=vec4(c*a/36.*k,1.); }`);
    // SSAO (rgb: объёмный свет, a: затенение) — один проход половинного разрешения
    this.mAO = sh({ d: { value: null }, iP: { value: new THREE.Matrix4() }, P: { value: new THREE.Matrix4() }, iV: { value: new THREE.Matrix4() }, sm: { value: null }, sM: { value: new THREE.Matrix4() }, uSunDir: GU.uSunDir, sc: { value: new THREE.Color() }, vk: { value: 0 }, vb: { value: .2 }, tm: GU.uTime, uNoise: GU.uNoise, aoR: { value: .55 }, ps: { value: new THREE.Vector2() } }, `#include <packing>
      uniform sampler2D d,sm,uNoise; uniform mat4 iP,P,iV,sM; uniform vec3 uSunDir,sc; uniform float vk,vb,tm,aoR; uniform vec2 ps;
      vec3 vp(vec2 u){ vec2 S=vec2(textureSize(d,0)); vec2 e=clamp(floor(u*S+.01),vec2(0.),S-1.); u=(e+.5)/S; float z=texelFetch(d,ivec2(e),0).r; vec4 q=iP*vec4(vec3(u,z)*2.-1.,1.); return q.xyz/q.w; }
      float hs(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
      void main(){ vec3 p=vp(v); float n0=hs(gl_FragCoord.xy+fract(tm*3.)*17.);
        vec3 pr=vp(v+vec2(ps.x,0.)),pl=vp(v-vec2(ps.x,0.)),pu=vp(v+vec2(0.,ps.y)),pd=vp(v-vec2(0.,ps.y)); vec3 dx=abs(pr.z-p.z)<abs(p.z-pl.z)?pr-p:p-pl, dy=abs(pu.z-p.z)<abs(p.z-pd.z)?pu-p:p-pd; vec3 n=normalize(cross(dx,dy));
        float ao=0.; if(-p.z<120.){ float R=aoR*(1.+(-p.z)*.02); float scl=R*P[1][1]*.5/max(-p.z,.3); scl=min(scl,.22); float a0=hs(gl_FragCoord.xy)*6.2832; for(int i=0;i<14;i++){ float fi=(float(i)+.6)/14.; float a=a0+float(i)*2.39996; vec2 o=vec2(cos(a)*P[0][0]/P[1][1],sin(a))*scl*fi; vec3 q=vp(v+o)-p; float l2=dot(q,q); float nd=max(dot(q,n)-.012*(-p.z)*.1-.012,0.); ao+=nd/sqrt(l2+1e-4)*smoothstep(R*R*1.6,0.,l2); } ao=clamp(1.-ao/14.*2.5,0.,1.); } else ao=1.;
        vec3 vol=vec3(0.); if(vk>0.){ vec3 o=(iV*vec4(0.,0.,0.,1.)).xyz; vec3 w=(iV*vec4(p,1.)).xyz; vec3 r=w-o; float L=length(r); r/=L; L=min(L,58.); float ph=.18+1.5*pow(max(dot(r,uSunDir),0.),5.)+.35*max(dot(r,uSunDir),0.); float ac=0.; const int N=26; float st=L/float(N); for(int i=0;i<N;i++){ float t=(float(i)+n0)*st; vec3 q=o+r*t; vec4 s=sM*vec4(q,1.); s.xyz/=s.w; float lit=1.; if(s.x>0.&&s.x<1.&&s.y>0.&&s.y<1.&&s.z<1.) lit=step(s.z-.0015,unpackRGBAToDepth(texture2D(sm,s.xy))); float dn=exp(-max(q.y,0.)*vb)*(.55+.9*texture2D(uNoise,q.xz*.03+vec2(q.y*.05-tm*.012,tm*.006)).g); ac+=lit*dn*st*exp(-t*.02); } vol=sc*ac*ph*vk; }
        gl_FragColor=vec4(vol,ao); }`);
    this.mAB = sh({ t: { value: null }, d: { value: null }, o: { value: new THREE.Vector2() }, nf: { value: new THREE.Vector2(.12, 1400) } }, `uniform sampler2D t,d; uniform vec2 o,nf; float lz(vec2 u){ float z=texture2D(d,u).r*2.-1.; return 2.*nf.x*nf.y/(nf.y+nf.x-z*(nf.y-nf.x)); } void main(){ float z=lz(v); vec4 c=vec4(0.); float w=0.; for(int i=-4;i<=4;i++){ vec2 u=v+o*float(i); float k=exp(-float(i*i)*.09)*exp(-abs(lz(u)-z)/(.04*z+.05)); c+=texture2D(t,u)*k; w+=k; } gl_FragColor=c/w; }`);
    this.mFin = sh({ t: { value: null }, b1: { value: null }, b2: { value: null }, ry: { value: null }, tint: { value: V3(1, 1, 1) }, exp: { value: 1 }, sat: { value: 1 }, tm: GU.uTime, hurt: { value: 0 }, old: { value: 0 }, ao: { value: null }, d: { value: null }, dof: { value: 0 }, dofZ: { value: 3 }, px: { value: new THREE.Vector2() } }, `uniform sampler2D t,b1,b2,ry,ao,d; uniform vec3 tint; uniform vec2 px; uniform float exp,sat,tm,hurt,old,dof,dofZ;
      float lz(vec2 u){ float z=texture2D(d,u).r*2.-1.; return 2.*.12*1400./(1400.12-z*1399.88); }
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      void main(){ vec2 q=v-.5; float r2=dot(q,q); vec3 c=texture2D(t,v).rgb; vec2 ca=q*r2*.004; c.r=texture2D(t,v+ca).r; c.b=texture2D(t,v-ca).b; if(dof>.01){ float z=lz(v); float coc=clamp(abs(z-dofZ)/z*1.5-.12,0.,1.)*dof*(z>dofZ?1.:.6); if(coc>.02){ vec3 s=c; float w=1.; for(int i=0;i<22;i++){ float a=float(i)*2.39996; vec2 o=vec2(cos(a),sin(a))*sqrt((float(i)+.5)/22.)*coc*9.*px; vec2 u=v+o; float zz=lz(u); float k=zz>dofZ*1.12||z<dofZ?1.:.05; s+=min(texture2D(t,u).rgb,vec3(9.))*k; w+=k; } c=s/w; } }
        vec4 av=texture2D(ao,v); c=c*mix(1.,av.a,.9*(1.-smoothstep(1.,3.,dot(c,vec3(.33)))))+av.rgb;
        c+=texture2D(b1,v).rgb*.30+texture2D(b2,v).rgb*.34; c+=texture2D(ry,v).rgb; c*=exp*.92; c=aces(c); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,sat*(1.-hurt*.55)); c*=tint; c=mix(c,vec3(l)*vec3(1.08,.95,.75),old);
        c=pow(max(c,0.),vec3(1./2.2)); c=mix(c,c*c*(3.-2.*c),.34); c*=1.-r2*.85; c=mix(c,vec3(.45,.03,.02),hurt*smoothstep(.12,.6,r2)*.7); c+=(fract(sin(dot(v*937.+tm,vec2(12.98,78.23)))*43758.5)-.5)*.010; gl_FragColor=vec4(c,1.); }`);
    addEventListener('resize', () => this.size()); this.size();
  },
  size() {
    const q = G.settings.quality, pr = Math.min(devicePixelRatio || 1, q === 'high' ? 1.5 : q === 'mid' ? 1 : .75), w = innerWidth, h = innerHeight; this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); const W = Math.max(2, w * pr | 0), H = Math.max(2, h * pr | 0);
    for (const k of ['rt', 'a', 'b', 'c', 'd', 'e', 'f', 'g']) if (this[k]) this[k].dispose(); const o = { type: THREE.HalfFloatType, depthBuffer: false }; this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: q === 'low' ? 0 : 4 }); this.rt.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    this.f = new THREE.WebGLRenderTarget(W >> 1, H >> 1, o); this.g = new THREE.WebGLRenderTarget(W >> 1, H >> 1, o);
    this.a = new THREE.WebGLRenderTarget(W >> 1, H >> 1, o); this.b = new THREE.WebGLRenderTarget(W >> 2, H >> 2, o); this.c = new THREE.WebGLRenderTarget(W >> 2, H >> 2, o); this.d = new THREE.WebGLRenderTarget(W >> 4, H >> 4, o); this.e = new THREE.WebGLRenderTarget(W >> 4, H >> 4, o);
  },
  pass(m, t) { this.fsQ.material = m; this.r.setRenderTarget(t); this.r.render(this.fsS, this.fsC); },
  hurt: 0, old: 0, dof: 0, dofZ: 3,
  render(w) {
    const r = this.r, cam = this.cam; r.info.reset(); cam.updateMatrixWorld(); GU.uCam.value.copy(cam.position); r.shadowMap.autoUpdate = true;
    if (w.waterM) { r.shadowMap.needsUpdate = false; w.reflect(r, cam); }
    r.setRenderTarget(this.rt); r.clear(); r.render(w.scene, cam);
    const { a, b, c, d, e } = this, bl = (s, t, x, y) => { this.mBlur.uniforms.t.value = s.texture; this.mBlur.uniforms.d.value.set(x, y); this.pass(this.mBlur, t); };
    { const u = this.mAO.uniforms, T = w.T, sh = w.sun.shadow; u.d.value = this.rt.depthTexture; u.iP.value.copy(cam.projectionMatrixInverse); u.P.value.copy(cam.projectionMatrix); u.iV.value.copy(cam.matrixWorld); u.sm.value = sh.map ? sh.map.texture : null; u.sM.value.copy(sh.matrix); u.sc.value.set(T.sun).multiplyScalar(T.si); u.vk.value = sh.map && w.sun.castShadow ? (T.vol === undefined ? .0026 : T.vol) : 0; u.vb.value = w.interior ? .05 : .16; u.ps.value.set(1 / this.rt.width, 1 / this.rt.height); this.pass(this.mAO, this.f);
      const b = this.mAB.uniforms; b.d.value = this.rt.depthTexture; b.t.value = this.f.texture; b.o.value.set(1 / this.f.width, 0); this.pass(this.mAB, this.g); b.t.value = this.g.texture; b.o.value.set(0, 1 / this.f.height); this.pass(this.mAB, this.f); }
    this.mBright.uniforms.t.value = this.rt.texture; this.pass(this.mBright, a); bl(a, b, 1.3 / b.width, 0); bl(b, c, 0, 1.3 / b.height); bl(c, b, 1.6 / b.width, 0); bl(b, c, 0, 1.6 / b.height); bl(c, d, 1.4 / d.width, 0); bl(d, e, 0, 1.4 / d.height); bl(e, d, 2 / d.width, 0); bl(d, e, 0, 2 / d.height);
    const T = w.T, u = this.mRay.uniforms, sp = cam.position.clone().addScaledVector(w.sunDir, 500).project(cam), f = V3(0, 0, -1).applyQuaternion(cam.quaternion).dot(w.sunDir); u.t.value = a.texture; u.s.value.set(sp.x * .5 + .5, sp.y * .5 + .5); u.asp.value = cam.aspect; u.k.value = w.interior ? 0 : T.ray * clamp(f * 2 - .4) * 1.5; u.c.value.set(T.sun); this.pass(this.mRay, b);
    const q = this.mFin.uniforms; q.t.value = this.rt.texture; q.b1.value = c.texture; q.b2.value = e.texture; q.ry.value = b.texture; q.tint.value.set(...T.tint); q.exp.value = T.exp; q.sat.value = T.sat; q.ao.value = this.f.texture; q.d.value = this.rt.depthTexture; q.dof.value = this.dof; q.dofZ.value = this.dofZ; q.px.value.set(1 / innerWidth, 1 / innerHeight); q.hurt.value = this.hurt; q.old.value = this.old; this.pass(this.mFin, null);
  },
};
