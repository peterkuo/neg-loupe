'use strict';

// Pure local optical negative-to-positive pipeline.
// Performs C-41 orange mask removal, density-space inversion, auto levels,
// 7x7 base sampling, and procedural 35mm sample generation with zero uploads.

const NegLoupePipeline = (() => {
  const DEFAULT_COLOR_BASE = Object.freeze([234, 144, 82]);
  const DEFAULT_BW_BASE = Object.freeze([232, 232, 232]);

  const clampByte = v => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  function percentileFromHist(hist, total, frac) {
    const target = clamp(Math.floor(total * frac), 0, Math.max(0, total - 1));
    let sum = 0;
    for (let i = 0; i < 256; i++) {
      sum += hist[i];
      if (sum > target) return i;
    }
    return 255;
  }

  // Compute safe interior bounds to avoid sprockets / frame border skewing auto levels.
  function innerBounds(w, h) {
    const mx = Math.floor(w * 0.14);
    const my = Math.floor(h * 0.16);
    return {
      x0: mx,
      y0: my,
      x1: Math.max(mx + 1, w - mx),
      y1: Math.max(my + 1, h - my)
    };
  }

  // Detect the film base color (unexposed orange mask for C-41, clear base for B&W).
  // Uses the upper-quantile pixels inside the frame margins and borders.
  function detectFilmBase(src, w, h, mode = 'color') {
    const histR = new Uint32Array(256);
    const histG = new Uint32Array(256);
    const histB = new Uint32Array(256);
    const fbR = new Uint32Array(256);
    const fbG = new Uint32Array(256);
    const fbB = new Uint32Array(256);
    const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 22000)));
    let count = 0;
    let fbCount = 0;

    // Sample film strip pixels while ignoring sprocket-hole backlight glare and dead shadows.
    for (let y = 0; y < h; y += step) {
      const row = y * w * 4;
      for (let x = 0; x < w; x += step) {
        const i = row + x * 4;
        const r = src[i];
        const g = src[i + 1];
        const b = src[i + 2];
        // Ignore pure black shadows / borders.
        if (r + g + b < 45) continue;
        fbR[r]++; fbG[g]++; fbB[b]++; fbCount++;
        // Ignore direct unmasked backlight shining through sprocket holes.
        if (r >= 242 && g >= 238 && b >= 230) continue;
        histR[r]++;
        histG[g]++;
        histB[b]++;
        count++;
      }
    }

    const useHist = count >= 64 ? [histR, histG, histB, count] : [fbR, fbG, fbB, fbCount];
    if (useHist[3] < 64) {
      return mode === 'bw' ? [...DEFAULT_BW_BASE] : [...DEFAULT_COLOR_BASE];
    }

    if (mode === 'bw') {
      const p96 = percentileFromHist(useHist[0], useHist[3], 0.96);
      const p96g = percentileFromHist(useHist[1], useHist[3], 0.96);
      const p96b = percentileFromHist(useHist[2], useHist[3], 0.96);
      const lum = clamp(Math.round(0.299 * p96 + 0.587 * p96g + 0.114 * p96b), 80, 255);
      return [lum, lum, lum];
    }

    const rBase = clamp(percentileFromHist(useHist[0], useHist[3], 0.95), 48, 255);
    const gBase = clamp(percentileFromHist(useHist[1], useHist[3], 0.95), 36, 255);
    const bBase = clamp(percentileFromHist(useHist[2], useHist[3], 0.95), 24, 255);
    return [rBase, gBase, bBase];
  }

  // Average a 7x7 region around normalized coordinates (nx, ny) for film base picking.
  function sampleBaseAt(src, w, h, nx, ny) {
    const cx = clamp(Math.round(nx * (w - 1)), 0, w - 1);
    const cy = clamp(Math.round(ny * (h - 1)), 0, h - 1);
    const radius = Math.max(2, Math.min(5, Math.round(Math.min(w, h) * 0.01)));
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let dy = -radius; dy <= radius; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= w) continue;
        const i = (y * w + x) * 4;
        sr += src[i];
        sg += src[i + 1];
        sb += src[i + 2];
        n++;
      }
    }
    if (!n) return [...DEFAULT_COLOR_BASE];
    return [
      clamp(Math.round(sr / n), 24, 255),
      clamp(Math.round(sg / n), 24, 255),
      clamp(Math.round(sb / n), 24, 255)
    ];
  }

  // Build per-channel 256-entry lookup tables for fast real-time inversion.
  // 1) Normalize transmission by film base to cancel the C-41 orange mask.
  // 2) Invert in optical density / negative transmission space.
  // 3) Stretch auto black/white levels inside the active frame.
  //    When preserveBaseBalance is true (manual eyedropper), use coupled luminance
  //    levels so per-channel stretching never cancels out the sampled base ratios.
  // 4) Apply exposure, contrast (S-curve pivot), and white balance (temp/tint).
  function buildAutoLevels(src, w, h, base, mode, options = {}) {
    const preserveBaseBalance = Boolean(options && options.preserveBaseBalance);
    const { x0, y0, x1, y1 } = innerBounds(w, h);
    const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 18000)));
    const hR = new Uint32Array(256);
    const hG = new Uint32Array(256);
    const hB = new Uint32Array(256);
    let count = 0;

    const br = Math.max(24, base[0]);
    const bg = Math.max(24, base[1]);
    const bb = Math.max(24, base[2]);

    for (let y = y0; y < y1; y += step) {
      const row = y * w * 4;
      for (let x = x0; x < x1; x += step) {
        const i = row + x * 4;
        if (mode === 'bw') {
          const lum = 0.299 * (src[i] / br) + 0.587 * (src[i + 1] / bg) + 0.114 * (src[i + 2] / bb);
          const inv = clampByte((1 - Math.min(1, lum)) * 255);
          hR[inv]++;
        } else if (preserveBaseBalance) {
          const invR = clampByte((1 - Math.min(1, src[i] / br)) * 255);
          const invG = clampByte((1 - Math.min(1, src[i + 1] / bg)) * 255);
          const invB = clampByte((1 - Math.min(1, src[i + 2] / bb)) * 255);
          const invLum = clampByte(Math.round(0.299 * invR + 0.587 * invG + 0.114 * invB));
          hR[invLum]++;
        } else {
          const invR = clampByte((1 - Math.min(1, src[i] / br)) * 255);
          const invG = clampByte((1 - Math.min(1, src[i + 1] / bg)) * 255);
          const invB = clampByte((1 - Math.min(1, src[i + 2] / bb)) * 255);
          hR[invR]++;
          hG[invG]++;
          hB[invB]++;
        }
        count++;
      }
    }

    if (count < 32) {
      return {
        lo: [0, 0, 0],
        hi: [255, 255, 255]
      };
    }

    if (mode === 'bw' || preserveBaseBalance) {
      const lo = percentileFromHist(hR, count, 0.012);
      const hi = Math.max(lo + 18, percentileFromHist(hR, count, 0.988));
      return { lo: [lo, lo, lo], hi: [hi, hi, hi] };
    }

    const loR = percentileFromHist(hR, count, 0.012);
    const hiR = Math.max(loR + 18, percentileFromHist(hR, count, 0.988));
    const loG = percentileFromHist(hG, count, 0.012);
    const hiG = Math.max(loG + 18, percentileFromHist(hG, count, 0.988));
    const loB = percentileFromHist(hB, count, 0.012);
    const hiB = Math.max(loB + 18, percentileFromHist(hB, count, 0.988));

    return {
      lo: [loR, loG, loB],
      hi: [hiR, hiG, hiB]
    };
  }

  // Exponential moving average helpers to prevent flicker during live camera auto-levels.
  function blendBase(prev, next, alpha = 0.28) {
    if (!prev || prev.length !== 3) return [...next];
    const a = clamp(alpha, 0.05, 1);
    return [
      clamp(Math.round(prev[0] + (next[0] - prev[0]) * a), 24, 255),
      clamp(Math.round(prev[1] + (next[1] - prev[1]) * a), 24, 255),
      clamp(Math.round(prev[2] + (next[2] - prev[2]) * a), 24, 255)
    ];
  }

  function blendLevels(prev, next, alpha = 0.28) {
    if (!prev || !prev.lo || !prev.hi) return next;
    const a = clamp(alpha, 0.05, 1);
    const lo = [0, 1, 2].map(i => clamp(Math.round(prev.lo[i] + (next.lo[i] - prev.lo[i]) * a), 0, 237));
    const hi = [0, 1, 2].map(i => clamp(Math.round(prev.hi[i] + (next.hi[i] - prev.hi[i]) * a), lo[i] + 18, 255));
    return { lo, hi };
  }

  function applyTone(val, expMul, contrastFactor, gamma) {
    let v = clamp(val, 0, 1);
    // Gentle gamma/exposure shift in positive space.
    v = Math.pow(clamp(v * expMul, 0, 1), gamma);
    // Smooth pivot contrast around mid-gray 0.5.
    const c = (v - 0.5) * contrastFactor + 0.5;
    return clamp(c, 0, 1);
  }

  function buildLuts(base, levels, params) {
    const mode = params.mode || 'color';
    const exposure = clamp(Number(params.exposure) || 0, -1, 1);
    const contrast = clamp(Number(params.contrast) || 0, -50, 50);
    const temp = clamp(Number(params.temp) || 0, -50, 50);
    const tint = clamp(Number(params.tint) || 0, -50, 50);
    const maskStrength = clamp(params.maskStrength ?? 100, 0, 100) / 100;

    const expMul = Math.pow(2, exposure * 0.85);
    const contrastFactor = contrast >= 0 ? 1 + (contrast / 50) * 0.85 : 1 + (contrast / 50) * 0.45;
    const gamma = 1 - exposure * 0.14;

    // Effective base blends between neutral 255 (no mask removal) and detected/sampled base.
    const effBase = [
      255 + (Math.max(24, base[0]) - 255) * maskStrength,
      255 + (Math.max(24, base[1]) - 255) * maskStrength,
      255 + (Math.max(24, base[2]) - 255) * maskStrength
    ];

    // White balance multipliers: temp shifts R/B oppositely, tint shifts G against R/B.
    const wb = mode === 'bw'
      ? [1, 1, 1]
      : [
          1 + (temp / 50) * 0.20 + (tint / 50) * 0.08,
          1 - (tint / 50) * 0.16,
          1 - (temp / 50) * 0.22 + (tint / 50) * 0.08
        ];

    const luts = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
    for (let ch = 0; ch < 3; ch++) {
      const b = effBase[ch];
      const lo = levels.lo[ch] / 255;
      const span = Math.max(0.08, (levels.hi[ch] - levels.lo[ch]) / 255);
      const gain = wb[ch];
      const lut = luts[ch];
      for (let i = 0; i < 256; i++) {
        const normT = Math.min(1, i / b);
        const inv = 1 - normT;
        const stretched = (inv - lo) / span;
        const toned = applyTone(stretched * gain, expMul, contrastFactor, gamma);
        lut[i] = Math.round(toned * 255);
      }
    }
    return luts;
  }

  function processImageData(srcData, dstData, w, h, params) {
    const mode = params.mode || 'color';
    const inPx = srcData.data;
    const dst = dstData.data;

    if (mode === 'raw') {
      dst.set(inPx);
      return { base: params.base || detectFilmBase(inPx, w, h, 'color') };
    }

    const base = params.base || detectFilmBase(inPx, w, h, mode);
    const levels = params.levels || buildAutoLevels(inPx, w, h, base, mode, {
      preserveBaseBalance: Boolean(params.preserveBaseBalance)
    });
    const len = inPx.length;

    if (mode === 'bw') {
      const bLum = Math.max(24, 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2]);
      const lo = levels.lo[0] / 255;
      const span = Math.max(0.08, (levels.hi[0] - levels.lo[0]) / 255);
      const exposure = clamp(Number(params.exposure) || 0, -1, 1);
      const contrast = clamp(Number(params.contrast) || 0, -50, 50);
      const temp = clamp(Number(params.temp) || 0, -50, 50);
      const expMul = Math.pow(2, exposure * 0.85);
      const contrastFactor = contrast >= 0 ? 1 + (contrast / 50) * 0.9 : 1 + (contrast / 50) * 0.45;
      const gamma = 1 - exposure * 0.14;
      const warm = temp / 50;
      const bwLut = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) {
        const inv = 1 - Math.min(1, i / bLum);
        bwLut[i] = Math.round(applyTone((inv - lo) / span, expMul, contrastFactor, gamma) * 255);
      }
      for (let i = 0; i < len; i += 4) {
        const y = clampByte(Math.round(0.299 * inPx[i] + 0.587 * inPx[i + 1] + 0.114 * inPx[i + 2]));
        const v = bwLut[y];
        dst[i] = clampByte(v + warm * 14);
        dst[i + 1] = clampByte(v + warm * 4);
        dst[i + 2] = clampByte(v - warm * 16);
        dst[i + 3] = 255;
      }
      return { base, levels };
    }

    const [lutR, lutG, lutB] = buildLuts(base, levels, params);

    // Color C-41 fast LUT pass with gentle saturation preservation.
    const sat = 1.06;
    for (let i = 0; i < len; i += 4) {
      let r = lutR[inPx[i]];
      let g = lutG[inPx[i + 1]];
      let b = lutB[inPx[i + 2]];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = l + (r - l) * sat;
      g = l + (g - l) * sat;
      b = l + (b - l) * sat;
      dst[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      dst[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      dst[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      dst[i + 3] = 255;
    }

    return { base, levels };
  }

  // Deterministic pseudo-random helper for subtle, natural film grain.
  function grainAt(x, y, seed) {
    let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) & 255) / 255 - 0.5;
  }

  // Render a realistic 35mm positive scene and convert it mathematically into a
  // physical C-41 orange-masked negative (or silver B&W negative) with sprockets.
  function generateSampleNegativePixels(w = 900, h = 600, kind = 'color') {
    const out = new Uint8ClampedArray(w * h * 4);
    const baseColor = DEFAULT_COLOR_BASE;
    const baseBw = DEFAULT_BW_BASE;

    const frameTop = Math.floor(h * 0.13);
    const frameBottom = Math.floor(h * 0.87);
    const frameLeft = Math.floor(w * 0.05);
    const frameRight = Math.floor(w * 0.95);
    const fw = frameRight - frameLeft;
    const fh = frameBottom - frameTop;

    const patchColors = [
      [235, 234, 228], // White
      [148, 149, 145], // Mid gray
      [34, 36, 38],    // Deep neutral
      [216, 152, 118], // Warm skin tone
      [58, 124, 178],  // Sky blue
      [82, 144, 86]    // Foliage green
    ];

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const gNoise = grainAt(x, y, 7) * (kind === 'bw' ? 5.2 : 3.6);

        // Film strip border and sprocket holes outside active frame.
        if (x < frameLeft || x >= frameRight || y < frameTop || y >= frameBottom) {
          const inTopRow = y >= Math.floor(h * 0.032) && y <= Math.floor(h * 0.095);
          const inBotRow = y >= Math.floor(h * 0.905) && y <= Math.floor(h * 0.968);
          let isHole = false;
          if (inTopRow || inBotRow) {
            const pitch = w / 10;
            const localX = ((x + pitch * 0.25) % pitch) / pitch;
            const cy = inTopRow ? h * 0.0635 : h * 0.9365;
            const dy = Math.abs(y - cy) / (h * 0.0315);
            if (localX > 0.24 && localX < 0.72) {
              const hx = Math.abs(localX - 0.48) / 0.24;
              if (hx * hx * hx * hx + dy * dy * dy * dy < 0.9) isHole = true;
            }
          }
          if (isHole) {
            // Bright backlight shining directly through sprocket holes.
            out[idx] = 250;
            out[idx + 1] = 247;
            out[idx + 2] = 240;
            out[idx + 3] = 255;
          } else {
            // Unexposed film base (physical C-41 orange mask!).
            if (kind === 'bw') {
              out[idx] = clampByte(baseBw[0] + gNoise * 0.5);
              out[idx + 1] = clampByte(baseBw[1] + gNoise * 0.5);
              out[idx + 2] = clampByte(baseBw[2] + gNoise * 0.5);
            } else {
              out[idx] = clampByte(baseColor[0] + gNoise * 0.6);
              out[idx + 1] = clampByte(baseColor[1] + gNoise * 0.5);
              out[idx + 2] = clampByte(baseColor[2] + gNoise * 0.4);
            }
            out[idx + 3] = 255;
          }
          continue;
        }

        // Normalized frame coords (0..1)
        const u = (x - frameLeft) / fw;
        const v = (y - frameTop) / fh;

        // Positive reference scene: golden-hour coastal lighthouse, mountains, sea & check strip.
        let pr = 0, pg = 0, pb = 0;

        // Sky gradient from crisp cerulean to warm golden horizon.
        const sunX = 0.72, sunY = 0.44;
        const dSun = Math.hypot((u - sunX) * (fw / fh), v - sunY);
        const horizonMix = clamp(Math.pow(v / 0.56, 1.35), 0, 1);
        pr = 58 + (242 - 58) * horizonMix;
        pg = 118 + (192 - 118) * horizonMix;
        pb = 192 + (142 - 192) * horizonMix;

        // Soft glowing sun disc and halo.
        const halo = Math.exp(-dSun * 4.4) * 0.55;
        pr += (255 - pr) * halo;
        pg += (226 - pg) * halo;
        pb += (170 - pb) * halo;
        if (dSun < 0.085) {
          const core = clamp((0.085 - dSun) / 0.015, 0, 1);
          pr = pr + (255 - pr) * core;
          pg = pg + (246 - pg) * core;
          pb = pb + (214 - pb) * core;
        }

        // Soft cloud bands.
        const cloudY = 0.24 + Math.sin(u * 9.5) * 0.025 + Math.cos(u * 21) * 0.01;
        const cloudMask = Math.exp(-Math.pow((v - cloudY) / 0.036, 2)) * clamp(Math.sin(u * 5.2 + 0.8), 0, 1) * 0.58;
        pr = pr + (252 - pr) * cloudMask;
        pg = pg + (240 - pg) * cloudMask;
        pb = pb + (226 - pb) * cloudMask;

        // Distant mountain ridge.
        const ridge1 = 0.48 - 0.095 * Math.sin(u * 4.1 + 0.3) - 0.038 * Math.sin(u * 11.2 + 1.4);
        if (v > ridge1 && v <= 0.59) {
          const t = clamp((v - ridge1) / 0.14, 0, 1);
          pr = 82 + t * 24;
          pg = 104 + t * 18;
          pb = 132 + t * 12;
        }

        // Ocean with golden sunset reflection path.
        if (v > 0.58) {
          const seaT = clamp((v - 0.58) / 0.30, 0, 1);
          const wave = Math.sin(v * 180 + Math.sin(u * 28) * 1.4) * 0.5 + 0.5;
          pr = 34 + (20 - 34) * seaT;
          pg = 84 + (54 - 84) * seaT;
          pb = 128 + (94 - 128) * seaT;
          const glintWidth = 0.04 + seaT * 0.16;
          const glint = Math.exp(-Math.pow((u - sunX) / glintWidth, 2)) * (0.35 + wave * 0.65) * 0.85;
          pr = pr + (252 - pr) * glint;
          pg = pg + (208 - pg) * glint;
          pb = pb + (136 - pb) * glint;
        }

        // Foreground headland hill.
        const hill = 0.72 - 0.13 * Math.exp(-Math.pow((u - 0.23) / 0.22, 2)) + 0.03 * Math.sin(u * 8.0);
        if (v > hill) {
          const shade = clamp((v - hill) / 0.24, 0, 1);
          pr = 74 + (44 - 74) * shade;
          pg = 112 + (70 - 112) * shade;
          pb = 58 + (42 - 58) * shade;
        }

        // Classic red-and-white coastal lighthouse on the headland.
        const lx = 0.24;
        const baseY = 0.62;
        const topY = 0.33;
        if (v >= topY && v <= baseY) {
          const towerT = (v - topY) / (baseY - topY);
          const halfW = 0.017 + towerT * 0.013;
          const dx = u - lx;
          if (Math.abs(dx) <= halfW) {
            const sideShade = clamp(0.68 + (dx / halfW) * 0.38, 0.45, 1.12);
            const isRedStripe = (towerT > 0.22 && towerT < 0.42) || (towerT > 0.62 && towerT < 0.80);
            if (isRedStripe) {
              pr = 198 * sideShade;
              pg = 64 * sideShade;
              pb = 52 * sideShade;
            } else {
              pr = 240 * sideShade;
              pg = 236 * sideShade;
              pb = 228 * sideShade;
            }
          }
        }
        // Lantern room and roof dome.
        if (v >= 0.29 && v < 0.33 && Math.abs(u - lx) <= 0.020) {
          const glow = Math.abs(u - lx) < 0.013 && v > 0.30;
          pr = glow ? 255 : 46;
          pg = glow ? 236 : 48;
          pb = glow ? 170 : 52;
        }
        if (v >= 0.27 && v < 0.295) {
          const dome = Math.abs(u - lx) / 0.022;
          if (dome <= 1 && (0.295 - v) <= 0.025 * Math.sqrt(Math.max(0, 1 - dome * dome))) {
            pr = 42; pg = 45; pb = 48;
          }
        }

        // Subtle miniature reference color checker strip along bottom margin.
        if (v > 0.885 && v < 0.965 && u > 0.06 && u < 0.48) {
          const slot = Math.floor(((u - 0.06) / 0.42) * patchColors.length);
          const pc = patchColors[clamp(slot, 0, patchColors.length - 1)];
          const inner = (((u - 0.06) / 0.42) * patchColors.length) % 1;
          if (inner > 0.08 && inner < 0.92 && v > 0.895 && v < 0.955) {
            pr = pc[0]; pg = pc[1]; pb = pc[2];
          } else {
            pr = 26; pg = 26; pb = 26;
          }
        }

        // Convert positive scene reflectance (0..1) into negative film transmission.
        // Using realistic film dynamic range so unexposed highlights stay near film base
        // and deep shadows still show faint transmission.
        if (kind === 'bw') {
          const lum = clamp((0.299 * pr + 0.587 * pg + 0.114 * pb) / 255, 0, 1);
          const neg = baseBw[0] * (1 - 0.86 * lum) + gNoise;
          const vByte = clampByte(neg);
          out[idx] = vByte;
          out[idx + 1] = vByte;
          out[idx + 2] = vByte;
        } else {
          const tr = 1 - 0.86 * clamp(pr / 255, 0, 1);
          const tg = 1 - 0.84 * clamp(pg / 255, 0, 1);
          const tb = 1 - 0.82 * clamp(pb / 255, 0, 1);
          // Multiply by physical C-41 orange mask density!
          out[idx] = clampByte(baseColor[0] * tr + gNoise);
          out[idx + 1] = clampByte(baseColor[1] * tg + gNoise * 0.85);
          out[idx + 2] = clampByte(baseColor[2] * tb + gNoise * 0.7);
        }
        out[idx + 3] = 255;
      }
    }
    return { data: out, width: w, height: h };
  }

  return {
    DEFAULT_COLOR_BASE,
    DEFAULT_BW_BASE,
    detectFilmBase,
    sampleBaseAt,
    buildAutoLevels,
    blendBase,
    blendLevels,
    buildLuts,
    processImageData,
    generateSampleNegativePixels
  };
})();

if (typeof module !== 'undefined') module.exports = NegLoupePipeline;
