// Busto del robot (adaptado de Vortex) como función de distancia con signo (SDF), muestreado
// en un worker para no bloquear la página. Devuelve posición, normal, material y red de n partículas.
// Una parte de los puntos dibuja la red neuronal grabada en la superficie (buildNet).
// Unidades ~metros. Y arriba, Z hacia la cámara.

const BOUNDS = { min: [-0.33, -0.36, -0.13], max: [0.33, 0.33, 0.12] };
const { sqrt, abs, max, min } = Math;

const smin = (a, b, k) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
};
const smax = (a, b, k) => -smin(-a, -b, k);

function ell(x, y, z, rx, ry, rz) {
  const ax = x / rx, ay = y / ry, az = z / rz;
  const k0 = sqrt(ax * ax + ay * ay + az * az);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  const k1 = sqrt(bx * bx + by * by + bz * bz);
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -min(rx, ry, rz);
}
function rbox(x, y, z, bx, by, bz, r) {
  const qx = abs(x) - bx + r, qy = abs(y) - by + r, qz = abs(z) - bz + r;
  const mx = max(qx, 0), my = max(qy, 0), mz = max(qz, 0);
  return sqrt(mx * mx + my * my + mz * mz) + min(max(qx, qy, qz), 0) - r;
}
function cap(x, y, z, ax, ay, az, bx, by, bz, r) {
  const px = x - ax, py = y - ay, pz = z - az;
  const ex = bx - ax, ey = by - ay, ez = bz - az;
  const h = min(max((px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez), 0), 1);
  const dx = px - ex * h, dy = py - ey * h, dz = pz - ez * h;
  return sqrt(dx * dx + dy * dy + dz * dz) - r;
}

function head(x, y, z) {
  let d = ell(x, y - 0.2, z + 0.005, 0.098, 0.122, 0.112); // cráneo
  d = smin(d, ell(x, y - 0.128, z - 0.016, 0.072, 0.072, 0.088), 0.05); // mandíbula
  d = smin(d, ell(abs(x) - 0.097, y - 0.18, z + 0.012, 0.016, 0.036, 0.036), 0.012); // módulos laterales
  d = smax(d, z - 0.1, 0.03); // cara plana tipo máscara
  d = smax(d, -rbox(x, y - 0.192, z - 0.1, 0.068, 0.0065, 0.03, 0.004), 0.004); // ranura del visor
  return d;
}

function body(x, y, z) {
  const ax = abs(x);
  const taper = 1 + 0.9 * max(0, -0.12 - y); // cintura más angosta
  let d = rbox(x * taper, y + 0.19, z, 0.16, 0.15, 0.082, 0.075) / taper; // torso
  d = smin(d, rbox(x, y + 0.11, z, 0.15, 0.075, 0.086, 0.035), 0.03); // placa pectoral
  d = smax(d, z - 0.086, 0.012); // frente plano
  d = smin(d, ell(x, y + 0.03, z + 0.005, 0.12, 0.045, 0.075), 0.04); // clavícula
  d = smin(d, cap(ax, y, z, 0.03, 0.035, -0.02, 0.17, -0.04, -0.01, 0.038), 0.03); // trapecios
  d = smin(d, ell(ax - 0.215, y + 0.075, z, 0.078, 0.076, 0.082), 0.035); // hombros
  d = smin(d, cap(ax, y, z, 0.235, -0.1, 0, 0.26, -0.4, 0.012, 0.054), 0.02); // brazos
  d = smin(d, cap(x, y, z, 0, 0, -0.01, 0, 0.12, -0.01, 0.04), 0.02); // cuello
  d = smax(d, -0.36 - y, 0.03); // corte inferior del busto
  d = smax(d, -rbox(x, y + 0.245, z - 0.1, 0.2, 0.0035, 0.04, 0.002), 0.003); // junta del pecho
  return d;
}

const sdf = (x, y, z) => smin(head(x, y, z), body(x, y, z), 0.015);

// 0 carcasa · 1 oscuro (articulaciones) · 2 visor brasa · 3 frente brillante · 4 junta
function material(x, y, z, isHead) {
  const ax = abs(x);
  if (isHead) {
    if (abs(y - 0.192) < 0.0105 && z > 0.075 && ax < 0.075) return 2;
    if (ax > 0.086 && abs(y - 0.18) < 0.04) return 1;
    if (z > 0.055 && y > 0.075 && y < 0.285 && ax < 0.085) return 3;
    return 0;
  }
  if (y > -0.02 && ax < 0.07) return 1; // cuello
  if (abs(y + 0.245) < 0.006 && ax < 0.17) return 4;
  if (ax < 0.0025 && z > 0.05 && y > -0.245 && y < -0.06) return 4;
  if (y < -0.245 && ax < 0.16) return 1; // abdomen
  if (ax > 0.2 && y < -0.165 && y > -0.2) return 1; // banda del brazo
  return 0;
}

const H = 0.0006;
function grad(x, y, z) {
  const gx = sdf(x + H, y, z) - sdf(x - H, y, z);
  const gy = sdf(x, y + H, z) - sdf(x, y - H, z);
  const gz = sdf(x, y, z + H) - sdf(x, y, z - H);
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}
// Lleva un punto cercano hasta la superficie.
function toSurface([x, y, z]) {
  for (let k = 0; k < 3; k++) {
    const d = sdf(x, y, z), g = grad(x, y, z);
    x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
  }
  return [x, y, z];
}
const onHead = (x, y, z) => head(x, y, z) < body(x, y, z);
const onFace = (p) => onHead(...p) && material(...p, true) === 3;
const onVisor = (p) => onHead(...p) && p[2] > 0.05 && abs(p[1] - 0.192) < 0.016;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Red neuronal: nodos simétricos unidos a sus vecinos con trazos curvos. `phase` es la distancia por la
// red desde el visor: los impulsos bajan de ahí a los brazos. Semilla fija: siempre la misma red.
function buildNet() {
  let s = 20261228;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const lo = BOUNDS.min, hi = BOUNDS.max;
  const half = [];
  for (let tries = 0; tries < 9000; tries++) {
    const p = [rnd() * hi[0], lo[1] + rnd() * (hi[1] - lo[1]), lo[2] + rnd() * (hi[2] - lo[2])];
    if (abs(sdf(...p)) > 0.02) continue;
    const q = toSurface(p);
    if (q[0] < 0.012) q[0] = 0; // sobre el eje: un solo nodo
    const isHead = onHead(...q);
    // Solo la parte que se ve; la ranura del visor queda limpia.
    if (grad(...q)[2] < -0.25 || q[1] < -0.33 || onVisor(q)) continue;
    const gap = isHead ? 0.03 : 0.043;
    if (half.some((n) => dist(n.p, q) < gap)) continue;
    half.push({ p: q, phase: Infinity, isHead });
  }
  const nodes = half.flatMap((n) => (n.p[0] === 0 ? [n] : [n, { ...n, p: [-n.p[0], n.p[1], n.p[2]] }]));

  const edges = new Map();
  nodes.forEach((n, i) => {
    nodes
      .map((m, j) => [dist(n.p, m.p), j])
      .filter(([d, j]) => j !== i && d < 0.09)
      .sort((x, y) => x[0] - y[0])
      .slice(0, 3)
      .forEach(([, j]) => {
        const mid = nodes[j].p.map((v, k) => (v + n.p[k]) / 2);
        if (abs(sdf(...mid)) > 0.022) return; // sin atajos por el aire (axila)
        edges.set([i, j].sort((a, b) => a - b).join(), [i, j]);
      });
  });

  // Distancia por la red desde el visor (Bellman-Ford: son pocas aristas). Las islas usan la recta.
  const eye = [0, 0.192, 0.095];
  for (const n of nodes) if (n.isHead && dist(n.p, eye) < 0.045) n.phase = dist(n.p, eye) * 0.5;
  const list = [...edges.values()];
  for (let k = 0, moved = true; moved && k < nodes.length; k++) {
    moved = false;
    for (const [i, j] of list) {
      const a = nodes[i], b = nodes[j], d = dist(a.p, b.p);
      if (a.phase + d < b.phase) { b.phase = a.phase + d; moved = true; }
      if (b.phase + d < a.phase) { a.phase = b.phase + d; moved = true; }
    }
  }
  for (const n of nodes) if (n.phase === Infinity) n.phase = dist(n.p, eye) * 1.25;

  const PARTS = 5;
  const curves = list.flatMap(([i, j]) => {
    const a = nodes[i], b = nodes[j];
    if (a.isHead !== b.isHead) return []; // la cabeza gira aparte: un trazo entre ambos se rompería
    const seed = rnd(), n = grad(...a.p), d = b.p.map((v, k) => v - a.p[k]);
    // Curva suave sobre la superficie, perpendicular al trazo y a la normal; simétrica a ambos lados.
    const side = [n[1] * d[2] - n[2] * d[1], n[2] * d[0] - n[0] * d[2], n[0] * d[1] - n[1] * d[0]];
    const sx = a.p[0] + b.p[0];
    const bend = 0.06 * (abs(sx) < 0.004 ? 0 : sx > 0 ? 1 : -1) * (a.p[1] > b.p[1] ? 1 : -1);
    const pts = Array.from({ length: PARTS + 1 }, (_, k) => {
      const t = k / PARTS, w = Math.sin(t * Math.PI) * bend;
      return {
        p: toSurface(a.p.map((v, c) => v + d[c] * t + side[c] * w)),
        phase: a.phase + (b.phase - a.phase) * t,
        isHead: a.isHead,
      };
    });
    return pts
      .slice(1)
      .map((q, k) => ({ a: pts[k], b: q, seed, face: onFace(q.p) }))
      .filter((e) => [e.a, e.b].every((q) => !onVisor(q.p) && abs(sdf(...q.p)) < 0.002));
  });
  return { nodes: nodes.map((n) => ({ ...n, face: onFace(n.p) })), edges: curves };
}

const EPS = 0.004;
const NET_SHARE = 0.3; // parte de las partículas que dibuja los trazos (0.14 en Vortex, con 140k)
const GLOW = 0.016; // hasta dónde ilumina un trazo la piel que lo rodea

self.onmessage = ({ data: { n } }) => {
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), mat = new Float32Array(n * 2);
  const net = new Float32Array(n * 3); // fase, cercanía a un trazo, semilla
  const [x0, y0, z0] = BOUNDS.min, [x1, y1, z1] = BOUNDS.max;
  let i = 0;

  const built = buildNet();
  const edges = built.edges.map((e) => {
    const [ax, ay, az] = e.a.p, d = e.b.p.map((v, k) => v - e.a.p[k]);
    return { ...e, ax, ay, az, d, l2: d[0] ** 2 + d[1] ** 2 + d[2] ** 2 };
  });
  // Tramos por celda (de lado GLOW): cada punto de la piel mira solo los que tiene cerca.
  const cell = (x, y, z) =>
    (Math.floor(x / GLOW) + 64) * 16384 + (Math.floor(y / GLOW) + 64) * 128 + Math.floor(z / GLOW) + 64;
  const grid = new Map();
  for (const e of edges) {
    const keys = new Set();
    for (let t = 0; t <= 1; t += 0.5)
      for (let k = 0; k < 27; k++)
        keys.add(cell(
          e.ax + e.d[0] * t + ((k % 3) - 1) * GLOW,
          e.ay + e.d[1] * t + ((Math.floor(k / 3) % 3) - 1) * GLOW,
          e.az + e.d[2] * t + (Math.floor(k / 9) - 1) * GLOW,
        ));
    for (const k of keys) grid.set(k, [...(grid.get(k) ?? []), e]);
  }
  const total = edges.reduce((s, e) => s + sqrt(e.l2), 0);
  // 5 = trazo · 6 = nodo · 7 = trazo o nodo tras el cristal de la cara
  const put = (p, m, isHead, phase, seed) => {
    if (i >= n) return;
    const q = toSurface(p);
    pos.set(q, i * 3);
    nor.set(grad(...q), i * 3);
    mat.set([m, isHead ? 1 : 0], i * 2);
    net.set([phase, 1, seed], i * 3);
    i++;
  };
  for (const e of edges) {
    const count = Math.round((n * NET_SHARE * sqrt(e.l2)) / total);
    for (let c = 0; c < count; c++) {
      const t = (c + Math.random()) / count;
      put([e.ax + e.d[0] * t, e.ay + e.d[1] * t, e.az + e.d[2] * t],
        e.face ? 7 : 5, e.a.isHead, e.a.phase + (e.b.phase - e.a.phase) * t, e.seed);
    }
  }
  for (const node of built.nodes)
    for (let c = 0; c < 22; c++) {
      const r = 0.0024 * sqrt(Math.random()), a = Math.random() * 6.2832, b = Math.random() * 6.2832;
      put([node.p[0] + r * Math.cos(a), node.p[1] + r * Math.sin(a), node.p[2] + r * Math.cos(b)],
        node.face ? 7 : 6, node.isHead, node.phase, 0);
    }

  // Piel: rechazo en una cáscara delgada |d| < EPS (densidad casi uniforme) y proyección a d = 0.
  while (i < n) {
    const x = x0 + Math.random() * (x1 - x0), y = y0 + Math.random() * (y1 - y0), z = z0 + Math.random() * (z1 - z0);
    if (abs(sdf(x, y, z)) > EPS) continue;
    const q = toSurface([x, y, z]);
    if (abs(sdf(...q)) > 0.0005 || q[1] < -0.345) continue; // sin tapa en el corte inferior
    const isHead = onHead(...q), m = material(...q, isHead);
    pos.set(q, i * 3);
    nor.set(grad(...q), i * 3);
    mat.set([m, isHead ? 1 : 0], i * 2);
    // Trazo más cercano: la piel vecina se enciende cuando pasa un impulso.
    let best = GLOW * GLOW;
    if (m !== 2)
      for (const e of grid.get(cell(...q)) ?? []) {
        const px = q[0] - e.ax, py = q[1] - e.ay, pz = q[2] - e.az;
        const t = min(max((px * e.d[0] + py * e.d[1] + pz * e.d[2]) / e.l2, 0), 1);
        const d2 = (px - e.d[0] * t) ** 2 + (py - e.d[1] * t) ** 2 + (pz - e.d[2] * t) ** 2;
        if (d2 >= best) continue;
        best = d2;
        net.set([e.a.phase + (e.b.phase - e.a.phase) * t, (1 - sqrt(d2) / GLOW) ** 2 * 0.6, e.seed], i * 3);
      }
    i++;
  }
  self.postMessage({ pos, nor, mat, net }, [pos.buffer, nor.buffer, mat.buffer, net.buffer]);
};
