// Robot de partículas (adaptado del hero de Vortex) para la pestaña Datos.
// Las partículas llegan como carriles de datos, forman el busto y siguen vivas: ola de luz,
// partículas que se sueltan y vuelven, y la cabeza que sigue al cursor. Toda la animación corre
// en el vertex shader; la CPU solo actualiza uniforms. Se pausa cuando el canvas no se ve
// (otra pestaña del CV o ventana oculta) y respeta prefers-reduced-motion.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';

// ponytail: perillas de densidad; el canvas es chico, así que bastante menos que en Vortex (140k).
const MOBILE = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
const N = MOBILE ? 24000 : 45000;
const M = MOBILE ? 500 : 900;
const PIVOT = [0, 0.07, -0.01];
const BASE_YAW = -0.42; // mira hacia la izquierda, hacia el nombre
const ZOOM = 1.5; // tamaño del robot (1 = como en Vortex); también agranda las partículas

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Ruido simplex 3D (Ashima Arts / Stefan Gustavson, licencia MIT).
const NOISE = /* glsl */ `
vec4 permute(vec4 x){ return mod(((x*34.0)+1.0)*x, 289.0); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + 2.0 * C.xxx;
  vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0/7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0)*2.0 + 1.0;
  vec4 s1 = floor(b1)*2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
vec3 flow3(vec3 p){ return vec3(snoise(p), snoise(p + vec3(31.4, 7.1, 2.9)), snoise(p + vec3(-11.3, 53.7, 17.2))); }
`;

const BODY_VS = /* glsl */ `
attribute vec3 aNormal;
attribute vec2 aMat;   // material, cabeza
attribute vec4 aRand;
uniform float uTime, uBuild, uScale, uSize, uAspect, uMouseOn, uScanY, uAlpha;
uniform mat3 uHeadRot;
uniform vec3 uPivot, uAccent, uEmber;
uniform vec3 uCols[5];
uniform vec2 uMouse;
varying vec3 vCol;
varying float vAlpha;
${NOISE}
void main() {
  vec3 p = position, n = aNormal;
  if (aMat.y > 0.5) { p = uHeadRot * (p - uPivot) + uPivot; n = uHeadRot * n; }

  // 1 · Ensamblaje: carriles de datos que entran por ambos lados y se curvan hacia su sitio.
  float side = aRand.y < 0.5 ? -1.0 : 1.0;
  float lane = floor(aRand.w * 20.0);
  float delay = aRand.z * 0.8 + aRand.x * 0.12;
  float k = clamp((uBuild - delay) / 0.55, 0.0, 1.0);
  k = 1.0 - pow(1.0 - k, 3.0);
  vec3 q = p;
  if (k < 1.0) {
    vec3 start = vec3(side * (1.5 + aRand.z * 1.8), -0.44 + lane * 0.046, -0.3 + fract(aRand.x * 13.0) * 0.25);
    q = mix(start, p, k);
    q += flow3(q * 1.8 + vec3(0.0, 0.0, uTime * 0.25)) * 0.1 * sin(k * 3.14159);
  }

  // 2 · Vida: ola de reescritura que sube y unas pocas partículas que se sueltan y regresan.
  float band = exp(-pow((p.y - uScanY) / 0.016, 2.0));
  q += n * band * 0.005;
  float ph = fract(uTime * 0.06 + aRand.x * 17.0);
  float det = sin(clamp((ph - 0.972) / 0.028, 0.0, 1.0) * 3.14159) * k;
  q += (n * 0.045 + flow3(p * 7.0 + uTime * 0.3) * 0.03) * det;

  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  vec4 cp = projectionMatrix * mv;

  // 3 · Atención: la zona bajo el cursor se adelanta un poco y se enciende.
  vec2 dm = (cp.xy / cp.w - uMouse) * vec2(uAspect, 1.0);
  float att = exp(-dot(dm, dm) / 0.01) * uMouseOn * k;
  vec3 nv = normalize(normalMatrix * n);
  mv.xyz += nv * att * 0.01;

  int m = int(aMat.x + 0.5);
  vec3 L = normalize(vec3(-0.75, 0.55, 0.4));
  float ndl = max(dot(nv, L), 0.0);
  float spec = pow(max(dot(nv, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), m == 3 ? 70.0 : 22.0) * (m == 3 ? 1.1 : m == 0 ? 0.4 : 0.2);
  float rim = pow(1.0 - max(nv.z, 0.0), 3.0);
  vec3 col = uCols[m] * (0.1 + ndl * ndl) + spec + uAccent * rim * 0.35;
  if (m == 2) col = uEmber * 1.3;
  col += uAccent * band * 0.5 + uAccent * det * 0.6;
  col = mix(col, mix(uAccent, vec3(1.0), 0.4), att * 0.65);
  col = mix(uAccent, col, k);

  float a = (m == 4 ? 0.12 : 0.6) * smoothstep(-0.15, 0.15, nv.z);
  a *= smoothstep(-0.37, -0.2, p.y);

  // Profundidad de campo: fuera de foco = más grande y más tenue.
  float depth = -mv.z;
  float size = uSize + abs(depth - 1.9) * 0.018 + (1.0 - k) * 0.003;
  a *= clamp(uSize / size, 0.12, 1.0);
  gl_PointSize = size * uScale / depth;
  gl_Position = projectionMatrix * mv;
  vCol = col;
  vAlpha = a * uAlpha;
}`;

// Polvo ambiental y flujos de datos que siguen alimentando la forma.
const AMBIENT_VS = /* glsl */ `
attribute vec4 aRand;
uniform float uTime, uScale, uFeed, uAlpha;
uniform vec3 uAccent;
varying vec3 vCol;
varying float vAlpha;
${NOISE}
void main() {
  vec3 p;
  float a;
  if (aRand.w < 0.65) {
    p = vec3(-1.6 + aRand.x * 3.2, -0.6 + aRand.y * 1.2, -1.2 + aRand.z * 1.8);
    p += flow3(p * 0.35 + uTime * 0.025) * 0.09;
    a = 0.22;
  } else {
    float side = fract(aRand.w * 7.0) < 0.5 ? -1.0 : 1.0;
    float fr = fract(uTime * (0.05 + aRand.z * 0.05) + aRand.x);
    float lane = floor(aRand.y * 14.0);
    p = vec3(side * mix(2.4, 0.22, fr), -0.33 + lane * 0.048, -0.04 + fract(aRand.z * 9.0) * 0.08);
    p.y += sin(fr * 6.2831 + lane) * 0.006;
    a = sin(fr * 3.14159) * smoothstep(1.0, 0.85, fr) * 0.5 * uFeed;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  float size = 0.004 + abs(depth - 1.9) * 0.012;
  gl_PointSize = size * uScale / depth;
  gl_Position = projectionMatrix * mv;
  vCol = uAccent;
  vAlpha = a * clamp(0.004 / size, 0.08, 1.0) * uAlpha;
}`;

const FS = /* glsl */ `
varying vec3 vCol;
varying float vAlpha;
void main() {
  float a = smoothstep(0.5, 0.18, length(gl_PointCoord - 0.5)) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vCol, a);
}`;

// Colores desde los tokens del tema, resueltos en el propio canvas (ver .robot-canvas en styles.css).
function readPalette(el) {
  const cs = getComputedStyle(el);
  const rgb = (v) => (v.match(/[\d.]+/g) || ['0', '0', '0']).slice(0, 3).map((n) => Number(n) / 255);
  const text = rgb(cs.outlineColor);
  return { accent: rgb(cs.color), ember: rgb(cs.borderTopColor), text, dark: text[0] + text[1] + text[2] > 1.5 };
}

// Mirada: resorte críticamente amortiguado. Sin cursor hace sacadas suaves cada 2–4.5 s.
function createGaze() {
  const g = { yaw: 0, pitch: 0, vy: 0, vp: 0, ty: 0, tp: 0, idle: 1.5 };
  g.update = (dt, pointer, head) => {
    if (pointer.on) {
      g.ty = clamp((pointer.x - head.x) * 0.9, -0.75, 0.75);
      g.tp = clamp(-(pointer.y - head.y) * 0.7, -0.35, 0.3);
    } else if ((g.idle -= dt) <= 0) {
      g.idle = 2 + Math.random() * 2.5;
      g.ty = (Math.random() - 0.5) * 0.55;
      g.tp = (Math.random() - 0.5) * 0.18;
    }
    const w = pointer.on ? 7 : 5;
    g.vy += (w * w * (g.ty - g.yaw) - 2 * w * g.vy) * dt;
    g.vp += (w * w * (g.tp - g.pitch) - 2 * w * g.vp) * dt;
    g.yaw += g.vy * dt;
    g.pitch += g.vp * dt;
  };
  return g;
}

export function mountRobot(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  camera.position.set(0, 0.06, 1.9); // un poco arriba para que la cabeza no se corte con el zoom
  camera.zoom = ZOOM;
  const scene = new THREE.Scene();
  const pointer = { x: 0, y: 0, on: false };
  const motionQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motionQ.matches;

  const u = {
    uTime: { value: 0 }, uBuild: { value: 0 }, uScale: { value: 1 },
    uSize: { value: MOBILE ? 0.0036 : 0.0026 }, uAspect: { value: 1 },
    uMouse: { value: new THREE.Vector2() }, uMouseOn: { value: 0 },
    uScanY: { value: 9 }, uAlpha: { value: 1 },
    uHeadRot: { value: new THREE.Matrix3() }, uPivot: { value: new THREE.Vector3(...PIVOT) },
    uAccent: { value: new THREE.Vector3() }, uEmber: { value: new THREE.Vector3() },
    uCols: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector3()) },
  };
  const au = { uTime: u.uTime, uScale: u.uScale, uFeed: { value: 0 }, uAlpha: { value: 1 }, uAccent: u.uAccent };
  const matOpts = { fragmentShader: FS, transparent: true, depthWrite: false, depthTest: false };
  const bodyMat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: BODY_VS, ...matOpts });
  const ambientMat = new THREE.ShaderMaterial({ uniforms: au, vertexShader: AMBIENT_VS, ...matOpts });

  let dark = false;
  const setPalette = () => {
    const p = readPalette(canvas);
    dark = p.dark;
    const accent = new THREE.Vector3(...p.accent), ember = new THREE.Vector3(...p.ember), text = new THREE.Vector3(...p.text);
    u.uAccent.value.copy(accent);
    u.uEmber.value.copy(ember);
    const cols = dark
      ? [text.clone().lerp(accent, 0.14), accent.clone().multiplyScalar(0.42), ember, accent.clone().multiplyScalar(0.2), accent.clone().multiplyScalar(0.3)]
      : [accent.clone().lerp(text, 0.25), text, ember, text, accent];
    cols.forEach((c, i) => u.uCols.value[i].copy(c));
    for (const m of [bodyMat, ambientMat]) {
      m.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
      m.needsUpdate = true;
    }
    kick();
  };

  const ageo = new THREE.BufferGeometry();
  ageo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M * 3), 3));
  ageo.setAttribute('aRand', new THREE.BufferAttribute(new Float32Array(M * 4).map(Math.random), 4));
  ageo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
  scene.add(new THREE.Points(ageo, ambientMat));

  const bust = new THREE.Points(new THREE.BufferGeometry(), bodyMat);
  bust.visible = false;
  scene.add(bust);
  const worker = new Worker(new URL('./bust.worker.js', import.meta.url));
  worker.onmessage = ({ data }) => {
    worker.terminate();
    const geo = bust.geometry;
    geo.setAttribute('position', new THREE.BufferAttribute(data.pos, 3));
    geo.setAttribute('aNormal', new THREE.BufferAttribute(data.nor, 3));
    geo.setAttribute('aMat', new THREE.BufferAttribute(data.mat, 2));
    geo.setAttribute('aRand', new THREE.BufferAttribute(new Float32Array(N * 4).map(Math.random), 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5);
    bust.visible = true;
    canvas.classList.add('ready');
    kick();
  };
  worker.postMessage({ n: N });

  // Bucle: corre solo con el canvas visible y la ventana activa; con movimiento reducido, un cuadro.
  let raf = 0, last = 0, t = 0, visible = false;
  const gaze = createGaze();
  const headPt = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const m4 = new THREE.Matrix4();

  const frame = (dt) => {
    u.uTime.value = t;
    u.uBuild.value = reduced ? 2 : bust.visible ? Math.min(u.uBuild.value + dt / 2.4, 2) : 0;
    au.uFeed.value = clamp((u.uBuild.value - 1.3) * 2, 0, 1);
    u.uScanY.value = reduced ? 9 : -0.45 + ((t % 7) / 7) * 1.6;
    u.uAlpha.value = dark ? 1.6 : 0.9; // ponytail: más brillo en oscuro porque hay menos partículas que en Vortex
    au.uAlpha.value = dark ? 1 : 0.7;

    const yaw = BASE_YAW + (reduced ? 0 : Math.sin(t * 0.21) * 0.05);
    bust.rotation.y = yaw;
    bust.position.y = reduced ? 0 : Math.sin(t * 0.9) * 0.0025;
    bust.updateMatrixWorld();
    if (reduced) euler.set(0.04, 0.25, 0);
    else {
      headPt.set(PIVOT[0], PIVOT[1] + 0.12, PIVOT[2] + 0.08).applyMatrix4(bust.matrixWorld).project(camera);
      gaze.update(dt, pointer, headPt);
      euler.set(gaze.pitch, clamp(gaze.yaw - yaw, -0.9, 0.9), 0);
    }
    u.uHeadRot.value.setFromMatrix4(m4.makeRotationFromEuler(euler));
    u.uMouse.value.set(pointer.x, pointer.y);
    u.uMouseOn.value += ((pointer.on && !reduced ? 1 : 0) - u.uMouseOn.value) * Math.min(1, dt * 4);
  };
  const tick = (now) => {
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    if (!reduced) t += dt;
    frame(dt);
    renderer.render(scene, camera);
    raf = visible && !document.hidden && !reduced ? requestAnimationFrame(tick) : 0;
  };
  function kick() {
    if (!raf && visible && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return; // pestaña oculta
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    u.uScale.value = (h * renderer.getPixelRatio() * camera.projectionMatrix.elements[5]) / 2;
    u.uAspect.value = w / h;
    kick();
  };

  // Puntero en coordenadas del canvas; "on" solo dentro del canvas y nunca en táctil.
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    pointer.on = Math.abs(pointer.x) <= 1 && Math.abs(pointer.y) <= 1;
  }, { passive: true });
  document.addEventListener('pointerout', (e) => { if (!e.relatedTarget) pointer.on = false; });
  document.addEventListener('visibilitychange', kick);
  motionQ.addEventListener('change', () => { reduced = motionQ.matches; kick(); });
  new MutationObserver(setPalette).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }).observe(canvas);

  setPalette();
  resize();
}
