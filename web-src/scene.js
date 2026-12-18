/*
 * Planet backdrop for Headline check.
 *
 * A fixed full-viewport WebGL Earth (three r0.143) that the page scrolls over, plus Lenis
 * smooth scroll. Ported from the "Ascend" spec: same CONFIG, composer chain, shaders and
 * scroll choreography. Differences, all deliberate:
 *   - Bundled and self-hosted (no CDN importmap) so the site's Content-Security-Policy can stay strict.
 *   - Draco decoder is served from /assets/vendor/draco/ instead of gstatic.
 *   - Pixel ratio is capped at 2 so phones with 3x screens stay smooth.
 *   - If the remote planet assets cannot load, a procedural planet is drawn instead.
 *   - If WebGL is unavailable the page simply keeps its CSS background.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GammaCorrectionShader } from 'three/examples/jsm/shaders/GammaCorrectionShader.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import Lenis from 'lenis';

const CONFIG = {
  rimColor: '#c1faff', rimPower: 2.4, nightLights: 10, terrainDepth: 0.33, terrainShade: 1.3,
  oceanGlint: 0.45, oceanDeep: 0.12, oceanFlow: 3, oceanFlowSpeed: 0.8, oceanFlowScale: 2.1,
  glowColor: '#3a6cff', glowIntensity: 3.35, planetRadius: 1.95, spin: 0.03, initRotation: 2.07,
  tilt: 0.37, autoRotate: 0,
  cloud1Height: 1.005, cloud1Opacity: 0.6, cloud1Spin: 0.06,
  cloud2Height: 1.03, cloud2Opacity: 0.5, cloud2Spin: 0.14,
  cloud3Height: 1.075, cloud3Opacity: 0.5, cloud3Spin: 0.1,
  bgColor: '#040a1e', flameColor: '#3a6cff', flameColor2: '#c1faff', flameAmt: 0.15,
  atmoColor: '#9fc4ff', atmoCount: 320, atmoSize: 22, atmoSpeed: 0.8,
  starColor: '#cfe0ff', starCount: 1400, starSize: 1.6, starFlicker: 1,
  markerColor: '#ffd27a', markerCount: 60, markerSize: 16, markerSpeed: 0.5,
};
const LAYERS = { NONE: 0, TORUS_SCENE: 1, BLOOM_SCENE: 2, ENTIRE_SCENE: 3 };

const STOPS_X = [{ p: 0, v: 0 }, { p: 0.32, v: -3.1 }, { p: 0.64, v: 3.2 }, { p: 1, v: 0 }];
const STOPS_Y = [{ p: 0, v: -4.5 }, { p: 0.32, v: 0.55 }, { p: 0.64, v: 0.45 }, { p: 1, v: 0.15 }];
const STOPS_S = [{ p: 0, v: 2.15 }, { p: 0.32, v: 1.0 }, { p: 0.64, v: 0.92 }, { p: 1, v: 1.12 }];
const ENTRY_DUR = 1.9;
const ENTRY_START_Y = -6.5;

const Lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function hexToVec3(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
function sample(stops, p) {
  if (p <= stops[0].p) return stops[0].v;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    if (p <= b.p) {
      const t = (p - a.p) / (b.p - a.p);
      return Lerp(a.v, b.v, t * t * (3 - 2 * t));
    }
  }
  return stops[stops.length - 1].v;
}

const SNOISE = /* glsl */ `
vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0); const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy)); vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz); vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy); vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + 1.0 * C.xxx; vec3 x2 = x0 - i2 + 2.0 * C.xxx; vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0/7.0; vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z *ns.z);
  vec4 x_ = floor(j * ns.z); vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ *ns.x + ns.yyyy; vec4 y = y_ *ns.x + ns.yyyy; vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy); vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0)*2.0 + 1.0; vec4 s1 = floor(b1)*2.0 + 1.0; vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy; vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
  vec3 p0 = vec3(a0.xy,h.x); vec3 p1 = vec3(a0.zw,h.y); vec3 p2 = vec3(a1.xy,h.z); vec3 p3 = vec3(a1.zw,h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0); m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
`;

const FinalPass = {
  uniforms: {
    iTime: { value: 0 }, tDiffuse: { value: null }, torusTexture: { value: null }, bloomTexture: { value: null }, haloTexture: { value: null },
    uBg: { value: hexToVec3(CONFIG.bgColor) }, uFlameA: { value: hexToVec3(CONFIG.flameColor) },
    uFlameB: { value: hexToVec3(CONFIG.flameColor2) }, uFlameAmt: { value: CONFIG.flameAmt },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position, 1.0); }`,
  fragmentShader: `
    uniform float iTime; uniform sampler2D tDiffuse; uniform sampler2D bloomTexture; uniform sampler2D torusTexture; uniform sampler2D haloTexture;
    uniform vec3 uBg; uniform vec3 uFlameA; uniform vec3 uFlameB; uniform float uFlameAmt;
    varying vec2 vUv;
    vec3 warp3d(vec3 pos, float t){ float curv=.8,a=1.9,b=0.7; pos*=2.;
      pos.x+=curv*sin(t+a*pos.y)+t*b; pos.y+=curv*cos(t+a*pos.x);
      pos.y+=curv*sin(t+a*pos.z)+t*b; pos.z+=curv*cos(t+a*pos.y);
      pos.z+=curv*sin(t+a*pos.x)+t*b; pos.x+=curv*cos(t+a*pos.z);
      return 0.5+0.5*cos(pos.xyz+vec3(1,2,4)); }
    void main(){
      vec2 uv = 2.*vUv - 1.;
      vec3 w = pow(warp3d(vec3(uv.x, sin(uv.y), uv.y), iTime*1.5), vec3(1.5));
      vec3 flame = 1.5*uFlameA*w.x; flame*=w.y; flame += uFlameB*w.z;
      flame *= smoothstep(0.25, 1., abs(uv.y));
      float md = smoothstep(-0.7, 1., -uv.y*uv.x); flame *= md*md;
      vec3 bg = uBg * (1.0 - 0.4 * length(uv));
      vec3 halo = texture2D(haloTexture, vUv).xyz;
      gl_FragColor = vec4(bg + flame*uFlameAmt + texture2D(bloomTexture, vUv).xyz + texture2D(torusTexture, vUv).xyz + texture2D(tDiffuse, vUv).xyz + halo, 1.);
    }`,
};

const PLANET_FRAGMENT_TAIL = /* glsl */ `
#include <dithering_fragment>
vec3 normalizedNormal = normalize(vNormal);
vec3 viewDir = normalize(vViewPosition);
float rim = 1.0 - max(dot(viewDir, normalizedNormal), 0.0);
rim = pow(rim, rimPower); rim = pow(rim, 1.5); rim *= 0.7;
vec3 currentColor = gl_FragColor.rgb;
float blueDom = currentColor.b - max(currentColor.r, currentColor.g);
float waterMask = clamp(smoothstep(-0.005, 0.03, blueDom), 0.0, 1.0);
float shimmer = snoise(vec3(vCustomUv.x * noiseScale + time * speedX, vCustomUv.y * noiseScale - time * speedY, time * speedZ));
gl_FragColor.rgb += waterMask * shimmer * 0.025;
float fT = time * oceanFlowSpeed * 4.0;
float fS = 4.0 * oceanFlowScale;
float warp = snoise(vec3(vCustomUv.x * fS - fT * 0.5, vCustomUv.y * fS + fT * 0.4, fT * 0.5));
float flow = snoise(vec3(vCustomUv.x * fS * 2.0 + fT * 0.6 + warp, vCustomUv.y * fS * 2.0 - fT * 0.5, fT * 0.7));
flow = warp * 0.6 + flow * 0.4;
gl_FragColor.rgb += waterMask * flow * 0.12 * oceanFlow;
gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.01, 0.06, 0.16), waterMask * oceanDeep);
vec3 finalColor = mix(gl_FragColor.rgb, rimColor, rim);
gl_FragColor = vec4(finalColor, 1.0);
vec3 surfPos = -vViewPosition;
float terrH = dot(texture2D(map, vCustomUv).rgb, vec3(0.299, 0.587, 0.114));
vec3 sigX = dFdx(surfPos), sigY = dFdy(surfPos);
vec3 vR1 = cross(sigY, normalizedNormal), vR2 = cross(normalizedNormal, sigX);
float fDet = dot(sigX, vR1);
vec3 vGrad = sign(fDet) * (dFdx(terrH) * vR1 + dFdy(terrH) * vR2);
vec3 bumpedNormal = normalize(abs(fDet) * normalizedNormal - terrainDepth * vGrad);
vec3 shadeNormal = mix(bumpedNormal, normalizedNormal, waterMask);
vec3 cityLights = texture2D(nightBlendTexture, vCustomUv).rgb * gl_FragColor.rgb * nightLights;
vec3 viewSunDir = normalize(vec3(-0.9, 0.18, 0.4));
float ndl = dot(normalizedNormal, viewSunDir);
float dayAmt = smoothstep(-0.05, 0.35, ndl);
float relief = dot(shadeNormal, viewSunDir) - ndl;
gl_FragColor.rgb *= clamp(1.0 + relief * terrainShade * dayAmt, 0.55, 1.6);
float nightFactor  = smoothstep(0.18, -0.30, ndl);
float lightsFactor = smoothstep(0.30, -0.35, ndl);
gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.08, nightFactor);
gl_FragColor.rgb += cityLights * lightsFactor;
vec3 halfDir = normalize(viewSunDir + viewDir);
float ripple = snoise(vec3(vCustomUv * 240.0, time * 4.0));
float ndh = max(dot(normalizedNormal, halfDir) + ripple * 0.02, 0.0);
float glint = pow(ndh, 140.0);
gl_FragColor.rgb += glint * waterMask * dayAmt * oceanGlint * vec3(1.0, 0.97, 0.88);
`;

const CLOUD_FRAGMENT_TAIL = /* glsl */ `
#include <dithering_fragment>
gl_FragColor.rgb = vec3(1.0);
float cloudNoise = snoise(vec3(vCloudUv.x * noiseScale + uTime * uSpeedX + uPhase, vCloudUv.y * noiseScale - uTime * uSpeedY + uPhase, uTime * uSpeedZ + uPhase));
float cloudNdv = max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0);
float cloudEdge = pow(1.0 - cloudNdv, 3.0);
float cloudMod = mix(cloudNoise, 1.0, cloudEdge);
float cloudNdl = dot(normalize(vNormal), normalize(vec3(-0.9, 0.18, 0.4)));
float cloudDay = 1.0 - smoothstep(0.30, -0.30, cloudNdl) * 0.9;
gl_FragColor.a *= cloudMod * uOpacity * cloudDay;
`;

const MAIN_RE = /void\s+main\s*\(\s*\)\s*\{/;

function onEntire(obj, alsoBloom = false) {
  obj.layers.set(LAYERS.ENTIRE_SCENE);
  if (alsoBloom) obj.layers.enable(LAYERS.BLOOM_SCENE);
  return obj;
}

/* ---------- procedural fallback textures (used only if the remote assets fail) ---------- */
function valueNoise(w, h, cells, seed) {
  const gw = cells + 1, gh = Math.ceil(cells / 2) + 1;
  const grid = new Float32Array(gw * gh);
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  for (let y = 0; y < gh; y++) grid[y * gw + cells] = grid[y * gw]; // wrap horizontally
  const out = new Float32Array(w * h);
  const sm = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) {
    const gy = (y / h) * (gh - 1), y0 = Math.floor(gy), fy = sm(gy - y0);
    for (let x = 0; x < w; x++) {
      const gx = (x / w) * cells, x0 = Math.floor(gx), fx = sm(gx - x0);
      const a = grid[y0 * gw + x0], b = grid[y0 * gw + x0 + 1];
      const c = grid[(y0 + 1) * gw + x0], d = grid[(y0 + 1) * gw + x0 + 1];
      out[y * w + x] = Lerp(Lerp(a, b, fx), Lerp(c, d, fx), fy);
    }
  }
  return out;
}

function makeFallbackTextures() {
  const w = 512, h = 256;
  const n1 = valueNoise(w, h, 6, 11), n2 = valueNoise(w, h, 14, 29), n3 = valueNoise(w, h, 30, 53);
  const day = document.createElement('canvas'); day.width = w; day.height = h;
  const night = document.createElement('canvas'); night.width = w; night.height = h;
  const dctx = day.getContext('2d'), nctx = night.getContext('2d');
  const dimg = dctx.createImageData(w, h), nimg = nctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = n1[i] * 0.55 + n2[i] * 0.3 + n3[i] * 0.15;
    const land = v > 0.5;
    const o = i * 4;
    if (land) {
      const e = (v - 0.5) * 2;
      dimg.data[o] = 70 + e * 120; dimg.data[o + 1] = 110 + e * 50; dimg.data[o + 2] = 60 + e * 40;
      const lit = n3[i] > 0.62 && n2[i] > 0.5 ? 255 : 0;
      nimg.data[o] = lit; nimg.data[o + 1] = lit * 0.8; nimg.data[o + 2] = lit * 0.4;
    } else {
      dimg.data[o] = 8; dimg.data[o + 1] = 50; dimg.data[o + 2] = 120 + v * 60;
    }
    dimg.data[o + 3] = 255; nimg.data[o + 3] = 255;
  }
  dctx.putImageData(dimg, 0, 0); nctx.putImageData(nimg, 0, 0);

  const cl = document.createElement('canvas'); cl.width = 256; cl.height = 256;
  const cctx = cl.getContext('2d'), cimg = cctx.createImageData(256, 256);
  const cn = valueNoise(256, 256, 8, 77);
  for (let i = 0; i < 256 * 256; i++) {
    const o = i * 4; const a = clamp((cn[i] - 0.4) * 3, 0, 1) * 255;
    cimg.data[o] = cimg.data[o + 1] = cimg.data[o + 2] = 255; cimg.data[o + 3] = a;
  }
  cctx.putImageData(cimg, 0, 0);
  return { day: new THREE.CanvasTexture(day), night: new THREE.CanvasTexture(night), clouds: new THREE.CanvasTexture(cl) };
}

/* ---------- land marker sampling ---------- */
function sampleLandMarkers(mesh, count) {
  const map = mesh.material.map;
  if (!map || !map.image) return null;
  const img = map.image;
  const iw = img.width, ih = img.height;
  if (!iw || !ih) return null;
  const cw = Math.min(1024, iw), ch = Math.max(1, Math.round((cw / iw) * ih));
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  let data;
  try {
    ctx.drawImage(img, 0, 0, cw, ch);
    data = ctx.getImageData(0, 0, cw, ch).data;
  } catch (e) {
    return null; // cross-origin texture without CORS headers: skip the markers
  }
  const geo = mesh.geometry;
  const pos = geo.attributes.position, uv = geo.attributes.uv, idx = geo.index;
  if (!pos || !uv) return null;
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  const ia = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const cum = new Float64Array(triCount);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let total = 0;
  for (let t = 0; t < triCount; t++) {
    A.fromBufferAttribute(pos, ia(t, 0)); B.fromBufferAttribute(pos, ia(t, 1)); C.fromBufferAttribute(pos, ia(t, 2));
    e1.subVectors(B, A); e2.subVectors(C, A);
    total += e1.cross(e2).length() * 0.5;
    cum[t] = total;
  }
  if (!(total > 0)) return null;

  const out = [], seeds = [];
  let attempts = 0;
  while (out.length < count * 3 && attempts < count * 200) {
    attempts++;
    const r = Math.random() * total;
    let lo = 0, hi = triCount - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] >= r) hi = mid; else lo = mid + 1; }
    const i0 = ia(lo, 0), i1 = ia(lo, 1), i2 = ia(lo, 2);
    const r1 = Math.sqrt(Math.random()), r2 = Math.random();
    const bu = 1 - r1, bv = r1 * (1 - r2), bw = r1 * r2;
    const u = uv.getX(i0) * bu + uv.getX(i1) * bv + uv.getX(i2) * bw;
    const v = uv.getY(i0) * bu + uv.getY(i1) * bv + uv.getY(i2) * bw;
    const px = clamp(Math.floor((((u % 1) + 1) % 1) * cw), 0, cw - 1);
    const vv = map.flipY ? 1 - v : v;
    const py = clamp(Math.floor((((vv % 1) + 1) % 1) * ch), 0, ch - 1);
    const o = (py * cw + px) * 4;
    const cr = data[o], cg = data[o + 1], cb = data[o + 2];
    if (cb > cr + 6 && cb > cg + 6) continue; // ocean
    A.fromBufferAttribute(pos, i0); B.fromBufferAttribute(pos, i1); C.fromBufferAttribute(pos, i2);
    const p = new THREE.Vector3().addScaledVector(A, bu).addScaledVector(B, bv).addScaledVector(C, bw).multiplyScalar(1.012);
    out.push(p.x, p.y, p.z);
    seeds.push(Math.random());
    if (seeds.length >= count) break;
  }
  if (!seeds.length) return null;
  return { positions: new Float32Array(out.slice(0, seeds.length * 3)), seeds: new Float32Array(seeds) };
}

/* ---------- main ---------- */
function startScene(canvas) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const assetBase = (canvas.dataset.assetBase || '').replace(/\/$/, '');
  const dracoPath = canvas.dataset.dracoPath || '/assets/vendor/draco/';

  let renderer;
  try {
    renderer = new THREE.WebGL1Renderer({ canvas, antialias: true });
  } catch (err) {
    canvas.dataset.state = 'no-webgl';
    return;
  }
  const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 2);
  let W = window.innerWidth, H = window.innerHeight;
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(W, H, false);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 200);
  camera.position.set(0, 0, 8);
  camera.layers.enable(LAYERS.TORUS_SCENE);
  camera.layers.enable(LAYERS.BLOOM_SCENE);
  camera.layers.enable(LAYERS.ENTIRE_SCENE);
  scene.add(camera);

  scene.add(onEntire(new THREE.AmbientLight(0xffffff, 1.8)));
  const sun = onEntire(new THREE.DirectionalLight(0xffffff, 0.8));
  sun.position.set(0, 10, 2);
  scene.add(sun);

  /* composers */
  const torusComposer = new EffectComposer(renderer);
  torusComposer.renderToScreen = false;
  torusComposer.addPass(new RenderPass(scene, camera));
  torusComposer.addPass(new ShaderPass(GammaCorrectionShader));
  torusComposer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.22, 0.2, 0));
  torusComposer.addPass(new ShaderPass(CopyShader));

  const bloomComposer = new EffectComposer(renderer);
  bloomComposer.renderToScreen = false;
  bloomComposer.addPass(new RenderPass(scene, camera));
  bloomComposer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.5, 0.6, 0));
  bloomComposer.addPass(new ShaderPass(GammaCorrectionShader));

  const finalComposer = new EffectComposer(renderer);
  finalComposer.addPass(new RenderPass(scene, camera));
  const finalPass = new ShaderPass(FinalPass);
  finalPass.uniforms.bloomTexture.value = bloomComposer.renderTarget1.texture;
  finalPass.uniforms.torusTexture.value = torusComposer.renderTarget1.texture;
  finalComposer.addPass(finalPass);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.enabled = false;
  controls.autoRotate = true;
  controls.autoRotateSpeed = CONFIG.autoRotate;
  controls.minDistance = 3.5;
  controls.maxDistance = 16;
  controls.target.set(0, 0, 0);

  /* groups */
  const worldGroup = new THREE.Group();
  const planetGroup = new THREE.Group();
  planetGroup.rotation.order = 'ZYX'; // spin about the tilted axis, not about world Y
  planetGroup.rotation.z = CONFIG.tilt;
  const cloudGroup = new THREE.Group();
  cloudGroup.rotation.z = CONFIG.tilt;
  cloudGroup.visible = false;
  worldGroup.add(planetGroup);
  worldGroup.add(cloudGroup);
  worldGroup.position.set(STOPS_X[0].v, STOPS_Y[0].v, 0);
  worldGroup.scale.setScalar(STOPS_S[0].v);
  scene.add(worldGroup);

  const uRes = new THREE.Vector2(W * pixelRatio(), H * pixelRatio());
  const planetTime = { value: 0 };
  const cloudTime = { value: 0 };
  const starTime = { value: 0 };
  const markerTime = { value: 0 };

  /* atmosphere halo */
  const glowMesh = onEntire(new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uGlow: { value: hexToVec3(CONFIG.glowColor) }, uIntensity: { value: CONFIG.glowIntensity } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uGlow; uniform float uIntensity; varying vec2 vUv;
        void main(){
          float d = length(vUv - 0.5) * 2.0;
          float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.2);
          gl_FragColor = vec4(uGlow * a * uIntensity, a);
        }`,
    })
  ));
  glowMesh.scale.setScalar(CONFIG.planetRadius * 2.3);
  worldGroup.add(glowMesh);

  /* ambient motes */
  const moteGeo = new THREE.BufferGeometry();
  const mp = new Float32Array(CONFIG.atmoCount * 3), ms = new Float32Array(CONFIG.atmoCount), mseed = new Float32Array(CONFIG.atmoCount);
  for (let i = 0; i < CONFIG.atmoCount; i++) {
    mp[i * 3] = Math.random() * 2 - 1; mp[i * 3 + 1] = Math.random() * 2 - 1; mp[i * 3 + 2] = Math.random() * 2 - 1;
    ms[i] = CONFIG.atmoSize * (0.4 + Math.random());
    mseed[i] = Math.random() * 100;
  }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mp, 3));
  moteGeo.setAttribute('size', new THREE.BufferAttribute(ms, 1));
  moteGeo.setAttribute('seed', new THREE.BufferAttribute(mseed, 1));
  const moteMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uRes: { value: uRes }, uColor: { value: hexToVec3(CONFIG.atmoColor) } },
    vertexShader: `
      attribute float size; attribute float seed; uniform float uTime; uniform vec2 uRes;
      varying float vA;
      vec3 warp(vec3 p, float t){ float c=0.9,a=1.9,b=0.02,s=0.05; p*=2.;
        p.x+=c*sin(s*t+a*p.y)+t*b; p.y+=c*cos(s*t+a*p.x); p.y+=c*sin(s*t+a*p.z)+t*b;
        p.z+=c*cos(s*t+a*p.y); p.z+=c*sin(s*t+a*p.x)+t*b; p.x+=c*cos(s*t+a*p.z);
        return cos(p+vec3(1,2,4)); }
      void main(){
        vec3 v = position*4.0 + warp(position, uTime)*1.2;
        vec4 mv = modelViewMatrix * vec4(v, 1.0);
        float r = length(v); float farF = 1.0 - smoothstep(5.0, 6.5, r); float nearF = smoothstep(0.0, 0.5, -mv.z);
        vA = farF * nearF;
        gl_PointSize = size * uRes.y / 900.0 / -mv.z; gl_PointSize = max(gl_PointSize, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main(){ vec2 p = gl_PointCoord - 0.5; float l = length(p); if (l > 0.5) discard;
        float tex = smoothstep(0.5, 0.0, l); gl_FragColor = vec4(uColor * tex, tex * vA * 0.55); }`,
  });
  const motes = onEntire(new THREE.Points(moteGeo, moteMat), true);
  motes.frustumCulled = false;
  motes.onBeforeRender = () => {
    const now = performance.now() / 1000;
    motes.position.copy(camera.position);
    moteMat.uniforms.uTime.value = now * CONFIG.atmoSpeed * 8;
    finalPass.uniforms.iTime.value = now;
  };
  scene.add(motes);

  /* starfield */
  const starGeo = new THREE.BufferGeometry();
  const sp = new Float32Array(CONFIG.starCount * 3), sseed = new Float32Array(CONFIG.starCount), sbright = new Float32Array(CONFIG.starCount);
  for (let i = 0; i < CONFIG.starCount; i++) {
    const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    sp[i * 3] = 90 * r * Math.cos(a); sp[i * 3 + 1] = 90 * z; sp[i * 3 + 2] = 90 * r * Math.sin(a);
    sseed[i] = Math.random() * 100; sbright[i] = 0.35 + Math.random() * 0.65;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  starGeo.setAttribute('seed', new THREE.BufferAttribute(sseed, 1));
  starGeo.setAttribute('bright', new THREE.BufferAttribute(sbright, 1));
  const stars = onEntire(new THREE.Points(starGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: starTime, uSize: { value: CONFIG.starSize }, uFlicker: { value: CONFIG.starFlicker },
      uColor: { value: hexToVec3(CONFIG.starColor) }, uRes: { value: uRes },
    },
    vertexShader: `
      attribute float seed; attribute float bright;
      uniform float uTime; uniform float uSize; uniform float uFlicker; uniform vec2 uRes;
      varying float vTw;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float tw = 0.6 + 0.4 * sin(uTime * uFlicker + seed);
        vTw = bright * tw;
        gl_PointSize = max(uSize * uRes.y / 900.0 * (90.0 / max(-mv.z, 1.0)), 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vTw;
      void main(){
        vec2 p = gl_PointCoord - 0.5; float l = length(p); if (l > 0.5) discard;
        float core = smoothstep(0.5, 0.0, l);
        gl_FragColor = vec4(uColor, core * vTw);
      }`,
  })));
  stars.frustumCulled = false;
  scene.add(stars);

  /* planet material */
  function buildPlanetMaterial(base, nightTex) {
    const mat = base.clone();
    mat.metalness = 0; mat.roughness = 1; mat.envMapIntensity = 0;
    mat.extensions = { derivatives: true }; // dFdx / dFdy in WebGL1
    const u = {
      time: planetTime, noiseScale: { value: 30 }, speedX: { value: 1.5 }, speedY: { value: 2.0 }, speedZ: { value: 2.5 },
      rimColor: { value: hexToVec3(CONFIG.rimColor) }, rimPower: { value: CONFIG.rimPower },
      nightBlendTexture: { value: nightTex }, nightLights: { value: CONFIG.nightLights },
      terrainDepth: { value: CONFIG.terrainDepth }, terrainShade: { value: CONFIG.terrainShade },
      oceanGlint: { value: CONFIG.oceanGlint }, oceanDeep: { value: CONFIG.oceanDeep },
      oceanFlow: { value: CONFIG.oceanFlow }, oceanFlowSpeed: { value: CONFIG.oceanFlowSpeed },
      oceanFlowScale: { value: CONFIG.oceanFlowScale },
    };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = 'varying vec2 vCustomUv;\n' + shader.vertexShader.replace(MAIN_RE, (m) => m + '\n vCustomUv = uv;');
      shader.fragmentShader =
        `uniform float time; uniform float noiseScale; uniform float speedX; uniform float speedY; uniform float speedZ;
         uniform vec3 rimColor; uniform float rimPower; uniform sampler2D nightBlendTexture; uniform float nightLights;
         uniform float terrainDepth; uniform float terrainShade; uniform float oceanGlint; uniform float oceanDeep;
         uniform float oceanFlow; uniform float oceanFlowSpeed; uniform float oceanFlowScale;
         varying vec2 vCustomUv;\n` + SNOISE +
        shader.fragmentShader.replace('#include <dithering_fragment>', PLANET_FRAGMENT_TAIL);
    };
    mat.customProgramCacheKey = () => 'headline-check-planet';
    return mat;
  }

  /* clouds */
  function buildClouds(tex) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 5);
    const layers = [
      { h: CONFIG.cloud1Height, o: CONFIG.cloud1Opacity, s: 'cloud1Spin', ry: 0.0, phase: 0.0 },
      { h: CONFIG.cloud2Height, o: CONFIG.cloud2Opacity, s: 'cloud2Spin', ry: 2.2, phase: 13.0 },
      { h: CONFIG.cloud3Height, o: CONFIG.cloud3Opacity, s: 'cloud3Spin', ry: 4.3, phase: 27.0 },
    ];
    return layers.map((layer) => {
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false });
      const u = {
        uTime: cloudTime, noiseScale: { value: 20 }, uSpeedX: { value: 1 }, uSpeedY: { value: 2 }, uSpeedZ: { value: 2 },
        uOpacity: { value: layer.o }, uPhase: { value: layer.phase },
      };
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, u);
        shader.vertexShader = 'varying vec2 vCloudUv;\n' + shader.vertexShader.replace(MAIN_RE, (m) => m + '\n vCloudUv = uv;');
        shader.fragmentShader =
          `uniform float uTime; uniform float noiseScale; uniform float uSpeedX; uniform float uSpeedY; uniform float uSpeedZ;
           uniform float uOpacity; uniform float uPhase; varying vec2 vCloudUv;\n` + SNOISE +
          shader.fragmentShader.replace('#include <dithering_fragment>', CLOUD_FRAGMENT_TAIL);
      };
      mat.customProgramCacheKey = () => 'headline-check-cloud';
      const mesh = onEntire(new THREE.Mesh(new THREE.SphereGeometry(CONFIG.planetRadius * layer.h, 64, 64), mat));
      mesh.rotation.y = layer.ry;
      mesh.renderOrder = 2;
      mesh.userData.spin = layer.s;
      cloudGroup.add(mesh);
      return mesh;
    });
  }

  /* land markers */
  let markers = null;
  function addMarkers(planetMesh) {
    const s = sampleLandMarkers(planetMesh, CONFIG.markerCount);
    if (!s) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(s.seeds, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: markerTime, uColor: { value: hexToVec3(CONFIG.markerColor) }, uSize: { value: CONFIG.markerSize },
        uSpeed: { value: CONFIG.markerSpeed }, uRes: { value: uRes },
      },
      vertexShader: `
        attribute float seed; uniform float uSize; uniform vec2 uRes;
        varying float vSeed; varying float vFade;
        void main(){
          vSeed = seed;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 vn = normalize(normalMatrix * normalize(position));
          vec3 vd = normalize(-mv.xyz);
          vFade = smoothstep(0.15, 0.5, dot(vn, vd));
          gl_PointSize = max(uSize * uRes.y / 900.0 * (7.0 / max(-mv.z, 1.0)), 2.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uTime; uniform float uSpeed;
        varying float vSeed; varying float vFade;
        void main(){
          if (vFade <= 0.001) discard;
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float core = smoothstep(0.30, 0.0, d) * 1.2;
          float ph = fract(uTime * uSpeed + vSeed);
          float ring = smoothstep(0.07, 0.0, abs(d - ph)) * (1.0 - ph);
          gl_FragColor = vec4(uColor, clamp(core + ring, 0.0, 1.0) * vFade);
        }`,
    });
    markers = onEntire(new THREE.Points(g, m), true);
    markers.frustumCulled = false;
    planetMesh.add(markers);
  }

  /* loading */
  let entryStart = null;
  let loaded = false;
  const clock = new THREE.Clock();

  function planetReady(state) {
    cloudGroup.visible = true;
    loaded = true;
    canvas.dataset.state = state;
    // The float-up entrance belongs to the home page; other pages (and reduced-motion) start settled.
    const skipEntrance = reduceMotion || canvas.dataset.entrance === 'off';
    entryStart = skipEntrance ? -ENTRY_DUR : clock.getElapsedTime();
  }

  function firstMesh(root) {
    let found = null;
    root.traverse((o) => { if (!found && o.isMesh) found = o; });
    return found;
  }

  function useFallbackPlanet() {
    const tex = makeFallbackTextures();
    const base = new THREE.MeshStandardMaterial({ map: tex.day });
    const mesh = onEntire(new THREE.Mesh(new THREE.SphereGeometry(CONFIG.planetRadius, 128, 64), buildPlanetMaterial(base, tex.night)));
    planetGroup.add(mesh);
    buildClouds(tex.clouds);
    addMarkers(mesh);
    planetReady('fallback');
  }

  async function loadPlanet() {
    if (!assetBase) { useFallbackPlanet(); return; }
    const draco = new DRACOLoader();
    draco.setDecoderPath(dracoPath);
    const gltf = new GLTFLoader();
    gltf.setDRACOLoader(draco);
    const cloudsPromise = new THREE.TextureLoader().loadAsync(assetBase + '/planet-clouds.png').catch(() => null);
    try {
      const lightsGltf = await gltf.loadAsync(assetBase + '/planet-lights.glb');
      const lightsMesh = firstMesh(lightsGltf.scene);
      const nightTex = lightsMesh && lightsMesh.material && lightsMesh.material.map;
      if (!nightTex) throw new Error('planet-lights.glb has no texture');
      const planetGltf = await gltf.loadAsync(assetBase + '/planet.glb');
      const mesh = firstMesh(planetGltf.scene);
      if (!mesh) throw new Error('planet.glb has no mesh');
      mesh.geometry.computeBoundingSphere();
      mesh.scale.setScalar(CONFIG.planetRadius / mesh.geometry.boundingSphere.radius);
      mesh.material = buildPlanetMaterial(mesh.material, nightTex);
      onEntire(mesh);
      planetGroup.add(mesh);
      const cloudTex = (await cloudsPromise) || makeFallbackTextures().clouds;
      buildClouds(cloudTex);
      addMarkers(mesh);
      planetReady('ready');
    } catch (err) {
      console.warn('[planet] Could not load the planet assets, drawing a simple planet instead.', err);
      if (!loaded) useFallbackPlanet();
    } finally {
      draco.dispose();
    }
  }
  canvas.dataset.state = 'loading';
  loadPlanet();

  /* resize */
  function onResize() {
    W = window.innerWidth; H = window.innerHeight;
    const pr = pixelRatio();
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    for (const c of [torusComposer, bloomComposer, finalComposer]) { c.setPixelRatio(pr); c.setSize(W, H); }
    uRes.set(W * pr, H * pr);
  }
  window.addEventListener('resize', onResize);

  /* animate */
  let curP = 0, curX = STOPS_X[0].v, curY = STOPS_Y[0].v, curS = STOPS_S[0].v, spinPhase = 0;
  function tick() {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, clock.getDelta());
    planetTime.value += dt / 12;
    cloudTime.value += dt / 20;
    starTime.value += dt;
    markerTime.value += dt;
    spinPhase += dt * CONFIG.spin;

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const pTarget = clamp(window.scrollY / maxScroll, 0, 1);
    curP += (pTarget - curP) * Math.min(1, dt * 4.5);
    const sideScale = clamp(window.innerWidth / 1200, 0.5, 1);
    const k = Math.min(1, dt * 3.2);
    curX += (sample(STOPS_X, curP) * sideScale - curX) * k;
    curY += (sample(STOPS_Y, curP) - curY) * k;
    curS += (sample(STOPS_S, curP) - curS) * k;

    let entryY = 0;
    if (entryStart !== null) {
      const t = clamp((clock.getElapsedTime() - entryStart) / ENTRY_DUR, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      entryY = ENTRY_START_Y * (1 - eased);
    } else {
      entryY = ENTRY_START_Y;
    }
    worldGroup.position.set(curX, curY + entryY, 0);
    worldGroup.scale.setScalar(curS);
    planetGroup.rotation.y = CONFIG.initRotation + spinPhase + curP * Math.PI * 1.6;
    cloudGroup.children.forEach((m) => { m.rotation.y += dt * CONFIG[m.userData.spin]; });
    glowMesh.quaternion.copy(camera.quaternion);
    controls.update();

    camera.layers.set(LAYERS.TORUS_SCENE); torusComposer.render();
    camera.layers.set(LAYERS.BLOOM_SCENE); bloomComposer.render();
    camera.layers.set(LAYERS.ENTIRE_SCENE); finalComposer.render();
  }
  tick();
}

function startLenis() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const lenis = new Lenis({ duration: 1.15, smoothWheel: true, touchMultiplier: 1.5 });
  const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
}

const canvas = document.querySelector('.planet-canvas');
if (canvas) {
  startLenis();
  startScene(canvas);
}
