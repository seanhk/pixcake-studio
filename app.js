/* 像素蛋糕 Studio — 交互与工作流控制器 */
(function () {
  'use strict';

  const {
    HSL_BANDS,
    PRESETS,
    RESHAPE_KEYS,
    PARAMETRIC_KEYS,
    createEmptyWarpGrid,
    createDefaultLandmarks,
    createDefaultCurves,
    cloneCurves,
    buildCurveLut,
    createDefaultTransform,
    isDefaultTransform,
    renderTransformedCanvas,
    createDefaultParams,
    cloneParams,
    isDefaultParams,
    estimateInitialLandmarks,
    applyLiquifyStroke,
    computeSkinMask,
    parseCubeLUT,
    parseXmpPreset,
    parseJsonPreset,
    encodeShareCode,
    decodeShareCode,
    embedPngRecipe,
    extractPngRecipe,
    createIdentityClutCanvas,
    extractLutFromClutImage,
    exportCubeLutText,
    analyzeReferenceImage,
    processImage,
    renderHistogram,
    createStudioPortraitSample,
  } = window.PixEngine;

  const PRESET_STORAGE_KEY = 'pixcake_custom_presets_v1';
  const lutStore = new Map();

  const PORTRAIT_CONTROLS = [
    { group: '皮肤精修' },
    { key: 'smooth', label: '磨皮（高低频）', min: 0, max: 100, def: 0 },
    { key: 'evenness', label: '匀肤祛瑕', min: 0, max: 100, def: 0 },
    { key: 'antiShine', label: '去油光', min: 0, max: 100, def: 0 },
    { group: '肤色与气色' },
    { key: 'whiten', label: '肤色美白', min: -50, max: 100, def: 0 },
    { key: 'rosy', label: '红润气色', min: -50, max: 100, def: 0 },
    { group: '细节与淡纹' },
    { key: 'darkCircle', label: '祛黑眼圈', min: 0, max: 100, def: 0 },
    { key: 'nasolabial', label: '祛法令纹', min: 0, max: 100, def: 0 },
    { group: '五官立体' },
    { key: 'clarity', label: '五官清晰', min: -50, max: 100, def: 0 },
    { key: 'eyeBright', label: '明眸亮眼', min: 0, max: 100, def: 0 },
    { key: 'teethWhiten', label: '牙齿美白', min: 0, max: 100, def: 0 },
    { group: '自然妆容' },
    { key: 'lipTint', label: '水润口红', min: 0, max: 100, def: 0 },
    { key: 'blush', label: '元气腮红', min: 0, max: 100, def: 0 },
    { key: 'contour', label: '立体修容', min: 0, max: 100, def: 0 },
    { key: 'eyebrowTint', label: '眉色加深', min: 0, max: 100, def: 0 },
    { group: '景深虚化' },
    { key: 'bgBlur', label: '背景虚化', min: 0, max: 100, def: 0 },
  ];

  const RESHAPE_CONTROLS = [
    { group: '面部轮廓' },
    { key: 'faceSlim', label: '瘦脸', min: -100, max: 100, def: 0 },
    { key: 'jawV', label: 'V脸下颌', min: 0, max: 100, def: 0 },
    { key: 'chinLen', label: '下巴长短', min: -100, max: 100, def: 0 },
    { key: 'forehead', label: '额头发际线', min: -100, max: 100, def: 0 },
    { key: 'headSmall', label: '小头', min: -100, max: 100, def: 0 },
    { group: '五官精修' },
    { key: 'eyeScale', label: '大眼', min: -100, max: 100, def: 0 },
    { key: 'eyeDist', label: '眼距', min: -100, max: 100, def: 0 },
    { key: 'noseSlim', label: '瘦鼻翼', min: -100, max: 100, def: 0 },
    { key: 'noseLen', label: '鼻长', min: -100, max: 100, def: 0 },
    { key: 'mouthScale', label: '嘴型大小', min: -100, max: 100, def: 0 },
    { key: 'smile', label: '微笑嘴角', min: -100, max: 100, def: 0 },
    { group: '身材美型' },
    { key: 'bodySlim', label: '全身瘦身', min: -100, max: 100, def: 0 },
    { key: 'waistSlim', label: '纤腰收腹', min: -100, max: 100, def: 0 },
    { key: 'legLength', label: '长腿拉伸', min: 0, max: 100, def: 0 },
  ];

  const COLOR_CONTROLS = [
    { group: '白平衡' },
    { key: 'temp', label: '色温', min: -100, max: 100, def: 0 },
    { key: 'tint', label: '色调', min: -100, max: 100, def: 0 },
    { group: '光影' },
    { key: 'exposure', label: '曝光', min: -100, max: 100, def: 0 },
    { key: 'contrast', label: '对比度', min: -100, max: 100, def: 0 },
    { key: 'highlights', label: '高光', min: -100, max: 100, def: 0 },
    { key: 'shadows', label: '阴影', min: -100, max: 100, def: 0 },
    { key: 'whites', label: '白色', min: -100, max: 100, def: 0 },
    { key: 'blacks', label: '黑色', min: -100, max: 100, def: 0 },
    { group: '质感' },
    { key: 'vibrance', label: '自然饱和度', min: -100, max: 100, def: 0 },
    { key: 'saturation', label: '饱和度', min: -100, max: 100, def: 0 },
    { key: 'sharpen', label: '锐化', min: 0, max: 100, def: 0 },
    { key: 'grain', label: '胶片颗粒', min: 0, max: 100, def: 0 },
    { key: 'vignette', label: '暗角', min: 0, max: 100, def: 0 },
  ];

  const state = {
    photos: [],
    currentIndex: -1,
    filter: 'all',
    compareMode: true,
    splitPos: 0.5,
    showSkinMask: false,
    peekOriginal: false,
    zoom: 1,
    activeHslBand: 'orange',
    activeCurveChannel: 'rgb',
    draggingCurveIdx: -1,
    activeCropAspect: 'free',
    activeTool: 'none',
    showLandmarks: false,
    brushRadiusPx: 36,
    brushStrength: 65,
    cloneSrc: null,
    hoverPos: null,
    draggingLandmark: null,
    painting: false,
    lastPaintPos: null,
    customPresets: loadCustomPresets(),
    history: [],
    historyIdx: -1,
    renderRaf: 0,
  };

  function loadCustomPresets() {
    try {
      const raw = localStorage.getItem(PRESET_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function saveCustomPresets() {
    try {
      const persistable = state.customPresets.filter((p) => p.format !== 'LUT');
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(persistable));
    } catch {
      // Ignore storage quota errors
    }
  }

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const canvasOrig = $('canvasOriginal');
  const canvasEdit = $('canvasEdited');
  const canvasOverlay = $('canvasOverlay');
  const ctxOrig = canvasOrig.getContext('2d');
  const ctxEdit = canvasEdit.getContext('2d');
  const ctxOverlay = canvasOverlay.getContext('2d');
  const afterClip = $('afterClip');
  const splitHandle = $('splitHandle');
  const stage = $('stage');
  const canvasWrap = $('canvasWrap');
  const histogramCanvas = $('histogramCanvas');
  const curveCanvas = $('curveCanvas');
  const ctxCurve = curveCanvas ? curveCanvas.getContext('2d') : null;

  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  function currentPhoto() {
    return state.photos[state.currentIndex] || null;
  }

  function pushHistory(params) {
    const snap = cloneParams(params);
    state.history = state.history.slice(0, state.historyIdx + 1);
    state.history.push(snap);
    if (state.history.length > 40) state.history.shift();
    state.historyIdx = state.history.length - 1;
    updateUndoRedoButtons();
  }

  function updateUndoRedoButtons() {
    $('btnUndo').disabled = state.historyIdx <= 0;
    $('btnRedo').disabled = state.historyIdx >= state.history.length - 1;
  }

  function buildSliders(container, specs, getter, setter) {
    container.innerHTML = '';
    for (const s of specs) {
      if (s.group) {
        const div = document.createElement('div');
        div.className = 'group-divider';
        div.textContent = s.group;
        container.appendChild(div);
        continue;
      }
      const item = document.createElement('div');
      item.className = 'slider-item';
      const head = document.createElement('div');
      head.className = 'slider-head';
      const label = document.createElement('span');
      label.className = 'slider-label';
      label.textContent = s.label;
      label.title = '双击恢复默认值';
      const val = document.createElement('span');
      val.className = 'slider-val';
      val.dataset.valKey = s.key;
      val.textContent = String(getter(s.key));

      const input = document.createElement('input');
      input.type = 'range';
      input.min = s.min;
      input.max = s.max;
      input.step = 1;
      input.value = getter(s.key);
      input.dataset.key = s.key;

      input.addEventListener('input', () => {
        const v = Number(input.value);
        val.textContent = String(v);
        setter(s.key, v, false);
      });
      input.addEventListener('change', () => {
        setter(s.key, Number(input.value), true);
      });
      label.addEventListener('dblclick', () => {
        input.value = s.def;
        val.textContent = String(s.def);
        setter(s.key, s.def, true);
      });

      head.append(label, val);
      item.append(head, input);
      container.appendChild(item);
    }
  }

  function initInspectorUI() {
    buildSliders(
      $('portraitSliders'),
      PORTRAIT_CONTROLS,
      (k) => currentPhoto()?.params[k] ?? 0,
      (k, v, commit) => updateParam(k, v, commit)
    );
    buildSliders(
      $('reshapeSliders'),
      RESHAPE_CONTROLS,
      (k) => currentPhoto()?.params[k] ?? 0,
      (k, v, commit) => updateParam(k, v, commit)
    );
    buildSliders(
      $('colorSliders'),
      COLOR_CONTROLS,
      (k) => currentPhoto()?.params[k] ?? 0,
      (k, v, commit) => updateParam(k, v, commit)
    );

    // HSL Swatches
    const swatches = $('hslSwatches');
    swatches.innerHTML = '';
    for (const band of HSL_BANDS) {
      const btn = document.createElement('button');
      btn.className = 'hsl-swatch' + (band.key === state.activeHslBand ? ' active' : '');
      btn.style.background = band.color;
      btn.title = band.label;
      btn.addEventListener('click', () => {
        state.activeHslBand = band.key;
        swatches.querySelectorAll('.hsl-swatch').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        syncInspectorValues();
      });
      swatches.appendChild(btn);
    }
    buildSliders(
      $('hslSliders'),
      [
        { key: 'h', label: '色相 (Hue)', min: -100, max: 100, def: 0 },
        { key: 's', label: '饱和度 (Sat)', min: -100, max: 100, def: 0 },
        { key: 'l', label: '明度 (Lum)', min: -100, max: 100, def: 0 },
      ],
      (k) => currentPhoto()?.params.hsl[state.activeHslBand][k] ?? 0,
      (k, v, commit) => {
        const photo = currentPhoto();
        if (!photo) return;
        photo.params.hsl[state.activeHslBand][k] = v;
        photo.params.activePreset = 'custom';
        if (commit) pushHistory(photo.params);
        scheduleRender();
        renderFilmstrip();
      }
    );

    // Presets
    renderPresetGrid();

    // Rail tabs
    document.querySelectorAll('.rail-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.rail-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
      });
    });
  }

  function renderPresetGrid() {
    const grid = $('presetGrid');
    if (!grid) return;
    grid.innerHTML = '';
    const activeId = currentPhoto()?.params.activePreset;
    const allPresets = [...PRESETS, ...state.customPresets];
    for (const preset of allPresets) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'preset-card' + (preset.id === activeId ? ' active' : '');
      card.dataset.preset = preset.id;

      const badge = preset.format ? `<span class="preset-badge">${preset.format}</span>` : '';
      const del = preset.custom ? `<span class="preset-del" title="删除预设">×</span>` : '';
      card.innerHTML = `${badge}${del}<div class="preset-name">${preset.name}</div><div class="preset-desc">${preset.desc}</div>`;

      card.addEventListener('click', (e) => {
        if (e.target.classList.contains('preset-del')) {
          e.stopPropagation();
          state.customPresets = state.customPresets.filter((p) => p.id !== preset.id);
          if (preset.lutId) lutStore.delete(preset.lutId);
          saveCustomPresets();
          renderPresetGrid();
          toast(`已删除预设：${preset.name}`);
          return;
        }
        applyPreset(preset);
      });
      grid.appendChild(card);
    }
  }

  function syncLutControl() {
    const p = currentPhoto()?.params;
    const wrap = $('lutControl');
    if (!wrap) return;
    const hasLut = Boolean(p?.lutId && lutStore.has(p.lutId));
    wrap.hidden = !hasLut;
    if (hasLut) {
      const v = p.lutStrength ?? 100;
      $('lutStrength').value = v;
      $('lutStrengthVal').textContent = String(v);
    }
  }

  function syncInspectorValues() {
    const p = currentPhoto()?.params || createDefaultParams();
    document.querySelectorAll('#portraitSliders input[type="range"], #reshapeSliders input[type="range"], #colorSliders input[type="range"]').forEach((inp) => {
      const v = p[inp.dataset.key] ?? 0;
      inp.value = v;
      const valEl = inp.parentElement.querySelector('.slider-val');
      if (valEl) valEl.textContent = String(v);
    });
    const hslBand = p.hsl[state.activeHslBand] || { h: 0, s: 0, l: 0 };
    document.querySelectorAll('#hslSliders input[type="range"]').forEach((inp) => {
      const v = hslBand[inp.dataset.key] ?? 0;
      inp.value = v;
      const valEl = inp.parentElement.querySelector('.slider-val');
      if (valEl) valEl.textContent = String(v);
    });
    document.querySelectorAll('.preset-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.preset === p.activePreset);
    });
    syncLutControl();
    drawCurveEditor();
    syncCropControls();
  }

  const CURVE_COLORS = {
    rgb: '#e2e8f0',
    r: '#ef4444',
    g: '#22c55e',
    b: '#3b82f6',
  };

  function getActiveCurvePoints() {
    const photo = currentPhoto();
    if (!photo) return [[0, 0], [255, 255]];
    if (!photo.params.curves) photo.params.curves = createDefaultCurves();
    return photo.params.curves[state.activeCurveChannel] || [[0, 0], [255, 255]];
  }

  function drawCurveEditor() {
    if (!curveCanvas || !ctxCurve) return;
    const w = curveCanvas.width;
    const h = curveCanvas.height;
    const pad = 10;
    const iw = w - pad * 2;
    const ih = h - pad * 2;

    ctxCurve.clearRect(0, 0, w, h);
    ctxCurve.fillStyle = '#0d0f13';
    ctxCurve.fillRect(0, 0, w, h);

    // 4x4 grid
    ctxCurve.strokeStyle = 'rgba(255,255,255,0.08)';
    ctxCurve.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gx = pad + (iw * i) / 4;
      const gy = pad + (ih * i) / 4;
      ctxCurve.beginPath();
      ctxCurve.moveTo(gx, pad); ctxCurve.lineTo(gx, pad + ih);
      ctxCurve.moveTo(pad, gy); ctxCurve.lineTo(pad + iw, gy);
      ctxCurve.stroke();
    }

    // Identity diagonal
    ctxCurve.strokeStyle = 'rgba(255,255,255,0.18)';
    ctxCurve.setLineDash([4, 4]);
    ctxCurve.beginPath();
    ctxCurve.moveTo(pad, pad + ih);
    ctxCurve.lineTo(pad + iw, pad);
    ctxCurve.stroke();
    ctxCurve.setLineDash([]);

    const pts = getActiveCurvePoints();
    const lut = buildCurveLut(pts);
    ctxCurve.strokeStyle = CURVE_COLORS[state.activeCurveChannel] || '#e2e8f0';
    ctxCurve.lineWidth = 2;
    ctxCurve.beginPath();
    for (let x = 0; x < 256; x++) {
      const cx = pad + (x / 255) * iw;
      const cy = pad + (1 - lut[x] / 255) * ih;
      if (x === 0) ctxCurve.moveTo(cx, cy);
      else ctxCurve.lineTo(cx, cy);
    }
    ctxCurve.stroke();

    // Control points
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      const cx = pad + (px / 255) * iw;
      const cy = pad + (1 - py / 255) * ih;
      const active = i === state.draggingCurveIdx;
      ctxCurve.beginPath();
      ctxCurve.arc(cx, cy, active ? 5.5 : 4.2, 0, Math.PI * 2);
      ctxCurve.fillStyle = active ? '#fff' : '#0f1013';
      ctxCurve.fill();
      ctxCurve.strokeStyle = CURVE_COLORS[state.activeCurveChannel] || '#fff';
      ctxCurve.lineWidth = 1.8;
      ctxCurve.stroke();
    }
  }

  function syncCropControls() {
    const p = currentPhoto()?.params;
    const tr = p?.transform || createDefaultTransform();
    const angEl = $('straightenAngle');
    const valEl = $('straightenVal');
    if (angEl) angEl.value = tr.angle || 0;
    if (valEl) valEl.textContent = `${tr.angle || 0}°`;
    $('btnFlipH')?.classList.toggle('active', Boolean(tr.flipH));
    $('btnFlipV')?.classList.toggle('active', Boolean(tr.flipV));
    document.querySelectorAll('#cropAspectGrid .tool-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.aspect === state.activeCropAspect);
    });
  }

  function computeAspectCrop(origW, origH, rotate90, aspectKey) {
    if (aspectKey === 'free' || aspectKey === 'orig') {
      return { x: 0, y: 0, w: 1, h: 1 };
    }
    const ratios = {
      '1:1': 1,
      '4:5': 4 / 5,
      '3:4': 3 / 4,
      '16:9': 16 / 9,
      '5:7': 5 / 7,
    };
    const targetRatio = ratios[aspectKey];
    if (!targetRatio) return { x: 0, y: 0, w: 1, h: 1 };
    const curW = (rotate90 % 2 === 1) ? origH : origW;
    const curH = (rotate90 % 2 === 1) ? origW : origH;
    const curRatio = curW / Math.max(1, curH);
    if (curRatio > targetRatio) {
      const cw = targetRatio / curRatio;
      return { x: (1 - cw) * 0.5, y: 0, w: cw, h: 1 };
    }
    const ch = curRatio / targetRatio;
    return { x: 0, y: (1 - ch) * 0.5, w: 1, h: ch };
  }

  async function autoDetectLandmarks(photo) {
    if (!photo) return;
    const btn = $('btnAutoLandmarks');
    const prevLabel = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '识别中...';
    }
    try {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
      );
      const faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        },
        runningMode: 'IMAGE',
        numFaces: 1,
      });
      const result = faceLandmarker.detect(photo.origCanvas);
      faceLandmarker.close?.();
      const lmList = result?.faceLandmarks?.[0];
      if (lmList && lmList.length >= 454) {
        const pt = (idx) => ({ x: lmList[idx].x, y: lmList[idx].y });
        const le = pt(33), le2 = pt(133);
        const re = pt(362), re2 = pt(263);
        const nose = pt(1);
        const mL = pt(61), mR = pt(291), mT = pt(13), mB = pt(14);
        const chin = pt(152);
        const forehead = pt(10);
        const cheekL = pt(234), cheekR = pt(454);
        const faceCX = (cheekL.x + cheekR.x) * 0.5;
        const faceCY = (forehead.y + chin.y) * 0.5;
        const faceRx = Math.max(0.06, Math.abs(cheekR.x - cheekL.x) * 0.52);
        const faceRy = Math.max(0.08, Math.abs(chin.y - forehead.y) * 0.54);
        photo.params.landmarks = {
          faceCenter: { x: faceCX, y: faceCY },
          faceRadius: { x: faceRx, y: faceRy },
          leftEye: { x: (le.x + le2.x) * 0.5, y: (le.y + le2.y) * 0.5 },
          rightEye: { x: (re.x + re2.x) * 0.5, y: (re.y + re2.y) * 0.5 },
          noseTip: nose,
          mouth: { x: (mL.x + mR.x) * 0.5, y: (mT.y + mB.y) * 0.5 },
          chin,
          foreheadY: forehead.y,
          waistCenter: { x: faceCX, y: Math.min(0.88, faceCY + faceRy * 1.95) },
          waistHalfW: Math.min(0.38, Math.max(0.12, faceRx * 1.45)),
          hipY: Math.min(0.92, faceCY + faceRy * 2.3),
          ankleY: 0.97,
        };
        state.showLandmarks = true;
        $('btnToggleLandmarks')?.classList.add('active');
        pushHistory(photo.params);
        updateOverlayInteraction();
        updateSplitUI();
        drawOverlay();
        scheduleRender();
        toast('已通过 MediaPipe 自动定位五官与身材锚点');
        return;
      }
      throw new Error('未检测到清晰人脸');
    } catch {
      photo.params.landmarks = estimateInitialLandmarks(photo.skinCache.mask, photo.previewW, photo.previewH);
      state.showLandmarks = true;
      $('btnToggleLandmarks')?.classList.add('active');
      pushHistory(photo.params);
      updateOverlayInteraction();
      updateSplitUI();
      drawOverlay();
      scheduleRender();
      toast('离线或未检测到人脸，已使用肤色启发式估算五官锚点');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevLabel || '自动识别五官/体型';
      }
    }
  }

  function updateParam(key, value, commit) {
    const photo = currentPhoto();
    if (!photo) return;
    photo.params[key] = value;
    photo.params.activePreset = 'custom';
    document.querySelectorAll('.preset-card').forEach((c) => c.classList.remove('active'));
    if (commit) pushHistory(photo.params);
    scheduleRender();
    renderFilmstrip();
  }

  function applyPreset(preset) {
    const photo = currentPhoto();
    if (!photo) return;
    const next = createDefaultParams();
    if (preset.patch) {
      for (const [k, v] of Object.entries(preset.patch)) {
        if (k === 'hsl') {
          for (const [band, cfg] of Object.entries(v)) {
            next.hsl[band] = { ...next.hsl[band], ...cfg };
          }
        } else {
          next[k] = v;
        }
      }
    }
    if (preset.lutId && lutStore.has(preset.lutId)) {
      next.lutId = preset.lutId;
      next.lutStrength = 100;
    }
    next.activePreset = preset.id;
    photo.params = next;
    pushHistory(photo.params);
    syncInspectorValues();
    scheduleRender();
    renderFilmstrip();
    toast(`已应用预设：${preset.name}`);
  }

  function importPresetFiles(fileList) {
    const files = Array.from(fileList);
    if (!files.length) return;
    let importedCount = 0;
    let lastPreset = null;

    files.forEach((file) => {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const text = String(ev.target.result || '');
          let preset = null;
          if (ext === 'cube') {
            const lut = parseCubeLUT(text, baseName);
            const id = `lut_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            lutStore.set(id, lut);
            preset = {
              id,
              name: lut.title || baseName,
              desc: `${lut.size}³ 3D LUT`,
              format: 'LUT',
              custom: true,
              lutId: id,
              patch: {},
            };
          } else if (ext === 'xmp') {
            const parsed = parseXmpPreset(text, baseName);
            preset = { id: `xmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, custom: true, ...parsed };
          } else if (ext === 'json') {
            const parsed = parseJsonPreset(text, baseName);
            preset = { id: `json_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, custom: true, ...parsed };
          } else {
            toast(`不支持的预设格式：.${ext}`);
            return;
          }
          state.customPresets.push(preset);
          saveCustomPresets();
          lastPreset = preset;
          importedCount++;
          renderPresetGrid();
          if (importedCount === 1 && lastPreset) {
            applyPreset(lastPreset);
            // Switch to presets tab so user sees the imported item
            document.querySelector('.rail-btn[data-tab="presets"]')?.click();
          }
          toast(`已导入预设：${preset.name}`);
        } catch (err) {
          toast(`导入失败 (${file.name})：${err.message}`);
        }
      };
      reader.readAsText(file);
    });
  }

  function exportCurrentPresetJson() {
    const photo = currentPhoto();
    if (!photo) return;
    const base = photo.name.replace(/\.[^.]+$/, '');
    const payload = {
      name: `${base}_预设`,
      desc: '像素蛋糕 Studio 导出',
      version: 1,
      params: cloneParams(photo.params),
    };
    delete payload.params.activePreset;
    delete payload.params.lutId;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}_preset.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('已导出当前预设 (.json)');
  }

  function updateSplitUI() {
    if (state.peekOriginal) {
      afterClip.style.clipPath = 'inset(0 0 0 100%)';
      splitHandle.style.display = 'none';
      return;
    }
    if (!state.compareMode || state.activeTool !== 'none' || state.showLandmarks) {
      afterClip.style.clipPath = 'inset(0 0 0 0)';
      splitHandle.style.display = 'none';
      return;
    }
    const pct = Math.round(state.splitPos * 1000) / 10;
    afterClip.style.clipPath = `inset(0 0 0 ${pct}%)`;
    splitHandle.style.display = 'flex';
    splitHandle.style.left = `${pct}%`;
  }

  function setActiveTool(tool) {
    state.activeTool = tool;
    document.querySelectorAll('#brushToolGrid .tool-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === tool);
    });
    if (tool !== 'none' && state.showLandmarks) {
      state.showLandmarks = false;
      $('btnToggleLandmarks')?.classList.remove('active');
    }
    updateOverlayInteraction();
    updateSplitUI();
    drawOverlay();
  }

  function updateOverlayInteraction() {
    const isBrush = state.activeTool !== 'none';
    const isLm = state.showLandmarks;
    canvasOverlay.classList.toggle('interactive', isBrush);
    canvasOverlay.classList.toggle('landmarks-mode', !isBrush && isLm);
    canvasOverlay.classList.toggle('dragging', Boolean(state.draggingLandmark));
  }

  function getLandmarkHandles(lm) {
    return [
      { id: 'faceCenter', label: '面中', x: lm.faceCenter.x, y: lm.faceCenter.y, color: '#60a5fa' },
      { id: 'faceSide', label: '脸宽', x: Math.min(0.98, lm.faceCenter.x + lm.faceRadius.x), y: lm.faceCenter.y, color: '#38bdf8' },
      { id: 'leftEye', label: '左眼', x: lm.leftEye.x, y: lm.leftEye.y, color: '#34d399' },
      { id: 'rightEye', label: '右眼', x: lm.rightEye.x, y: lm.rightEye.y, color: '#34d399' },
      { id: 'noseTip', label: '鼻尖', x: lm.noseTip.x, y: lm.noseTip.y, color: '#fbbf24' },
      { id: 'mouth', label: '嘴角', x: lm.mouth.x, y: lm.mouth.y, color: '#f472b6' },
      { id: 'chin', label: '下巴', x: lm.chin.x, y: lm.chin.y, color: '#a78bfa' },
      { id: 'foreheadY', label: '发际', x: lm.faceCenter.x, y: lm.foreheadY, color: '#a78bfa' },
      { id: 'waistCenter', label: '腰线', x: lm.waistCenter.x, y: lm.waistCenter.y, color: '#fb923c' },
      { id: 'waistSide', label: '腰宽', x: Math.min(0.98, lm.waistCenter.x + lm.waistHalfW), y: lm.waistCenter.y, color: '#fdba74' },
      { id: 'hipY', label: '胯部', x: lm.waistCenter.x, y: lm.hipY, color: '#facc15' },
      { id: 'ankleY', label: '脚踝', x: lm.waistCenter.x, y: lm.ankleY, color: '#facc15' },
    ];
  }

  function applyLandmarkDrag(lm, id, u, v) {
    u = Math.max(0.02, Math.min(0.98, u));
    v = Math.max(0.02, Math.min(0.98, v));
    if (id === 'faceCenter') {
      const dx = u - lm.faceCenter.x;
      const dy = v - lm.faceCenter.y;
      lm.faceCenter.x = u;
      lm.faceCenter.y = v;
      lm.leftEye.x = Math.max(0.02, Math.min(0.98, lm.leftEye.x + dx));
      lm.leftEye.y = Math.max(0.02, Math.min(0.98, lm.leftEye.y + dy));
      lm.rightEye.x = Math.max(0.02, Math.min(0.98, lm.rightEye.x + dx));
      lm.rightEye.y = Math.max(0.02, Math.min(0.98, lm.rightEye.y + dy));
      lm.noseTip.x = Math.max(0.02, Math.min(0.98, lm.noseTip.x + dx));
      lm.noseTip.y = Math.max(0.02, Math.min(0.98, lm.noseTip.y + dy));
      lm.mouth.x = Math.max(0.02, Math.min(0.98, lm.mouth.x + dx));
      lm.mouth.y = Math.max(0.02, Math.min(0.98, lm.mouth.y + dy));
      lm.chin.x = Math.max(0.02, Math.min(0.98, lm.chin.x + dx));
      lm.chin.y = Math.max(0.02, Math.min(0.98, lm.chin.y + dy));
      lm.foreheadY = Math.max(0.02, Math.min(0.95, lm.foreheadY + dy));
    } else if (id === 'faceSide') {
      lm.faceRadius.x = Math.max(0.06, Math.min(0.35, Math.abs(u - lm.faceCenter.x)));
    } else if (id === 'leftEye') {
      lm.leftEye.x = u; lm.leftEye.y = v;
    } else if (id === 'rightEye') {
      lm.rightEye.x = u; lm.rightEye.y = v;
    } else if (id === 'noseTip') {
      lm.noseTip.x = u; lm.noseTip.y = v;
    } else if (id === 'mouth') {
      lm.mouth.x = u; lm.mouth.y = v;
    } else if (id === 'chin') {
      lm.chin.x = u; lm.chin.y = v;
      lm.faceRadius.y = Math.max(0.07, Math.min(0.35, Math.abs(v - lm.faceCenter.y)));
    } else if (id === 'foreheadY') {
      lm.foreheadY = Math.min(lm.leftEye.y - 0.03, v);
    } else if (id === 'waistCenter') {
      lm.waistCenter.x = u; lm.waistCenter.y = v;
    } else if (id === 'waistSide') {
      lm.waistHalfW = Math.max(0.08, Math.min(0.42, Math.abs(u - lm.waistCenter.x)));
    } else if (id === 'hipY') {
      lm.hipY = Math.max(lm.waistCenter.y + 0.02, Math.min(lm.ankleY - 0.04, v));
    } else if (id === 'ankleY') {
      lm.ankleY = Math.max(lm.hipY + 0.04, v);
    }
  }

  function drawOverlay() {
    const w = canvasOverlay.width;
    const h = canvasOverlay.height;
    ctxOverlay.clearRect(0, 0, w, h);
    const photo = currentPhoto();
    if (!photo || !w || !h) return;

    if (state.showLandmarks) {
      const lm = photo.params.landmarks || createDefaultLandmarks();
      ctxOverlay.save();

      // Translucent face ellipse
      ctxOverlay.beginPath();
      ctxOverlay.ellipse(
        lm.faceCenter.x * w,
        lm.faceCenter.y * h,
        lm.faceRadius.x * w,
        lm.faceRadius.y * h,
        0,
        0,
        Math.PI * 2
      );
      ctxOverlay.fillStyle = 'rgba(59, 130, 246, 0.12)';
      ctxOverlay.fill();
      ctxOverlay.strokeStyle = 'rgba(96, 165, 250, 0.85)';
      ctxOverlay.lineWidth = 1.5;
      ctxOverlay.setLineDash([5, 4]);
      ctxOverlay.stroke();
      ctxOverlay.setLineDash([]);

      // Eye line & nose-mouth-chin spine
      ctxOverlay.beginPath();
      ctxOverlay.moveTo(lm.leftEye.x * w, lm.leftEye.y * h);
      ctxOverlay.lineTo(lm.rightEye.x * w, lm.rightEye.y * h);
      ctxOverlay.moveTo(lm.faceCenter.x * w, lm.foreheadY * h);
      ctxOverlay.lineTo(lm.noseTip.x * w, lm.noseTip.y * h);
      ctxOverlay.lineTo(lm.mouth.x * w, lm.mouth.y * h);
      ctxOverlay.lineTo(lm.chin.x * w, lm.chin.y * h);
      ctxOverlay.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctxOverlay.lineWidth = 1;
      ctxOverlay.stroke();

      // Waist / Hip / Ankle horizontal guides
      const drawGuide = (yNorm, xLeft, xRight, color) => {
        ctxOverlay.beginPath();
        ctxOverlay.moveTo(xLeft * w, yNorm * h);
        ctxOverlay.lineTo(xRight * w, yNorm * h);
        ctxOverlay.strokeStyle = color;
        ctxOverlay.lineWidth = 1.5;
        ctxOverlay.setLineDash([4, 4]);
        ctxOverlay.stroke();
        ctxOverlay.setLineDash([]);
      };
      drawGuide(lm.waistCenter.y, lm.waistCenter.x - lm.waistHalfW, lm.waistCenter.x + lm.waistHalfW, 'rgba(251, 146, 60, 0.85)');
      drawGuide(lm.hipY, Math.max(0.05, lm.waistCenter.x - lm.waistHalfW * 1.1), Math.min(0.95, lm.waistCenter.x + lm.waistHalfW * 1.1), 'rgba(250, 204, 21, 0.75)');
      drawGuide(lm.ankleY, Math.max(0.05, lm.waistCenter.x - lm.waistHalfW * 1.1), Math.min(0.95, lm.waistCenter.x + lm.waistHalfW * 1.1), 'rgba(250, 204, 21, 0.75)');

      // Draggable handles
      const handles = getLandmarkHandles(lm);
      ctxOverlay.font = '600 10px -apple-system, "PingFang SC", sans-serif';
      ctxOverlay.textBaseline = 'middle';
      for (const hd of handles) {
        const px = hd.x * w;
        const py = hd.y * h;
        const active = state.draggingLandmark === hd.id;
        ctxOverlay.beginPath();
        ctxOverlay.arc(px, py, active ? 7 : 5.5, 0, Math.PI * 2);
        ctxOverlay.fillStyle = hd.color;
        ctxOverlay.fill();
        ctxOverlay.strokeStyle = '#0f1013';
        ctxOverlay.lineWidth = 1.5;
        ctxOverlay.stroke();

        ctxOverlay.fillStyle = 'rgba(0,0,0,0.68)';
        ctxOverlay.fillRect(px + 8, py - 8, 28, 16);
        ctxOverlay.fillStyle = '#fff';
        ctxOverlay.fillText(hd.label, px + 11, py);
      }
      ctxOverlay.restore();
    }

    if (state.activeTool !== 'none') {
      const minDim = Math.min(w, h);
      const rPx = Math.max(4, (state.brushRadiusPx / 720) * minDim * 1.1);

      // Clone source crosshair
      if (state.activeTool === 'clone' && state.cloneSrc) {
        const sx = state.cloneSrc.u * w;
        const sy = state.cloneSrc.v * h;
        ctxOverlay.save();
        ctxOverlay.strokeStyle = '#fbbf24';
        ctxOverlay.lineWidth = 1.5;
        ctxOverlay.beginPath();
        ctxOverlay.moveTo(sx - 9, sy); ctxOverlay.lineTo(sx + 9, sy);
        ctxOverlay.moveTo(sx, sy - 9); ctxOverlay.lineTo(sx, sy + 9);
        ctxOverlay.stroke();
        ctxOverlay.beginPath();
        ctxOverlay.arc(sx, sy, 5, 0, Math.PI * 2);
        ctxOverlay.stroke();
        ctxOverlay.restore();
      }

      if (state.hoverPos) {
        const hx = state.hoverPos.u * w;
        const hy = state.hoverPos.v * h;
        ctxOverlay.save();
        const grad = ctxOverlay.createRadialGradient(hx, hy, rPx * 0.2, hx, hy, rPx);
        grad.addColorStop(0, 'rgba(96, 165, 250, 0.14)');
        grad.addColorStop(1, 'rgba(96, 165, 250, 0)');
        ctxOverlay.fillStyle = grad;
        ctxOverlay.beginPath();
        ctxOverlay.arc(hx, hy, rPx, 0, Math.PI * 2);
        ctxOverlay.fill();

        ctxOverlay.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctxOverlay.lineWidth = 1.25;
        ctxOverlay.beginPath();
        ctxOverlay.arc(hx, hy, rPx, 0, Math.PI * 2);
        ctxOverlay.stroke();

        ctxOverlay.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctxOverlay.lineWidth = 1;
        ctxOverlay.beginPath();
        ctxOverlay.arc(hx, hy, rPx + 1.2, 0, Math.PI * 2);
        ctxOverlay.stroke();
        ctxOverlay.restore();
      }
    }
  }

  function fitZoom() {
    const photo = currentPhoto();
    if (!photo) return;
    const rect = canvasWrap.getBoundingClientRect();
    const availW = Math.max(100, rect.width - 40);
    const availH = Math.max(100, rect.height - 40);
    const scale = Math.min(availW / photo.previewW, availH / photo.previewH, 1.5);
    state.zoom = Math.max(0.15, Math.min(3, scale));
    applyZoom();
  }

  function applyZoom() {
    stage.style.transform = `scale(${state.zoom})`;
    $('zoomLabel').textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function scheduleRender() {
    if (state.renderRaf) return;
    $('statusPill').textContent = '渲染中';
    state.renderRaf = requestAnimationFrame(() => {
      state.renderRaf = 0;
      renderCurrent();
    });
  }

  function renderCurrent() {
    const photo = currentPhoto();
    if (!photo) return;
    const res = processImage(photo.previewData, photo.params, {
      cachedSkin: photo.skinCache,
      showSkinMask: state.showSkinMask,
      lut: photo.params.lutId ? lutStore.get(photo.params.lutId) : null,
    });
    const tr = photo.params.transform;
    if (isDefaultTransform(tr)) {
      if (canvasOrig.width !== photo.previewW || canvasOrig.height !== photo.previewH) {
        canvasOrig.width = photo.previewW;
        canvasOrig.height = photo.previewH;
        canvasEdit.width = photo.previewW;
        canvasEdit.height = photo.previewH;
        canvasOverlay.width = photo.previewW;
        canvasOverlay.height = photo.previewH;
        ctxOrig.putImageData(photo.previewData, 0, 0);
        fitZoom();
      }
      ctxEdit.putImageData(res.imageData, 0, 0);
    } else {
      const tmpOrig = document.createElement('canvas');
      tmpOrig.width = photo.previewW;
      tmpOrig.height = photo.previewH;
      tmpOrig.getContext('2d').putImageData(photo.previewData, 0, 0);
      const tOrig = renderTransformedCanvas(tmpOrig, tr);

      const tmpEdit = document.createElement('canvas');
      tmpEdit.width = photo.previewW;
      tmpEdit.height = photo.previewH;
      tmpEdit.getContext('2d').putImageData(res.imageData, 0, 0);
      const tEdit = renderTransformedCanvas(tmpEdit, tr);

      if (canvasOrig.width !== tEdit.width || canvasOrig.height !== tEdit.height) {
        canvasOrig.width = tEdit.width;
        canvasOrig.height = tEdit.height;
        canvasEdit.width = tEdit.width;
        canvasEdit.height = tEdit.height;
        canvasOverlay.width = tEdit.width;
        canvasOverlay.height = tEdit.height;
        fitZoom();
      }
      ctxOrig.drawImage(tOrig, 0, 0);
      ctxEdit.drawImage(tEdit, 0, 0);
      drawOverlay();
    }
    renderHistogram(histogramCanvas, res.imageData);
    $('metaTime').textContent = `渲染 ${res.renderMs.toFixed(1)}ms`;
    $('skinCoverage').textContent = `肤色占比 ${(res.skinCoverage * 100).toFixed(1)}%`;
    $('statusPill').textContent = state.showSkinMask ? '蒙版预览' : '就绪';
    updateSplitUI();
  }

  function selectPhoto(index) {
    if (index < 0 || index >= state.photos.length) return;
    state.currentIndex = index;
    const photo = state.photos[index];

    canvasOrig.width = photo.previewW;
    canvasOrig.height = photo.previewH;
    canvasEdit.width = photo.previewW;
    canvasEdit.height = photo.previewH;
    canvasOverlay.width = photo.previewW;
    canvasOverlay.height = photo.previewH;
    ctxOrig.putImageData(photo.previewData, 0, 0);

    $('metaName').textContent = photo.name;
    $('metaDims').textContent = `${photo.origW} × ${photo.origH}`;
    state.history = [cloneParams(photo.params)];
    state.historyIdx = 0;
    state.cloneSrc = null;
    updateUndoRedoButtons();
    syncInspectorValues();
    fitZoom();
    updateOverlayInteraction();
    drawOverlay();
    scheduleRender();
    renderFilmstrip();
  }

  function renderFilmstrip() {
    const strip = $('filmstrip');
    strip.innerHTML = '';
    const filter = state.filter;
    let visible = 0;
    state.photos.forEach((p, idx) => {
      const edited = !isDefaultParams(p.params);
      if (filter === 'edited' && !edited) return;
      if (filter === 'raw' && edited) return;
      visible++;
      const card = document.createElement('div');
      card.className = 'thumb-card' + (idx === state.currentIndex ? ' active' : '');
      card.innerHTML = `
        <img src="${p.thumbUrl}" alt="${p.name}" />
        <div class="thumb-meta">
          <span class="thumb-name" title="${p.name}">${p.name}</span>
          ${edited ? '<span class="thumb-dot" title="已精修"></span>' : ''}
        </div>
      `;
      card.addEventListener('click', () => selectPhoto(idx));
      strip.appendChild(card);
    });
    $('photoCount').textContent = String(visible);
  }

  function registerCanvasAsPhoto(canvas, name, presetAfterLoad = null) {
    const origW = canvas.width;
    const origH = canvas.height;
    // Preview working resolution cap for silky-smooth real-time sliders
    const maxEdge = 960;
    const scale = Math.min(1, maxEdge / Math.max(origW, origH));
    const previewW = Math.max(1, Math.round(origW * scale));
    const previewH = Math.max(1, Math.round(origH * scale));

    const prevCanvas = document.createElement('canvas');
    prevCanvas.width = previewW;
    prevCanvas.height = previewH;
    const pctx = prevCanvas.getContext('2d');
    pctx.drawImage(canvas, 0, 0, previewW, previewH);
    const previewData = pctx.getImageData(0, 0, previewW, previewH);
    const skinCache = computeSkinMask(previewData.data, previewW, previewH);

    const thumbUrl = prevCanvas.toDataURL('image/jpeg', 0.72);
    const params = createDefaultParams();
    params.landmarks = estimateInitialLandmarks(skinCache.mask, previewW, previewH);
    if (presetAfterLoad) {
      Object.assign(params, presetAfterLoad.patch);
      params.activePreset = presetAfterLoad.id;
    }

    state.photos.push({
      name,
      origCanvas: canvas,
      origW,
      origH,
      previewW,
      previewH,
      previewData,
      skinCache,
      thumbUrl,
      params,
    });
  }

  function loadImageFiles(fileList) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    let loaded = 0;
    let recipeAppliedCount = 0;
    const startIdx = state.photos.length;
    files.forEach((file) => {
      const isPng = file.type === 'image/png' || /\.png$/i.test(file.name);
      const handleDataUrl = (dataUrl, embeddedCode) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          let presetAfterLoad = null;
          if (embeddedCode) {
            try {
              const parsed = decodeShareCode(embeddedCode);
              if (parsed) {
                presetAfterLoad = { id: 'png_recipe', patch: parsed.patch };
                recipeAppliedCount++;
              }
            } catch {
              // Ignore malformed embedded metadata
            }
          }
          registerCanvasAsPhoto(c, file.name, presetAfterLoad);
          loaded++;
          if (loaded === files.length) {
            selectPhoto(startIdx);
            if (recipeAppliedCount > 0) {
              toast(`已导入 ${files.length} 张照片，并自动读取 ${recipeAppliedCount} 张 PNG 内嵌配方`);
            } else {
              toast(`已导入 ${files.length} 张照片`);
            }
          }
        };
        img.src = dataUrl;
      };

      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target.result;
        if (isPng) {
          const bufReader = new FileReader();
          bufReader.onload = (bev) => {
            const recipe = extractPngRecipe(bev.target.result);
            handleDataUrl(dataUrl, recipe);
          };
          bufReader.onerror = () => handleDataUrl(dataUrl, null);
          bufReader.readAsArrayBuffer(file);
        } else {
          handleDataUrl(dataUrl, null);
        }
      };
      reader.readAsDataURL(file);
    });
  }

  function loadBuiltInSamples() {
    state.photos = [];
    const s1 = createStudioPortraitSample(0);
    const s2 = createStudioPortraitSample(1);
    const creamPreset = PRESETS.find((p) => p.id === 'cream');
    registerCanvasAsPhoto(s1, '棚拍人像_01.png', creamPreset);
    registerCanvasAsPhoto(s2, '暖调婚纱_02.png', null);
    selectPhoto(0);
  }

  function exportPhoto(photo, format, quality, scale, watermark) {
    const tw = Math.max(1, Math.round(photo.origW * scale));
    const th = Math.max(1, Math.round(photo.origH * scale));
    const work = document.createElement('canvas');
    work.width = tw; work.height = th;
    const wctx = work.getContext('2d');
    wctx.drawImage(photo.origCanvas, 0, 0, tw, th);
    const srcData = wctx.getImageData(0, 0, tw, th);
    const res = processImage(srcData, photo.params, {
      lut: photo.params.lutId ? lutStore.get(photo.params.lutId) : null,
    });
    wctx.putImageData(res.imageData, 0, 0);

    // Apply non-destructive crop / rotate / straighten / flip identically to preview
    const finalCanvas = renderTransformedCanvas(work, photo.params.transform);
    const fw = finalCanvas.width;
    const fh = finalCanvas.height;

    if (watermark) {
      const fctx = finalCanvas.getContext('2d');
      const fontSize = Math.max(14, Math.round(fw * 0.022));
      fctx.save();
      fctx.font = `600 ${fontSize}px -apple-system, "PingFang SC", sans-serif`;
      fctx.fillStyle = 'rgba(255,255,255,0.68)';
      fctx.textAlign = 'right';
      fctx.textBaseline = 'bottom';
      fctx.shadowColor = 'rgba(0,0,0,0.45)';
      fctx.shadowBlur = 6;
      fctx.fillText('像素蛋糕 Studio · 样片', fw - fontSize, fh - fontSize * 0.8);
      fctx.restore();
    }

    const ext = format === 'image/png' ? 'png' : (format === 'image/webp' ? 'webp' : 'jpg');
    const base = photo.name.replace(/\.[^.]+$/, '');
    let outUrl = finalCanvas.toDataURL(format, quality);
    if (format === 'image/png') {
      const shareCode = encodeShareCode(`${base}_配方`, photo.params);
      outUrl = embedPngRecipe(outUrl, shareCode, 'PixCakePreset');
    }
    const a = document.createElement('a');
    a.download = `${base}_精修.${ext}`;
    a.href = outUrl;
    a.click();
  }

  function bindEvents() {
    $('fileInput').addEventListener('change', (e) => {
      loadImageFiles(e.target.files);
      e.target.value = '';
    });

    $('presetInput').addEventListener('change', (e) => {
      importPresetFiles(e.target.files);
      e.target.value = '';
    });

    $('refImgInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const photo = currentPhoto();
      if (!photo) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          const maxE = 320;
          const sc = Math.min(1, maxE / Math.max(img.naturalWidth, img.naturalHeight));
          c.width = Math.max(1, Math.round(img.naturalWidth * sc));
          c.height = Math.max(1, Math.round(img.naturalHeight * sc));
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, c.width, c.height);
          const refData = ctx.getImageData(0, 0, c.width, c.height);
          const patch = analyzeReferenceImage(refData, photo.previewData);
          const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 14);
          const preset = {
            id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: baseName || '参考图仿色',
            desc: '自动仿色预设',
            format: '仿色',
            custom: true,
            patch,
          };
          state.customPresets.push(preset);
          saveCustomPresets();
          renderPresetGrid();
          applyPreset(preset);
          toast(`已完成仿色并保存：${preset.name}`);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });

    $('btnExportPreset').addEventListener('click', exportCurrentPresetJson);

    $('btnDownloadClut').addEventListener('click', () => {
      const c = createIdentityClutCanvas(16, 8);
      const a = document.createElement('a');
      a.download = 'pixcake_identity_clut_512.png';
      a.href = c.toDataURL('image/png');
      a.click();
      toast('已下载基准色卡：放进像素蛋糕套预设后导出再点「色卡提取LUT」');
    });

    $('clutImgInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const imgData = ctx.getImageData(0, 0, c.width, c.height);
          const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 14) || '色卡复刻';
          const lut = extractLutFromClutImage(imgData, baseName, 16);
          const id = `clut_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          lutStore.set(id, lut);
          const preset = {
            id,
            name: baseName,
            desc: '16³ 色卡提取',
            format: 'LUT',
            custom: true,
            lutId: id,
            patch: {},
          };
          state.customPresets.push(preset);
          renderPresetGrid();
          applyPreset(preset);
          // Also offer immediate .cube download via helper
          const cubeText = exportCubeLutText(lut);
          console.info(`[CLUT] 已生成 .cube (${cubeText.length} bytes): ${baseName}.cube`);
          toast(`已从色卡提取 3D LUT：${baseName}`);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });

    $('btnCopyCode').addEventListener('click', async () => {
      const photo = currentPhoto();
      if (!photo) return;
      const base = photo.name.replace(/\.[^.]+$/, '');
      const code = encodeShareCode(`${base}_预设`, photo.params);
      const shareText = `给你分享了 1 个预设「${base}_预设」：${code}`;
      try {
        await navigator.clipboard.writeText(shareText);
        toast('已复制 PXCK1 离线预设口令');
      } catch {
        window.prompt('复制下面口令发给好友：', shareText);
      }
    });

    $('btnImportCode').addEventListener('click', () => {
      const raw = window.prompt('粘贴预设口令（支持 PXCK1:... 或整段分享文案）：');
      if (!raw) return;
      try {
        const parsed = decodeShareCode(raw);
        if (parsed) {
          const preset = { id: `code_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, custom: true, ...parsed };
          state.customPresets.push(preset);
          saveCustomPresets();
          renderPresetGrid();
          applyPreset(preset);
          toast(`已从口令导入：${preset.name}`);
          return;
        }
        if (/XSDG[A-Za-z0-9]+/.test(raw)) {
          toast('检测到像素蛋糕私有云端口令，请改用「参考图仿色」或导入 .cube/.xmp/.json');
          return;
        }
        toast('未识别到有效口令（格式示例：PXCK1:...）');
      } catch (err) {
        toast(`口令解析失败：${err.message}`);
      }
    });

    $('lutStrength').addEventListener('input', (e) => {
      const photo = currentPhoto();
      if (!photo) return;
      const v = Number(e.target.value);
      photo.params.lutStrength = v;
      $('lutStrengthVal').textContent = String(v);
      scheduleRender();
    });
    $('lutStrength').addEventListener('change', () => {
      const photo = currentPhoto();
      if (photo) pushHistory(photo.params);
    });

    $('btnSample').addEventListener('click', () => {
      loadBuiltInSamples();
      toast('已重新载入内置人像样例');
    });

    $('filterSelect').addEventListener('change', (e) => {
      state.filter = e.target.value;
      renderFilmstrip();
    });

    $('btnUndo').addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo || state.historyIdx <= 0) return;
      state.historyIdx--;
      photo.params = cloneParams(state.history[state.historyIdx]);
      syncInspectorValues();
      updateUndoRedoButtons();
      scheduleRender();
      renderFilmstrip();
    });

    $('btnRedo').addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo || state.historyIdx >= state.history.length - 1) return;
      state.historyIdx++;
      photo.params = cloneParams(state.history[state.historyIdx]);
      syncInspectorValues();
      updateUndoRedoButtons();
      scheduleRender();
      renderFilmstrip();
    });

    $('btnReset').addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      photo.params = createDefaultParams();
      pushHistory(photo.params);
      syncInspectorValues();
      scheduleRender();
      renderFilmstrip();
      toast('已重置全部参数');
    });

    $('btnCompare').addEventListener('click', (e) => {
      state.compareMode = !state.compareMode;
      e.currentTarget.classList.toggle('active', state.compareMode);
      updateSplitUI();
    });

    $('btnSkinMask').addEventListener('click', (e) => {
      state.showSkinMask = !state.showSkinMask;
      e.currentTarget.classList.toggle('active', state.showSkinMask);
      scheduleRender();
    });

    $('btnSyncAll').addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo || state.photos.length < 2) {
        toast('当前仅有 1 张照片');
        return;
      }
      state.photos.forEach((p, idx) => {
        if (idx === state.currentIndex) return;
        // Sync parametric sliders + HSL + LUT without overwriting per-photo landmarks / warpGrid / brush strokes
        for (const k of PARAMETRIC_KEYS) {
          p.params[k] = photo.params[k];
        }
        p.params.hsl = JSON.parse(JSON.stringify(photo.params.hsl));
        p.params.curves = cloneCurves(photo.params.curves);
        p.params.lutId = photo.params.lutId;
        p.params.lutStrength = photo.params.lutStrength;
        p.params.activePreset = photo.params.activePreset;
      });
      renderFilmstrip();
      toast(`已同步参数至全部 ${state.photos.length} 张照片（保留各图锚点与笔触）`);
    });

    // Reshape tab controls
    $('btnAutoLandmarks')?.addEventListener('click', () => {
      autoDetectLandmarks(currentPhoto());
    });

    $('btnToggleLandmarks').addEventListener('click', (e) => {
      state.showLandmarks = !state.showLandmarks;
      if (state.showLandmarks && state.activeTool !== 'none') {
        setActiveTool('none');
      }
      e.currentTarget.classList.toggle('active', state.showLandmarks);
      updateOverlayInteraction();
      updateSplitUI();
      drawOverlay();
    });

    $('btnResetReshape').addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      for (const k of RESHAPE_KEYS) photo.params[k] = 0;
      photo.params.warpGrid = createEmptyWarpGrid();
      pushHistory(photo.params);
      syncInspectorValues();
      scheduleRender();
      renderFilmstrip();
      toast('已复位全部形变与液化网格');
    });

    // Brush tool grid & controls
    document.querySelectorAll('#brushToolGrid .tool-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveTool(btn.dataset.tool);
      });
    });

    $('brushRadius').addEventListener('input', (e) => {
      state.brushRadiusPx = Number(e.target.value);
      $('brushRadiusVal').textContent = `${state.brushRadiusPx}px`;
      drawOverlay();
    });
    $('brushStrength').addEventListener('input', (e) => {
      state.brushStrength = Number(e.target.value);
      $('brushStrengthVal').textContent = String(state.brushStrength);
    });
    $('btnUndoStroke').addEventListener('click', () => {
      $('btnUndo').click();
    });
    $('btnClearStrokes').addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      photo.params.warpGrid = createEmptyWarpGrid();
      photo.params.healStrokes = [];
      photo.params.brightStrokes = [];
      photo.params.localStrokes = [];
      pushHistory(photo.params);
      scheduleRender();
      renderFilmstrip();
      toast('已清空液化网格与全部笔触');
    });

    // Tone Curve Editor interactions
    document.querySelectorAll('#curveTabs .curve-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeCurveChannel = btn.dataset.channel;
        document.querySelectorAll('#curveTabs .curve-tab').forEach((b) => b.classList.toggle('active', b === btn));
        drawCurveEditor();
      });
    });

    $('btnResetCurves')?.addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      photo.params.curves = createDefaultCurves();
      photo.params.activePreset = 'custom';
      pushHistory(photo.params);
      drawCurveEditor();
      scheduleRender();
      renderFilmstrip();
      toast('已重置全部通道曲线');
    });

    if (curveCanvas) {
      const curvePad = 10;
      const toCurveCoords = (e) => {
        const rect = curveCanvas.getBoundingClientRect();
        const iw = rect.width - curvePad * 2 * (rect.width / curveCanvas.width);
        const ih = rect.height - curvePad * 2 * (rect.height / curveCanvas.height);
        const px = curvePad * (rect.width / curveCanvas.width);
        const py = curvePad * (rect.height / curveCanvas.height);
        const x = Math.max(0, Math.min(255, ((e.clientX - rect.left - px) / (iw || 1)) * 255));
        const y = Math.max(0, Math.min(255, (1 - (e.clientY - rect.top - py) / (ih || 1)) * 255));
        return [Math.round(x), Math.round(y)];
      };

      const findCurvePoint = (pts, cx, cy, thresh = 14) => {
        let best = -1, bestD = thresh;
        for (let i = 0; i < pts.length; i++) {
          const d = Math.hypot(pts[i][0] - cx, pts[i][1] - cy);
          if (d < bestD) { bestD = d; best = i; }
        }
        return best;
      };

      curveCanvas.addEventListener('mousedown', (e) => {
        const photo = currentPhoto();
        if (!photo) return;
        if (!photo.params.curves) photo.params.curves = createDefaultCurves();
        const ch = state.activeCurveChannel;
        const pts = photo.params.curves[ch];
        const [cx, cy] = toCurveCoords(e);
        let idx = findCurvePoint(pts, cx, cy);
        if (idx === -1) {
          if (pts.length >= 16) return;
          pts.push([cx, cy]);
          pts.sort((a, b) => a[0] - b[0]);
          idx = findCurvePoint(pts, cx, cy, 30);
        }
        state.draggingCurveIdx = idx;
        photo.params.activePreset = 'custom';
        drawCurveEditor();
        scheduleRender();
        e.preventDefault();
      });

      window.addEventListener('mousemove', (e) => {
        if (state.draggingCurveIdx < 0) return;
        const photo = currentPhoto();
        if (!photo || !photo.params.curves) return;
        const pts = photo.params.curves[state.activeCurveChannel];
        const idx = state.draggingCurveIdx;
        if (idx < 0 || idx >= pts.length) return;
        const [cx, cy] = toCurveCoords(e);
        if (idx === 0) {
          pts[idx][0] = 0;
          pts[idx][1] = cy;
        } else if (idx === pts.length - 1) {
          pts[idx][0] = 255;
          pts[idx][1] = cy;
        } else {
          const minX = pts[idx - 1][0] + 4;
          const maxX = pts[idx + 1][0] - 4;
          pts[idx][0] = Math.max(minX, Math.min(maxX, cx));
          pts[idx][1] = cy;
        }
        drawCurveEditor();
        scheduleRender();
      });

      window.addEventListener('mouseup', () => {
        if (state.draggingCurveIdx >= 0) {
          state.draggingCurveIdx = -1;
          const photo = currentPhoto();
          if (photo) pushHistory(photo.params);
          drawCurveEditor();
          renderFilmstrip();
        }
      });

      curveCanvas.addEventListener('dblclick', (e) => {
        const photo = currentPhoto();
        if (!photo || !photo.params.curves) return;
        const pts = photo.params.curves[state.activeCurveChannel];
        if (pts.length <= 2) return;
        const [cx, cy] = toCurveCoords(e);
        const idx = findCurvePoint(pts, cx, cy, 16);
        if (idx > 0 && idx < pts.length - 1) {
          pts.splice(idx, 1);
          pushHistory(photo.params);
          drawCurveEditor();
          scheduleRender();
          renderFilmstrip();
        }
      });
    }

    // Crop / Straighten / Rotate / Flip controls
    document.querySelectorAll('#cropAspectGrid .tool-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const photo = currentPhoto();
        if (!photo) return;
        const aspect = btn.dataset.aspect;
        state.activeCropAspect = aspect;
        if (!photo.params.transform) photo.params.transform = createDefaultTransform();
        photo.params.transform.crop = computeAspectCrop(
          photo.origW, photo.origH, photo.params.transform.rotate90 || 0, aspect
        );
        pushHistory(photo.params);
        syncCropControls();
        scheduleRender();
        renderFilmstrip();
      });
    });

    $('btnRotateLeft')?.addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      if (!photo.params.transform) photo.params.transform = createDefaultTransform();
      photo.params.transform.rotate90 = ((photo.params.transform.rotate90 || 0) + 3) % 4;
      pushHistory(photo.params);
      syncCropControls();
      scheduleRender();
      renderFilmstrip();
    });

    $('btnRotateRight')?.addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      if (!photo.params.transform) photo.params.transform = createDefaultTransform();
      photo.params.transform.rotate90 = ((photo.params.transform.rotate90 || 0) + 1) % 4;
      pushHistory(photo.params);
      syncCropControls();
      scheduleRender();
      renderFilmstrip();
    });

    $('btnFlipH')?.addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      if (!photo.params.transform) photo.params.transform = createDefaultTransform();
      photo.params.transform.flipH = !photo.params.transform.flipH;
      pushHistory(photo.params);
      syncCropControls();
      scheduleRender();
      renderFilmstrip();
    });

    $('btnFlipV')?.addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      if (!photo.params.transform) photo.params.transform = createDefaultTransform();
      photo.params.transform.flipV = !photo.params.transform.flipV;
      pushHistory(photo.params);
      syncCropControls();
      scheduleRender();
      renderFilmstrip();
    });

    $('straightenAngle')?.addEventListener('input', (e) => {
      const photo = currentPhoto();
      if (!photo) return;
      if (!photo.params.transform) photo.params.transform = createDefaultTransform();
      const v = Number(e.target.value);
      photo.params.transform.angle = v;
      $('straightenVal').textContent = `${v}°`;
      scheduleRender();
    });

    $('straightenAngle')?.addEventListener('change', () => {
      const photo = currentPhoto();
      if (photo) pushHistory(photo.params);
      renderFilmstrip();
    });

    $('straightenLabel')?.addEventListener('dblclick', () => {
      const photo = currentPhoto();
      if (!photo) return;
      if (!photo.params.transform) photo.params.transform = createDefaultTransform();
      photo.params.transform.angle = 0;
      pushHistory(photo.params);
      syncCropControls();
      scheduleRender();
      renderFilmstrip();
    });

    $('btnResetCrop')?.addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      photo.params.transform = createDefaultTransform();
      state.activeCropAspect = 'free';
      pushHistory(photo.params);
      syncCropControls();
      scheduleRender();
      renderFilmstrip();
      toast('已重置裁剪与构图');
    });

    // Canvas overlay pointer handling (normalized coords via stage.getBoundingClientRect())
    const getNormPos = (e) => {
      const rect = stage.getBoundingClientRect();
      return {
        u: Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1))),
        v: Math.max(0, Math.min(1, (e.clientY - rect.top) / (rect.height || 1))),
      };
    };

    const getBrushRadiusNorm = () => {
      return Math.max(0.008, (state.brushRadiusPx / 720) * 1.1);
    };

    canvasOverlay.addEventListener('mousedown', (e) => {
      const photo = currentPhoto();
      if (!photo) return;
      const pos = getNormPos(e);
      state.hoverPos = pos;

      if (state.showLandmarks && state.activeTool === 'none') {
        const lm = photo.params.landmarks || createDefaultLandmarks();
        photo.params.landmarks = lm;
        const handles = getLandmarkHandles(lm);
        let best = null, bestDist = 0.045;
        for (const hd of handles) {
          const d = Math.hypot(pos.u - hd.x, pos.v - hd.y);
          if (d < bestDist) { bestDist = d; best = hd.id; }
        }
        if (best) {
          state.draggingLandmark = best;
          updateOverlayInteraction();
          drawOverlay();
          e.preventDefault();
        }
        return;
      }

      if (state.activeTool !== 'none') {
        e.preventDefault();
        if (state.activeTool === 'clone' && e.altKey) {
          state.cloneSrc = { u: pos.u, v: pos.v };
          drawOverlay();
          toast('已拾取仿制源起点');
          return;
        }
        if (state.activeTool === 'clone' && !state.cloneSrc) {
          toast('请先按住 Alt+点击 画布拾取仿制源');
          return;
        }
        state.painting = true;
        state.lastPaintPos = pos;
        const rNorm = getBrushRadiusNorm();
        const sNorm = state.brushStrength / 100;

        if (state.activeTool === 'heal') {
          photo.params.healStrokes.push({ type: 'heal', u: pos.u, v: pos.v, r: rNorm, strength: sNorm });
          scheduleRender();
        } else if (state.activeTool === 'bgClean') {
          photo.params.healStrokes.push({ type: 'bgClean', u: pos.u, v: pos.v, r: rNorm * 1.15, strength: sNorm });
          scheduleRender();
        } else if (state.activeTool === 'clone') {
          photo.params.healStrokes.push({
            type: 'clone', u: pos.u, v: pos.v, r: rNorm,
            srcU: state.cloneSrc.u, srcV: state.cloneSrc.v, strength: sNorm,
          });
          scheduleRender();
        } else if (state.activeTool === 'brighten') {
          photo.params.brightStrokes.push({ u: pos.u, v: pos.v, r: rNorm, strength: sNorm * 0.85 });
          scheduleRender();
        } else if (state.activeTool === 'localSmooth') {
          photo.params.localStrokes.push({ type: 'smooth', u: pos.u, v: pos.v, r: rNorm * 1.1, strength: sNorm });
          scheduleRender();
        } else if (state.activeTool === 'localBlur') {
          photo.params.localStrokes.push({ type: 'blur', u: pos.u, v: pos.v, r: rNorm * 1.15, strength: sNorm });
          scheduleRender();
        } else {
          applyLiquifyStroke(photo.params.warpGrid, state.activeTool, pos.u, pos.v, pos.u, pos.v, rNorm, sNorm);
          scheduleRender();
        }
        renderFilmstrip();
      }
    });

    canvasOverlay.addEventListener('mousemove', (e) => {
      const pos = getNormPos(e);
      state.hoverPos = pos;
      if (!state.painting && !state.draggingLandmark) {
        drawOverlay();
      }
    });

    canvasOverlay.addEventListener('mouseleave', () => {
      if (!state.painting && !state.draggingLandmark) {
        state.hoverPos = null;
        drawOverlay();
      }
    });

    window.addEventListener('mousemove', (e) => {
      const photo = currentPhoto();
      if (!photo) return;
      if (state.draggingLandmark) {
        const pos = getNormPos(e);
        applyLandmarkDrag(photo.params.landmarks, state.draggingLandmark, pos.u, pos.v);
        drawOverlay();
        scheduleRender();
        return;
      }
      if (state.painting && state.activeTool !== 'none') {
        const pos = getNormPos(e);
        state.hoverPos = pos;
        const prev = state.lastPaintPos || pos;
        const dist = Math.hypot(pos.u - prev.u, pos.v - prev.v);
        const rNorm = getBrushRadiusNorm();
        const sNorm = state.brushStrength / 100;

        if (state.activeTool === 'heal' && dist >= rNorm * 0.35) {
          photo.params.healStrokes.push({ type: 'heal', u: pos.u, v: pos.v, r: rNorm, strength: sNorm });
          state.lastPaintPos = pos;
          scheduleRender();
        } else if (state.activeTool === 'bgClean' && dist >= rNorm * 0.38) {
          photo.params.healStrokes.push({ type: 'bgClean', u: pos.u, v: pos.v, r: rNorm * 1.15, strength: sNorm });
          state.lastPaintPos = pos;
          scheduleRender();
        } else if (state.activeTool === 'clone' && state.cloneSrc && dist >= rNorm * 0.35) {
          const du = pos.u - prev.u;
          const dv = pos.v - prev.v;
          state.cloneSrc.u = Math.max(0, Math.min(1, state.cloneSrc.u + du));
          state.cloneSrc.v = Math.max(0, Math.min(1, state.cloneSrc.v + dv));
          photo.params.healStrokes.push({
            type: 'clone', u: pos.u, v: pos.v, r: rNorm,
            srcU: state.cloneSrc.u, srcV: state.cloneSrc.v, strength: sNorm,
          });
          state.lastPaintPos = pos;
          scheduleRender();
        } else if (state.activeTool === 'brighten' && dist >= rNorm * 0.32) {
          photo.params.brightStrokes.push({ u: pos.u, v: pos.v, r: rNorm, strength: sNorm * 0.65 });
          state.lastPaintPos = pos;
          scheduleRender();
        } else if (state.activeTool === 'localSmooth' && dist >= rNorm * 0.32) {
          photo.params.localStrokes.push({ type: 'smooth', u: pos.u, v: pos.v, r: rNorm * 1.1, strength: sNorm });
          state.lastPaintPos = pos;
          scheduleRender();
        } else if (state.activeTool === 'localBlur' && dist >= rNorm * 0.32) {
          photo.params.localStrokes.push({ type: 'blur', u: pos.u, v: pos.v, r: rNorm * 1.15, strength: sNorm });
          state.lastPaintPos = pos;
          scheduleRender();
        } else if (
          state.activeTool === 'push' ||
          state.activeTool === 'bloat' ||
          state.activeTool === 'pinch' ||
          state.activeTool === 'reconstruct'
        ) {
          applyLiquifyStroke(photo.params.warpGrid, state.activeTool, prev.u, prev.v, pos.u, pos.v, rNorm, sNorm);
          state.lastPaintPos = pos;
          scheduleRender();
        }
        drawOverlay();
      }
    });

    window.addEventListener('mouseup', () => {
      const photo = currentPhoto();
      if (state.draggingLandmark) {
        state.draggingLandmark = null;
        updateOverlayInteraction();
        drawOverlay();
        if (photo) pushHistory(photo.params);
      }
      if (state.painting) {
        state.painting = false;
        state.lastPaintPos = null;
        if (photo) pushHistory(photo.params);
      }
    });

    // Zoom
    $('btnZoomIn').addEventListener('click', () => {
      state.zoom = Math.min(3, state.zoom * 1.2);
      applyZoom();
    });
    $('btnZoomOut').addEventListener('click', () => {
      state.zoom = Math.max(0.15, state.zoom / 1.2);
      applyZoom();
    });
    $('btnZoomFit').addEventListener('click', fitZoom);

    // Peek original
    const peekBtn = $('btnPeekOriginal');
    const setPeek = (on) => {
      state.peekOriginal = on;
      peekBtn.classList.toggle('active', on);
      updateSplitUI();
    };
    peekBtn.addEventListener('mousedown', () => setPeek(true));
    window.addEventListener('mouseup', () => { if (state.peekOriginal) setPeek(false); });
    peekBtn.addEventListener('touchstart', (e) => { e.preventDefault(); setPeek(true); });
    peekBtn.addEventListener('touchend', () => setPeek(false));

    // Split handle dragging
    let draggingSplit = false;
    splitHandle.addEventListener('mousedown', (e) => {
      draggingSplit = true;
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (!draggingSplit) return;
      const rect = stage.getBoundingClientRect();
      state.splitPos = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width));
      updateSplitUI();
    });
    window.addEventListener('mouseup', () => { draggingSplit = false; });

    // Drag & Drop import
    const dropOverlay = $('dropOverlay');
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropOverlay.classList.add('show');
    });
    window.addEventListener('dragleave', (e) => {
      if (e.relatedTarget === null) dropOverlay.classList.remove('show');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dropOverlay.classList.remove('show');
      const files = Array.from(e.dataTransfer?.files || []);
      if (!files.length) return;
      const presetFiles = files.filter((f) => /\.(cube|xmp|json)$/i.test(f.name));
      const imgFiles = files.filter((f) => f.type.startsWith('image/'));
      if (presetFiles.length) importPresetFiles(presetFiles);
      if (imgFiles.length) loadImageFiles(imgFiles);
    });

    // Export Modal
    const modal = $('exportModal');
    const closeModal = () => { modal.hidden = true; };
    $('btnExportOpen').addEventListener('click', () => { modal.hidden = false; });
    $('btnExportClose').addEventListener('click', closeModal);
    $('btnExportCancel').addEventListener('click', closeModal);
    $('exportQuality').addEventListener('input', (e) => {
      $('exportQualityVal').textContent = e.target.value;
    });
    $('btnExportCurrent').addEventListener('click', () => {
      const photo = currentPhoto();
      if (!photo) return;
      exportPhoto(
        photo,
        $('exportFormat').value,
        Number($('exportQuality').value) / 100,
        Number($('exportScale').value),
        $('exportWatermark').checked
      );
      closeModal();
      toast('已导出当前成片');
    });
    $('btnExportBatch').addEventListener('click', () => {
      const fmt = $('exportFormat').value;
      const q = Number($('exportQuality').value) / 100;
      const scale = Number($('exportScale').value);
      const wm = $('exportWatermark').checked;
      state.photos.forEach((p, idx) => {
        setTimeout(() => exportPhoto(p, fmt, q, scale, wm), idx * 180);
      });
      closeModal();
      toast(`开始批量导出 ${state.photos.length} 张成片`);
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) $('btnRedo').click();
        else $('btnUndo').click();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        $('btnRedo').click();
      } else if (e.key === '\\') {
        $('btnCompare').click();
      } else if (e.key.toLowerCase() === 'r') {
        $('btnReset').click();
      } else if (e.key === '[') {
        state.brushRadiusPx = Math.max(5, state.brushRadiusPx - 5);
        $('brushRadius').value = state.brushRadiusPx;
        $('brushRadiusVal').textContent = `${state.brushRadiusPx}px`;
        drawOverlay();
      } else if (e.key === ']') {
        state.brushRadiusPx = Math.min(120, state.brushRadiusPx + 5);
        $('brushRadius').value = state.brushRadiusPx;
        $('brushRadiusVal').textContent = `${state.brushRadiusPx}px`;
        drawOverlay();
      } else if (e.key === 'Escape' && state.activeTool !== 'none') {
        setActiveTool('none');
        toast('已退出画笔模式');
      } else if (e.code === 'Space' && !state.peekOriginal) {
        e.preventDefault();
        setPeek(true);
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && state.peekOriginal) setPeek(false);
    });

    window.addEventListener('resize', fitZoom);
  }

  initInspectorUI();
  bindEvents();
  loadBuiltInSamples();
})();
