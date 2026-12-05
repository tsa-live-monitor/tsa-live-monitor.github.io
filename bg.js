// bg.js — Lightweight animated ocean-wave background (Light & Dark mode)
// Tự động thích nghi theo data-theme="light" | "dark" trên <html>

(function () {
  function initBackground() {
    if (document.getElementById('bg-canvas')) return;

    const canvas = document.createElement('canvas');
    canvas.id = 'bg-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = [
      'position: fixed',
      'top: 0',
      'left: 0',
      'width: 100%',
      'height: 100%',
      'height: 100lvh',
      'z-index: -1',
      'pointer-events: none',
      'display: block',
      'transform: translateZ(0)',
      'will-change: transform',
    ].join(';');
    document.body.prepend(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Render at a gentle internal resolution and let GPU upscale smoothly -> ~15x less fill cost
    const MAX_W = 560;
    const SCALE = 0.38;
    const FRAME_INTERVAL_MS = 1000 / 30;
    let W = 480;
    let H = 270;
    let lastVw = 0;
    let lastVh = 0;
    let t = 0;

    function computeSize() {
      const vw = Math.max(320, window.innerWidth || 1280);
      const vh = Math.max(240, window.innerHeight || 720);
      const targetW = Math.min(MAX_W, Math.round(vw * SCALE));
      const ratio = targetW / vw;
      return {
        vw,
        vh,
        w: targetW,
        h: Math.max(180, Math.round(vh * ratio)),
      };
    }

    function applySize(force) {
      const next = computeSize();
      // Ignore small vertical-only resize from mobile address bar show/hide during fast scroll
      if (!force && lastVw > 0 && Math.abs(next.vw - lastVw) < 2 && Math.abs(next.vh - lastVh) < 180) {
        return false;
      }
      lastVw = next.vw;
      lastVh = next.vh;
      if (canvas.width === next.w && canvas.height === next.h) return false;
      W = next.w;
      H = next.h;
      canvas.width = W;
      canvas.height = H;
      return true;
    }

    applySize(true);

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (applySize(false)) {
          drawFrame(t);
        }
      }, 150);
    });

    const PALETTES = {
      light: {
        baseTop: '#edf4ff',
        baseBottom: '#dcebff',
        glow: [
          { r: 59, g: 130, b: 246, a: 0.16 },
          { r: 14, g: 165, b: 233, a: 0.14 },
        ],
        waves: [
          { top: 'rgba(37, 99, 235, 0.13)', bottom: 'rgba(37, 99, 235, 0.02)', amp: 0.055, freq: 2.1, speed: 0.95, y: 0.42, phase: 0.0 },
          { top: 'rgba(14, 165, 233, 0.14)', bottom: 'rgba(59, 130, 246, 0.03)', amp: 0.048, freq: 2.8, speed: -1.25, y: 0.56, phase: 1.7 },
          { top: 'rgba(59, 130, 246, 0.15)', bottom: 'rgba(29, 78, 216, 0.04)', amp: 0.042, freq: 3.4, speed: 1.55, y: 0.70, phase: 3.2 },
          { top: 'rgba(2, 132, 199, 0.12)', bottom: 'rgba(37, 99, 235, 0.06)', amp: 0.035, freq: 4.1, speed: -1.80, y: 0.84, phase: 4.8 },
        ],
        crest: 'rgba(37, 99, 235, 0.14)',
      },
      dark: {
        baseTop: '#070e1d',
        baseBottom: '#0b1830',
        glow: [
          { r: 37, g: 99, b: 235, a: 0.28 },
          { r: 14, g: 165, b: 233, a: 0.22 },
        ],
        waves: [
          { top: 'rgba(29, 78, 216, 0.24)', bottom: 'rgba(15, 23, 42, 0.02)', amp: 0.055, freq: 2.1, speed: 0.95, y: 0.40, phase: 0.0 },
          { top: 'rgba(37, 99, 235, 0.22)', bottom: 'rgba(14, 165, 233, 0.04)', amp: 0.048, freq: 2.8, speed: -1.25, y: 0.55, phase: 1.7 },
          { top: 'rgba(14, 165, 233, 0.18)', bottom: 'rgba(37, 99, 235, 0.06)', amp: 0.042, freq: 3.4, speed: 1.55, y: 0.70, phase: 3.2 },
          { top: 'rgba(56, 189, 248, 0.14)', bottom: 'rgba(29, 78, 216, 0.08)', amp: 0.035, freq: 4.1, speed: -1.80, y: 0.84, phase: 4.8 },
        ],
        crest: 'rgba(96, 165, 250, 0.18)',
      },
    };

    function getTheme() {
      return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    }

    let currentTheme = getTheme();
    const themeObserver = new MutationObserver(() => {
      currentTheme = getTheme();
      if (reducedMotion) drawFrame(t);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let lastTs = 0;
    let lastDrawTs = 0;
    let rafId = null;

    function drawWaveLayer(wave, time, palette) {
      const baseY = wave.y * H;
      const amp = wave.amp * H;
      const steps = 26;
      const dx = W / steps;

      ctx.beginPath();
      let firstY = baseY;
      for (let i = 0; i <= steps; i++) {
        const nx = i / steps;
        const x = i * dx;
        // Layered harmonics give natural ocean swell + surface ripple
        const y =
          baseY +
          Math.sin(nx * Math.PI * wave.freq + time * wave.speed + wave.phase) * amp +
          Math.cos(nx * Math.PI * (wave.freq * 1.65) - time * (wave.speed * 0.8) + wave.phase * 0.7) * (amp * 0.36);

        if (i === 0) {
          firstY = y;
          ctx.moveTo(0, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      // Subtle crest highlight along the wave ridge
      ctx.strokeStyle = palette.crest;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, firstY - amp, 0, H);
      grad.addColorStop(0, wave.top);
      grad.addColorStop(1, wave.bottom);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    function drawFrame(time) {
      const pal = PALETTES[currentTheme];

      // 1. Base ocean sky/deep-sea gradient
      const bgGrad = ctx.createLinearGradient(0, 0, W * 0.2, H);
      bgGrad.addColorStop(0, pal.baseTop);
      bgGrad.addColorStop(1, pal.baseBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // 2. Two fast drifting ocean-blue ambient glows
      const glowCoords = [
        {
          cx: (0.28 + Math.sin(time * 0.55) * 0.18) * W,
          cy: (0.26 + Math.cos(time * 0.42) * 0.12) * H,
          rad: Math.max(W, H) * 0.48,
        },
        {
          cx: (0.74 + Math.cos(time * 0.48) * 0.18) * W,
          cy: (0.34 + Math.sin(time * 0.62) * 0.14) * H,
          rad: Math.max(W, H) * 0.44,
        },
      ];
      for (let i = 0; i < pal.glow.length; i++) {
        const g = pal.glow[i];
        const c = glowCoords[i];
        const rg = ctx.createRadialGradient(c.cx, c.cy, 0, c.cx, c.cy, c.rad);
        rg.addColorStop(0, `rgba(${g.r},${g.g},${g.b},${g.a})`);
        rg.addColorStop(0.55, `rgba(${g.r},${g.g},${g.b},${(g.a * 0.35).toFixed(3)})`);
        rg.addColorStop(1, `rgba(${g.r},${g.g},${g.b},0)`);
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(c.cx, c.cy, c.rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Flowing ocean wave layers
      for (let i = 0; i < pal.waves.length; i++) {
        drawWaveLayer(pal.waves[i], time, pal);
      }
    }

    function loop(ts) {
      if (document.hidden) {
        rafId = null;
        return;
      }
      if (lastDrawTs && ts - lastDrawTs < FRAME_INTERVAL_MS) {
        rafId = requestAnimationFrame(loop);
        return;
      }
      lastDrawTs = ts;
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.08, (ts - lastTs) / 1000);
      lastTs = ts;
      t += dt;
      drawFrame(t);
      rafId = requestAnimationFrame(loop);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !reducedMotion && !rafId) {
        lastTs = 0;
        rafId = requestAnimationFrame(loop);
      }
    });

    if (reducedMotion) {
      drawFrame(0);
    } else {
      rafId = requestAnimationFrame(loop);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBackground);
  } else {
    initBackground();
  }
})();
