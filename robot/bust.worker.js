// Busto del robot (adaptado de Vortex) como función de distancia con signo (SDF), muestreado
// en un worker para no bloquear la página. Devuelve posición, normal y material de n partículas.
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

const EPS = 0.004, H = 0.0006;
function grad(x, y, z) {
  const gx = sdf(x + H, y, z) - sdf(x - H, y, z);
  const gy = sdf(x, y + H, z) - sdf(x, y - H, z);
  const gz = sdf(x, y, z + H) - sdf(x, y, z - H);
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

// Rechazo en una cáscara delgada |d| < EPS (densidad casi uniforme) y proyección a d = 0.
self.onmessage = ({ data: { n } }) => {
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), mat = new Float32Array(n * 2);
  const [x0, y0, z0] = BOUNDS.min, [x1, y1, z1] = BOUNDS.max;
  let i = 0;
  while (i < n) {
    let x = x0 + Math.random() * (x1 - x0), y = y0 + Math.random() * (y1 - y0), z = z0 + Math.random() * (z1 - z0);
    let d = sdf(x, y, z);
    if (Math.abs(d) > EPS) continue;
    for (let k = 0; k < 3; k++) {
      const g = grad(x, y, z);
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
      d = sdf(x, y, z);
    }
    if (Math.abs(d) > 0.0005 || y < -0.345) continue; // sin tapa en el corte inferior
    const isHead = head(x, y, z) < body(x, y, z);
    pos.set([x, y, z], i * 3);
    nor.set(grad(x, y, z), i * 3);
    mat[i * 2] = material(x, y, z, isHead);
    mat[i * 2 + 1] = isHead ? 1 : 0;
    i++;
  }
  self.postMessage({ pos, nor, mat }, [pos.buffer, nor.buffer, mat.buffer]);
};
