// Keep the original ink.svg mask until the first successful frame. The drawing and
// all work on it are independent of the live totals, installation and navigation.
(() => {
  "use strict";
  const hero = document.querySelector(".landscape");
  const canvas = hero?.querySelector(".valley");
  const toggle = hero?.querySelector(".valley-toggle");
  if (!canvas || !toggle || !window.IntersectionObserver || !window.ResizeObserver) return;
  const inkURL = new URL("ink.svg", document.currentScript.src);
  if (inkURL.protocol === "file:") return;

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const narrow = matchMedia("(max-width: 600px)");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // The two groups run from the screen edges towards the valley. Only accept
  // the regular grid used by this drawing. Other artwork keeps its static mask.
  const samples = 110, spacing = 6, lastLine = 87;
  async function readRidges() {
    const response = await fetch(inkURL, { cache: "force-cache" });
    if (!response.ok) throw Error("ink.svg");
    const svg = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
    const banks = [...svg.querySelectorAll("g")].map(group =>
      [...group.querySelectorAll("polyline")].map(line => {
        const pairs = line.getAttribute("points").trim().split(/\s+/);
        if (pairs.length !== samples) throw Error("ink.svg width");
        return Float32Array.from(pairs, (pair, i) => {
          const [x, y] = pair.split(",").map(Number);
          if (x !== i * spacing || !Number.isFinite(y)) throw Error("ink.svg grid");
          return y;
        });
      })
    );
    if (banks.length !== 2 || banks.some(bank => bank.length !== lastLine + 1)) throw Error("ink.svg layers");
    return banks;
  }

  const smooth = n => n * n * (3 - 2 * n);
  const travel = Float32Array.from({ length: samples }, (_, k) => smooth(Math.min(1, k / 22)));
  const xs = new Float32Array(samples), ys = new Float32Array(samples);
  let banks, pixels, wash, width, height, scaleX, scaleY, firstRow, small;

  // Cache the original gradient once per size/theme. Cap the backing buffer
  // on very large displays. The mobile view crops the two sides independently.
  function sizeCanvas() {
    const box = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2050000 / (box.width * box.height)));
    width = canvas.width = Math.max(1, Math.round(box.width * ratio));
    height = canvas.height = Math.max(1, Math.round(box.height * ratio));
    small = narrow.matches;
    scaleX = width * (small ? 1.8 : 1) / 1440;
    scaleY = height / 760;
    firstRow = Math.floor(height * .175); // The upper sky stays empty throughout.
    const style = getComputedStyle(hero);
    const blue = style.getPropertyValue("--blue").trim();
    const navy = style.getPropertyValue("--ink").trim();
    if (!small) {
      const base = ctx.createLinearGradient(0, .73 * height, 0, height);
      base.addColorStop(0, blue + "00");
      base.addColorStop(1, blue + "42");
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);
    }
    const gradient = ctx.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, blue);
    gradient.addColorStop(small ? .44 : .33, blue + "00");
    gradient.addColorStop(small ? .56 : .67, navy + "00");
    gradient.addColorStop(1, navy);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    pixels = ctx.getImageData(0, 0, width, height);
    // Animation writes only the mountain band. Clear the gradient left in the sky.
    ctx.clearRect(0, 0, width, firstRow);
    wash = new Uint8Array(width * height);
    for (let i = 0; i < wash.length; i++) {
      wash[i] = pixels.data[4 * i + 3];
      pixels.data[4 * i + 3] = 0;
    }
  }

  // 穿谷 at the approved 1× speed and amplitude. Blend adjacent ridges as the
  // eye moves forward. The next ridge takes over continuously at each wrap.
  function outline(side, i, t, fraction) {
    const near = (i + fraction) / lastLine;
    const offset = side * .46;
    const gain = small ? 1.09 : 1;
    const depth = (.14 + .86 * smooth(Math.min(1, near * 1.34))) * gain;
    const p0 = t * .78 - near * 2.85 + offset, q0 = t * .446 - near * 1.2 + offset;
    const line = banks[side][i], next = banks[side][i + 1];
    for (let k = 0; k < samples; k++) {
      const x = k * spacing, y = line[k] + (next[k] - line[k]) * fraction;
      const p = -.009 * x - p0, q = -.005 * x - q0;
      const swell = .5 + .5 * Math.sin(p);
      const shift = 22 * swell * swell + 8 * (.5 + .5 * Math.sin(q));
      xs[k] = x - travel[k] * depth * (shift - 6);
      ys[k] = y + depth * (7 * Math.cos(p) + 3.8 * Math.sin(q));
    }
    const fade = Math.min(1, (i + fraction) / 1.7, (lastLine - i - fraction) / 2.5);
    return .36 * smooth(fade) * (1 + .115 * gain * Math.sin((i + fraction) * .165 - t * .79 + offset));
  }

  // A ridge crosses each column just once. Accumulate only its antialiased
  // coverage, leaving RGB untouched. This avoids 176 large vector strokes
  // and a second full-frame compositing pass on every animation frame.
  function drawRidge(side, alpha) {
    const start = side ? width - 1 : 0, step = side ? -1 : 1;
    const mid = Math.floor(width / 2);
    const radiusX = .425 * scaleX, radiusY = .425 * scaleY; // .85 SVG stroke
    let x0 = 0, y0 = ys[0] * scaleY - .5, x = 0;
    for (let k = 1; k < samples && x < mid; k++) {
      const x1 = xs[k] * scaleX, y1 = ys[k] * scaleY - .5;
      const end = Math.min(mid, Math.ceil(x1 - .5));
      if (y0 < height + 10 || y1 < height + 10) {
        const slope = (y1 - y0) / (x1 - x0);
        const half = Math.sqrt(radiusY * radiusY + slope * slope * radiusX * radiusX);
        const filter = Math.sqrt(1.16 + slope * slope);
        const reach = half + .5 * filter;
        const max = Math.min(1, 2 * half / filter) * alpha;
        let center = y0 + (x + .5 - x0) * slope;
        for (; x < end; x++, center += slope) {
          const column = start + x * step;
          const bottom = Math.min(height - 1, Math.floor(center + reach));
          for (let y = Math.max(firstRow, Math.ceil(center - reach)); y <= bottom; y++) {
            const index = y * width + column, j = index * 4 + 3;
            const coverage = Math.min(max, (reach - Math.abs(center - y)) * (alpha / filter));
            pixels.data[j] += coverage * (wash[index] - pixels.data[j]);
          }
        }
      }
      x = end;
      x0 = x1;
      y0 = y1;
    }
  }

  function paint(t) {
    const fraction = (t * .75) % 1;
    const rgba = pixels.data;
    for (let j = firstRow * width * 4 + 3; j < rgba.length; j += 4) rgba[j] = 0;
    for (let side = 0; side < 2; side++) {
      for (let i = 0; i < lastLine; i++) drawRidge(side, outline(side, i, t, fraction));
    }
    ctx.putImageData(pixels, 0, 0, 0, firstRow, width, height - firstRow);
  }

  let visible = false, paused = false, loading = false, failed = false, dirty = true;
  let frame = 0, last = null, time = 0;
  function fallback() {
    hero.classList.remove("has-valley");
    toggle.hidden = true;
    pixels = wash = null;
    canvas.width = canvas.height = 1;
    dirty = true;
  }
  function schedule() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = null;
    if (failed || reduced.matches) return fallback();
    if (!visible || document.hidden) return;
    if (!banks) {
      if (loading) return;
      loading = true;
      readRidges().then(result => { banks = result; schedule(); })
        .catch(() => { failed = true; fallback(); });
      return;
    }
    if (dirty || !paused) frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = 0;
    // Cap continuous drawing at about 30 fps. Hidden time never advances the scene.
    if (last === null || now - last >= 31) {
      if (last !== null) time += Math.min(120, now - last) / 1000;
      last = now;
      try {
        if (dirty) sizeCanvas();
        paint(time);
        if (dirty) {
          hero.classList.add("has-valley");
          toggle.hidden = false;
          dirty = false;
        }
      } catch {
        failed = true;
        return fallback();
      }
    }
    if (!paused) frame = requestAnimationFrame(tick);
  }

  toggle.addEventListener("click", () => {
    paused = !paused;
    toggle.setAttribute("aria-label", paused ? "播放山景动画" : "暂停山景动画");
    toggle.classList.toggle("paused", paused);
    schedule();
  });
  function resize() { dirty = true; schedule(); }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(canvas);
  reduced.addEventListener("change", schedule);
  dark.addEventListener("change", resize);
  narrow.addEventListener("change", resize);
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("pagehide", () => { visible = false; schedule(); });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      const rect = canvas.getBoundingClientRect();
      visible = rect.bottom > 0 && rect.top < innerHeight;
      schedule();
    }
  });
})();
