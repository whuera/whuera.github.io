// Busto del robot, copiado de Vortex (commit 5909dd0): bust-sdf.ts + bust-net.ts + bust.worker.ts en un solo
// archivo sin tipos. Para actualizarlo, conviene volver a convertir esos tres archivos en vez de editar aquí.

// ---------- Geometría (bust-sdf.ts) ----------
// Busto de Vortex. Las mismas secciones definen la superficie visible y
// el volumen que contiene las fibras. Coordenadas en metros, con Y hacia arriba.
const PIVOT = [0, 0.155, -0.014];
const { abs, max, min } = Math;
// Perfil de la propuesta. Desde la coronilla al mentón, cada fila indica
// altura descendente, semiancho, profundidad y desplazamiento hacia delante.
const helmet = [
  [0, 1, 2, -9],
  [3, 26, 36, -9],
  [11, 48, 60, -9],
  [24, 65, 77, -8],
  [44, 79, 89, -6],
  [68, 86, 96, -4],
  [90, 87, 98, -2],
  [115, 85, 95, 0],
  [134, 80, 87, 3],
  [150, 72, 78, 7],
  [167, 61, 62, 18],
  [184, 48, 43, 34],
  [195, 36, 26, 48],
  [199, 22, 16, 54],
  [200, 1, 2, 55],
];
const CROWN = 0.329, UNIT = 0.001055;
function section(profile, h) {
  let i = 0;
  while (i < profile.length - 2 && h > profile[i + 1][0])
    i++;
  const a = profile[max(i - 1, 0)], b = profile[i], c = profile[i + 1], d = profile[min(i + 2, profile.length - 1)];
  const span = c[0] - b[0], t = (h - b[0]) / span;
  // Interpolación cúbica para mantener la curvatura entre secciones.
  const sample = (j) => {
    const left = (c[j] - a[j]) / (c[0] - a[0]), right = (d[j] - b[j]) / (d[0] - b[0]);
    return (b[j] +
      (c[j] - b[j]) * t * t * (3 - 2 * t) +
      t * (1 - t) * span * ((1 - t) * left - t * right));
  };
  return {
    w: sample(1),
    depth: sample(2),
    z: sample(3),
    offset: b.length > 4 ? sample(4) : 0,
  };
}
function helmetSection(h) {
  const exponent = 0.86 - 0.185 * min(1, max(0, (h - 32) / 48), max(0, (199 - h) / 48));
  return { ...section(helmet, h), exponent };
}
function setback(x, h) {
  return (max(0, abs(x) - 49) * 0.23 * min(1, max(0, (h - 35) / 45)) +
    max(0, h - 118) * 0.04);
}
// La máscara, sus juntas y el visor comparten la misma superficie.
function helmetPoint(h, angle) {
  const { w, depth, z, exponent } = helmetSection(h);
  const shape = (n) => Math.sign(n) * abs(n) ** exponent;
  const x = w * shape(Math.sin(angle));
  return [
    x * UNIT,
    CROWN - h * UNIT,
    (z + depth * shape(Math.cos(angle)) - setback(x, h)) * UNIT,
  ];
}
// Función implícita de la misma superelipse para comprobar el interior.
function head(x, y, z) {
  const h = (CROWN - y) / UNIT;
  if (h < 0 || h > 200)
    return max(-h, h - 200) * UNIT;
  const s = helmetSection(h), power = 2 / s.exponent;
  const u = abs(x / UNIT / s.w);
  const v = abs((z / UNIT + setback(x / UNIT, h) - s.z) / s.depth);
  return (((u ** power + v ** power) ** (1 / power) - 1) * min(s.w, s.depth) * UNIT);
}
// Altura descendente, semiancho, profundidad y centro Z en mm.
// El brazo añade la distancia de su eje al centro del pecho.
const torso = [
  [-165, 49, 49, -14],
  [-125, 43, 43, -14],
  [-100, 42, 42, -14],
  [-81, 43, 43, -14],
  [-69, 49, 47, -14],
  [-58, 70, 51, -13],
  [-41, 104, 65, -9],
  [-26, 134, 77, -6],
  [-12, 156, 85, -2],
  [18, 172, 92, 0],
  [53, 174, 96, 2],
  [88, 162, 92, 1],
  [123, 142, 82, -1],
  [166, 125, 74, -5],
  [226, 112, 67, -7],
  [350, 102, 63, -8],
];
// El deltoides prolonga la pendiente del trapecio, sin bola sobre el hombro.
const arm = [
  [-13, 2, 3, -5, 156],
  [-8, 14, 18, -4, 156],
  [0, 28, 34, -3, 156],
  [14, 41, 48, -2, 165],
  [30, 50, 57, -1, 178],
  [50, 56, 63, 0, 191],
  [75, 59, 66, 1, 201],
  [105, 56, 62, 1, 208],
  [122, 52, 57, 1, 212],
  [132, 50, 55, 1, 214],
  [144, 52, 56, 1, 217],
  [180, 50, 53, 2, 224],
  [240, 45, 48, 4, 232],
  [350, 39, 43, 7, 244],
];
const TORSO_TOP = torso[0][0], ARM_TOP = arm[0][0];
// El pecho es una superelipse de frente suave. Los hombros son más redondos
// y se prolongan en brazos independientes que se separan de la cintura.
function bodySection(h, side) {
  const s = section(side === 0 ? torso : arm, h);
  const exponent = side === 0 ? 1 - 0.28 * min(1, max(0, (h + 64) / 74)) : 0.94;
  return { ...s, offset: s.offset * side, exponent };
}
function bodyPoint(s, h, angle) {
  const x = Math.sin(angle), z = Math.cos(angle), power = 2 / s.exponent;
  const radius = (abs(x) ** power + abs(z) ** power) ** (-1 / power);
  return [
    (s.offset + s.w * x * radius) / 1000,
    -h / 1000,
    (s.z + s.depth * z * radius) / 1000,
  ];
}
/** Distancia aproximada a una pieza: 0 torso, -1 y 1 brazos. */
function piece(x, y, z, side) {
  const h = -1000 * y, top = side === 0 ? TORSO_TOP : ARM_TOP;
  if (h < top || h > 350)
    return max(top - h, h - 350) / 1000;
  const s = bodySection(h, side);
  const u = abs((1000 * x - s.offset) / s.w), v = abs((1000 * z - s.z) / s.depth);
  const power = 2 / s.exponent;
  return ((((u ** power + v ** power) ** (1 / power) - 1) * min(s.w, s.depth)) / 1000);
}
const body = (x, y, z) => min(piece(x, y, z, 0), piece(x, y, z, x < 0 ? -1 : 1));
const sdf = (x, y, z) => min(head(x, y, z), body(x, y, z));

// ---------- Red interna (bust-net.ts) ----------
function bezier(a, b, c, d, t) {
  const s = 1 - t;
  return a.map((v, i) => s * s * s * v +
    3 * s * s * t * b[i] +
    3 * s * t * t * c[i] +
    t * t * t * d[i]);
}
function buildNet() {
  let seed = 20261229;
  const jitter = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5;
  const layers = Array.from({ length: 8 }, (_, i) => {
    const phase = i / 7;
    const arch = Math.sin(phase * Math.PI);
    return Array.from({ length: 10 }, (_, j) => {
      const height = (j % 5) / 4;
      return {
        phase,
        p: [
          0.009 + (j < 5 ? -1 : 1) * (0.019 + 0.01 * arch + 0.032 * jitter()),
          0.235 +
            0.005 * arch +
            height * (0.026 + 0.035 * arch) +
            jitter() * 0.01,
          0.045 - phase * 0.126 + jitter() * 0.012,
        ],
      };
    });
  });
  const links = [];
  for (let i = 1; i < layers.length; i++) {
    layers[i - 1].forEach((node, j) => {
      links.push([node, layers[i][j]]);
      const other = (j + (i % 2 ? 1 : 9)) % 10;
      links.push([node, layers[i][other]]);
    });
  }
  // Dos curvas con la misma tangente en la base del cuello. El haz se
  // abre hacia las clavículas y baja por los brazos, donde se desvanece con ellos.
  const fibers = layers[7].flatMap(({ p }, i) => [-1, 1].map((side) => {
    const f = i / 9;
    const neck = [side * (0.006 + f * 0.023), 0.035, 0.005 - f * 0.014];
    return (t) => t <= 0.4
      ? bezier(p, [p[0], 0.158, -0.024], [neck[0], 0.081, neck[2] - 0.014], neck, t / 0.4)
      : bezier(neck, [neck[0], -0.034, neck[2] + 0.021], [side * (0.228 + f * 0.042), -0.018 + f * 0.018, 0.045], [side * (0.226 + f * 0.032), -0.335, 0.018], (t - 0.4) / 0.6);
  }));
  return { nodes: layers.flat(), links, fibers };
}

// ---------- Muestreo (bust.worker.ts) ----------
// El visor, las conexiones y la carcasa comparten el presupuesto de partículas.
// Normal común a las secciones del casco, torso y brazos.
function normal(p, along, down) {
  const [x, y, z] = down.map((v, j) => v - p[j]);
  const dx = along[0] - p[0], dz = along[2] - p[2];
  const n = [y * dz, z * dx - x * dz, -y * dx];
  const length = Math.hypot(...n);
  return [n[0] / length, n[1] / length, n[2] / length];
}
self.onmessage = ({ data: { n } }) => {
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), mat = new Float32Array(n * 2), net = new Float32Array(n * 2); // fase, rama
  let i = 0;
  // 2 visor, 5 sinapsis, 6 neurona, 7 fibra, 8 anillo lateral, 9 junta de la máscara.
  const put = (p, m, weight = 1, phase = 0, branch = 0, normal = [0, 0, 1]) => {
    if (i === n)
      return;
    pos.set(p, i * 3);
    nor.set(normal, i * 3);
    mat.set([m, weight], i * 2);
    net.set([phase, branch], i * 2);
    i++;
  };
  const { nodes, links, fibers } = buildNet();
  const step = n < 100000 ? 0.00175 : 0.001;
  for (const node of nodes)
    put(node.p, 6, 1, node.phase);
  for (const [a, b] of links) {
    const d = b.p.map((v, k) => v - a.p[k]);
    const count = Math.ceil(Math.hypot(...d) / step);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      put(a.p.map((v, l) => v + d[l] * t), 5, 1, a.phase + (b.phase - a.phase) * t);
    }
  }
  fibers.forEach((fiber, j) => {
    const count = Math.ceil(0.68 / step);
    for (let k = 0; k < count; k++) {
      const t = k / count;
      // El inicio acompaña a la cabeza, la clavícula queda fija.
      const w = Math.max(0, Math.min(1, (0.32 - t) / 0.23));
      put(fiber(t), 7, w * w * (3 - 2 * w), 1 + t * 1.45, j);
    }
  });
  // Casco de la propuesta. Filas de puntos escalonadas y más cortas en los polos.
  const helmet = (h, angle, m) => {
    const p = helmetPoint(h, angle);
    put(p, m, 1, 0, 0, normal(p, helmetPoint(h, angle + 0.001), helmetPoint(h + 0.01, angle)));
  };
  const spacing = n < 100000 ? 0.0037 : 0.00225;
  const rows = Math.ceil(0.28 / spacing);
  for (let row = 0; row < rows; row++) {
    const h = 100 - 99.98 * Math.cos((Math.PI * (row + 0.5)) / rows);
    const radius = helmetPoint(h, Math.PI / 2)[0];
    const count = Math.ceil((2 * Math.PI * radius) / spacing);
    for (let j = 0; j < count; j++) {
      const angle = (2 * Math.PI * (j + (row % 2) * 0.5)) / count - Math.PI;
      const mask = Math.abs(angle) < 1.03 &&
        h > 51 + 12 * angle * angle &&
        h < 178 - 36 * angle * angle;
      helmet(h, angle, mask ? 3 : 0);
    }
  }
  // Separación uniforme en el frontal incluso donde la curva se aplana.
  for (let u = -0.87; u <= 0.87; u += step / 0.098) {
    const a = Math.asin(Math.sign(u) * Math.abs(u) ** (1 / 0.675));
    put(helmetPoint(98 - 2 * a * a, a), 2, 1, 0, 0, [
      Math.sin(a),
      0,
      Math.cos(a),
    ]);
  }
  for (let a = -1.03; a <= 1.03; a += step / 0.107) {
    helmet(51 + 12 * a * a, a, 9);
    helmet(47 + 12 * a * a, a, 9);
    helmet(178 - 36 * a * a, a, 9);
  }
  for (const side of [-1, 1]) {
    for (let h = 64; h < 140; h += step * 900) {
      helmet(h, side * 1.03, 9);
      helmet(h, side * 1.095, 9);
    }
    // Módulos concéntricos de la sien.
    for (const r of [0.013, 0.019, 0.024, 0.029]) {
      for (let a = 0; a < 2 * Math.PI; a += step / r) {
        const y = 0.213 + r * Math.cos(a), z = -0.012 + r * Math.sin(a);
        // Apoyados en el casco para que no sobresalgan con la cabeza de frente.
        let inside = 0, outside = 0.13;
        for (let k = 0; k < 14; k++) {
          const x = (inside + outside) / 2;
          if (head(x, y, z) < 0)
            inside = x;
          else
            outside = x;
        }
        put([side * inside, y, z], 8);
      }
    }
  }
  // Lo que queda dentro de otra pieza no se dibuja: solo la superficie exterior.
  const hidden = ([x, y, z], side) => piece(x, y, z, side === 0 ? (x < 0 ? -1 : 1) : 0) < 0;
  // Todas las juntas se apoyan en el perfil de su propia pieza.
  function seam(h, side, angle) {
    const p = bodyPoint(bodySection(h, side), h, angle);
    if (!hidden(p, side))
      put(p, 9, 0, 0, 0, [Math.sin(angle), 0, Math.cos(angle)]);
  }
  for (const h of [-68, -74, -81]) {
    for (let a = -1.3; a < 1.7; a += step / 0.045)
      seam(h, 0, a);
  }
  // Esternón y placas pectorales con doble línea, como la máscara del casco.
  for (const side of [-1, 1]) {
    for (let h = -38; h < 114; h += step * 1000)
      seam(h, 0, side * 0.03);
    for (let h = 122; h < 330; h += step * 1000)
      seam(h, 0, side * 0.03);
    for (let u = 0; u < 1.5; u += step / 0.17) {
      for (const gap of [0, 5])
        seam(117 + gap - 50 * u ** 1.6, 0, side * (0.03 + 1.02 * u));
      seam(-41 + 23 * u * u, 0, side * u);
    }
    for (const h of [127, 134]) {
      for (let a = -1.66; a < 1.9; a += step / 0.054)
        seam(h, side, a);
    }
    // Módulo del hombro: los mismos anillos concéntricos de la sien.
    for (const r of [13, 19, 24, 29]) {
      for (let a = 0; a < 2 * Math.PI; a += (step * 1000) / r) {
        seam(66 + r * Math.cos(a), side, side * 0.62 + (r * Math.sin(a)) / 61);
      }
    }
    // Encuentro de la hombrera con el pecho.
    for (let h = ARM_TOP; h < 120; h += step * 500) {
      const s = bodySection(h, side);
      let before = piece(...bodyPoint(s, h, -Math.PI / 2), 0);
      for (let a = -Math.PI / 2 + 0.01; a < Math.PI / 2; a += 0.01) {
        const p = bodyPoint(s, h, a), d = piece(...p, 0);
        if (before < 0 !== d < 0)
          put(p, 9, 0, 0, 0, [Math.sin(a), 0, Math.cos(a)]);
        before = d;
      }
    }
  }
  // Misma separación entre puntos que el casco. En las pendientes suaves las
  // filas se acercan para que la línea de los hombros no quede escalonada.
  const pitch = spacing * 1000;
  for (const side of [0, -1, 1]) {
    let row = 0;
    for (let h = (side === 0 ? TORSO_TOP : ARM_TOP) + 0.3; h < 338; row++) {
      const s = bodySection(h, side), below = bodySection(h + 0.01, side);
      const count = Math.ceil((Math.PI * (s.w + s.depth)) / pitch);
      for (let j = 0; j < count; j++) {
        const a = (2 * Math.PI * (j + (row % 2) * 0.5)) / count;
        const p = bodyPoint(s, h, a);
        const nv = normal(p, bodyPoint(s, h, a + 0.001), bodyPoint(below, h + 0.01, a));
        // La espalda nunca llega a verse: el torso gira menos de 0,35 rad.
        if (0.34 * Math.abs(nv[0]) + 0.94 * nv[2] < -0.2 || hidden(p, side))
          continue;
        put(p, side === 0 && h < -60 ? 1 : 0, 0, 0, 0, nv);
      }
      const slope = (below.w - s.w) / 0.01;
      h += pitch / Math.hypot(1, slope * 0.6);
    }
  }
  // Solo se envían las partículas usadas; `n` es el máximo.
  const used = {
    pos: pos.slice(0, i * 3),
    nor: nor.slice(0, i * 3),
    mat: mat.slice(0, i * 2),
    net: net.slice(0, i * 2),
  };
  self.postMessage(used, {
    transfer: Object.values(used).map((a) => a.buffer),
  });
};
