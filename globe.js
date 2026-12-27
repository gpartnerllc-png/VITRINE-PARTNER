// Animated neural globe for the hero. Pure canvas, no dependencies.
// Light-theme palette (gold/blue on ivory), adapted 2026-12-26: same engine,
// node/edge/star/halo colors retuned for the light background.
// Motion upgrade 2026-12-26: full continuous rotation, living axis, breathing
// radius, node twinkle and data comets traveling along the neural edges.
const TAU = Math.PI * 2;

function fibSphere(count) {
  const nodes = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    nodes.push({
      x: Math.cos(theta) * r,
      y,
      z: Math.sin(theta) * r,
      hue: (Math.sin(i * 12.9898) * 43758.5453) % 1,
      tw: Math.random() * TAU,
    });
  }
  return nodes;
}

function buildEdges(nodes, maxEdges) {
  const edges = [];
  const threshold = 0.46;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    let best = [];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dz = a.z - b.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < threshold * threshold) best.push({ j, d });
    }
    best.sort((x, y) => x.d - y.d);
    for (let k = 0; k < Math.min(3, best.length); k++) {
      edges.push([i, best[k].j]);
      if (edges.length >= maxEdges) return edges;
    }
  }
  return edges;
}

export function initGlobe(canvas, opts = {}) {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return { destroy() {} };

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;
  let radius = 200;
  let cx = 0;
  let cy = 0;
  let nodes = [];
  let edges = [];
  let pulses = [];
  let stars = [];
  let raf = 0;
  let lastTime = 0;
  let visible = true;
  let running = false;
  let mouseX = 0;
  let mouseY = 0;
  let targetX = 0;
  let targetY = 0;

  const palette = ["#c9920e", "#2563eb", "#d97706", "#1e40af", "#0284c7"];
  const cometColors = ["#d97706", "#2563eb", "#d97706", "#2563eb"];
  const TRAIL = 6;

  function setup() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const area = width * height;
    const count = Math.round(Math.min(760, Math.max(260, area / 2100)));
    radius = Math.min(width, height) * (width < 720 ? 0.38 : 0.335);
    cx = width * 0.5;
    cy = height * (width < 720 ? 0.46 : 0.475);

    nodes = fibSphere(count);
    edges = buildEdges(nodes, Math.round(count * 2.6));
    pulses = Array.from({ length: 26 }, (_, i) => ({
      e: Math.floor(Math.random() * edges.length),
      t: Math.random(),
      speed: 0.09 + Math.random() * 0.21,
      color: cometColors[i % cometColors.length],
    }));
    stars = Array.from({ length: Math.round(Math.min(120, area / 12000)) }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 1.3 + 0.35,
      a: Math.random() * 0.5 + 0.12,
      s: Math.random() * 0.0008 + 0.0002,
    }));
  }

  const cos = Math.cos;
  const sin = Math.sin;

  function rotatePoint(p, ay, ax) {
    const x1 = p.x * cos(ay) - p.z * sin(ay);
    const z1 = p.x * sin(ay) + p.z * cos(ay);
    const y1 = p.y * cos(ax) - z1 * sin(ax);
    const z2 = p.y * sin(ax) + z1 * cos(ax);
    return { x: x1, y: y1, z: z2 };
  }

  function draw(time) {
    ctx.clearRect(0, 0, width, height);

    for (const s of stars) {
      s.a = 0.12 + Math.abs(Math.sin(time * s.s * 2 + s.x)) * 0.38;
      ctx.beginPath();
      ctx.fillStyle = `rgba(150, 124, 52, ${(s.a * 0.4).toFixed(3)})`;
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }

    // Continuous full rotation + gentle axial wobble, so the whole sphere is always in motion.
    const ay = time * 0.0003 + mouseX * 0.5;
    const ax = -0.24 + Math.sin(time * 0.00009) * 0.13 + mouseY * 0.32;
    const rDraw = radius * (1 + Math.sin(time * 0.00045) * 0.012);
    const pts = new Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      const r = rotatePoint(nodes[i], ay, ax);
      const persp = 1.9 / (1.9 - r.z * 0.62);
      pts[i] = {
        x: cx + r.x * rDraw * persp,
        y: cy + r.y * rDraw * persp,
        z: r.z,
        s: persp,
      };
    }

    const halo = ctx.createRadialGradient(cx, cy, rDraw * 0.55, cx, cy, rDraw * 1.25);
    halo.addColorStop(0, "rgba(207, 154, 31, 0)");
    halo.addColorStop(0.55, "rgba(207, 154, 31, 0.1)");
    halo.addColorStop(1, "rgba(37, 99, 235, 0.05)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, rDraw * 1.25, 0, TAU);
    ctx.fill();

    ctx.lineWidth = 1;
    const edgeCount = edges.length;
    for (let e = 0; e < edgeCount; e++) {
      const [a, b] = edges[e];
      const pa = pts[a];
      const pb = pts[b];
      const depth = (pa.z + pb.z) * 0.5;
      if (depth < -0.42) continue;
      const alpha = Math.max(0, (depth + 0.62) / 1.62) * 0.32;
      ctx.strokeStyle = `rgba(30, 58, 138, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    for (let i = 0; i < nodes.length; i++) {
      const p = pts[i];
      if (p.z < -0.5) continue;
      const alpha = 0.18 + (p.z + 1) * 0.42;
      const hue = nodes[i].hue;
      const color = palette[Math.floor((hue + 1.4) * palette.length) % palette.length];
      const twinkle = 1 + Math.sin(time * 0.0022 + nodes[i].tw) * 0.22;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (p.z > 0.55 ? 1.7 : 1.1) * p.s * twinkle, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Data comets traveling along the neural edges.
    for (const pulse of pulses) {
      if (pulse.e >= edgeCount) {
        pulse.e = Math.floor(Math.random() * edgeCount);
        continue;
      }
      const [a, b] = edges[pulse.e];
      const pa = pts[a];
      const pb = pts[b];
      if (pa.z < -0.3 || pb.z < -0.3) continue;

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      let prevX = 0;
      let prevY = 0;
      for (let k = TRAIL; k >= 0; k--) {
        const tk = Math.max(0, pulse.t - k * 0.045);
        const x = pa.x + (pb.x - pa.x) * tk;
        const y = pa.y + (pb.y - pa.y) * tk;
        if (k < TRAIL) {
          const fade = 1 - k / TRAIL;
          ctx.strokeStyle = pulse.color;
          ctx.globalAlpha = Math.max(0, fade * 0.45 - 0.1);
          ctx.lineWidth = 0.6 + fade * 2.1;
          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        prevX = x;
        prevY = y;
      }
      ctx.globalAlpha = 1;

      const headX = prevX;
      const headY = prevY;
      const rad = 6 + Math.sin(pulse.t * Math.PI * 4) * 2.4;
      const grad = ctx.createRadialGradient(headX, headY, 0, headX, headY, rad * 1.7);
      grad.addColorStop(0, "rgba(255, 236, 179, 0.95)");
      grad.addColorStop(0.4, pulse.color === "#d97706" ? "rgba(245, 196, 94, 0.5)" : "rgba(37, 99, 235, 0.45)");
      grad.addColorStop(1, "rgba(245, 196, 94, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(headX, headY, rad * 1.7, 0, TAU);
      ctx.fill();
    }
  }

  function frame(time) {
    if (!lastTime) lastTime = time;
    const dt = Math.min(80, time - lastTime);
    lastTime = time;
    mouseX += (targetX - mouseX) * 0.045;
    mouseY += (targetY - mouseY) * 0.045;
    for (const pulse of pulses) {
      pulse.t += (pulse.speed * dt) / 1000;
      if (pulse.t > 1) {
        pulse.t = 0;
        pulse.e = Math.floor(Math.random() * edges.length);
      }
    }
    draw(time);
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (running || reduced) return;
    running = true;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function onPointer(e) {
    const rect = canvas.getBoundingClientRect();
    targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.7;
    targetY = ((e.clientY - rect.top) / rect.height - 0.5) * 0.6;
  }

  function onLeave() {
    targetX = 0;
    targetY = 0;
  }

  const resizeObserver = new ResizeObserver(() => {
    setup();
    if (reduced) draw(1200);
  });
  resizeObserver.observe(canvas);

  const io = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !document.hidden) start();
      else stop();
    },
    { threshold: 0.02 },
  );
  io.observe(canvas);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (visible) start();
  });

  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("pointerleave", onLeave, { passive: true });

  setup();
  if (reduced) {
    draw(1200);
  } else {
    start();
  }
  canvas.classList.add("is-live");

  return {
    destroy() {
      stop();
      resizeObserver.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerleave", onLeave);
    },
    redraw() {
      setup();
      draw(0);
    },
  };
}

if (typeof window !== "undefined") {
  window.__initGlobe = initGlobe;
}
