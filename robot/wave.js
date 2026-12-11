// Ola suave detrás de las pestañas del CV, en canvas 2D (sin WebGL).
// Estilo «velos de seda»: capas translúcidas que se cruzan despacio, con un hilo de luz.
// Se pausa cuando el canvas no se ve y con prefers-reduced-motion queda un solo cuadro quieto.
const SPEED = 0.35; // ponytail: perilla de velocidad (1 = la vista previa del chat)

// Altura de la ola en x (0–1) para el tiempo t: dos senos superpuestos, lentos.
const wave = (x, t, base, amp, k, sp, ph) =>
  base + Math.sin(x * Math.PI * k + t * sp + ph) * amp + Math.sin(x * Math.PI * k * 1.7 - t * sp * 0.6 + ph) * amp * 0.35;

export function mountWave(canvas) {
  const g = canvas.getContext('2d');
  const motionQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motionQ.matches, w = 0, h = 0, rgb = '66,133,214', dark = false;

  const setPalette = () => {
    const cs = getComputedStyle(canvas);
    rgb = (cs.color.match(/[\d.]+/g) || [66, 133, 214]).slice(0, 3).join(',');
    const text = (cs.outlineColor.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
    dark = text[0] + text[1] + text[2] > 380;
    kick();
  };
  const col = (a) => `rgba(${rgb},${(dark ? a * 0.7 : a).toFixed(3)})`;

  // y(x) en píxeles; las olas viven en la mitad inferior del panel.
  const path = (f) => { g.beginPath(); for (let x = 0; x <= w; x += 6) g.lineTo(x, f(x / w) * h); };
  const band = (f, fill) => { path(f); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fillStyle = fill; g.fill(); };
  const line = (f, stroke, lw) => { path(f); g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); };

  const draw = (t) => {
    [[0.55, 0.07, 1.1, 0.25, 0, 0.10], [0.62, 0.06, 0.9, -0.2, 1.5, 0.09], [0.70, 0.05, 1.3, 0.18, 3, 0.11], [0.80, 0.04, 0.8, -0.15, 4.2, 0.08]]
      .forEach(([b, a, k, s, p, al]) => band((x) => wave(x, t, b, a, k, s, p), col(al)));
    line((x) => wave(x, t, 0.62, 0.06, 0.9, -0.2, 1.5), dark ? col(0.35) : 'rgba(255,255,255,0.7)', 1.2);
  };
  let raf = 0, last = 0, t = 4, visible = false;
  const tick = (now) => {
    if (!reduced) t += Math.min((now - last) / 1000, 1 / 20) * SPEED;
    last = now;
    g.clearRect(0, 0, w, h);
    draw(t);
    raf = visible && !document.hidden && !reduced ? requestAnimationFrame(tick) : 0;
  };
  function kick() {
    if (!raf && visible && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }

  const resize = () => {
    w = canvas.clientWidth; h = canvas.clientHeight;
    if (!w || !h) return; // pestaña oculta
    const r = Math.min(devicePixelRatio, 2);
    canvas.width = w * r; canvas.height = h * r;
    g.setTransform(r, 0, 0, r, 0, 0);
    kick();
  };

  // El panel hace scroll: la ola se queda fija en la parte baja de lo visible.
  const panel = canvas.parentElement;
  panel.addEventListener('scroll', () => { canvas.style.transform = `translateY(${panel.scrollTop}px)`; }, { passive: true });
  document.addEventListener('visibilitychange', kick);
  motionQ.addEventListener('change', () => { reduced = motionQ.matches; kick(); });
  new MutationObserver(setPalette).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }).observe(canvas);

  setPalette();
  resize();
  canvas.classList.add('ready');
}
