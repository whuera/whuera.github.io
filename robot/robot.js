// Robot de partículas «Inferencia neuronal» (adaptado del hero de Vortex) para la pestaña Datos.
// Las partículas llegan como carriles de datos y forman el busto. Después, cada PERIOD segundos la señal
// del visor atraviesa la red del cráneo y baja por fibras hacia los hombros. La cabeza sigue al cursor.
// Toda la animación corre en el vertex shader; la CPU solo actualiza uniforms. Se pausa cuando el canvas
// no se ve (otra pestaña del CV o ventana oculta) y respeta prefers-reduced-motion.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';

// ponytail: perillas de densidad; el canvas es chico, así que bastante menos que en Vortex (140k).
const MOBILE = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
const N = 50000; // máximo de partículas; por debajo de 100000 el worker usa la separación amplia
const PERIOD = 5; // segundos entre inferencias
const PIVOT = [0, 0.155, -0.014];
const BASE_YAW = -0.25;
const REST = { yaw: -0.99, pitch: 0.04 }; // pose de la cabeza sin cursor: mira hacia el nombre
const RIGHT = 0.5; // distancia del centro del robot al borde derecho, en altos del canvas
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
attribute vec2 aMat;   // material, peso de la rotación de cabeza
attribute vec4 aRand;
attribute vec2 aNet;   // fase y rama de la red interna
uniform float uTime, uBuild, uScale, uSize, uAspect, uMouseOn, uScanY, uAlpha, uWake, uDark;
uniform float uPhase;
uniform mat3 uHeadRot;
uniform vec3 uPivot, uAccent, uEmber;
uniform vec3 uCols[5];
uniform vec2 uMouse;
varying vec3 vCol;
varying float vAlpha, vGlow;
${NOISE}
void main() {
  vec3 p = position, n = aNormal;
  if (aMat.y > 0.0) {
    p = mix(p, uHeadRot * (p - uPivot) + uPivot, aMat.y);
    n = uHeadRot * n;
  }

  // 1 · Ensamblaje: carriles horizontales de datos que entran por ambos lados y se curvan hacia su sitio.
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

  // 2 · Inferencia. Las fibras se iluminan en pequeños grupos sucesivos.
  int m = int(aMat.x + 0.5);
  float scan = (p.y - uScanY) / 0.016;
  float band = exp(-scan * scan);
  float lag = m == 7 ? fract(aNet.y * 0.38197) * 0.32 : 0.0;
  float d = uPhase - aNet.x - lag;
  float fire = exp(-abs(d) / (d < 0.0 ? 0.046 : 0.135)) * uWake;
  vGlow = 0.0;

  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  vec4 cp = projectionMatrix * mv;

  // 3 · Atención: la zona bajo el cursor se adelanta un poco y se enciende.
  vec2 dm = (cp.xy / cp.w - uMouse) * vec2(uAspect, 1.0);
  float att = exp(-dot(dm, dm) / 0.01) * uMouseOn * k;
  vec3 nv = normalize(normalMatrix * n);
  mv.xyz += nv * att * 0.01;

  float depth = -mv.z;
  float size = uSize;
  float a;
  vec3 col;
  vec3 ice = mix(uAccent, vec3(0.76, 0.92, 1.0), 0.65 * uDark);
  if (m == 2) {
    float open = 1.0 - smoothstep(-0.006, 0.006, abs(position.x) - 0.089 * uWake);
    float offset = (position.x - sin(uTime * 1.3) * 0.061) / 0.018;
    float eye = exp(-offset * offset);
    float flash = exp(-uPhase / 0.11) * uWake;
    col = uEmber * vec3(1.0, 0.76, 0.65) + (eye * 0.24 + flash * 0.1) * uDark;
    a = (0.02 + open * (0.42 + flash * 0.11)) * smoothstep(0.02,0.59,nv.z);
    size = 0.048 + eye * 0.018;
    vGlow = 2.0;
  } else if (m >= 5) {
    // Interior visible a través del cristal independientemente de la normal.
    vec3 hot = mix(uEmber, ice, smoothstep(0.94, 1.22, aNet.x));
    col = mix(ice, hot, min(1.0, fire * 2.4));
    if (m == 6) {
      size = 0.023 + fire * 0.022;
      a = 0.92 + fire * 0.37;
      vGlow = 1.0;
    } else if (m == 7) {
      size = 0.0021 + fire * 0.002;
      a = 0.23 + fire * 0.48;
    } else if (m == 5) {
      size = 0.0018 + fire * 0.0012;
      a = 0.21 + fire * 0.43;
    } else if (m == 9) {
      size = 0.0019;
      a = 0.54 * smoothstep(-0.12,0.4,nv.z);
    } else {
      size = 0.0019;
      a = 0.56 * smoothstep(0.0, 0.045, (uHeadRot * vec3(position.x,0.0,0.0)).z);
    }
    a *= uWake;
  } else {
    // Carcasa de cristal, con el borde más luminoso que el centro.
    vec3 L = normalize(vec3(-0.75, 0.55, 0.4));
    float ndl = max(dot(nv, L), 0.0);
    float spec = pow(max(dot(nv, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 32.0);
    float rim = pow(1.0 - clamp(nv.z, 0.0, 1.0), 3.0);
    col = uCols[m] * (0.12 + ndl * ndl * 0.76) + spec * 0.35 + uAccent * rim * 0.68;
    float fill = max(dot(nv, normalize(vec3(0.92, 0.33, 0.25))), 0.0);
    col += uDark * vec3(0.12, 0.37, 0.78) * (0.29 + pow(fill, 9.0));
    a = (m == 4 ? 0.12 : 0.54) * smoothstep(-0.13, 0.15, nv.z);
    if (m == 3) a *= 0.38;
    if (m == 1 && position.y > 0.025) {
      col += ice * 0.25;
      a *= 1.0 - smoothstep(0.125, 0.165, position.y);
    }
    // Casco y cuerpo comparten el mismo cristal.
    if (m != 1) {
      col += ice * (0.14 + 0.45 * rim);
      a *= mix(0.55, 1.0, uDark);
    }
    size += abs(depth - 1.9) * 0.01;
    a *= uSize / size;
  }
  col += uAccent * band * 0.7;
  col = mix(col, ice, att * 0.52);
  a *= smoothstep(-0.34, -0.12, p.y);
  gl_PointSize = mix(uSize + 0.003, size, k) * uScale / depth;
  gl_Position = projectionMatrix * mv;
  vCol = mix(uAccent, col, k);
  vAlpha = a * uAlpha;
}`;

const FS = /* glsl */ `
varying vec3 vCol;
varying float vAlpha, vGlow;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float profile = 1.0 - smoothstep(0.18, 0.5, r);
  if (vGlow > 1.5) {
    vec2 uv = gl_PointCoord - 0.5;
    profile = exp(-540.0*r*r) + 0.055*exp(-18.0*uv.x*uv.x - 92.0*uv.y*uv.y);
  } else if (vGlow > 0.5) profile = exp(-135.0*r*r) + 0.11*exp(-17.0*r*r);
  float a = profile * vAlpha;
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

// Ángulos para mirar un punto a (dx, dy) de la cabeza. El cursor se supone en un plano entre el robot y
// la cámara. El tope del cuello es gradual; hacia abajo gira menos para no hundir el mentón en el cuello.
const lookAt = (dx, dy) => {
  const soft = (a, limit) => limit * Math.tanh(a / limit);
  return { yaw: soft(Math.atan2(dx, 0.3), 1.3), pitch: soft(-Math.atan2(dy, 0.5), dy > 0 ? 0.6 : 0.42) };
};

// Mirada: resorte críticamente amortiguado. Sin cursor vuelve al reposo, con sacadas suaves cada 2–4.5 s.
function createGaze(rest) {
  const g = { ...rest, vy: 0, vp: 0 };
  let goal = rest, idle = 1.5, following = false;
  g.update = (dt, target) => {
    if (target) goal = target;
    else if (following) { goal = rest; idle = 1.5; }
    else if ((idle -= dt) <= 0) {
      idle = 2 + Math.random() * 2.5;
      goal = { yaw: rest.yaw + (Math.random() - 0.5) * 0.24, pitch: rest.pitch + (Math.random() - 0.5) * 0.06 };
    }
    following = target !== null;
    const w = target ? 8 : 4;
    g.vy += (w * w * (goal.yaw - g.yaw) - 2 * w * g.vy) * dt;
    g.vp += (w * w * (goal.pitch - g.pitch) - 2 * w * g.vp) * dt;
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
    uSize: { value: MOBILE ? 0.0034 : 0.0028 }, uAspect: { value: 1 },
    uMouse: { value: new THREE.Vector2() }, uMouseOn: { value: 0 },
    uScanY: { value: 9 }, uAlpha: { value: 1 },
    uHeadRot: { value: new THREE.Matrix3() }, uPivot: { value: new THREE.Vector3(...PIVOT) },
    uAccent: { value: new THREE.Vector3() }, uEmber: { value: new THREE.Vector3() },
    uWake: { value: 0 }, uDark: { value: 1 },
    uPhase: { value: 0 },
    uCols: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector3()) },
  };
  const bodyMat = new THREE.ShaderMaterial({
    uniforms: u, vertexShader: BODY_VS, fragmentShader: FS, transparent: true, depthWrite: false, depthTest: false,
  });

  let dark = false;
  const setPalette = () => {
    const p = readPalette(canvas);
    dark = p.dark;
    const accent = new THREE.Vector3(...p.accent), ember = new THREE.Vector3(...p.ember), text = new THREE.Vector3(...p.text);
    u.uAccent.value.copy(accent);
    u.uEmber.value.copy(ember);
    const cols = dark
      ? [text.clone().lerp(accent, 0.42), accent.clone().multiplyScalar(0.42), ember, accent.clone().multiplyScalar(0.2), accent.clone().multiplyScalar(0.3)]
      : [accent.clone().lerp(text, 0.25), text, ember, text, accent];
    cols.forEach((c, i) => u.uCols.value[i].copy(c));
    u.uDark.value = dark ? 1 : 0;
    bodyMat.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    bodyMat.needsUpdate = true;
    kick();
  };

  const bust = new THREE.Points(new THREE.BufferGeometry(), bodyMat);
  bust.visible = false;
  scene.add(bust);
  const worker = new Worker(new URL('./bust.worker.js?v=20261229e', import.meta.url));
  worker.onmessage = ({ data }) => {
    worker.terminate();
    const geo = bust.geometry;
    geo.setAttribute('position', new THREE.BufferAttribute(data.pos, 3));
    geo.setAttribute('aNormal', new THREE.BufferAttribute(data.nor, 3));
    geo.setAttribute('aMat', new THREE.BufferAttribute(data.mat, 2));
    geo.setAttribute('aNet', new THREE.BufferAttribute(data.net, 2));
    geo.setAttribute('aRand', new THREE.BufferAttribute(new Float32Array(N * 4).map(Math.random), 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5);
    bust.visible = true;
    canvas.classList.add('ready');
    kick();
  };
  worker.postMessage({ n: N });

  // Bucle: corre solo con el canvas visible y la ventana activa; con movimiento reducido, un cuadro.
  let raf = 0, last = 0, t = 0, thought = 0, visible = false;
  const gaze = createGaze(REST);
  const headPt = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const m4 = new THREE.Matrix4();

  const frame = (dt) => {
    u.uTime.value = t;
    u.uBuild.value = reduced ? 2 : bust.visible ? Math.min(u.uBuild.value + dt / 2.4, 3) : 0;
    const wake = clamp((u.uBuild.value - 1.35) / 0.4, 0, 1);
    u.uWake.value = wake * wake * (3 - 2 * wake);
    u.uScanY.value = reduced ? 9 : -0.45 + (u.uBuild.value - 1.05) * 1.3;
    // 0..1 cráneo, 1..2.77 fibras, pausa antes del siguiente destello.
    thought = wake === 1 ? (thought + dt) % PERIOD : 0;
    u.uPhase.value = reduced ? 0.52 : (thought / PERIOD) * 3.2;
    u.uAlpha.value = 1.6; // más que en Vortex (0.85): aquí hay menos partículas y el canvas va al 75 %

    // Los hombros acompañan un poco a la cabeza.
    const yaw = BASE_YAW + (reduced ? 0 : (gaze.yaw - REST.yaw) * 0.2 + Math.sin(t * 0.21) * 0.03);
    bust.rotation.y = yaw;
    bust.position.y = reduced ? 0 : Math.sin(t * 0.9) * 0.0025;
    bust.updateMatrixWorld();
    if (reduced) euler.set(REST.pitch, REST.yaw - yaw, 0);
    else {
      headPt.set(PIVOT[0], PIVOT[1] + 0.07, PIVOT[2]).applyMatrix4(bust.matrixWorld);
      const depth = camera.position.z - headPt.z;
      headPt.project(camera);
      const proj = camera.projectionMatrix.elements;
      gaze.update(dt, pointer.on
        ? lookAt(((pointer.x - headPt.x) * depth) / proj[0], ((pointer.y - headPt.y) * depth) / proj[5])
        : null);
      euler.set(gaze.pitch, gaze.yaw - yaw, gaze.yaw * gaze.pitch * 0.3); // en las diagonales se ladea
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
    // A la derecha del nombre; si el canvas es angosto (móvil), se queda centrado.
    camera.setViewOffset(w, h, -Math.max(0, w / 2 - h * RIGHT), 0, w, h);
    u.uScale.value = (h * renderer.getPixelRatio() * camera.projectionMatrix.elements[5]) / 2;
    u.uAspect.value = w / h;
    kick();
  };

  // Puntero en coordenadas del canvas; sigue al cursor por toda la ventana, nunca en táctil.
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    pointer.on = true;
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
