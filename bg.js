// bg.js — Crisp pixel-art ocean-wave background with dynamic adaptive FPS (Light & Dark mode)
// Cross-browser support: Chrome, Edge, Safari, Firefox (desktop & mobile)

(function () {
  function initBackground() {
    if (document.getElementById('bg-canvas')) return;

    const BASE_PIXEL_SIZE = 10 / Math.sqrt(32); // ~1.77 CSS px (~3.125 px² area)
    let gridCssStep = 2;
    let lineCssWidth = '1px';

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
      'z-index: -2',
      'pointer-events: none',
      'display: block',
      'image-rendering: -moz-crisp-edges',
      'image-rendering: -webkit-crisp-edges',
      'image-rendering: pixelated',
      'image-rendering: crisp-edges',
      'transform: translateZ(0)',
      'will-change: transform',
    ].join(';');

    // Crisp physical-pixel-aligned CSS grid (zero subpixel anti-aliasing/interpolation)
    const grid = document.createElement('div');
    grid.id = 'bg-pixel-grid';
    grid.setAttribute('aria-hidden', 'true');
    grid.style.cssText = [
      'position: fixed',
      'top: 0',
      'left: 0',
      'width: 100%',
      'height: 100%',
      'height: 100lvh',
      'z-index: -1',
      'pointer-events: none',
      'transform: translateZ(0)',
    ].join(';');

    document.body.prepend(grid);
    document.body.prepend(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    function disableSmoothing() {
      ctx.imageSmoothingEnabled = false;
      ctx.mozImageSmoothingEnabled = false;
      ctx.webkitImageSmoothingEnabled = false;
      ctx.msImageSmoothingEnabled = false;
    }

    let W = 128;
    let H = 72;
    let lastVw = 0;
    let lastVh = 0;
    let t = 0;

    function computeSize() {
      const vw = Math.max(320, window.innerWidth || 1280);
      const vh = Math.max(240, window.innerHeight || 720);
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      // Snap cell size & 1px line to exact physical device pixels so CSS grid never blurs
      const physicalStep = Math.max(2, Math.round(BASE_PIXEL_SIZE * dpr));
      const step = physicalStep / dpr;
      const lineW = (1 / dpr) + 'px';
      return {
        vw,
        vh,
        step,
        lineW,
        w: Math.max(32, Math.ceil(vw / step)),
        h: Math.max(24, Math.ceil(vh / step)),
      };
    }

    let gridReady = false;

    function applySize(force) {
      const next = computeSize();
      // Ignore minor vertical-only resize from mobile URL bar show/hide during fast scroll
      if (!force && lastVw > 0 && Math.abs(next.vw - lastVw) < 2 && Math.abs(next.vh - lastVh) < 180) {
        return false;
      }
      lastVw = next.vw;
      lastVh = next.vh;
      gridCssStep = next.step;
      lineCssWidth = next.lineW;
      grid.style.backgroundSize = `${gridCssStep}px ${gridCssStep}px`;
      if (gridReady) syncGridTheme();
      if (canvas.width === next.w && canvas.height === next.h) return false;
      W = next.w;
      H = next.h;
      canvas.width = W;
      canvas.height = H;
      disableSmoothing();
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
        baseTop: '#e8f1ff',
        baseBottom: '#d6e7ff',
        gridLine: 'rgba(37, 99, 235, 0.04)',
        glow: [
          { r: 59, g: 130, b: 246, a: 0.22 },
          { r: 14, g: 165, b: 233, a: 0.18 },
        ],
        waves: [
          { top: 'rgba(37, 99, 235, 0.16)', bottom: 'rgba(37, 99, 235, 0.04)', amp: 0.060, freq: 2.1, speed: 1.05, y: 0.40, phase: 0.0 },
          { top: 'rgba(14, 165, 233, 0.17)', bottom: 'rgba(59, 130, 246, 0.05)', amp: 0.052, freq: 2.8, speed: -1.35, y: 0.55, phase: 1.7 },
          { top: 'rgba(59, 130, 246, 0.18)', bottom: 'rgba(29, 78, 216, 0.06)', amp: 0.044, freq: 3.4, speed: 1.65, y: 0.70, phase: 3.2 },
          { top: 'rgba(2, 132, 199, 0.15)', bottom: 'rgba(37, 99, 235, 0.08)', amp: 0.036, freq: 4.1, speed: -1.90, y: 0.84, phase: 4.8 },
        ],
        crest: 'rgba(37, 99, 235, 0.28)',
      },
      dark: {
        baseTop: '#060d1c',
        baseBottom: '#0b1933',
        gridLine: 'rgba(147, 197, 253, 0.035)',
        glow: [
          { r: 37, g: 99, b: 235, a: 0.34 },
          { r: 14, g: 165, b: 233, a: 0.26 },
        ],
        waves: [
          { top: 'rgba(29, 78, 216, 0.28)', bottom: 'rgba(15, 23, 42, 0.04)', amp: 0.060, freq: 2.1, speed: 1.05, y: 0.38, phase: 0.0 },
          { top: 'rgba(37, 99, 235, 0.25)', bottom: 'rgba(14, 165, 233, 0.06)', amp: 0.052, freq: 2.8, speed: -1.35, y: 0.54, phase: 1.7 },
          { top: 'rgba(14, 165, 233, 0.22)', bottom: 'rgba(37, 99, 235, 0.08)', amp: 0.044, freq: 3.4, speed: 1.65, y: 0.69, phase: 3.2 },
          { top: 'rgba(56, 189, 248, 0.18)', bottom: 'rgba(29, 78, 216, 0.10)', amp: 0.036, freq: 4.1, speed: -1.90, y: 0.84, phase: 4.8 },
        ],
        crest: 'rgba(96, 165, 250, 0.30)',
      },
    };

    function getTheme() {
      return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    }

    function syncGridTheme() {
      const line = PALETTES[currentTheme].gridLine;
      grid.style.backgroundImage =
        `linear-gradient(to right, ${line} 0, ${line} ${lineCssWidth}, transparent ${lineCssWidth}, transparent 100%), ` +
        `linear-gradient(to bottom, ${line} 0, ${line} ${lineCssWidth}, transparent ${lineCssWidth}, transparent 100%)`;
    }

    let currentTheme = getTheme();
    gridReady = true;
    syncGridTheme();

    const themeObserver = new MutationObserver(() => {
      currentTheme = getTheme();
      syncGridTheme();
      if (reducedMotion) drawFrame(t);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    function drawWaveLayer(wave, time, palette) {
      const baseY = wave.y * H;
      const amp = wave.amp * H;
      let minY = H;

      // Pixel-stepped columns (snap each column to integer pixel height)
      const colHeights = new Int16Array(W);
      for (let x = 0; x < W; x++) {
        const nx = x / W;
        const rawY =
          baseY +
          Math.sin(nx * Math.PI * wave.freq + time * wave.speed + wave.phase) * amp +
          Math.cos(nx * Math.PI * (wave.freq * 1.65) - time * (wave.speed * 0.8) + wave.phase * 0.7) * (amp * 0.36);
        const py = Math.max(0, Math.min(H, Math.round(rawY)));
        colHeights[x] = py;
        if (py < minY) minY = py;
      }

      const grad = ctx.createLinearGradient(0, minY, 0, H);
      grad.addColorStop(0, wave.top);
      grad.addColorStop(1, wave.bottom);
      ctx.fillStyle = grad;

      for (let x = 0; x < W; x++) {
        const py = colHeights[x];
        if (py < H) {
          ctx.fillRect(x, py, 1, H - py);
        }
      }

      // 1-pixel crest highlight along the stepped ridge
      ctx.fillStyle = palette.crest;
      for (let x = 0; x < W; x++) {
        const py = colHeights[x];
        if (py >= 0 && py < H) {
          ctx.fillRect(x, py, 1, 1);
        }
      }
    }

    function drawFrame(time) {
      const pal = PALETTES[currentTheme];

      // 1. Base ocean gradient
      const bgGrad = ctx.createLinearGradient(0, 0, Math.round(W * 0.25), H);
      bgGrad.addColorStop(0, pal.baseTop);
      bgGrad.addColorStop(1, pal.baseBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // 2. Drifting pixel-snapped ocean glows
      const glowCoords = [
        {
          cx: Math.round((0.28 + Math.sin(time * 0.55) * 0.18) * W),
          cy: Math.round((0.26 + Math.cos(time * 0.42) * 0.12) * H),
          rad: Math.round(Math.max(W, H) * 0.48),
        },
        {
          cx: Math.round((0.74 + Math.cos(time * 0.48) * 0.18) * W),
          cy: Math.round((0.34 + Math.sin(time * 0.62) * 0.14) * H),
          rad: Math.round(Math.max(W, H) * 0.44),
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
        ctx.fillRect(0, 0, W, H);
      }

      // 3. Stepped pixel-art ocean wave layers
      for (let i = 0; i < pal.waves.length; i++) {
        drawWaveLayer(pal.waves[i], time, pal);
      }
    }

    // Dynamic Adaptive FPS: starts from hardware hints and adapts in real time to device frame times
    const nowFn = typeof performance !== 'undefined' && performance.now ? () => performance.now() : () => Date.now();
    const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const mem = typeof navigator !== 'undefined' && navigator.deviceMemory ? navigator.deviceMemory : 4;
    const saveData = Boolean(typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData);

    // 0 = native rAF (60/90/120/144fps), or throttle interval in ms when device needs headroom
    let targetIntervalMs = saveData || cores <= 2 || mem <= 2 ? 1000 / 30 : 0;
    let avgDrawMs = 1;
    let avgRafGapMs = 16.7;
    let lastRafTs = 0;
    let lastDrawTs = 0;
    let lastSimTs = 0;
    let rafId = null;

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function loop(ts) {
      if (document.hidden) {
        rafId = null;
        return;
      }

      if (lastRafTs) {
        const gap = ts - lastRafTs;
        if (gap < 250) avgRafGapMs = avgRafGapMs * 0.9 + gap * 0.1;
      }
      lastRafTs = ts;

      if (targetIntervalMs > 0 && lastDrawTs && ts - lastDrawTs < targetIntervalMs) {
        rafId = requestAnimationFrame(loop);
        return;
      }

      lastDrawTs = ts;
      if (!lastSimTs) lastSimTs = ts;
      const dt = Math.min(0.08, (ts - lastSimTs) / 1000);
      lastSimTs = ts;
      t += dt;

      const t0 = nowFn();
      drawFrame(t);
      const drawCost = nowFn() - t0;
      avgDrawMs = avgDrawMs * 0.85 + drawCost * 0.15;

      // Adapt FPS dynamically based on real device performance
      if (!saveData) {
        if (avgDrawMs > 8 || avgRafGapMs > 38) {
          targetIntervalMs = 1000 / 24;
        } else if (avgDrawMs > 4.5 || avgRafGapMs > 25) {
          targetIntervalMs = 1000 / 30;
        } else if (avgDrawMs < 2.5 && avgRafGapMs < 20) {
          targetIntervalMs = 0; // Full native display refresh rate (60/90/120/144fps)
        }
      }

      rafId = requestAnimationFrame(loop);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !reducedMotion && !rafId) {
        lastRafTs = 0;
        lastSimTs = 0;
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
