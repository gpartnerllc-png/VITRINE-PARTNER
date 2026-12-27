// Ambient background neural network for the hero. Pure canvas, no dependencies.
// Renders the big plexus sphere, orbital rings and floating particles that fill
// the whole hero, in the pale pastel palette of the light theme.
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

export function initBgNet(canvas, opts = {}) {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return { destroy() {} };

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let width = 0;
  let height = 0;
  let radius = 300;
  let cx = 0;
  let cy = 0;
  let nodes = [];
  let edges = [];
  let pulses = [];
  let orbits = [];
  let bokeh = [];
  let raf = 0;
  let lastTime = 0;
  let visible = true;
  let running = false;

  const palette = ["#c4b5fd", "#e9d5ff", "#fbcfe8", "#bfdbfe", "#fde68a"];
  const pulseColors = ["#f5c45e", "#e9d5ff", "#f5c45e", "#bfdbfe"];
  const bokehColors = ["255,255,255", "245,196,94", "196,181,253", "251,207,232"];

  function setup() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const area = width * height;
    const count = Math.round(Math.min(520, Math.max(180, area / 9000)));
    radius = Math.min(width, height) * (width < 720 ? 0.52 : 0.46);
    cx = width * (width < 720 ? 0.5 : 0.62);
    cy = height * 0.5;

    nodes = fibSphere(count);
    edges = buildEdges(nodes, Math.round(count * 1.6));
    pulses = Array.from({ length: 22 }, (_, i) => ({
      e: Math.floor(Math.random() * edges.length),
      t: Math.random(),
      speed: 0.05 + Math.random() * 0.12,
      color: pulseColors[i % pulseColors.length],
    }));
    orbits = [
      { rx: radius * 1.3, ry: radius * 0.4, tilt: -0.42, speed: 0.0003, dots: [0, 0.33, 0.66], color: "rgba(255,255,255,0.16)" },
      { rx: radius * 1.46, ry: radius * 0.5, tilt: 0.28, speed: -0.00022, dots: [0.17, 0.5, 0.83], color: "rgba(245,196,94,0.14)" },
    ];
    bokeh = Array.from({ length: Math.round(Math.min(70, area / 24000)) }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 2.6 + 1.2,
      a: Math.random() * 0.4 + 0.12,
      s: Math.random() * 0.0016 + 0.0004,
      drift: Math.random() * 0.05 + 0.015,
      color: bokehColors[Math.floor(Math.random() * bokehColors.length)],
      phase: Math.random() * TAU,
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

  function draw(time, dt) {
    ctx.clearRect(0, 0, width, height);

    for (const b of bokeh) {
      b.y -= (b.drift * dt) / 16.7;
      if (b.y < -6) b.y = height + 6;
      const tw = 0.55 + Math.sin(time * b.s * 2 + b.phase) * 0.45;
      const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r * 3);
      grad.addColorStop(0, `rgba(${b.color}, ${(b.a * tw).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${b.color}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 3, 0, TAU);
      ctx.fill();
    }

    const ay = time * 0.00012;
    const ax = -0.18 + Math.sin(time * 0.00006) * 0.08;
    const pts = new Array(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      const r = rotatePoint(nodes[i], ay, ax);
      const persp = 1.9 / (1.9 - r.z * 0.62);
      pts[i] = {
        x: cx + r.x * radius * persp,
        y: cy + r.y * radius * persp,
        z: r.z,
        s: persp,
      };
    }

    ctx.lineWidth = 1;
    const edgeCount = edges.length;
    for (let e = 0; e < edgeCount; e++) {
      const [a, b] = edges[e];
      const pa = pts[a];
      const pb = pts[b];
      const depth = (pa.z + pb.z) * 0.5;
      if (depth < -0.42) continue;
      const alpha = Math.max(0, (depth + 0.62) / 1.62) * 0.15;
      ctx.strokeStyle = `rgba(139, 124, 216, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    for (let i = 0; i < nodes.length; i++) {
      const p = pts[i];
      if (p.z < -0.5) continue;
      const alpha = 0.16 + (p.z + 1) * 0.34;
      const hue = nodes[i].hue;
      const color = palette[Math.floor((hue + 1.4) * palette.length) % palette.length];
      const twinkle = 1 + Math.sin(time * 0.0018 + nodes[i].tw) * 0.2;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (p.z > 0.55 ? 1.6 : 1.0) * p.s * twinkle, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const pulse of pulses) {
      if (pulse.e >= edgeCount) {
        pulse.e = Math.floor(Math.random() * edgeCount);
        continue;
      }
      const [a, b] = edges[pulse.e];
      const pa = pts[a];
      const pb = pts[b];
      if (pa.z < -0.3 || pb.z < -0.3) continue;
      const x = pa.x + (pb.x - pa.x) * pulse.t;
      const y = pa.y + (pb.y - pa.y) * pulse.t;
      const rad = 4 + Math.sin(pulse.t * Math.PI) * 3;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, pulse.color);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const orbit of orbits) {
      ctx.strokeStyle = orbit.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let a = 0; a <= 128; a++) {
        const ang = (a / 128) * TAU;
        const ex = Math.cos(ang) * orbit.rx;
        const ey = Math.sin(ang) * orbit.ry;
        const x = cx + ex * cos(orbit.tilt) - ey * sin(orbit.tilt);
        const y = cy + ex * sin(orbit.tilt) + ey * cos(orbit.tilt);
        if (a === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      for (const d of orbit.dots) {
        const ang = time * orbit.speed + d * TAU;
        const ex = Math.cos(ang) * orbit.rx;
        const ey = Math.sin(ang) * orbit.ry;
        const x = cx + ex * cos(orbit.tilt) - ey * sin(orbit.tilt);
        const y = cy + ex * sin(orbit.tilt) + ey * cos(orbit.tilt);
        const rad = 5;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
        grad.addColorStop(0, "rgba(255, 244, 214, 0.95)");
        grad.addColorStop(0.4, "rgba(245, 196, 94, 0.55)");
        grad.addColorStop(1, "rgba(245, 196, 94, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, TAU);
        ctx.fill();
      }
    }

    const halo = ctx.createRadialGradient(cx, cy, radius * 0.5, cx, cy, radius * 1.35);
    halo.addColorStop(0, "rgba(167, 139, 250, 0)");
    halo.addColorStop(0.6, "rgba(167, 139, 250, 0.07)");
    halo.addColorStop(1, "rgba(37, 99, 235, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.35, 0, TAU);
    ctx.fill();
  }

  function frame(time) {
    if (!lastTime) lastTime = time;
    const dt = Math.min(80, time - lastTime);
    lastTime = time;
    for (const pulse of pulses) {
      pulse.t += (pulse.speed * dt) / 1000;
      if (pulse.t > 1) {
        pulse.t = 0;
        pulse.e = Math.floor(Math.random() * edges.length);
      }
    }
    draw(time, dt);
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

  const resizeObserver = new ResizeObserver(() => {
    setup();
    if (reduced) draw(1200, 16.7);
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

  setup();
  if (reduced) {
    draw(1200, 16.7);
  } else {
    start();
  }
  canvas.classList.add("is-live");

  return {
    destroy() {
      stop();
      resizeObserver.disconnect();
      io.disconnect();
    },
    redraw() {
      setup();
      draw(0, 16.7);
    },
  };
}

if (typeof window !== "undefined") {
  window.__initBgNet = initBgNet;
}
