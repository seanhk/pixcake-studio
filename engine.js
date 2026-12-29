/* 像素蛋糕 Studio — 实时人像精修与色彩引擎 */
(function (global) {
  'use strict';

  const HSL_BANDS = [
    { key: 'red', label: '红', hue: 0, color: '#ef4444' },
    { key: 'orange', label: '橙', hue: 30, color: '#f97316' },
    { key: 'yellow', label: '黄', hue: 60, color: '#eab308' },
    { key: 'green', label: '绿', hue: 120, color: '#22c55e' },
    { key: 'cyan', label: '青', hue: 180, color: '#06b6d4' },
    { key: 'blue', label: '蓝', hue: 225, color: '#3b82f6' },
    { key: 'purple', label: '紫', hue: 285, color: '#a855f7' },
  ];

  const WARP_GRID_W = 128;
  const WARP_GRID_H = 128;
  const WARP_GRID_LEN = WARP_GRID_W * WARP_GRID_H;

  function createEmptyWarpGrid() {
    return {
      w: WARP_GRID_W,
      h: WARP_GRID_H,
      du: new Float32Array(WARP_GRID_LEN),
      dv: new Float32Array(WARP_GRID_LEN),
      dirty: false,
    };
  }

  function cloneWarpGrid(wg) {
    if (!wg || !wg.du || !wg.dv) return createEmptyWarpGrid();
    return {
      w: wg.w || WARP_GRID_W,
      h: wg.h || WARP_GRID_H,
      du: wg.du instanceof Float32Array ? wg.du.slice() : new Float32Array(wg.du),
      dv: wg.dv instanceof Float32Array ? wg.dv.slice() : new Float32Array(wg.dv),
      dirty: Boolean(wg.dirty),
    };
  }

  function createDefaultLandmarks() {
    return {
      faceCenter: { x: 0.5, y: 0.39 },
      faceRadius: { x: 0.164, y: 0.169 },
      leftEye: { x: 0.425, y: 0.374 },
      rightEye: { x: 0.575, y: 0.374 },
      noseTip: { x: 0.5, y: 0.432 },
      mouth: { x: 0.5, y: 0.49 },
      chin: { x: 0.5, y: 0.558 },
      foreheadY: 0.245,
      waistCenter: { x: 0.5, y: 0.72 },
      waistHalfW: 0.24,
      hipY: 0.78,
      ankleY: 0.97,
    };
  }

  function cloneLandmarks(lm) {
    const d = createDefaultLandmarks();
    if (!lm) return d;
    return {
      faceCenter: { x: lm.faceCenter?.x ?? d.faceCenter.x, y: lm.faceCenter?.y ?? d.faceCenter.y },
      faceRadius: { x: lm.faceRadius?.x ?? d.faceRadius.x, y: lm.faceRadius?.y ?? d.faceRadius.y },
      leftEye: { x: lm.leftEye?.x ?? d.leftEye.x, y: lm.leftEye?.y ?? d.leftEye.y },
      rightEye: { x: lm.rightEye?.x ?? d.rightEye.x, y: lm.rightEye?.y ?? d.rightEye.y },
      noseTip: { x: lm.noseTip?.x ?? d.noseTip.x, y: lm.noseTip?.y ?? d.noseTip.y },
      mouth: { x: lm.mouth?.x ?? d.mouth.x, y: lm.mouth?.y ?? d.mouth.y },
      chin: { x: lm.chin?.x ?? d.chin.x, y: lm.chin?.y ?? d.chin.y },
      foreheadY: typeof lm.foreheadY === 'number' ? lm.foreheadY : d.foreheadY,
      waistCenter: { x: lm.waistCenter?.x ?? d.waistCenter.x, y: lm.waistCenter?.y ?? d.waistCenter.y },
      waistHalfW: typeof lm.waistHalfW === 'number' ? lm.waistHalfW : d.waistHalfW,
      hipY: typeof lm.hipY === 'number' ? lm.hipY : d.hipY,
      ankleY: typeof lm.ankleY === 'number' ? lm.ankleY : d.ankleY,
    };
  }

  const RESHAPE_KEYS = [
    'faceSlim', 'jawV', 'chinLen', 'forehead', 'headSmall',
    'eyeScale', 'eyeDist', 'noseSlim', 'noseLen', 'mouthScale', 'smile',
    'bodySlim', 'waistSlim', 'legLength',
  ];

  const PARAMETRIC_KEYS = [
    'smooth', 'evenness', 'whiten', 'rosy', 'antiShine', 'clarity', 'eyeBright', 'teethWhiten',
    'darkCircle', 'nasolabial', 'lipTint', 'blush',
    'bgBlur', 'contour', 'eyebrowTint',
    'temp', 'tint', 'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
    'vibrance', 'saturation', 'sharpen', 'grain', 'vignette',
    ...RESHAPE_KEYS,
  ];

  const CURVE_CHANNELS = ['rgb', 'r', 'g', 'b'];

  function createDefaultCurves() {
    return {
      rgb: [[0, 0], [255, 255]],
      r: [[0, 0], [255, 255]],
      g: [[0, 0], [255, 255]],
      b: [[0, 0], [255, 255]],
    };
  }

  function cloneCurves(curves) {
    const out = createDefaultCurves();
    if (!curves || typeof curves !== 'object') return out;
    for (const ch of CURVE_CHANNELS) {
      const pts = curves[ch];
      if (Array.isArray(pts) && pts.length >= 2) {
        out[ch] = pts.map((pt) => [Number(pt[0]) || 0, Number(pt[1]) || 0]);
      }
    }
    return out;
  }

  function isIdentityCurve(points) {
    if (!Array.isArray(points) || points.length < 2) return true;
    for (let i = 0; i < points.length; i++) {
      if (Math.abs(points[i][0] - points[i][1]) > 0.5) return false;
    }
    return true;
  }

  function hasActiveCurves(curves) {
    if (!curves || typeof curves !== 'object') return false;
    for (const ch of CURVE_CHANNELS) {
      if (!isIdentityCurve(curves[ch])) return true;
    }
    return false;
  }

  // Monotone cubic Hermite spline (Fritsch-Carlson) returning Uint8Array(256)
  function buildCurveLut(points) {
    const lut = new Uint8Array(256);
    if (!Array.isArray(points) || points.length < 2) {
      for (let i = 0; i < 256; i++) lut[i] = i;
      return lut;
    }

    // Sort by x and deduplicate identical x coordinates
    const sorted = points
      .map((pt) => [clamp(pt[0], 0, 255), clamp(pt[1], 0, 255)])
      .sort((a, b) => a[0] - b[0]);

    const pts = [];
    for (let i = 0; i < sorted.length; i++) {
      if (pts.length > 0 && Math.abs(sorted[i][0] - pts[pts.length - 1][0]) < 1e-4) {
        pts[pts.length - 1] = sorted[i];
      } else {
        pts.push(sorted[i]);
      }
    }

    const n = pts.length;
    if (n === 1) {
      const v = Math.round(pts[0][1]);
      lut.fill(v);
      return lut;
    }
    if (n === 2) {
      const [x0, y0] = pts[0];
      const [x1, y1] = pts[1];
      const dx = x1 - x0 || 1;
      for (let x = 0; x < 256; x++) {
        if (x <= x0) lut[x] = Math.round(y0);
        else if (x >= x1) lut[x] = Math.round(y1);
        else lut[x] = Math.round(clamp(y0 + ((y1 - y0) * (x - x0)) / dx));
      }
      return lut;
    }

    const dx = new Float64Array(n - 1);
    const dy = new Float64Array(n - 1);
    const m = new Float64Array(n - 1);
    for (let i = 0; i < n - 1; i++) {
      dx[i] = pts[i + 1][0] - pts[i][0];
      dy[i] = pts[i + 1][1] - pts[i][1];
      m[i] = dx[i] > 1e-6 ? dy[i] / dx[i] : 0;
    }

    const t = new Float64Array(n);
    t[0] = m[0];
    t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (m[i - 1] * m[i] <= 0) {
        t[i] = 0;
      } else {
        t[i] = (m[i - 1] + m[i]) * 0.5;
      }
    }

    // Fritsch-Carlson monotonicity clamp
    for (let i = 0; i < n - 1; i++) {
      if (Math.abs(m[i]) < 1e-9) {
        t[i] = 0;
        t[i + 1] = 0;
      } else {
        const alpha = t[i] / m[i];
        const beta = t[i + 1] / m[i];
        const s = alpha * alpha + beta * beta;
        if (s > 9) {
          const tau = 3 / Math.sqrt(s);
          t[i] = tau * alpha * m[i];
          t[i + 1] = tau * beta * m[i];
        }
      }
    }

    let seg = 0;
    for (let x = 0; x < 256; x++) {
      if (x <= pts[0][0]) {
        lut[x] = Math.round(pts[0][1]);
        continue;
      }
      if (x >= pts[n - 1][0]) {
        lut[x] = Math.round(pts[n - 1][1]);
        continue;
      }
      while (seg < n - 2 && x > pts[seg + 1][0]) seg++;
      const h = dx[seg] || 1;
      const u = (x - pts[seg][0]) / h;
      const u2 = u * u;
      const u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;
      const y = h00 * pts[seg][1] + h10 * h * t[seg] + h01 * pts[seg + 1][1] + h11 * h * t[seg + 1];
      lut[x] = Math.round(clamp(y, 0, 255));
    }
    return lut;
  }

  function createDefaultTransform() {
    return {
      rotate90: 0,
      angle: 0,
      flipH: false,
      flipV: false,
      crop: { x: 0, y: 0, w: 1, h: 1 },
    };
  }

  function cloneTransform(tr) {
    const d = createDefaultTransform();
    if (!tr || typeof tr !== 'object') return d;
    return {
      rotate90: ((Math.round(tr.rotate90 || 0) % 4) + 4) % 4,
      angle: typeof tr.angle === 'number' && Number.isFinite(tr.angle) ? clamp(tr.angle, -45, 45) : 0,
      flipH: Boolean(tr.flipH),
      flipV: Boolean(tr.flipV),
      crop: {
        x: clamp(tr.crop?.x ?? 0, 0, 0.99),
        y: clamp(tr.crop?.y ?? 0, 0, 0.99),
        w: clamp(tr.crop?.w ?? 1, 0.01, 1),
        h: clamp(tr.crop?.h ?? 1, 0.01, 1),
      },
    };
  }

  function isDefaultTransform(tr) {
    if (!tr) return true;
    if (((Math.round(tr.rotate90 || 0) % 4) + 4) % 4 !== 0) return false;
    if (Math.abs(tr.angle || 0) > 0.01) return false;
    if (tr.flipH || tr.flipV) return false;
    const c = tr.crop;
    if (c && (Math.abs((c.x ?? 0)) > 0.001 || Math.abs((c.y ?? 0)) > 0.001 || Math.abs((c.w ?? 1) - 1) > 0.001 || Math.abs((c.h ?? 1) - 1) > 0.001)) {
      return false;
    }
    return true;
  }

  // Non-destructive transform helper shared by preview and full-res export
  function renderTransformedCanvas(srcCanvas, transform) {
    if (!srcCanvas || isDefaultTransform(transform)) return srcCanvas;
    const tr = cloneTransform(transform);
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;
    const rot90 = tr.rotate90;
    const swap = rot90 % 2 === 1;
    const midW = swap ? sh : sw;
    const midH = swap ? sw : sh;

    const mid = document.createElement('canvas');
    mid.width = midW;
    mid.height = midH;
    const mctx = mid.getContext('2d');
    mctx.save();
    mctx.translate(midW * 0.5, midH * 0.5);
    mctx.scale(tr.flipH ? -1 : 1, tr.flipV ? -1 : 1);
    const rad = (rot90 * 90 + tr.angle) * (Math.PI / 180);
    mctx.rotate(rad);
    // Gentle auto-zoom on fine straighten to avoid empty corners
    if (Math.abs(tr.angle) > 0.01) {
      const aRad = Math.abs(tr.angle) * (Math.PI / 180);
      const scaleFill = Math.max(
        Math.cos(aRad) + (sh / sw) * Math.sin(aRad),
        Math.cos(aRad) + (sw / sh) * Math.sin(aRad)
      );
      mctx.scale(scaleFill, scaleFill);
    }
    mctx.drawImage(srcCanvas, -sw * 0.5, -sh * 0.5, sw, sh);
    mctx.restore();

    const c = tr.crop;
    const cx = Math.max(0, Math.min(midW - 1, Math.round(c.x * midW)));
    const cy = Math.max(0, Math.min(midH - 1, Math.round(c.y * midH)));
    const cw = Math.max(1, Math.min(midW - cx, Math.round(c.w * midW)));
    const ch = Math.max(1, Math.min(midH - cy, Math.round(c.h * midH)));

    if (cx === 0 && cy === 0 && cw === midW && ch === midH) return mid;

    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    out.getContext('2d').drawImage(mid, cx, cy, cw, ch, 0, 0, cw, ch);
    return out;
  }

  function createDefaultParams() {
    const hsl = {};
    for (const b of HSL_BANDS) {
      hsl[b.key] = { h: 0, s: 0, l: 0 };
    }
    return {
      // Portrait
      smooth: 0,        // 磨皮 0..100
      evenness: 0,      // 匀肤/祛瑕 0..100
      whiten: 0,        // 美白 -50..100
      rosy: 0,          // 红润 -50..100
      antiShine: 0,     // 去油光 0..100
      clarity: 0,       // 立体/清晰 -50..100
      eyeBright: 0,     // 亮眼 0..100
      teethWhiten: 0,   // 牙齿美白 0..100
      darkCircle: 0,    // 祛黑眼圈 0..100
      nasolabial: 0,    // 祛法令纹 0..100
      lipTint: 0,       // 水润口红 0..100
      blush: 0,         // 元气腮红 0..100
      bgBlur: 0,        // 背景虚化 / 大光圈 0..100
      contour: 0,       // 立体修容 0..100
      eyebrowTint: 0,   // 眉色加深 0..100
      // Reshape (face / features / body)
      faceSlim: 0,      // 瘦脸 -100..100
      jawV: 0,          // V脸下颌 0..100
      chinLen: 0,       // 下巴长短 -100..100
      forehead: 0,      // 额头发际线 -100..100
      headSmall: 0,     // 小头 -100..100
      eyeScale: 0,      // 大眼 -100..100
      eyeDist: 0,       // 眼距 -100..100
      noseSlim: 0,      // 瘦鼻翼 -100..100
      noseLen: 0,       // 鼻长 -100..100
      mouthScale: 0,    // 嘴型大小 -100..100
      smile: 0,         // 微笑嘴角 -100..100
      bodySlim: 0,      // 全身瘦身 -100..100
      waistSlim: 0,     // 纤腰收腹 -100..100
      legLength: 0,     // 长腿拉伸 0..100
      // Color
      temp: 0,          // 色温 -100..100
      tint: 0,          // 色调 -100..100
      exposure: 0,      // 曝光 -100..100
      contrast: 0,      // 对比度 -100..100
      highlights: 0,    // 高光 -100..100
      shadows: 0,       // 阴影 -100..100
      whites: 0,        // 白色 -100..100
      blacks: 0,        // 黑色 -100..100
      vibrance: 0,      // 自然饱和度 -100..100
      saturation: 0,    // 饱和度 -100..100
      sharpen: 0,       // 锐化 0..100
      grain: 0,         // 颗粒 0..100
      vignette: 0,      // 暗角 0..100
      // HSL & Tone Curves
      hsl,
      curves: createDefaultCurves(),
      lutId: null,
      lutStrength: 100,
      activePreset: 'none',
      // Non-destructive crop / rotate / flip transform
      transform: createDefaultTransform(),
      // Per-photo geometry & retouch brushes
      landmarks: createDefaultLandmarks(),
      warpGrid: createEmptyWarpGrid(),
      healStrokes: [],
      brightStrokes: [],
      localStrokes: [],
    };
  }

  function cloneParams(p) {
    const out = createDefaultParams();
    if (!p) return out;
    for (const k of PARAMETRIC_KEYS) {
      if (typeof p[k] === 'number' && Number.isFinite(p[k])) out[k] = p[k];
    }
    if (p.hsl) {
      for (const b of HSL_BANDS) {
        const src = p.hsl[b.key];
        if (src) {
          out.hsl[b.key] = { h: src.h || 0, s: src.s || 0, l: src.l || 0 };
        }
      }
    }
    out.curves = cloneCurves(p.curves);
    out.transform = cloneTransform(p.transform);
    out.lutId = p.lutId ?? null;
    out.lutStrength = typeof p.lutStrength === 'number' ? p.lutStrength : 100;
    out.activePreset = p.activePreset || 'none';
    out.landmarks = cloneLandmarks(p.landmarks);
    out.warpGrid = cloneWarpGrid(p.warpGrid);
    out.healStrokes = Array.isArray(p.healStrokes) ? p.healStrokes.map((s) => ({ ...s })) : [];
    out.brightStrokes = Array.isArray(p.brightStrokes) ? p.brightStrokes.map((s) => ({ ...s })) : [];
    out.localStrokes = Array.isArray(p.localStrokes) ? p.localStrokes.map((s) => ({ ...s })) : [];
    return out;
  }

  function isDefaultParams(p) {
    if (!p) return true;
    const def = createDefaultParams();
    if (p.lutId && (p.lutStrength ?? 100) > 0) return false;
    if (p.warpGrid && p.warpGrid.dirty) return false;
    if (Array.isArray(p.healStrokes) && p.healStrokes.length > 0) return false;
    if (Array.isArray(p.brightStrokes) && p.brightStrokes.length > 0) return false;
    if (Array.isArray(p.localStrokes) && p.localStrokes.length > 0) return false;
    if (hasActiveCurves(p.curves)) return false;
    if (!isDefaultTransform(p.transform)) return false;
    for (const k of PARAMETRIC_KEYS) {
      if (Math.abs((p[k] || 0) - def[k]) > 0.001) return false;
    }
    for (const b of HSL_BANDS) {
      const x = p.hsl?.[b.key];
      if (x && (x.h || x.s || x.l)) return false;
    }
    return true;
  }

  function hasActiveReshape(p) {
    if (!p) return false;
    if (p.warpGrid && p.warpGrid.dirty) return true;
    for (const k of RESHAPE_KEYS) {
      if (Math.abs(p[k] || 0) > 0.001) return true;
    }
    return false;
  }

  const PRESETS = [
    { id: 'none', name: '原图无滤镜', desc: '复位全部参数', patch: {} },
    {
      id: 'cream',
      name: '清透奶油肌',
      desc: '柔雾磨皮 + 提亮',
      patch: { smooth: 58, evenness: 42, whiten: 26, rosy: 18, antiShine: 35, exposure: 10, contrast: -6, highlights: -18, shadows: 22, temp: 8, vibrance: 10, clarity: 8 },
    },
    {
      id: 'coldwhite',
      name: '高级冷白皮',
      desc: '清冷通透商拍风',
      patch: { smooth: 50, evenness: 38, whiten: 42, rosy: 8, antiShine: 48, exposure: 14, temp: -16, tint: 6, highlights: -14, shadows: 18, contrast: 8, vibrance: -6, clarity: 14 },
    },
    {
      id: 'wedding',
      name: '婚纱高光',
      desc: '柔光通透皮肤红润',
      patch: { smooth: 62, evenness: 45, whiten: 30, rosy: 24, antiShine: 40, eyeBright: 30, teethWhiten: 45, exposure: 12, highlights: -24, shadows: 28, temp: 4, tint: 6, vibrance: 12, sharpen: 15 },
    },
    {
      id: 'japanese',
      name: '日系胶片',
      desc: '青暖低对比通透感',
      patch: { smooth: 25, whiten: 12, exposure: 10, contrast: -14, highlights: -22, shadows: 24, temp: -8, tint: -6, saturation: -14, vibrance: 16, grain: 22 },
    },
    {
      id: 'tealorange',
      name: '电影青橙',
      desc: '冷暖反差质感',
      patch: { smooth: 20, contrast: 20, highlights: -18, shadows: 14, temp: -6, clarity: 22, vibrance: 18, vignette: 28, sharpen: 20, hsl: { orange: { h: -4, s: 18, l: 8 }, blue: { h: -18, s: 22, l: -10 }, cyan: { h: -10, s: 18, l: -6 } } },
    },
    {
      id: 'hongkong',
      name: '复古港风',
      desc: '暖黄胶片暗角',
      patch: { smooth: 28, temp: 22, tint: 10, contrast: 16, highlights: -20, blacks: -12, saturation: 8, grain: 30, vignette: 35 },
    },
    {
      id: 'bw',
      name: '黑白质感',
      desc: '高反差人像银盐',
      patch: { smooth: 30, clarity: 34, contrast: 28, highlights: -16, shadows: 14, blacks: -10, saturation: -100, grain: 26, vignette: 22, sharpen: 25 },
    },
  ];

  function clamp(v, lo = 0, hi = 255) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // RGB (0..255) -> HSL (h: 0..360, s: 0..1, l: 0..1)
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) * 0.5;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    return [h, s, l];
  }

  function hueToRgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    h /= 360;
    if (s <= 0) {
      const v = Math.round(clamp(l * 255));
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      Math.round(clamp(hueToRgb(p, q, h + 1 / 3) * 255)),
      Math.round(clamp(hueToRgb(p, q, h) * 255)),
      Math.round(clamp(hueToRgb(p, q, h - 1 / 3) * 255)),
    ];
  }

  // Soft YCbCr skin probability mask (0..1)
  function computeSkinMask(data, w, h) {
    const len = w * h;
    const mask = new Float32Array(len);
    let skinSum = 0;
    for (let i = 0; i < len; i++) {
      const idx = i * 4;
      const r = data[idx], g = data[idx + 1], b = data[idx + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      // Smooth Gaussian-like skin ellipse in Cb-Cr plane
      const dcb = (cb - 109) / 18;
      const dcr = (cr - 151) / 17;
      let prob = Math.exp(-0.5 * (dcb * dcb + dcr * dcr));
      // Gate very dark/bright pixels
      const lumaGate = y < 35 ? y / 35 : (y > 246 ? (255 - y) / 9 : 1);
      // Warmth sanity check (skin typically has r >= g - 8)
      const warmGate = r + 6 >= g ? 1 : clamp((r + 18 - g) / 12, 0, 1);
      prob *= lumaGate * warmGate;
      if (prob < 0.08) prob = 0;
      mask[i] = prob;
      skinSum += prob;
    }
    return { mask, coverage: skinSum / len };
  }

  // Separable fast box blur on RGBA Float/Uint8Clamped buffer
  function boxBlurRGBA(src, w, h, radius) {
    if (radius <= 0) return new Uint8ClampedArray(src);
    const r = Math.max(1, Math.min(20, Math.round(radius)));
    const tmp = new Float32Array(src.length);
    const out = new Uint8ClampedArray(src.length);
    const inv = 1 / (r * 2 + 1);

    // Horizontal pass
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sr = 0, sg = 0, sb = 0;
      for (let x = -r; x <= r; x++) {
        const cx = x < 0 ? 0 : (x >= w ? w - 1 : x);
        const i = (row + cx) * 4;
        sr += src[i]; sg += src[i + 1]; sb += src[i + 2];
      }
      for (let x = 0; x < w; x++) {
        const oi = (row + x) * 4;
        tmp[oi] = sr * inv;
        tmp[oi + 1] = sg * inv;
        tmp[oi + 2] = sb * inv;
        tmp[oi + 3] = 255;

        const addX = x + r + 1 >= w ? w - 1 : x + r + 1;
        const subX = x - r < 0 ? 0 : x - r;
        const ai = (row + addX) * 4;
        const si = (row + subX) * 4;
        sr += src[ai] - src[si];
        sg += src[ai + 1] - src[si + 1];
        sb += src[ai + 2] - src[si + 2];
      }
    }

    // Vertical pass
    for (let x = 0; x < w; x++) {
      let sr = 0, sg = 0, sb = 0;
      for (let y = -r; y <= r; y++) {
        const cy = y < 0 ? 0 : (y >= h ? h - 1 : y);
        const i = (cy * w + x) * 4;
        sr += tmp[i]; sg += tmp[i + 1]; sb += tmp[i + 2];
      }
      for (let y = 0; y < h; y++) {
        const oi = (y * w + x) * 4;
        out[oi] = sr * inv;
        out[oi + 1] = sg * inv;
        out[oi + 2] = sb * inv;
        out[oi + 3] = 255;

        const addY = y + r + 1 >= h ? h - 1 : y + r + 1;
        const subY = y - r < 0 ? 0 : y - r;
        const ai = (addY * w + x) * 4;
        const si = (subY * w + x) * 4;
        sr += tmp[ai] - tmp[si];
        sg += tmp[ai + 1] - tmp[si + 1];
        sb += tmp[ai + 2] - tmp[si + 2];
      }
    }
    return out;
  }

  function hasActiveHsl(hsl) {
    if (!hsl) return false;
    for (const b of HSL_BANDS) {
      const v = hsl[b.key];
      if (v && (v.h || v.s || v.l)) return true;
    }
    return false;
  }

  function applyHslAdjust(r, g, b, hsl) {
    let [h, s, l] = rgbToHsl(r, g, b);
    let dh = 0, ds = 0, dl = 0;
    for (const band of HSL_BANDS) {
      const cfg = hsl[band.key];
      if (!cfg || (!cfg.h && !cfg.s && !cfg.l)) continue;
      let diff = Math.abs(h - band.hue);
      if (diff > 180) diff = 360 - diff;
      const weight = diff < 45 ? Math.cos((diff / 45) * (Math.PI * 0.5)) : 0;
      if (weight > 0) {
        const w2 = weight * weight;
        dh += cfg.h * 0.35 * w2;
        ds += (cfg.s / 100) * w2;
        dl += (cfg.l / 100) * 0.45 * w2;
      }
    }
    h += dh;
    s = clamp(s + s * ds, 0, 1);
    l = clamp(l + dl * (1 - Math.abs(l - 0.5)), 0, 1);
    return hslToRgb(h, s, l);
  }

  // Parse Adobe / Iridas .cube 3D LUT file
  function parseCubeLUT(text, fallbackName = 'Custom LUT') {
    const lines = text.split(/\r?\n/);
    let size = 0;
    let title = fallbackName;
    let domMin = [0, 0, 0];
    let domMax = [1, 1, 1];
    const values = [];

    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('TITLE')) {
        const m = line.match(/TITLE\s+"?([^"]+)"?/i);
        if (m) title = m[1].trim();
        continue;
      }
      if (line.startsWith('LUT_3D_SIZE')) {
        size = parseInt(line.split(/\s+/)[1], 10);
        continue;
      }
      if (line.startsWith('DOMAIN_MIN')) {
        domMin = line.split(/\s+/).slice(1, 4).map(Number);
        continue;
      }
      if (line.startsWith('DOMAIN_MAX')) {
        domMax = line.split(/\s+/).slice(1, 4).map(Number);
        continue;
      }
      if (/^[A-Za-z_]/.test(line)) continue;
      const parts = line.split(/\s+/);
      if (parts.length >= 3) {
        const r = Number(parts[0]), g = Number(parts[1]), b = Number(parts[2]);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          values.push(r, g, b);
        }
      }
    }

    if (!size || values.length < size * size * size * 3) {
      throw new Error(`无效的 .cube 文件 (LUT_3D_SIZE=${size}, 采样点=${Math.floor(values.length / 3)})`);
    }

    return {
      title,
      size,
      domMin,
      domMax,
      data: new Float32Array(values.slice(0, size * size * size * 3)),
    };
  }

  // Trilinear 3D LUT lookup (RGB in 0..255)
  function applyCubeLUT(r, g, b, lut) {
    const n = lut.size;
    const d = lut.data;
    const [mnR, mnG, mnB] = lut.domMin;
    const [mxR, mxG, mxB] = lut.domMax;

    const nr = clamp((r / 255 - mnR) / (mxR - mnR || 1), 0, 1) * (n - 1);
    const ng = clamp((g / 255 - mnG) / (mxG - mnG || 1), 0, 1) * (n - 1);
    const nb = clamp((b / 255 - mnB) / (mxB - mnB || 1), 0, 1) * (n - 1);

    const r0 = Math.floor(nr), r1 = Math.min(n - 1, r0 + 1), fr = nr - r0;
    const g0 = Math.floor(ng), g1 = Math.min(n - 1, g0 + 1), fg = ng - g0;
    const b0 = Math.floor(nb), b1 = Math.min(n - 1, b0 + 1), fb = nb - b0;

    const idx = (ri, gi, bi) => ((bi * n + gi) * n + ri) * 3;
    const lerp = (a, c, t) => a + (c - a) * t;

    const i000 = idx(r0, g0, b0), i100 = idx(r1, g0, b0);
    const i010 = idx(r0, g1, b0), i110 = idx(r1, g1, b0);
    const i001 = idx(r0, g0, b1), i101 = idx(r1, g0, b1);
    const i011 = idx(r0, g1, b1), i111 = idx(r1, g1, b1);

    const sample = (ch) => {
      const c00 = lerp(d[i000 + ch], d[i100 + ch], fr);
      const c10 = lerp(d[i010 + ch], d[i110 + ch], fr);
      const c01 = lerp(d[i001 + ch], d[i101 + ch], fr);
      const c11 = lerp(d[i011 + ch], d[i111 + ch], fr);
      const c0 = lerp(c00, c10, fg);
      const c1 = lerp(c01, c11, fg);
      return clamp(lerp(c0, c1, fb) * 255);
    };

    return [sample(0), sample(1), sample(2)];
  }

  // Parse Adobe Lightroom / Camera Raw .xmp preset
  function parseXmpPreset(text, fallbackName = 'XMP Preset') {
    const patch = {};
    const numAttr = (key) => {
      const re = new RegExp(`crs:${key}\\s*=\\s*"([+-]?\\d+(?:\\.\\d+)?)"`, 'i');
      const m = text.match(re);
      if (m) return parseFloat(m[1]);
      const reTag = new RegExp(`<crs:${key}>\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*</crs:${key}>`, 'i');
      const mt = text.match(reTag);
      return mt ? parseFloat(mt[1]) : null;
    };
    const clampRange = (v, lo, hi) => Math.round(clamp(v, lo, hi));

    const exp = numAttr('Exposure2012');
    if (exp !== null) patch.exposure = clampRange(exp * 35, -100, 100);
    const contrast = numAttr('Contrast2012');
    if (contrast !== null) patch.contrast = clampRange(contrast, -100, 100);
    const highlights = numAttr('Highlights2012');
    if (highlights !== null) patch.highlights = clampRange(highlights, -100, 100);
    const shadows = numAttr('Shadows2012');
    if (shadows !== null) patch.shadows = clampRange(shadows, -100, 100);
    const whites = numAttr('Whites2012');
    if (whites !== null) patch.whites = clampRange(whites, -100, 100);
    const blacks = numAttr('Blacks2012');
    if (blacks !== null) patch.blacks = clampRange(blacks, -100, 100);
    const temp = numAttr('IncrementalTemperature') ?? numAttr('Temperature');
    if (temp !== null) {
      patch.temp = temp > 200 ? clampRange((temp - 5500) / 35, -100, 100) : clampRange(temp, -100, 100);
    }
    const tint = numAttr('IncrementalTint') ?? numAttr('Tint');
    if (tint !== null) patch.tint = clampRange(tint, -100, 100);
    const vibrance = numAttr('Vibrance');
    if (vibrance !== null) patch.vibrance = clampRange(vibrance, -100, 100);
    const saturation = numAttr('Saturation');
    if (saturation !== null) patch.saturation = clampRange(saturation, -100, 100);
    const clarity = numAttr('Clarity2012');
    if (clarity !== null) patch.clarity = clampRange(clarity, -50, 100);
    const sharp = numAttr('Sharpness');
    if (sharp !== null) patch.sharpen = clampRange(sharp, 0, 100);
    const grain = numAttr('GrainAmount');
    if (grain !== null) patch.grain = clampRange(grain, 0, 100);
    const vig = numAttr('PostCropVignetteAmount');
    if (vig !== null && vig < 0) patch.vignette = clampRange(-vig, 0, 100);

    const hslMap = { Red: 'red', Orange: 'orange', Yellow: 'yellow', Green: 'green', Aqua: 'cyan', Blue: 'blue', Purple: 'purple' };
    const hsl = {};
    for (const [xmpColor, band] of Object.entries(hslMap)) {
      const h = numAttr(`HueAdjustment${xmpColor}`);
      const s = numAttr(`SaturationAdjustment${xmpColor}`);
      const l = numAttr(`LuminanceAdjustment${xmpColor}`);
      if (h !== null || s !== null || l !== null) {
        hsl[band] = { h: clampRange(h || 0, -100, 100), s: clampRange(s || 0, -100, 100), l: clampRange(l || 0, -100, 100) };
      }
    }
    if (Object.keys(hsl).length) patch.hsl = hsl;

    const titleMatch = text.match(/<crs:Name>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i);
    return {
      name: titleMatch ? titleMatch[1].trim() : fallbackName,
      desc: 'XMP 预设',
      format: 'XMP',
      patch,
    };
  }

  // Parse native or generic JSON preset
  function parseJsonPreset(text, fallbackName = 'JSON Preset') {
    const obj = JSON.parse(text);
    const raw = obj.params || obj.patch || obj.values || obj;
    const patch = {};
    const aliases = {
      smooth: ['smooth', 'skinSmooth', '磨皮'],
      evenness: ['evenness', 'blemish', '匀肤', '祛瑕'],
      whiten: ['whiten', 'skinWhiten', '美白'],
      rosy: ['rosy', 'ruddy', '红润'],
      antiShine: ['antiShine', 'deShine', '去油光'],
      clarity: ['clarity', '清晰', '立体'],
      eyeBright: ['eyeBright', 'brightEye', '亮眼'],
      teethWhiten: ['teethWhiten', 'teeth', '牙齿美白'],
      darkCircle: ['darkCircle', '祛黑眼圈', '黑眼圈'],
      nasolabial: ['nasolabial', '祛法令纹', '法令纹'],
      lipTint: ['lipTint', '口红', '水润口红'],
      blush: ['blush', '腮红', '元气腮红'],
      bgBlur: ['bgBlur', 'bokeh', '背景虚化', '大光圈'],
      contour: ['contour', '立体修容', '修容'],
      eyebrowTint: ['eyebrowTint', '眉色加深', '眉色'],
      faceSlim: ['faceSlim', '瘦脸'],
      jawV: ['jawV', 'V脸下颌', 'V脸'],
      chinLen: ['chinLen', '下巴长短', '下巴'],
      forehead: ['forehead', '额头发际线', '额头'],
      headSmall: ['headSmall', '小头'],
      eyeScale: ['eyeScale', '大眼'],
      eyeDist: ['eyeDist', '眼距'],
      noseSlim: ['noseSlim', '瘦鼻翼', '瘦鼻'],
      noseLen: ['noseLen', '鼻长'],
      mouthScale: ['mouthScale', '嘴型大小', '嘴型'],
      smile: ['smile', '微笑嘴角', '微笑'],
      bodySlim: ['bodySlim', '全身瘦身', '瘦身'],
      waistSlim: ['waistSlim', '纤腰收腹', '纤腰'],
      legLength: ['legLength', '长腿拉伸', '长腿'],
      temp: ['temp', 'temperature', '色温'],
      tint: ['tint', '色调'],
      exposure: ['exposure', '曝光'],
      contrast: ['contrast', '对比度'],
      highlights: ['highlights', '高光'],
      shadows: ['shadows', '阴影'],
      whites: ['whites', '白色'],
      blacks: ['blacks', '黑色'],
      vibrance: ['vibrance', '自然饱和度'],
      saturation: ['saturation', '饱和度'],
      sharpen: ['sharpen', 'sharpness', '锐化'],
      grain: ['grain', '颗粒'],
      vignette: ['vignette', '暗角'],
    };
    for (const [key, names] of Object.entries(aliases)) {
      for (const n of names) {
        if (typeof raw[n] === 'number' && Number.isFinite(raw[n])) {
          patch[key] = raw[n];
          break;
        }
      }
    }
    if (raw.hsl && typeof raw.hsl === 'object') patch.hsl = raw.hsl;
    return {
      name: obj.name || fallbackName,
      desc: obj.desc || 'JSON 预设',
      format: 'JSON',
      patch,
    };
  }

  function makeImageData(data, w, h) {
    if (typeof ImageData !== 'undefined') return new ImageData(data, w, h);
    return { data, width: w, height: h };
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Estimate initial normalized facial/body landmarks from a skin mask
  function estimateInitialLandmarks(skinMask, w, h) {
    const def = createDefaultLandmarks();
    if (!skinMask || !w || !h) return def;

    // Aggregate row-wise skin mass in the upper 62% of the image
    const upperH = Math.max(1, Math.floor(h * 0.62));
    const rowSum = new Float32Array(upperH);
    const rowXSum = new Float32Array(upperH);
    let totalUpper = 0;
    for (let y = 0; y < upperH; y++) {
      let s = 0, sx = 0;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const m = skinMask[row + x];
        if (m > 0.28) {
          s += m;
          sx += m * x;
        }
      }
      rowSum[y] = s;
      rowXSum[y] = sx;
      totalUpper += s;
    }

    const upperArea = w * upperH;
    if (totalUpper / upperArea < 0.03) return def;

    // Find peak skin row (likely cheeks/mid-face)
    let peakY = Math.floor(upperH * 0.55);
    let peakVal = 0;
    for (let y = Math.floor(h * 0.1); y < upperH; y++) {
      if (rowSum[y] > peakVal) {
        peakVal = rowSum[y];
        peakY = y;
      }
    }
    if (peakVal < w * 0.05) return def;

    // Expand upward and downward while row width stays reasonably close to face width
    const thresh = peakVal * 0.35;
    let topY = peakY;
    while (topY > 0 && rowSum[topY] >= thresh) topY--;
    let botY = peakY;
    while (botY < upperH - 1 && rowSum[botY] >= thresh) botY++;

    // Detect neck narrowing if botY drifted down into torso
    let minNeckY = botY;
    let minNeckVal = peakVal;
    for (let y = peakY; y < botY; y++) {
      if (rowSum[y] < minNeckVal) {
        minNeckVal = rowSum[y];
        minNeckY = y;
      }
    }
    if (minNeckVal < peakVal * 0.72 && minNeckY > peakY + h * 0.05) {
      botY = minNeckY;
    }

    const faceCY = ((topY + botY) * 0.5) / h;
    let sumX = 0, sumW = 0;
    for (let y = topY; y <= botY; y++) {
      sumX += rowXSum[y];
      sumW += rowSum[y];
    }
    const faceCX = sumW > 0 ? (sumX / sumW) / w : 0.5;
    const estRy = clamp(((botY - topY) * 0.5) / h, 0.08, 0.28);
    const estRx = clamp((peakVal * 0.58) / w, 0.07, 0.28);

    // If very close to built-in portrait sample, keep exact curated anchors
    if (Math.abs(faceCX - 0.5) < 0.045 && Math.abs(faceCY - 0.39) < 0.05 && Math.abs(estRy - 0.169) < 0.045) {
      return def;
    }

    const eyeY = clamp(faceCY - estRy * 0.095, 0.06, 0.85);
    const eyeHalfSpan = estRx * 0.455;
    return {
      faceCenter: { x: clamp(faceCX, 0.15, 0.85), y: clamp(faceCY, 0.12, 0.75) },
      faceRadius: { x: estRx, y: estRy },
      leftEye: { x: clamp(faceCX - eyeHalfSpan, 0.05, 0.95), y: eyeY },
      rightEye: { x: clamp(faceCX + eyeHalfSpan, 0.05, 0.95), y: eyeY },
      noseTip: { x: clamp(faceCX, 0.05, 0.95), y: clamp(faceCY + estRy * 0.25, 0.08, 0.9) },
      mouth: { x: clamp(faceCX, 0.05, 0.95), y: clamp(faceCY + estRy * 0.59, 0.1, 0.92) },
      chin: { x: clamp(faceCX, 0.05, 0.95), y: clamp(faceCY + estRy * 0.99, 0.15, 0.96) },
      foreheadY: clamp(faceCY - estRy * 0.86, 0.04, 0.7),
      waistCenter: { x: clamp(faceCX, 0.2, 0.8), y: clamp(faceCY + estRy * 1.95, 0.45, 0.88) },
      waistHalfW: clamp(estRx * 1.45, 0.12, 0.38),
      hipY: clamp(faceCY + estRy * 2.3, 0.55, 0.92),
      ankleY: 0.97,
    };
  }

  // Apply a single freehand liquify stroke into warpGrid using inverse-warp displacement
  function applyLiquifyStroke(warpGrid, tool, u0, v0, u1, v1, radiusNorm, strength) {
    if (!warpGrid || !warpGrid.du || !warpGrid.dv) return warpGrid;
    const gw = warpGrid.w || WARP_GRID_W;
    const gh = warpGrid.h || WARP_GRID_H;
    const du = warpGrid.du;
    const dv = warpGrid.dv;

    const r = Math.max(0.005, radiusNorm || 0.06);
    const r2 = r * r;
    const s = clamp(strength ?? 0.5, 0.01, 1);
    const cx = tool === 'push' ? u0 : u1;
    const cy = tool === 'push' ? v0 : v1;
    const dx = u1 - u0;
    const dy = v1 - v0;
    const maxDisp = 0.38;

    const gx0 = Math.max(0, Math.floor((cx - r) * (gw - 1)));
    const gx1 = Math.min(gw - 1, Math.ceil((cx + r) * (gw - 1)));
    const gy0 = Math.max(0, Math.floor((cy - r) * (gh - 1)));
    const gy1 = Math.min(gh - 1, Math.ceil((cy + r) * (gh - 1)));

    let modified = false;
    for (let gy = gy0; gy <= gy1; gy++) {
      const v = gy / (gh - 1);
      const oy = v - cy;
      const row = gy * gw;
      for (let gx = gx0; gx <= gx1; gx++) {
        const u = gx / (gw - 1);
        const ox = u - cx;
        const d2 = ox * ox + oy * oy;
        if (d2 >= r2) continue;
        const t = 1 - d2 / r2;
        const fall = t * t;
        const idx = row + gx;

        if (tool === 'push') {
          if (Math.abs(dx) < 1e-7 && Math.abs(dy) < 1e-7) continue;
          const k = fall * s * 0.9;
          du[idx] = clamp(du[idx] - dx * k, -maxDisp, maxDisp);
          dv[idx] = clamp(dv[idx] - dy * k, -maxDisp, maxDisp);
          modified = true;
        } else if (tool === 'bloat') {
          // Inverse warp pulls sample coords inward toward center -> enlarges visual region
          const k = fall * s * 0.09;
          du[idx] = clamp(du[idx] - ox * k, -maxDisp, maxDisp);
          dv[idx] = clamp(dv[idx] - oy * k, -maxDisp, maxDisp);
          modified = true;
        } else if (tool === 'pinch') {
          // Inverse warp pushes sample coords outward from center -> shrinks visual region
          const k = fall * s * 0.09;
          du[idx] = clamp(du[idx] + ox * k, -maxDisp, maxDisp);
          dv[idx] = clamp(dv[idx] + oy * k, -maxDisp, maxDisp);
          modified = true;
        } else if (tool === 'reconstruct') {
          const keep = 1 - fall * s * 0.28;
          du[idx] *= keep;
          dv[idx] *= keep;
          if (Math.abs(du[idx]) < 1e-6) du[idx] = 0;
          if (Math.abs(dv[idx]) < 1e-6) dv[idx] = 0;
          modified = true;
        }
      }
    }

    if (modified) {
      warpGrid.dirty = true;
    }
    return warpGrid;
  }

  // Combine parametric face/feature/body reshape sliders + freehand warpGrid without losing freehand strokes
  function buildCombinedWarpGrid(params, landmarks) {
    const lm = landmarks || params?.landmarks || createDefaultLandmarks();
    const gw = params?.warpGrid?.w || WARP_GRID_W;
    const gh = params?.warpGrid?.h || WARP_GRID_H;
    const len = gw * gh;

    const du = new Float32Array(len);
    const dv = new Float32Array(len);
    const hasFreehand = Boolean(params?.warpGrid?.dirty && params.warpGrid.du && params.warpGrid.dv);
    if (hasFreehand) {
      du.set(params.warpGrid.du);
      dv.set(params.warpGrid.dv);
    }

    const faceSlim = (params?.faceSlim || 0) / 100;
    const jawV = (params?.jawV || 0) / 100;
    const chinLen = (params?.chinLen || 0) / 100;
    const forehead = (params?.forehead || 0) / 100;
    const headSmall = (params?.headSmall || 0) / 100;
    const eyeScale = (params?.eyeScale || 0) / 100;
    const eyeDist = (params?.eyeDist || 0) / 100;
    const noseSlim = (params?.noseSlim || 0) / 100;
    const noseLen = (params?.noseLen || 0) / 100;
    const mouthScale = (params?.mouthScale || 0) / 100;
    const smile = (params?.smile || 0) / 100;
    const bodySlim = (params?.bodySlim || 0) / 100;
    const waistSlim = (params?.waistSlim || 0) / 100;
    const legLength = (params?.legLength || 0) / 100;

    const anyParam =
      faceSlim || jawV || chinLen || forehead || headSmall ||
      eyeScale || eyeDist || noseSlim || noseLen || mouthScale || smile ||
      bodySlim || waistSlim || legLength;

    if (!anyParam && !hasFreehand) {
      return { w: gw, h: gh, du, dv, dirty: false };
    }

    if (anyParam) {
      const fcX = lm.faceCenter.x, fcY = lm.faceCenter.y;
      const rx = Math.max(0.05, lm.faceRadius.x);
      const ry = Math.max(0.05, lm.faceRadius.y);
      const leX = lm.leftEye.x, leY = lm.leftEye.y;
      const reX = lm.rightEye.x, reY = lm.rightEye.y;
      const eyeR = Math.max(0.035, Math.hypot(reX - leX, reY - leY) * 0.42);
      const ntX = lm.noseTip.x, ntY = lm.noseTip.y;
      const mX = lm.mouth.x, mY = lm.mouth.y;
      const cX = lm.chin.x, cY = lm.chin.y;
      const fhY = lm.foreheadY;
      const wcX = lm.waistCenter.x, wcY = lm.waistCenter.y;
      const wHalf = Math.max(0.08, lm.waistHalfW);
      const hipY = lm.hipY;
      const ankleY = Math.max(hipY + 0.04, lm.ankleY);

      const cheekR = rx * 0.92;
      const jawR = rx * 0.85;
      const chinR = rx * 0.65;
      const foreheadR = rx * 1.15;
      const headR = Math.max(rx, ry) * 1.65;
      const noseR = rx * 0.36;
      const mouthR = rx * 0.44;
      const cornerOff = rx * 0.34;
      const cornerR = rx * 0.24;

      const radialWeight = (dx, dy, rad) => {
        const d2 = dx * dx + dy * dy;
        const r2 = rad * rad;
        if (d2 >= r2) return 0;
        const t = 1 - d2 / r2;
        return t * t;
      };

      const maxDisp = 0.38;
      for (let gy = 0; gy < gh; gy++) {
        const v = gy / (gh - 1);
        const row = gy * gw;

        // Precompute vertical-only bands for leg length & waist/body slimming
        let legDv = 0;
        if (legLength !== 0 && v > hipY - 0.04 && v < 1.0) {
          if (v <= ankleY) {
            const p = (v - hipY) / (ankleY - hipY);
            if (p > 0 && p < 1) {
              // Smoothly stretch vertical span between hipY and ankleY
              legDv = -Math.sin(p * Math.PI) * legLength * 0.085;
            }
          }
        }

        const waistVy = Math.abs(v - wcY);
        const waistVertW = waistSlim !== 0 && waistVy < 0.19 ? Math.pow(1 - waistVy / 0.19, 2) : 0;
        const bodyVertW = bodySlim !== 0 && v > cY + 0.02 ? smoothstep(cY + 0.02, cY + 0.14, v) : 0;

        for (let gx = 0; gx < gw; gx++) {
          const u = gx / (gw - 1);
          let ddu = 0;
          let ddv = legDv;

          // 1. Face slim (pull left/right cheeks inward -> push sample outward)
          if (faceSlim !== 0) {
            const cheekY = fcY + ry * 0.25;
            const lw = radialWeight(u - (fcX - rx * 0.85), v - cheekY, cheekR);
            const rw = radialWeight(u - (fcX + rx * 0.85), v - cheekY, cheekR);
            if (lw > 0) ddu -= faceSlim * 0.032 * lw;
            if (rw > 0) ddu += faceSlim * 0.032 * rw;
          }

          // 2. V-Jaw (tighten lower jawline inward toward chin)
          if (jawV !== 0) {
            const jawY = (mY + cY) * 0.5;
            const lw = radialWeight(u - (fcX - rx * 0.62), v - jawY, jawR);
            const rw = radialWeight(u - (fcX + rx * 0.62), v - jawY, jawR);
            if (lw > 0) ddu -= jawV * 0.034 * lw;
            if (rw > 0) ddu += jawV * 0.034 * rw;
          }

          // 3. Chin length (shift chin vertically; positive lengthens downward)
          if (chinLen !== 0) {
            const cw = radialWeight(u - cX, v - cY, chinR);
            if (cw > 0) ddv -= chinLen * 0.042 * cw;
          }

          // 4. Forehead hairline (positive expands forehead upward)
          if (forehead !== 0) {
            const fw = radialWeight(u - fcX, v - fhY, foreheadR);
            if (fw > 0) ddv += forehead * 0.036 * fw;
          }

          // 5. Small head (radial pinch around faceCenter)
          if (headSmall !== 0) {
            const hw = radialWeight(u - fcX, v - fcY, headR);
            if (hw > 0) {
              ddu += (u - fcX) * headSmall * 0.16 * hw;
              ddv += (v - fcY) * headSmall * 0.16 * hw;
            }
          }

          // 6. Eye scale (positive enlarges eyes -> inverse warp pulls sample inward)
          if (eyeScale !== 0) {
            const lew = radialWeight(u - leX, v - leY, eyeR);
            if (lew > 0) {
              ddu -= (u - leX) * eyeScale * 0.24 * lew;
              ddv -= (v - leY) * eyeScale * 0.24 * lew;
            }
            const rew = radialWeight(u - reX, v - reY, eyeR);
            if (rew > 0) {
              ddu -= (u - reX) * eyeScale * 0.24 * rew;
              ddv -= (v - reY) * eyeScale * 0.24 * rew;
            }
          }

          // 7. Eye distance (positive widens distance between eyes)
          if (eyeDist !== 0) {
            const lew = radialWeight(u - leX, v - leY, eyeR * 1.15);
            if (lew > 0) ddu += eyeDist * 0.024 * lew;
            const rew = radialWeight(u - reX, v - reY, eyeR * 1.15);
            if (rew > 0) ddu -= eyeDist * 0.024 * rew;
          }

          // 8. Nose slim (narrow sides of nose wing near noseTip)
          if (noseSlim !== 0) {
            const nw = radialWeight(u - ntX, v - ntY, noseR);
            if (nw > 0) {
              ddu += (u - ntX) * noseSlim * 0.28 * nw;
            }
          }

          // 9. Nose length (positive lengthens nose downward)
          if (noseLen !== 0) {
            const nw = radialWeight(u - ntX, v - ntY, noseR * 1.3);
            if (nw > 0) ddv -= noseLen * 0.032 * nw;
          }

          // 10. Mouth scale (positive enlarges mouth)
          if (mouthScale !== 0) {
            const mw = radialWeight(u - mX, v - mY, mouthR);
            if (mw > 0) {
              ddu -= (u - mX) * mouthScale * 0.22 * mw;
              ddv -= (v - mY) * mouthScale * 0.22 * mw;
            }
          }

          // 11. Smile (lift mouth corners upward -> positive dv samples from slightly below)
          if (smile !== 0) {
            const lcw = radialWeight(u - (mX - cornerOff), v - mY, cornerR);
            const rcw = radialWeight(u - (mX + cornerOff), v - mY, cornerR);
            if (lcw > 0) ddv += smile * 0.024 * lcw;
            if (rcw > 0) ddv += smile * 0.024 * rcw;
          }

          // 12. Body slim (gentle horizontal squeeze across torso)
          if (bodyVertW > 0) {
            const dx = u - wcX;
            const span = wHalf * 1.7;
            if (Math.abs(dx) < span) {
              const bw = Math.pow(1 - Math.abs(dx) / span, 1.8) * bodyVertW;
              ddu += dx * bodySlim * 0.16 * bw;
            }
          }

          // 13. Waist slim (localized horizontal squeeze around waistCenter)
          if (waistVertW > 0) {
            const dx = u - wcX;
            const span = wHalf * 1.45;
            if (Math.abs(dx) < span) {
              const ww = Math.pow(1 - Math.abs(dx) / span, 2) * waistVertW;
              ddu += dx * waistSlim * 0.26 * ww;
            }
          }

          if (ddu !== 0 || ddv !== 0) {
            const idx = row + gx;
            du[idx] = clamp(du[idx] + ddu, -maxDisp, maxDisp);
            dv[idx] = clamp(dv[idx] + ddv, -maxDisp, maxDisp);
          }
        }
      }
    }

    return { w: gw, h: gh, du, dv, dirty: true };
  }

  // Hole-free inverse bilinear image resampling driven by warpGrid
  function warpImageBilinear(srcData, w, h, warpGrid) {
    if (!warpGrid || !warpGrid.dirty || !warpGrid.du || !warpGrid.dv) return srcData;
    const gw = warpGrid.w || WARP_GRID_W;
    const gh = warpGrid.h || WARP_GRID_H;
    const du = warpGrid.du;
    const dv = warpGrid.dv;

    const out = new Uint8ClampedArray(srcData.length);
    const wm1 = Math.max(1, w - 1);
    const hm1 = Math.max(1, h - 1);
    const gwm1 = gw - 1;
    const ghm1 = gh - 1;

    for (let y = 0; y < h; y++) {
      const v = y / hm1;
      const gyf = v * ghm1;
      const gy0 = Math.floor(gyf);
      const gy1 = gy0 < ghm1 ? gy0 + 1 : ghm1;
      const fgy = gyf - gy0;
      const row0 = gy0 * gw;
      const row1 = gy1 * gw;
      const dstRow = y * w;

      for (let x = 0; x < w; x++) {
        const u = x / wm1;
        const gxf = u * gwm1;
        const gx0 = Math.floor(gxf);
        const gx1 = gx0 < gwm1 ? gx0 + 1 : gwm1;
        const fgx = gxf - gx0;

        const i00 = row0 + gx0, i10 = row0 + gx1;
        const i01 = row1 + gx0, i11 = row1 + gx1;

        const w00 = (1 - fgx) * (1 - fgy);
        const w10 = fgx * (1 - fgy);
        const w01 = (1 - fgx) * fgy;
        const w11 = fgx * fgy;

        const ddu = du[i00] * w00 + du[i10] * w10 + du[i01] * w01 + du[i11] * w11;
        const ddv = dv[i00] * w00 + dv[i10] * w10 + dv[i01] * w01 + dv[i11] * w11;

        const sx = clamp((u + ddu) * wm1, 0, wm1);
        const sy = clamp((v + ddv) * hm1, 0, hm1);
        const x0 = Math.floor(sx), x1 = x0 < wm1 ? x0 + 1 : wm1, fx = sx - x0;
        const y0 = Math.floor(sy), y1 = y0 < hm1 ? y0 + 1 : hm1, fy = sy - y0;

        const s00 = (y0 * w + x0) * 4;
        const s10 = (y0 * w + x1) * 4;
        const s01 = (y1 * w + x0) * 4;
        const s11 = (y1 * w + x1) * 4;

        const sw00 = (1 - fx) * (1 - fy);
        const sw10 = fx * (1 - fy);
        const sw01 = (1 - fx) * fy;
        const sw11 = fx * fy;

        const oi = (dstRow + x) * 4;
        out[oi] = srcData[s00] * sw00 + srcData[s10] * sw10 + srcData[s01] * sw01 + srcData[s11] * sw11;
        out[oi + 1] = srcData[s00 + 1] * sw00 + srcData[s10 + 1] * sw10 + srcData[s01 + 1] * sw01 + srcData[s11 + 1] * sw11;
        out[oi + 2] = srcData[s00 + 2] * sw00 + srcData[s10 + 2] * sw10 + srcData[s01 + 2] * sw01 + srcData[s11 + 2] * sw11;
        out[oi + 3] = 255;
      }
    }
    return out;
  }

  // Spot healing (16-angle outer-ring Shepard interpolation), clone stamp (luminance gain match), and local brighten
  function applyHealAndBrightStrokes(srcData, w, h, healStrokes, brightStrokes) {
    const hasHeal = Array.isArray(healStrokes) && healStrokes.length > 0;
    const hasBright = Array.isArray(brightStrokes) && brightStrokes.length > 0;
    if (!hasHeal && !hasBright) return srcData;

    const out = new Uint8ClampedArray(srcData);
    const minDim = Math.min(w, h);
    const sampleCount = 16;
    const ringCos = new Float32Array(sampleCount);
    const ringSin = new Float32Array(sampleCount);
    for (let k = 0; k < sampleCount; k++) {
      const ang = (k / sampleCount) * Math.PI * 2;
      ringCos[k] = Math.cos(ang);
      ringSin[k] = Math.sin(ang);
    }

    if (hasHeal) {
      for (const st of healStrokes) {
        if (!st) continue;
        const cx = st.u * w;
        const cy = st.v * h;
        const rad = Math.max(2, (st.r || 0.03) * minDim);
        const rad2 = rad * rad;
        const strength = clamp(st.strength ?? 0.9, 0.05, 1);

        const x0 = Math.max(0, Math.floor(cx - rad));
        const x1 = Math.min(w - 1, Math.ceil(cx + rad));
        const y0 = Math.max(0, Math.floor(cy - rad));
        const y1 = Math.min(h - 1, Math.ceil(cy + rad));

        if (st.type === 'clone' && typeof st.srcU === 'number' && typeof st.srcV === 'number') {
          const ox = Math.round((st.srcU - st.u) * w);
          const oy = Math.round((st.srcV - st.v) * h);
          const ringR = rad * 1.15;
          let tgtLumSum = 0, srcLumSum = 0, cnt = 0;
          for (let k = 0; k < sampleCount; k++) {
            const tx = clamp(Math.round(cx + ringCos[k] * ringR), 0, w - 1);
            const ty = clamp(Math.round(cy + ringSin[k] * ringR), 0, h - 1);
            const sx = clamp(tx + ox, 0, w - 1);
            const sy = clamp(ty + oy, 0, h - 1);
            const ti = (ty * w + tx) * 4;
            const si = (sy * w + sx) * 4;
            tgtLumSum += 0.299 * out[ti] + 0.587 * out[ti + 1] + 0.114 * out[ti + 2];
            srcLumSum += 0.299 * out[si] + 0.587 * out[si + 1] + 0.114 * out[si + 2];
            cnt++;
          }
          const gain = cnt > 0 && srcLumSum > 1 ? clamp(tgtLumSum / srcLumSum, 0.72, 1.38) : 1;
          const snap = new Uint8ClampedArray(out);

          for (let y = y0; y <= y1; y++) {
            const dy = y - cy;
            for (let x = x0; x <= x1; x++) {
              const dx = x - cx;
              const d2 = dx * dx + dy * dy;
              if (d2 >= rad2) continue;
              const d = Math.sqrt(d2);
              const t = 1 - d / rad;
              const mix = t * t * (3 - 2 * t) * strength;
              const sx = clamp(x + ox, 0, w - 1);
              const sy = clamp(y + oy, 0, h - 1);
              const oi = (y * w + x) * 4;
              const si = (sy * w + sx) * 4;
              const cr = clamp(snap[si] * gain);
              const cg = clamp(snap[si + 1] * gain);
              const cb = clamp(snap[si + 2] * gain);
              out[oi] = out[oi] * (1 - mix) + cr * mix;
              out[oi + 1] = out[oi + 1] * (1 - mix) + cg * mix;
              out[oi + 2] = out[oi + 2] * (1 - mix) + cb * mix;
            }
          }
        } else if (st.type === 'bgClean') {
          // Intelligent larger-object / stray-mark removal: 24-angle dual outer rings with median outlier rejection
          const cleanCount = 24;
          const rings = [rad * 1.18, rad * 1.52];
          const sxArr = new Float32Array(cleanCount * rings.length);
          const syArr = new Float32Array(cleanCount * rings.length);
          const srArr = new Float32Array(cleanCount * rings.length);
          const sgArr = new Float32Array(cleanCount * rings.length);
          const sbArr = new Float32Array(cleanCount * rings.length);
          const sLum = new Float32Array(cleanCount * rings.length);
          const sKeep = new Float32Array(cleanCount * rings.length);
          let totalS = 0;
          for (let ri = 0; ri < rings.length; ri++) {
            const rr = rings[ri];
            for (let k = 0; k < cleanCount; k++) {
              const ang = (k / cleanCount) * Math.PI * 2;
              const sx = clamp(Math.round(cx + Math.cos(ang) * rr), 0, w - 1);
              const sy = clamp(Math.round(cy + Math.sin(ang) * rr), 0, h - 1);
              const si = (sy * w + sx) * 4;
              const pIdx = ri * cleanCount + k;
              sxArr[pIdx] = sx;
              syArr[pIdx] = sy;
              srArr[pIdx] = out[si];
              sgArr[pIdx] = out[si + 1];
              sbArr[pIdx] = out[si + 2];
              sLum[pIdx] = 0.299 * out[si] + 0.587 * out[si + 1] + 0.114 * out[si + 2];
              totalS++;
            }
          }
          const sortedLum = Array.from(sLum).sort((a, b) => a - b);
          const medLum = sortedLum[Math.floor(totalS * 0.5)];
          for (let p = 0; p < totalS; p++) {
            const dl = Math.abs(sLum[p] - medLum);
            sKeep[p] = dl > 28 ? 0.08 : (dl > 16 ? 0.45 : 1.0);
          }

          const coreR = rad * 0.62;
          const rimW = Math.max(1, rad - coreR);
          const effStrength = clamp(strength * 1.45, 0.25, 1.0);
          for (let y = y0; y <= y1; y++) {
            const dy = y - cy;
            for (let x = x0; x <= x1; x++) {
              const dx = x - cx;
              const d2 = dx * dx + dy * dy;
              if (d2 >= rad2) continue;
              const d = Math.sqrt(d2);
              const feather = d <= coreR ? 1.0 : (() => {
                const t = 1 - (d - coreR) / rimW;
                return t * t * (3 - 2 * t);
              })();
              const mix = feather * effStrength;

              let wSum = 0, sr = 0, sg = 0, sb = 0;
              for (let p = 0; p < totalS; p++) {
                const kx = x - sxArr[p];
                const ky = y - syArr[p];
                const invD = sKeep[p] / (kx * kx + ky * ky + 2.0);
                wSum += invD;
                sr += srArr[p] * invD;
                sg += sgArr[p] * invD;
                sb += sbArr[p] * invD;
              }
              sr /= wSum; sg /= wSum; sb /= wSum;

              // Subtle deterministic skin micro-grain so flat spots never look plastic
              const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
              const grain = (hash - Math.floor(hash) - 0.5) * 3.2;

              const oi = (y * w + x) * 4;
              const tr = clamp(sr + grain);
              const tg = clamp(sg + grain);
              const tb = clamp(sb + grain);
              out[oi] = out[oi] * (1 - mix) + tr * mix;
              out[oi + 1] = out[oi + 1] * (1 - mix) + tg * mix;
              out[oi + 2] = out[oi + 2] * (1 - mix) + tb * mix;
            }
          }
        } else {
          // Spot healing: 24-angle clean-skin outer ring with outlier rejection + flat-top core feather
          const healCount = 24;
          const ringR = rad * 1.22;
          const ringX = new Float32Array(healCount);
          const ringY = new Float32Array(healCount);
          const ringRCh = new Float32Array(healCount);
          const ringGCh = new Float32Array(healCount);
          const ringBCh = new Float32Array(healCount);
          const ringLum = new Float32Array(healCount);
          const ringWeight = new Float32Array(healCount);
          for (let k = 0; k < healCount; k++) {
            const ang = (k / healCount) * Math.PI * 2;
            const sx = clamp(Math.round(cx + Math.cos(ang) * ringR), 0, w - 1);
            const sy = clamp(Math.round(cy + Math.sin(ang) * ringR), 0, h - 1);
            ringX[k] = sx;
            ringY[k] = sy;
            const si = (sy * w + sx) * 4;
            ringRCh[k] = out[si];
            ringGCh[k] = out[si + 1];
            ringBCh[k] = out[si + 2];
            ringLum[k] = 0.299 * out[si] + 0.587 * out[si + 1] + 0.114 * out[si + 2];
          }
          // Filter out dark blemishes / red acne spots that happen to land on the outer ring
          const sortedLum = Array.from(ringLum).sort((a, b) => a - b);
          const medLum = sortedLum[Math.floor(healCount * 0.55)];
          for (let k = 0; k < healCount; k++) {
            const darkDrop = medLum - ringLum[k];
            ringWeight[k] = darkDrop > 20 ? 0.04 : (darkDrop > 10 ? 0.4 : 1.0);
          }

          const coreR = rad * 0.62;
          const rimW = Math.max(1, rad - coreR);
          // Even at default 65% strength slider, a single click cleanly erases blemishes across the core
          const effStrength = clamp(strength * 1.55, 0.35, 1.0);

          for (let y = y0; y <= y1; y++) {
            const dy = y - cy;
            for (let x = x0; x <= x1; x++) {
              const dx = x - cx;
              const d2 = dx * dx + dy * dy;
              if (d2 >= rad2) continue;
              const d = Math.sqrt(d2);
              const feather = d <= coreR ? 1.0 : (() => {
                const t = 1 - (d - coreR) / rimW;
                return t * t * (3 - 2 * t);
              })();
              const mix = feather * effStrength;

              let wSum = 0, sr = 0, sg = 0, sb = 0;
              for (let k = 0; k < healCount; k++) {
                const kx = x - ringX[k];
                const ky = y - ringY[k];
                const invD = ringWeight[k] / (kx * kx + ky * ky + 1.0);
                wSum += invD;
                sr += ringRCh[k] * invD;
                sg += ringGCh[k] * invD;
                sb += ringBCh[k] * invD;
              }
              sr /= wSum; sg /= wSum; sb /= wSum;

              // Deterministic subtle pore micro-grain (never copies neighboring blemishes)
              const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
              const grain = (hash - Math.floor(hash) - 0.5) * 3.0;

              const oi = (y * w + x) * 4;
              const tr = clamp(sr + grain);
              const tg = clamp(sg + grain);
              const tb = clamp(sb + grain);
              out[oi] = out[oi] * (1 - mix) + tr * mix;
              out[oi + 1] = out[oi + 1] * (1 - mix) + tg * mix;
              out[oi + 2] = out[oi + 2] * (1 - mix) + tb * mix;
            }
          }
        }
      }
    }

    if (hasBright) {
      for (const st of brightStrokes) {
        if (!st) continue;
        const cx = st.u * w;
        const cy = st.v * h;
        const rad = Math.max(2, (st.r || 0.03) * minDim);
        const rad2 = rad * rad;
        const strength = clamp(st.strength ?? 0.5, 0.05, 1);

        const x0 = Math.max(0, Math.floor(cx - rad));
        const x1 = Math.min(w - 1, Math.ceil(cx + rad));
        const y0 = Math.max(0, Math.floor(cy - rad));
        const y1 = Math.min(h - 1, Math.ceil(cy + rad));

        for (let y = y0; y <= y1; y++) {
          const dy = y - cy;
          for (let x = x0; x <= x1; x++) {
            const dx = x - cx;
            const d2 = dx * dx + dy * dy;
            if (d2 >= rad2) continue;
            const d = Math.sqrt(d2);
            const t = 1 - d / rad;
            const mix = t * t * (3 - 2 * t) * strength;
            const oi = (y * w + x) * 4;
            const lum = 0.299 * out[oi] + 0.587 * out[oi + 1] + 0.114 * out[oi + 2];
            const lift = 30 * mix * (1 - lum / 310);
            out[oi] = clamp(out[oi] + lift * 1.04);
            out[oi + 1] = clamp(out[oi + 1] + lift * 1.0);
            out[oi + 2] = clamp(out[oi + 2] + lift * 0.96);
          }
        }
      }
    }

    return out;
  }

  // Local smooth (edge-preserving) and local blur brush strokes
  function applyLocalStrokes(srcData, w, h, localStrokes) {
    if (!Array.isArray(localStrokes) || localStrokes.length === 0) return srcData;
    let hasSmooth = false;
    let hasBlur = false;
    for (let i = 0; i < localStrokes.length; i++) {
      const st = localStrokes[i];
      if (!st) continue;
      if (st.type === 'blur') hasBlur = true;
      else hasSmooth = true;
    }
    if (!hasSmooth && !hasBlur) return srcData;

    const minDim = Math.min(w, h);
    const smoothBuf = hasSmooth ? boxBlurRGBA(srcData, w, h, Math.max(2, Math.round(minDim * 0.011))) : null;
    const blurBuf = hasBlur ? boxBlurRGBA(srcData, w, h, Math.max(3, Math.round(minDim * 0.02))) : null;
    const out = new Uint8ClampedArray(srcData);

    for (const st of localStrokes) {
      if (!st) continue;
      const cx = st.u * w;
      const cy = st.v * h;
      const rad = Math.max(2, (st.r || 0.04) * minDim);
      const rad2 = rad * rad;
      const strength = clamp(st.strength ?? 0.65, 0.05, 1);
      const x0 = Math.max(0, Math.floor(cx - rad));
      const x1 = Math.min(w - 1, Math.ceil(cx + rad));
      const y0 = Math.max(0, Math.floor(cy - rad));
      const y1 = Math.min(h - 1, Math.ceil(cy + rad));
      const isBlur = st.type === 'blur';
      const refBuf = isBlur ? blurBuf : smoothBuf;
      if (!refBuf) continue;

      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rad2) continue;
          const d = Math.sqrt(d2);
          const t = 1 - d / rad;
          const feather = t * t * (3 - 2 * t);
          const oi = (y * w + x) * 4;
          const sr = out[oi], sg = out[oi + 1], sb = out[oi + 2];
          const br = refBuf[oi], bg = refBuf[oi + 1], bb = refBuf[oi + 2];
          if (isBlur) {
            const mix = feather * strength * 0.92;
            out[oi] = sr * (1 - mix) + br * mix;
            out[oi + 1] = sg * (1 - mix) + bg * mix;
            out[oi + 2] = sb * (1 - mix) + bb * mix;
          } else {
            const diff = (Math.abs(sr - br) + Math.abs(sg - bg) + Math.abs(sb - bb)) / 3;
            const edgeKeep = Math.exp(-(diff * diff) / (2 * 26 * 26));
            const mix = feather * edgeKeep * strength * 0.85;
            out[oi] = sr * (1 - mix) + br * mix;
            out[oi + 1] = sg * (1 - mix) + bg * mix;
            out[oi + 2] = sb * (1 - mix) + bb * mix;
          }
        }
      }
    }
    return out;
  }

  // Main pipeline: source ImageData -> destination ImageData
  function processImage(srcImageData, params, options = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const w = srcImageData.width;
    const h = srcImageData.height;
    const rawSrc = srcImageData.data;

    const { mask: rawSkinMask, coverage: skinCoverage } = options.cachedSkin || computeSkinMask(rawSrc, w, h);

    if (options.showSkinMask) {
      const outData = new Uint8ClampedArray(rawSrc.length);
      for (let i = 0; i < w * h; i++) {
        const idx = i * 4;
        const m = rawSkinMask[i];
        outData[idx] = clamp(rawSrc[idx] * (1 - m * 0.55) + 59 * m * 0.9);
        outData[idx + 1] = clamp(rawSrc[idx + 1] * (1 - m * 0.55) + 130 * m * 0.9);
        outData[idx + 2] = clamp(rawSrc[idx + 2] * (1 - m * 0.55) + 246 * m * 0.95);
        outData[idx + 3] = 255;
      }
      return {
        imageData: makeImageData(outData, w, h),
        skinCoverage,
        renderMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
      };
    }

    // Step A: Geometry warp FIRST so brush/healing coordinates always match visible screen position
    const activeWarp = hasActiveReshape(params);
    const combinedGrid = activeWarp ? buildCombinedWarpGrid(params, params.landmarks) : null;
    const warpedSrc = activeWarp ? warpImageBilinear(rawSrc, w, h, combinedGrid) : rawSrc;

    // Step B: Local healing/clone/bgClean/brighten strokes (applied in visible screen space)
    const healedSrc = applyHealAndBrightStrokes(warpedSrc, w, h, params.healStrokes, params.brightStrokes);

    // Step B.5: Local smooth / blur brush strokes (zero-cost bypass when empty)
    const src = applyLocalStrokes(healedSrc, w, h, params.localStrokes);

    // Recompute skin mask after warp so portrait sliders stay locked to deformed face contours
    const skinMask = activeWarp ? computeSkinMask(src, w, h).mask : rawSkinMask;
    const outData = new Uint8ClampedArray(src.length);

    const smoothAmt = (params.smooth || 0) / 100;
    const evenAmt = (params.evenness || 0) / 100;
    const whitenAmt = (params.whiten || 0) / 100;
    const rosyAmt = (params.rosy || 0) / 100;
    const antiShineAmt = (params.antiShine || 0) / 100;
    const clarityAmt = (params.clarity || 0) / 100;
    const eyeBrightAmt = (params.eyeBright || 0) / 100;
    const teethAmt = (params.teethWhiten || 0) / 100;
    const darkCircleAmt = (params.darkCircle || 0) / 100;
    const nasolabialAmt = (params.nasolabial || 0) / 100;
    const lipTintAmt = (params.lipTint || 0) / 100;
    const blushAmt = (params.blush || 0) / 100;
    const bgBlurAmt = (params.bgBlur || 0) / 100;
    const contourAmt = (params.contour || 0) / 100;
    const eyebrowTintAmt = (params.eyebrowTint || 0) / 100;
    const lm = params.landmarks || createDefaultLandmarks();

    const temp = (params.temp || 0) * 0.55;
    const tint = (params.tint || 0) * 0.45;
    const exposureMul = Math.pow(2, (params.exposure || 0) / 55);
    const contrastF = (params.contrast || 0) / 100;
    const highlightsAmt = (params.highlights || 0) / 100;
    const shadowsAmt = (params.shadows || 0) / 100;
    const whitesAmt = (params.whites || 0) / 100;
    const blacksAmt = (params.blacks || 0) / 100;
    const vibranceAmt = (params.vibrance || 0) / 100;
    const saturationAmt = (params.saturation || 0) / 100;
    const sharpenAmt = (params.sharpen || 0) / 100;
    const grainAmt = (params.grain || 0) / 100;
    const vignetteAmt = (params.vignette || 0) / 100;
    const useHsl = hasActiveHsl(params.hsl);
    const activeLut = options.lut || null;
    const lutAmt = clamp((params.lutStrength ?? 100) / 100, 0, 1);

    // Precompute tone curve LUTs only when non-identity (zero-cost bypass when default)
    const cRgb = params.curves?.rgb;
    const cR = params.curves?.r;
    const cG = params.curves?.g;
    const cB = params.curves?.b;
    const rgbCurveLut = cRgb && !isIdentityCurve(cRgb) ? buildCurveLut(cRgb) : null;
    const rCurveLut = cR && !isIdentityCurve(cR) ? buildCurveLut(cR) : null;
    const gCurveLut = cG && !isIdentityCurve(cG) ? buildCurveLut(cG) : null;
    const bCurveLut = cB && !isIdentityCurve(cB) ? buildCurveLut(cB) : null;
    const useCurves = Boolean(rgbCurveLut || rCurveLut || gCurveLut || bCurveLut);

    // Precompute blur layers only when needed
    const needLowBlur = smoothAmt > 0.01 || evenAmt > 0.01 || antiShineAmt > 0.01 || darkCircleAmt > 0.01 || nasolabialAmt > 0.01;
    const needDetailBlur = Math.abs(clarityAmt) > 0.01 || sharpenAmt > 0.01 || eyeBrightAmt > 0.01;

    const lowBlur = needLowBlur ? boxBlurRGBA(src, w, h, Math.max(2, Math.round(Math.min(w, h) * 0.012 * (0.4 + smoothAmt)))) : null;
    const sharpBlur = needDetailBlur ? boxBlurRGBA(src, w, h, Math.max(1, Math.round(Math.min(w, h) * 0.004))) : null;
    const bgBlurBuf = bgBlurAmt > 0.01 ? boxBlurRGBA(src, w, h, Math.max(3, Math.round(Math.min(w, h) * 0.018 * (0.35 + bgBlurAmt)))) : null;

    // Precompute landmark pixel anchors for targeted portrait/makeup sliders
    const needTargeted = darkCircleAmt > 0.01 || nasolabialAmt > 0.01 || lipTintAmt > 0.01 || blushAmt > 0.01 || contourAmt > 0.01 || eyebrowTintAmt > 0.01;
    const faceCxPx = lm.faceCenter.x * w, faceCyPx = lm.faceCenter.y * h;
    const faceRxPx = Math.max(12, lm.faceRadius.x * w);
    const faceRyPx = Math.max(12, lm.faceRadius.y * h);
    const waistCxPx = lm.waistCenter.x * w;
    const waistHalfPx = Math.max(24, lm.waistHalfW * w);
    const shoulderY = (lm.chin.y + 0.04) * h;

    const browLeftY = (lm.leftEye.y - lm.faceRadius.y * 0.22) * h;
    const browRightY = (lm.rightEye.y - lm.faceRadius.y * 0.22) * h;
    const browRx = Math.max(10, lm.faceRadius.x * w * 0.31);
    const browRy = Math.max(5, lm.faceRadius.y * h * 0.085);

    const noseSideLeftX = (lm.noseTip.x - lm.faceRadius.x * 0.14) * w;
    const noseSideRightX = (lm.noseTip.x + lm.faceRadius.x * 0.14) * w;
    const noseMidY = (lm.leftEye.y + lm.noseTip.y) * 0.52 * h;
    const noseSideRx = Math.max(5, lm.faceRadius.x * w * 0.085);
    const noseSideRy = Math.max(10, lm.faceRadius.y * h * 0.22);

    const jawLeftX = (lm.faceCenter.x - lm.faceRadius.x * 0.78) * w;
    const jawRightX = (lm.faceCenter.x + lm.faceRadius.x * 0.78) * w;
    const jawY = (lm.faceCenter.y + lm.faceRadius.y * 0.42) * h;
    const jawRx = Math.max(10, lm.faceRadius.x * w * 0.34);
    const jawRy = Math.max(14, lm.faceRadius.y * h * 0.42);
    const lePx = lm.leftEye.x * w, lePy = (lm.leftEye.y + 0.028) * h;
    const rePx = lm.rightEye.x * w, rePy = (lm.rightEye.y + 0.028) * h;
    const dcRx = Math.max(8, lm.faceRadius.x * w * 0.34);
    const dcRy = Math.max(6, lm.faceRadius.y * h * 0.14);

    const nLeftX = (lm.noseTip.x - lm.faceRadius.x * 0.24) * w;
    const nRightX = (lm.noseTip.x + lm.faceRadius.x * 0.24) * w;
    const nMidY = (lm.noseTip.y + lm.mouth.y) * 0.5 * h;
    const nlRx = Math.max(6, lm.faceRadius.x * w * 0.15);
    const nlRy = Math.max(10, lm.faceRadius.y * h * 0.24);

    const lipCx = lm.mouth.x * w, lipCy = lm.mouth.y * h;
    const lipRx = Math.max(10, lm.faceRadius.x * w * 0.34);
    const lipRy = Math.max(6, lm.faceRadius.y * h * 0.13);

    const blLeftX = (lm.faceCenter.x - lm.faceRadius.x * 0.54) * w;
    const blRightX = (lm.faceCenter.x + lm.faceRadius.x * 0.54) * w;
    const blY = (lm.noseTip.y + 0.01) * h;
    const blR = Math.max(12, lm.faceRadius.x * w * 0.34);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxDist = Math.hypot(cx, cy);

    // Fast deterministic noise for grain
    let seed = 133791;
    const nextNoise = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return ((seed & 0xff) / 255 - 0.5) * 2;
    };

    for (let y = 0; y < h; y++) {
      const dy = (y - cy);
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const idx = i * 4;
        let r = src[idx];
        let g = src[idx + 1];
        let b = src[idx + 2];
        const m = skinMask[i];

        // 0. Background Bokeh / Portrait Depth Blur (soft subject mask from landmarks + skinMask)
        if (bgBlurBuf) {
          const fdx = (x - faceCxPx) / (faceRxPx * 1.48);
          const fdy = (y - faceCyPx) / (faceRyPx * 1.52);
          const fDist2 = fdx * fdx + fdy * fdy;
          let subj = fDist2 < 1.0 ? 1.0 : (fDist2 < 1.9 ? 1.0 - (fDist2 - 1.0) / 0.9 : 0.0);
          if (y > shoulderY) {
            const ty = clamp((y - shoulderY) / Math.max(1, h * 0.35), 0, 1);
            const halfW = waistHalfPx * (0.85 + ty * 0.68);
            const tdx = Math.abs(x - waistCxPx) / halfW;
            const torso = tdx < 0.78 ? 1.0 : (tdx < 1.18 ? 1.0 - (tdx - 0.78) / 0.4 : 0.0);
            subj = Math.max(subj, torso);
          }
          subj = Math.max(subj, clamp(m * 0.95, 0, 1));
          const bgMix = (1 - subj) * bgBlurAmt;
          if (bgMix > 0.001) {
            r = r * (1 - bgMix) + bgBlurBuf[idx] * bgMix;
            g = g * (1 - bgMix) + bgBlurBuf[idx + 1] * bgMix;
            b = b * (1 - bgMix) + bgBlurBuf[idx + 2] * bgMix;
          }
        }

        // 1. Edge-preserving frequency-separation skin smoothing & evenness
        if (lowBlur && m > 0) {
          const br = lowBlur[idx];
          const bg = lowBlur[idx + 1];
          const bb = lowBlur[idx + 2];
          const diff = (Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb)) / 3;
          // Preserve strong facial features (eyes, eyebrows, lips, hair)
          const edgeKeep = Math.exp(-(diff * diff) / (2 * 24 * 24));
          const mix = m * edgeKeep * clamp(smoothAmt * 0.85, 0, 0.9);
          // Slight high-frequency texture retention (PixCake style)
          const textureKeep = 1 - mix * 0.86;
          r = br + (r - br) * textureKeep;
          g = bg + (g - bg) * textureKeep;
          b = bb + (b - bb) * textureKeep;

          if (evenAmt > 0) {
            const em = m * evenAmt * 0.35;
            r = r * (1 - em) + br * em;
            g = g * (1 - em) + bg * em;
            b = b * (1 - em) + bb * em;
          }
        }

        // 2. Anti-shine (compress specular highlights on skin)
        const lumPre = 0.299 * r + 0.587 * g + 0.114 * b;
        if (antiShineAmt > 0 && m > 0.1 && lumPre > 165) {
          const over = (lumPre - 165) / 90;
          const pull = over * antiShineAmt * m * 0.32;
          r -= (r - 155) * pull;
          g -= (g - 142) * pull;
          b -= (b - 135) * pull;
        }

        // 3. Skin whitening & rosiness
        if (m > 0 && (whitenAmt !== 0 || rosyAmt !== 0)) {
          if (whitenAmt !== 0) {
            const wl = whitenAmt * m * 0.42;
            const curve = 1 - (lumPre / 255) * 0.55;
            r += wl * 56 * curve;
            g += wl * 58 * curve;
            b += wl * 66 * curve; // Slight cool lift
          }
          if (rosyAmt !== 0) {
            const rl = rosyAmt * m * 0.35;
            r += rl * 34;
            g -= rl * 8;
            b += rl * 10;
          }
        }

        // 4. Teeth whitening (desaturate yellow highlights)
        if (teethAmt > 0 && lumPre > 140 && r > b && g > b && (r - b) < 80) {
          const yellow = clamp((Math.min(r, g) - b) / 60, 0, 1);
          const tm = teethAmt * yellow * 0.65;
          const avg = (r + g + b) / 3;
          r = r * (1 - tm) + (avg + 14) * tm;
          g = g * (1 - tm) + (avg + 14) * tm;
          b = b * (1 - tm) + (avg + 18) * tm;
        }

        // 5. Eye brightness (boost crisp dark-contrast highlights near mid-high luminance)
        if (eyeBrightAmt > 0 && sharpBlur) {
          const hp = (r + g + b - sharpBlur[idx] - sharpBlur[idx + 1] - sharpBlur[idx + 2]) / 3;
          if (hp > 5 && m < 0.45 && lumPre > 40 && lumPre < 225) {
            const boost = eyeBrightAmt * Math.min(26, hp * 1.4) * 0.9;
            r += boost; g += boost; b += boost;
          }
        }

        // 5.5 Targeted portrait / makeup (darkCircle, nasolabial, blush, lipTint)
        if (needTargeted) {
          if (darkCircleAmt > 0 && m > 0.12) {
            const dxl = (x - lePx) / dcRx, dyl = (y - lePy) / dcRy;
            const dxr = (x - rePx) / dcRx, dyr = (y - rePy) / dcRy;
            const dl2 = dxl * dxl + dyl * dyl;
            const dr2 = dxr * dxr + dyr * dyr;
            let dw = 0;
            if (dl2 < 1) dw = Math.max(dw, (1 - dl2) * (1 - dl2));
            if (dr2 < 1) dw = Math.max(dw, (1 - dr2) * (1 - dr2));
            if (dw > 0) {
              const dm = dw * darkCircleAmt * m * 0.65;
              if (lowBlur) {
                r = r * (1 - dm * 0.45) + lowBlur[idx] * (dm * 0.45);
                g = g * (1 - dm * 0.45) + lowBlur[idx + 1] * (dm * 0.45);
                b = b * (1 - dm * 0.45) + lowBlur[idx + 2] * (dm * 0.45);
              }
              r += dm * 32;
              g += dm * 26;
              b += dm * 20;
            }
          }
          if (nasolabialAmt > 0 && m > 0.12) {
            const dxl = (x - nLeftX) / nlRx, dyl = (y - nMidY) / nlRy;
            const dxr = (x - nRightX) / nlRx, dyr = (y - nMidY) / nlRy;
            const dl2 = dxl * dxl + dyl * dyl;
            const dr2 = dxr * dxr + dyr * dyr;
            let nw = 0;
            if (dl2 < 1) nw = Math.max(nw, (1 - dl2) * (1 - dl2));
            if (dr2 < 1) nw = Math.max(nw, (1 - dr2) * (1 - dr2));
            if (nw > 0) {
              const nm = nw * nasolabialAmt * m * 0.58;
              if (lowBlur) {
                r = r * (1 - nm * 0.6) + lowBlur[idx] * (nm * 0.6);
                g = g * (1 - nm * 0.6) + lowBlur[idx + 1] * (nm * 0.6);
                b = b * (1 - nm * 0.6) + lowBlur[idx + 2] * (nm * 0.6);
              }
              r += nm * 20;
              g += nm * 18;
              b += nm * 16;
            }
          }
          if (blushAmt > 0 && m > 0.12) {
            const dxl = (x - blLeftX) / blR, dyl = (y - blY) / blR;
            const dxr = (x - blRightX) / blR, dyr = (y - blY) / blR;
            const dl2 = dxl * dxl + dyl * dyl;
            const dr2 = dxr * dxr + dyr * dyr;
            let bw = 0;
            if (dl2 < 1) bw = Math.max(bw, (1 - dl2) * (1 - dl2));
            if (dr2 < 1) bw = Math.max(bw, (1 - dr2) * (1 - dr2));
            if (bw > 0) {
              const bm = bw * blushAmt * m * 0.36;
              r = r * (1 - bm) + 232 * bm;
              g = g * (1 - bm) + 124 * bm;
              b = b * (1 - bm) + 122 * bm;
            }
          }
          if (lipTintAmt > 0) {
            const dxl = (x - lipCx) / lipRx, dyl = (y - lipCy) / lipRy;
            const ld2 = dxl * dxl + dyl * dyl;
            if (ld2 < 1) {
              const chromaGate = r > g + 16 ? clamp((r - g - 16) / 36, 0, 1) : 0;
              const teethProtect = lumPre > 185 && Math.abs(r - b) < 35 ? 0 : 1;
              const lw = (1 - ld2) * (1 - ld2) * chromaGate * teethProtect;
              if (lw > 0) {
                const lmMix = lw * lipTintAmt * 0.65;
                r = r * (1 - lmMix) + 206 * lmMix;
                g = g * (1 - lmMix) + 64 * lmMix;
                b = b * (1 - lmMix) + 74 * lmMix;
              }
            }
          }
          if (contourAmt > 0 && m > 0.1) {
            // Subtle jawline & nose-side shading guided by landmarks
            const nxl = (x - noseSideLeftX) / noseSideRx, nyl = (y - noseMidY) / noseSideRy;
            const nxr = (x - noseSideRightX) / noseSideRx, nyr = (y - noseMidY) / noseSideRy;
            const jxl = (x - jawLeftX) / jawRx, jyl = (y - jawY) / jawRy;
            const jxr = (x - jawRightX) / jawRx, jyr = (y - jawY) / jawRy;
            let sw = 0;
            const ndl2 = nxl * nxl + nyl * nyl;
            const ndr2 = nxr * nxr + nyr * nyr;
            const jdl2 = jxl * jxl + jyl * jyl;
            const jdr2 = jxr * jxr + jyr * jyr;
            if (ndl2 < 1) sw = Math.max(sw, (1 - ndl2) * (1 - ndl2) * 0.72);
            if (ndr2 < 1) sw = Math.max(sw, (1 - ndr2) * (1 - ndr2) * 0.72);
            if (jdl2 < 1) sw = Math.max(sw, (1 - jdl2) * (1 - jdl2));
            if (jdr2 < 1) sw = Math.max(sw, (1 - jdr2) * (1 - jdr2));
            if (sw > 0) {
              const shade = sw * contourAmt * m * 0.28;
              r -= shade * 46;
              g -= shade * 50;
              b -= shade * 52;
            }
          }
          if (eyebrowTintAmt > 0 && lumPre < 155) {
            const bxl = (x - lm.leftEye.x * w) / browRx, byl = (y - browLeftY) / browRy;
            const bxr = (x - lm.rightEye.x * w) / browRx, byr = (y - browRightY) / browRy;
            const bl2 = bxl * bxl + byl * byl;
            const br2 = bxr * bxr + byr * byr;
            let ebw = 0;
            if (bl2 < 1) ebw = Math.max(ebw, (1 - bl2) * (1 - bl2));
            if (br2 < 1) ebw = Math.max(ebw, (1 - br2) * (1 - br2));
            if (ebw > 0) {
              const darkGate = clamp((155 - lumPre) / 85, 0, 1);
              const mul = 1 - ebw * darkGate * eyebrowTintAmt * 0.42;
              r *= mul; g *= mul; b *= mul;
            }
          }
        }

        // 6. White balance (temp & tint)
        r += temp;
        b -= temp;
        g -= tint;
        r += tint * 0.35;
        b += tint * 0.35;

        // 7. Exposure
        r *= exposureMul;
        g *= exposureMul;
        b *= exposureMul;

        // 8. Contrast (pivot around mid-gray)
        if (contrastF !== 0) {
          const cf = 1 + contrastF * 0.72;
          r = (r - 128) * cf + 128;
          g = (g - 128) * cf + 128;
          b = (b - 128) * cf + 128;
        }

        // 9. Highlights / Shadows / Whites / Blacks
        const l0 = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1);
        if (highlightsAmt !== 0) {
          const hw = Math.pow(l0, 1.8) * highlightsAmt * 64;
          r += hw; g += hw; b += hw;
        }
        if (shadowsAmt !== 0) {
          const sw = Math.pow(1 - l0, 1.8) * shadowsAmt * 64;
          r += sw; g += sw; b += sw;
        }
        if (whitesAmt !== 0) {
          const ww = Math.max(0, l0 - 0.6) * whitesAmt * 70;
          r += ww; g += ww; b += ww;
        }
        if (blacksAmt !== 0) {
          const bw = Math.max(0, 0.4 - l0) * blacksAmt * 70;
          r += bw; g += bw; b += bw;
        }

        // 9.5 RGB / R / G / B Tone Curves (zero-cost bypass when identity)
        if (useCurves) {
          r = clamp(r); g = clamp(g); b = clamp(b);
          if (rgbCurveLut) {
            r = rgbCurveLut[Math.round(r)];
            g = rgbCurveLut[Math.round(g)];
            b = rgbCurveLut[Math.round(b)];
          }
          if (rCurveLut) r = rCurveLut[Math.round(r)];
          if (gCurveLut) g = gCurveLut[Math.round(g)];
          if (bCurveLut) b = bCurveLut[Math.round(b)];
        }

        // 10. Clarity & Sharpen (unsharp mask)
        if (sharpBlur) {
          const amount = clarityAmt * 0.65 + sharpenAmt * 0.9;
          if (Math.abs(amount) > 0.005) {
            r += (src[idx] - sharpBlur[idx]) * amount;
            g += (src[idx + 1] - sharpBlur[idx + 1]) * amount;
            b += (src[idx + 2] - sharpBlur[idx + 2]) * amount;
          }
        }

        // 11. HSL Selective Color
        if (useHsl) {
          [r, g, b] = applyHslAdjust(clamp(r), clamp(g), clamp(b), params.hsl);
        }

        // 11.5 3D LUT (.cube)
        if (activeLut && lutAmt > 0) {
          const [lr, lg, lb] = applyCubeLUT(clamp(r), clamp(g), clamp(b), activeLut);
          r = r * (1 - lutAmt) + lr * lutAmt;
          g = g * (1 - lutAmt) + lg * lutAmt;
          b = b * (1 - lutAmt) + lb * lutAmt;
        }

        // 12. Vibrance & Saturation
        if (vibranceAmt !== 0 || saturationAmt !== 0) {
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const avg = 0.299 * r + 0.587 * g + 0.114 * b;
          const curSat = (maxC - minC) / 255;
          // Vibrance boosts muted tones more, protects already-saturated skin slightly
          const vibBoost = vibranceAmt * (1 - curSat) * (1 - m * 0.35);
          const satFactor = Math.max(0, 1 + saturationAmt + vibBoost);
          r = avg + (r - avg) * satFactor;
          g = avg + (g - avg) * satFactor;
          b = avg + (b - avg) * satFactor;
        }

        // 13. Vignette
        if (vignetteAmt > 0) {
          const dx = x - cx;
          const dist = Math.hypot(dx, dy) / maxDist;
          const vig = Math.max(0, (dist - 0.38) / 0.62);
          const mul = 1 - vignetteAmt * vig * vig * 0.72;
          r *= mul; g *= mul; b *= mul;
        }

        // 14. Film Grain
        if (grainAmt > 0) {
          const n = nextNoise() * grainAmt * 28;
          r += n; g += n; b += n;
        }

        outData[idx] = clamp(r);
        outData[idx + 1] = clamp(g);
        outData[idx + 2] = clamp(b);
        outData[idx + 3] = 255;
      }
    }

    return {
      imageData: makeImageData(outData, w, h),
      skinCoverage,
      renderMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
    };
  }

  function renderHistogram(canvas, imageData) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const hr = new Uint32Array(256);
    const hg = new Uint32Array(256);
    const hb = new Uint32Array(256);
    const hl = new Uint32Array(256);
    const d = imageData.data;
    const step = d.length > 4 * 250000 ? 8 : 4;
    for (let i = 0; i < d.length; i += step) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      hr[r]++; hg[g]++; hb[b]++;
      hl[Math.round(0.299 * r + 0.587 * g + 0.114 * b)]++;
    }

    let maxV = 1;
    for (let i = 4; i < 252; i++) {
      if (hr[i] > maxV) maxV = hr[i];
      if (hg[i] > maxV) maxV = hg[i];
      if (hb[i] > maxV) maxV = hb[i];
    }

    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let gx = 1; gx < 4; gx++) {
      ctx.beginPath();
      ctx.moveTo((w * gx) / 4, 0);
      ctx.lineTo((w * gx) / 4, h);
      ctx.stroke();
    }

    const drawChannel = (arr, color) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * w;
        const y = h - Math.min(1, arr[i] / maxV) * (h - 6);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };

    ctx.globalCompositeOperation = 'screen';
    drawChannel(hr, 'rgba(239,68,68,0.45)');
    drawChannel(hg, 'rgba(34,197,94,0.45)');
    drawChannel(hb, 'rgba(59,130,246,0.48)');
    ctx.globalCompositeOperation = 'source-over';

    ctx.beginPath();
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * w;
      const y = h - Math.min(1, hl[i] / maxV) * (h - 6);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Generate an appealing built-in studio portrait sample canvas (zero external assets)
  function createStudioPortraitSample(variant = 0) {
    const w = 720, h = 900;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');

    // Studio backdrop
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.32, 40, w * 0.5, h * 0.5, h * 0.72);
    if (variant % 2 === 0) {
      bg.addColorStop(0, '#5a6274');
      bg.addColorStop(0.55, '#2b303c');
      bg.addColorStop(1, '#14171f');
    } else {
      bg.addColorStop(0, '#7c6b63');
      bg.addColorStop(0.55, '#3b3230');
      bg.addColorStop(1, '#191516');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle soft key-light bokeh circles
    for (let i = 0; i < 12; i++) {
      const bx = (i * 173 + variant * 90) % w;
      const by = (i * 119 + 40) % (h * 0.7);
      const br = 30 + (i % 4) * 28;
      const kg = ctx.createRadialGradient(bx, by, 2, bx, by, br);
      kg.addColorStop(0, 'rgba(255,244,230,0.08)');
      kg.addColorStop(1, 'rgba(255,244,230,0)');
      ctx.fillStyle = kg;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    }

    // Back hair silhouette
    ctx.fillStyle = variant % 2 === 0 ? '#1b1716' : '#261a14';
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.37, 175, 215, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w * 0.25, h * 0.38);
    ctx.quadraticCurveTo(w * 0.22, h * 0.68, w * 0.32, h * 0.82);
    ctx.lineTo(w * 0.68, h * 0.82);
    ctx.quadraticCurveTo(w * 0.78, h * 0.68, w * 0.75, h * 0.38);
    ctx.closePath();
    ctx.fill();

    // Shoulders & white studio dress
    const shoulderGrad = ctx.createLinearGradient(w * 0.22, h * 0.68, w * 0.78, h * 0.92);
    shoulderGrad.addColorStop(0, '#d8aa8e');
    shoulderGrad.addColorStop(0.5, '#ebbea2');
    shoulderGrad.addColorStop(1, '#c99679');
    ctx.fillStyle = shoulderGrad;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.78, 250, 120, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(w * 0.85, h);
    ctx.lineTo(w * 0.15, h);
    ctx.closePath();
    ctx.fill();

    // Neck
    const neckGrad = ctx.createLinearGradient(w * 0.42, h * 0.54, w * 0.58, h * 0.72);
    neckGrad.addColorStop(0, '#c79377');
    neckGrad.addColorStop(0.5, '#e2b093');
    neckGrad.addColorStop(1, '#bc866b');
    ctx.fillStyle = neckGrad;
    ctx.beginPath();
    ctx.rect(w * 0.425, h * 0.52, w * 0.15, h * 0.22);
    ctx.fill();

    // Dress fabric
    const dressGrad = ctx.createLinearGradient(w * 0.2, h * 0.72, w * 0.8, h);
    dressGrad.addColorStop(0, variant % 2 === 0 ? '#f4f6fa' : '#f5ece4');
    dressGrad.addColorStop(1, variant % 2 === 0 ? '#cfd5e0' : '#d8c5b6');
    ctx.fillStyle = dressGrad;
    ctx.beginPath();
    ctx.moveTo(w * 0.22, h * 0.74);
    ctx.quadraticCurveTo(w * 0.5, h * 0.84, w * 0.78, h * 0.74);
    ctx.lineTo(w * 0.9, h);
    ctx.lineTo(w * 0.1, h);
    ctx.closePath();
    ctx.fill();

    // Face shape
    const faceGrad = ctx.createRadialGradient(w * 0.46, h * 0.36, 20, w * 0.5, h * 0.40, 175);
    faceGrad.addColorStop(0, '#f5d2bc');
    faceGrad.addColorStop(0.58, '#e3b296');
    faceGrad.addColorStop(1, '#c48d72');
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.39, 118, 152, 0, 0, Math.PI * 2);
    ctx.fill();

    // Natural blush & nose highlight
    const drawCheek = (cx, cy) => {
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 42);
      g.addColorStop(0, 'rgba(218, 120, 116, 0.28)');
      g.addColorStop(1, 'rgba(218, 120, 116, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, 42, 0, Math.PI * 2); ctx.fill();
    };
    drawCheek(w * 0.41, h * 0.43);
    drawCheek(w * 0.59, h * 0.43);

    // Subtle skin specular shine (great for testing Anti-Shine & Skin Smoothing!)
    const shineGrad = ctx.createRadialGradient(w * 0.47, h * 0.30, 2, w * 0.47, h * 0.30, 48);
    shineGrad.addColorStop(0, 'rgba(255,244,234,0.52)');
    shineGrad.addColorStop(1, 'rgba(255,244,234,0)');
    ctx.fillStyle = shineGrad;
    ctx.beginPath(); ctx.arc(w * 0.47, h * 0.30, 48, 0, Math.PI * 2); ctx.fill();

    // Nose bridge & tip
    const noseG = ctx.createLinearGradient(w * 0.48, h * 0.35, w * 0.52, h * 0.44);
    noseG.addColorStop(0, 'rgba(180,122,95,0.22)');
    noseG.addColorStop(0.5, 'rgba(255,242,232,0.48)');
    noseG.addColorStop(1, 'rgba(180,122,95,0.22)');
    ctx.fillStyle = noseG;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.405, 11, 38, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyebrows
    ctx.strokeStyle = '#2c201b';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.385, h * 0.34);
    ctx.quadraticCurveTo(w * 0.43, h * 0.324, w * 0.468, h * 0.338);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.532, h * 0.338);
    ctx.quadraticCurveTo(w * 0.57, h * 0.324, w * 0.615, h * 0.34);
    ctx.stroke();

    // Eyes
    const drawEye = (ex, ey) => {
      ctx.fillStyle = '#f9f6f2';
      ctx.beginPath();
      ctx.ellipse(ex, ey, 23, 12.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#31231b';
      ctx.beginPath();
      ctx.arc(ex, ey, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#110d0b';
      ctx.beginPath();
      ctx.arc(ex, ey, 5.5, 0, Math.PI * 2);
      ctx.fill();
      // Catchlight
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.arc(ex - 4, ey - 4, 3, 0, Math.PI * 2);
      ctx.fill();
      // Upper lash line
      ctx.strokeStyle = '#1a1310';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(ex, ey + 1, 24, 13, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    };
    drawEye(w * 0.425, h * 0.374);
    drawEye(w * 0.575, h * 0.374);

    // Lips
    const lipG = ctx.createLinearGradient(w * 0.5, h * 0.47, w * 0.5, h * 0.52);
    lipG.addColorStop(0, '#c86a68');
    lipG.addColorStop(0.5, '#d67b78');
    lipG.addColorStop(1, '#ae5454');
    ctx.fillStyle = lipG;
    ctx.beginPath();
    ctx.moveTo(w * 0.44, h * 0.49);
    ctx.quadraticCurveTo(w * 0.478, h * 0.468, w * 0.5, h * 0.479);
    ctx.quadraticCurveTo(w * 0.522, h * 0.468, w * 0.56, h * 0.49);
    ctx.quadraticCurveTo(w * 0.5, h * 0.522, w * 0.44, h * 0.49);
    ctx.fill();
    // Slight warm teeth hint
    ctx.fillStyle = '#efe5cf';
    ctx.fillRect(w * 0.47, h * 0.487, w * 0.06, 6);

    // Mild under-eye shadows (for testing darkCircle slider)
    const drawUnderEye = (ex, ey) => {
      const ug = ctx.createRadialGradient(ex, ey, 2, ex, ey, 28);
      ug.addColorStop(0, 'rgba(92, 68, 72, 0.30)');
      ug.addColorStop(1, 'rgba(92, 68, 72, 0)');
      ctx.fillStyle = ug;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 28, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawUnderEye(w * 0.425, h * 0.40);
    drawUnderEye(w * 0.575, h * 0.40);

    // Subtle nasolabial folds (for testing nasolabial slider)
    ctx.strokeStyle = 'rgba(130, 82, 66, 0.22)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.468, h * 0.432);
    ctx.quadraticCurveTo(w * 0.448, h * 0.458, w * 0.442, h * 0.486);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.532, h * 0.432);
    ctx.quadraticCurveTo(w * 0.552, h * 0.458, w * 0.558, h * 0.486);
    ctx.stroke();

    // 5 clearly visible test blemishes / moles on cheeks (for testing Spot Healing brush)
    const testMoles = [
      { x: 0.405, y: 0.438, r: 5.2, c: 'rgba(84, 44, 34, 0.88)' },
      { x: 0.592, y: 0.444, r: 4.8, c: 'rgba(96, 48, 36, 0.84)' },
      { x: 0.558, y: 0.425, r: 4.0, c: 'rgba(142, 62, 54, 0.78)' },
      { x: 0.438, y: 0.462, r: 4.2, c: 'rgba(136, 58, 48, 0.80)' },
      { x: 0.506, y: 0.312, r: 4.5, c: 'rgba(112, 54, 42, 0.82)' },
    ];
    for (const mole of testMoles) {
      const mx = w * mole.x, my = h * mole.y;
      const mg = ctx.createRadialGradient(mx, my, mole.r * 0.25, mx, my, mole.r);
      mg.addColorStop(0, mole.c);
      mg.addColorStop(1, 'rgba(112, 54, 42, 0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, mole.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle skin blemishes / pores texture for testing Skin Smoothing & Evenness
    let s = 4201 + variant * 97;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0xffffffff;
    };
    for (let i = 0; i < 420; i++) {
      const rx = w * 0.36 + rand() * w * 0.28;
      const ry = h * 0.27 + rand() * h * 0.23;
      const dist = Math.hypot((rx - w * 0.5) / 108, (ry - h * 0.39) / 140);
      if (dist > 0.92) continue;
      // Skip eyes/mouth region
      if (Math.abs(ry - h * 0.374) < 18 && Math.abs(rx - w * 0.5) > 16) continue;
      if (Math.abs(ry - h * 0.49) < 16 && Math.abs(rx - w * 0.5) < 42) continue;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(150,88,68,0.12)' : 'rgba(255,236,222,0.11)';
      ctx.beginPath();
      ctx.arc(rx, ry, 1 + rand() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Front bangs / framing hair strands
    ctx.fillStyle = variant % 2 === 0 ? '#1d1816' : '#2b1c15';
    ctx.beginPath();
    ctx.ellipse(w * 0.41, h * 0.24, 96, 52, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(w * 0.59, h * 0.24, 96, 52, 0.35, 0, Math.PI * 2);
    ctx.fill();

    return c;
  }

  // Estimate tone & color grading patch from a reference image (single-image style match)
  function analyzeReferenceImage(refImageData, targetImageData) {
    const stats = (imgData) => {
      const d = imgData.data;
      const n = Math.max(1, imgData.width * imgData.height);
      const step = Math.max(1, Math.floor(n / 16000)) * 4;
      let count = 0;
      let mr = 0, mg = 0, mb = 0, ml = 0, ms = 0;
      let l2 = 0, hiSum = 0, hiC = 0, loSum = 0, loC = 0;
      for (let i = 0; i < d.length; i += step) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
        const s = maxC > 0 ? (maxC - minC) / maxC : 0;
        mr += r; mg += g; mb += b; ml += l; ms += s; l2 += l * l;
        if (l > 180) { hiSum += l; hiC++; }
        if (l < 75) { loSum += l; loC++; }
        count++;
      }
      mr /= count; mg /= count; mb /= count; ml /= count; ms /= count;
      const stdL = Math.sqrt(Math.max(0, l2 / count - ml * ml));
      return { mr, mg, mb, ml, ms, stdL, hi: hiC ? hiSum / hiC : 210, lo: loC ? loSum / loC : 40 };
    };

    const ref = stats(refImageData);
    const tgt = stats(targetImageData);
    const clampR = (v, lo, hi) => Math.round(clamp(v, lo, hi));

    const exposure = clampR((ref.ml - tgt.ml) * 0.95, -80, 80);
    const contrast = clampR((ref.stdL - tgt.stdL) * 1.15, -70, 70);
    const temp = clampR(((ref.mr - ref.mb) - (tgt.mr - tgt.mb)) * 0.85, -80, 80);
    const tint = clampR(((tgt.mg - (tgt.mr + tgt.mb) * 0.5) - (ref.mg - (ref.mr + ref.mb) * 0.5)) * 1.2, -60, 60);
    const highlights = clampR((ref.hi - tgt.hi) * 0.8, -60, 60);
    const shadows = clampR((ref.lo - tgt.lo) * 0.9, -60, 60);
    const saturation = clampR((ref.ms - tgt.ms) * 160, -80, 80);

    return {
      exposure,
      contrast,
      temp,
      tint,
      highlights,
      shadows,
      saturation,
      vibrance: clampR(saturation * 0.45, -40, 40),
    };
  }

  const SHORT_KEY_MAP = [
    ['smooth', 'sm'], ['evenness', 'ev'], ['antiShine', 'as'], ['whiten', 'wh'],
    ['rosy', 'rs'], ['clarity', 'cl'], ['eyeBright', 'eb'], ['teethWhiten', 'tw'],
    ['temp', 'tp'], ['tint', 'tn'], ['exposure', 'ex'], ['contrast', 'ct'],
    ['highlights', 'hi'], ['shadows', 'sh'], ['whites', 'wt'], ['blacks', 'bk'],
    ['vibrance', 'vb'], ['saturation', 'sa'], ['sharpen', 'sp'], ['grain', 'gr'],
    ['vignette', 'vg'],
    // Targeted portrait / makeup (PXCK1 backward compatible)
    ['darkCircle', 'dc'], ['nasolabial', 'nl'], ['lipTint', 'lt'], ['blush', 'bl'],
    ['bgBlur', 'bb'], ['contour', 'cn'], ['eyebrowTint', 'et'],
    // Reshape sliders
    ['faceSlim', 'fs'], ['jawV', 'jv'], ['chinLen', 'ch'], ['forehead', 'fh'],
    ['headSmall', 'hs'], ['eyeScale', 'es'], ['eyeDist', 'ed'], ['noseSlim', 'ns'],
    ['noseLen', 'no'], ['mouthScale', 'ms'], ['smile', 'si'],
    ['bodySlim', 'bs'], ['waistSlim', 'ws'], ['legLength', 'll'],
  ];

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(b64) {
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // Encode current preset into an offline self-contained share code (PXCK1:...)
  function encodeShareCode(name, params) {
    const p = {};
    for (const [k, sk] of SHORT_KEY_MAP) {
      const v = Math.round(params[k] || 0);
      if (v !== 0) p[sk] = v;
    }
    const hsl = {};
    for (const band of HSL_BANDS) {
      const cfg = params.hsl?.[band.key];
      if (cfg && (cfg.h || cfg.s || cfg.l)) {
        hsl[band.key[0] + band.key[1]] = [Math.round(cfg.h || 0), Math.round(cfg.s || 0), Math.round(cfg.l || 0)];
      }
    }
    if (Object.keys(hsl).length) p.hl = hsl;
    const payload = { n: name || '自定义预设', p };
    return `PXCK1:${toBase64Url(JSON.stringify(payload))}`;
  }

  // Decode an offline share code (PXCK1:...) from raw text or wrapped chat message
  function decodeShareCode(text) {
    const m = String(text || '').match(/PXCK1:([A-Za-z0-9\-_]+)/);
    if (!m) return null;
    const obj = JSON.parse(fromBase64Url(m[1]));
    const raw = obj.p || {};
    const patch = {};
    for (const [k, sk] of SHORT_KEY_MAP) {
      if (typeof raw[sk] === 'number' && Number.isFinite(raw[sk])) patch[k] = raw[sk];
    }
    if (raw.hl && typeof raw.hl === 'object') {
      const hsl = {};
      for (const band of HSL_BANDS) {
        const key = band.key[0] + band.key[1];
        const arr = raw.hl[key];
        if (Array.isArray(arr) && arr.length === 3) {
          hsl[band.key] = { h: arr[0] || 0, s: arr[1] || 0, l: arr[2] || 0 };
        }
      }
      if (Object.keys(hsl).length) patch.hsl = hsl;
    }
    return {
      name: obj.n || '口令预设',
      desc: 'PXCK1 离线口令',
      format: '口令',
      patch,
    };
  }

  // Generate an 8px-tiled 16^3 Identity HaldCLUT PNG (512x512, JPEG-resistant)
  function createIdentityClutCanvas(lutSize = 16, tileSize = 8) {
    const grid = Math.round(Math.sqrt(lutSize * lutSize * lutSize)); // 64 for 16^3
    const dim = grid * tileSize; // 512
    const c = document.createElement('canvas');
    c.width = dim;
    c.height = dim;
    const ctx = c.getContext('2d');
    const maxIdx = lutSize - 1;
    let i = 0;
    for (let b = 0; b < lutSize; b++) {
      for (let g = 0; g < lutSize; g++) {
        for (let r = 0; r < lutSize; r++) {
          const tx = i % grid;
          const ty = Math.floor(i / grid);
          const cr = Math.round((r / maxIdx) * 255);
          const cg = Math.round((g / maxIdx) * 255);
          const cb = Math.round((b / maxIdx) * 255);
          ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
          ctx.fillRect(tx * tileSize, ty * tileSize, tileSize, tileSize);
          i++;
        }
      }
    }
    return c;
  }

  // Extract a 16^3 3D LUT from a color-graded HaldCLUT image (resolution-independent center sampling)
  function extractLutFromClutImage(imgData, title = '色卡复刻 LUT', lutSize = 16) {
    const grid = Math.round(Math.sqrt(lutSize * lutSize * lutSize)); // 64
    const w = imgData.width;
    const h = imgData.height;
    const d = imgData.data;
    const out = new Float32Array(lutSize * lutSize * lutSize * 3);

    for (let i = 0; i < lutSize * lutSize * lutSize; i++) {
      const tx = i % grid;
      const ty = Math.floor(i / grid);
      const cx = Math.min(w - 1, Math.max(0, Math.round(((tx + 0.5) / grid) * w)));
      const cy = Math.min(h - 1, Math.max(0, Math.round(((ty + 0.5) / grid) * h)));
      const px = (cy * w + cx) * 4;
      out[i * 3] = d[px] / 255;
      out[i * 3 + 1] = d[px + 1] / 255;
      out[i * 3 + 2] = d[px + 2] / 255;
    }

    return {
      title,
      size: lutSize,
      domMin: [0, 0, 0],
      domMax: [1, 1, 1],
      data: out,
    };
  }

  function exportCubeLutText(lut) {
    const lines = [
      `# Generated by PixCake Studio`,
      `TITLE "${lut.title || 'Custom LUT'}"`,
      `LUT_3D_SIZE ${lut.size}`,
      `DOMAIN_MIN 0.0 0.0 0.0`,
      `DOMAIN_MAX 1.0 1.0 1.0`,
    ];
    for (let i = 0; i < lut.data.length; i += 3) {
      lines.push(`${lut.data[i].toFixed(6)} ${lut.data[i + 1].toFixed(6)} ${lut.data[i + 2].toFixed(6)}`);
    }
    return lines.join('\n') + '\n';
  }

  // Pure-JS CRC32 & PNG tEXt chunk helpers for recipe embed / auto-import
  const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      tbl[n] = c >>> 0;
    }
    return tbl;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function writeU32BE(buf, offset, val) {
    buf[offset] = (val >>> 24) & 0xff;
    buf[offset + 1] = (val >>> 16) & 0xff;
    buf[offset + 2] = (val >>> 8) & 0xff;
    buf[offset + 3] = val & 0xff;
  }

  function readU32BE(buf, offset) {
    return ((buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3]) >>> 0;
  }

  const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

  function isPngBytes(bytes) {
    if (!bytes || bytes.length < 8) return false;
    for (let i = 0; i < 8; i++) {
      if (bytes[i] !== PNG_SIG[i]) return false;
    }
    return true;
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function buildPngTextChunk(keyword, text) {
    const enc = new TextEncoder();
    const kBytes = enc.encode(keyword);
    const tBytes = enc.encode(text);
    const dataLen = kBytes.length + 1 + tBytes.length;
    const chunk = new Uint8Array(12 + dataLen);
    writeU32BE(chunk, 0, dataLen);
    chunk[4] = 0x74; // 't'
    chunk[5] = 0x45; // 'E'
    chunk[6] = 0x58; // 'X'
    chunk[7] = 0x74; // 't'
    chunk.set(kBytes, 8);
    chunk[8 + kBytes.length] = 0;
    chunk.set(tBytes, 8 + kBytes.length + 1);
    const crc = crc32(chunk.subarray(4, 8 + dataLen));
    writeU32BE(chunk, 8 + dataLen, crc);
    return chunk;
  }

  // Embed a PixCakePreset tEXt chunk into a PNG data URL before IEND
  function embedPngRecipe(dataUrl, shareCode, keyword = 'PixCakePreset') {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
      return dataUrl;
    }
    const rawB64 = dataUrl.slice('data:image/png;base64,'.length);
    const bytes = base64ToBytes(rawB64);
    if (!isPngBytes(bytes)) return dataUrl;

    const dec = new TextDecoder();
    const parts = [bytes.subarray(0, 8)];
    let offset = 8;
    const newChunk = buildPngTextChunk(keyword, String(shareCode || ''));
    let inserted = false;

    while (offset + 8 <= bytes.length) {
      const len = readU32BE(bytes, offset);
      const total = 12 + len;
      if (offset + total > bytes.length) break;
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);

      if (type === 'tEXt') {
        const data = bytes.subarray(offset + 8, offset + 8 + len);
        const nul = data.indexOf(0);
        if (nul > 0 && dec.decode(data.subarray(0, nul)) === keyword) {
          offset += total;
          continue; // replace existing chunk with same keyword
        }
      }
      if (type === 'IEND' && !inserted) {
        parts.push(newChunk);
        inserted = true;
      }
      parts.push(bytes.subarray(offset, offset + total));
      offset += total;
    }
    if (!inserted) parts.push(newChunk);

    let totalLen = 0;
    for (const p of parts) totalLen += p.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return `data:image/png;base64,${bytesToBase64(out)}`;
  }

  // Extract a PixCakePreset tEXt chunk from a PNG ArrayBuffer or Uint8Array
  function extractPngRecipe(buffer, keyword = 'PixCakePreset') {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer || 0);
    if (!isPngBytes(bytes)) return null;
    const dec = new TextDecoder();
    let offset = 8;
    while (offset + 8 <= bytes.length) {
      const len = readU32BE(bytes, offset);
      const total = 12 + len;
      if (offset + total > bytes.length) break;
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
      if (type === 'tEXt') {
        const data = bytes.subarray(offset + 8, offset + 8 + len);
        const nul = data.indexOf(0);
        if (nul > 0 && dec.decode(data.subarray(0, nul)) === keyword) {
          return dec.decode(data.subarray(nul + 1));
        }
      }
      if (type === 'IEND') break;
      offset += total;
    }
    return null;
  }

  const api = {
    HSL_BANDS,
    CURVE_CHANNELS,
    PRESETS,
    RESHAPE_KEYS,
    PARAMETRIC_KEYS,
    WARP_GRID_W,
    WARP_GRID_H,
    createEmptyWarpGrid,
    cloneWarpGrid,
    createDefaultLandmarks,
    cloneLandmarks,
    createDefaultCurves,
    cloneCurves,
    isIdentityCurve,
    hasActiveCurves,
    buildCurveLut,
    createDefaultTransform,
    cloneTransform,
    isDefaultTransform,
    renderTransformedCanvas,
    createDefaultParams,
    cloneParams,
    isDefaultParams,
    hasActiveReshape,
    estimateInitialLandmarks,
    applyLiquifyStroke,
    buildCombinedWarpGrid,
    warpImageBilinear,
    applyHealAndBrightStrokes,
    applyLocalStrokes,
    computeSkinMask,
    parseCubeLUT,
    parseXmpPreset,
    parseJsonPreset,
    encodeShareCode,
    decodeShareCode,
    crc32,
    embedPngRecipe,
    extractPngRecipe,
    createIdentityClutCanvas,
    extractLutFromClutImage,
    exportCubeLutText,
    analyzeReferenceImage,
    processImage,
    renderHistogram,
    createStudioPortraitSample,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.PixEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
