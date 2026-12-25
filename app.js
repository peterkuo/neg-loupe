'use strict';

(() => {
  const el = id => document.getElementById(id);
  const langKey = 'neg-loupe.language';
  const prefsKey = 'neg-loupe.prefs';
  const SCHEMA_VERSION = 1;
  const MAX_DIM = 1440;
  const LIVE_MAX_DIM = 960;

  const DEFAULT_PREFS = Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    mode: 'color',
    exposure: 0,
    contrast: 0,
    temp: 0,
    tint: 0,
    maskStrength: 100,
    flipH: false,
    rotation: 0
  });

  const canvas = el('loupe');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const stage = el('stage');
  const video = el('cameraVideo');
  const languageSelect = el('language');
  const dialog = document.querySelector('dialog');
  const adjustPanel = el('adjustPanel');
  const toggleAdjustBtn = el('toggleAdjust');
  const fileInput = el('fileInput');
  const toastEl = el('stageToast');
  const noticeEl = el('statusNotice');
  const errorBox = el('errorBox');
  const pickBanner = el('pickBanner');
  const freezeBadge = el('freezeBadge');

  // Offscreen buffers for fast LUT-based real-time inversion.
  const srcCanvas = document.createElement('canvas');
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  let srcImageData = null;
  let dstImageData = null;

  let currentLang = 'en';
  let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
  try { choice ||= matchLanguage(localStorage.getItem(langKey)); } catch {}

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(prefsKey);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== SCHEMA_VERSION) {
        return { ...DEFAULT_PREFS };
      }
      const mode = ['color', 'bw', 'raw'].includes(parsed.mode) ? parsed.mode : 'color';
      const num = (v, lo, hi, fb) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb;
      };
      const rot = [0, 90, 180, 270].includes(Number(parsed.rotation)) ? Number(parsed.rotation) : 0;
      return {
        schemaVersion: SCHEMA_VERSION,
        mode,
        exposure: num(parsed.exposure, -1, 1, 0),
        contrast: Math.round(num(parsed.contrast, -50, 50, 0)),
        temp: Math.round(num(parsed.temp, -50, 50, 0)),
        tint: Math.round(num(parsed.tint, -50, 50, 0)),
        maskStrength: Math.round(num(parsed.maskStrength, 0, 100, 100)),
        flipH: Boolean(parsed.flipH),
        rotation: rot
      };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  let prefs = loadPrefs();
  function savePrefs() {
    try {
      localStorage.setItem(prefsKey, JSON.stringify({ ...prefs, schemaVersion: SCHEMA_VERSION }));
    } catch {}
  }

  let sourceType = 'sample-color'; // 'sample-color' | 'sample-bw' | 'camera' | 'import'
  let rawOriginalCanvas = document.createElement('canvas');
  let rawOriginalCtx = rawOriginalCanvas.getContext('2d', { willReadFrequently: true });

  let stream = null;
  let rafId = 0;
  let frozen = false;
  let picking = false;
  let autoBase = [...NegLoupePipeline.DEFAULT_COLOR_BASE];
  let manualBase = null;
  let cachedLevels = null;
  let lastLevelTs = 0;
  let toastTimer = 0;
  let noticeKey = null;

  function t(key) {
    return messages[currentLang]?.[key] || messages.en[key] || key;
  }

  // Safely render **bold** highlights without innerHTML.
  function setRichText(node, text) {
    while (node.firstChild) node.removeChild(node.firstChild);
    const parts = String(text).split(/\*\*(.+?)\*\*/g);
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      if (i % 2 === 1) {
        const strong = document.createElement('strong');
        strong.textContent = parts[i];
        node.appendChild(strong);
      } else {
        node.appendChild(document.createTextNode(parts[i]));
      }
    }
  }

  function showToast(text) {
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 1800);
  }

  function setNotice(key) {
    noticeKey = key;
    if (!key) {
      noticeEl.hidden = true;
      noticeEl.textContent = '';
      return;
    }
    noticeEl.textContent = t(key);
    noticeEl.hidden = false;
  }

  function showFatalError() {
    if (errorBox) errorBox.hidden = false;
  }

  window.addEventListener('error', () => showFatalError());
  window.addEventListener('unhandledrejection', () => showFatalError());

  // Expose live-work guard to site.js so installed auto-reload never interrupts user work.
  window.negLoupeBusy = () => Boolean(stream || sourceType === 'import' || frozen);

  // Language initialization
  el('version').textContent = RELEASE + ' · Beta';
  languageSelect.add(new Option('', 'auto'));
  for (const [code, text] of Object.entries(messages)) {
    languageSelect.add(new Option(text.name, code));
  }

  function updateSourceBadge() {
    const map = {
      'sample-color': 'sourceSampleColor',
      'sample-bw': 'sourceSampleBw',
      camera: 'sourceCamera',
      import: 'sourceImport'
    };
    el('sourceBadge').textContent = t(map[sourceType] || 'sourceSampleColor');
  }

  function updateFreezeUi() {
    const btn = el('freezeBtn');
    const lbl = el('freezeLabel');
    btn.setAttribute('aria-pressed', frozen ? 'true' : 'false');
    lbl.textContent = t(frozen ? 'resume' : 'freeze');
    freezeBadge.hidden = !frozen;
    freezeBadge.textContent = t('frozen');
  }

  function updateModeUi() {
    const map = { color: 'modeColor', bw: 'modeBw', raw: 'modeRaw' };
    for (const [m, id] of Object.entries(map)) {
      const btn = el(id);
      const active = prefs.mode === m;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function updateSliderUi() {
    el('exposure').value = String(prefs.exposure);
    el('contrast').value = String(prefs.contrast);
    el('temp').value = String(prefs.temp);
    el('tint').value = String(prefs.tint);
    el('maskStrength').value = String(prefs.maskStrength);

    const expSign = prefs.exposure > 0 ? '+' : '';
    el('exposureOut').textContent = expSign + prefs.exposure.toFixed(2) + ' EV';
    el('contrastOut').textContent = (prefs.contrast > 0 ? '+' : '') + String(prefs.contrast);
    el('tempOut').textContent = (prefs.temp > 0 ? '+' : '') + String(prefs.temp);
    el('tintOut').textContent = (prefs.tint > 0 ? '+' : '') + String(prefs.tint);
    el('maskOut').textContent = String(prefs.maskStrength) + '%';
    el('flipBtn').setAttribute('aria-pressed', prefs.flipH ? 'true' : 'false');
  }

  function updateBaseChip(base) {
    const [r, g, b] = base || autoBase;
    el('baseSwatch').style.background = `rgb(${r}, ${g}, ${b})`;
    el('baseText').textContent = `${String(r).padStart(3, ' ')} · ${String(g).padStart(3, ' ')} · ${String(b).padStart(3, ' ')}`;
  }

  function translate() {
    currentLang = choice || detectLanguage(navigator.languages, navigator.language);
    const dict = messages[currentLang] || messages.en;
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
    document.title = dict.appName;
    languageSelect.options[0].textContent = dict.auto;
    languageSelect.value = choice || 'auto';

    for (const id of ['language', 'help', 'close']) {
      el(id).setAttribute('aria-label', dict[id]);
    }
    el('baseChip').setAttribute('title', dict.baseResetTip);

    for (const node of document.querySelectorAll('[data-text]')) {
      const key = node.dataset.text;
      if (key === 'guideIntro' || key === 'guideMask' || key === 'guidePrivacy') {
        setRichText(node, dict[key]);
      } else if (Object.hasOwn(dict, key)) {
        node.textContent = dict[key];
      }
    }

    updateSourceBadge();
    updateFreezeUi();
    if (noticeKey) noticeEl.textContent = dict[noticeKey] || '';

    const fb = el('feedback');
    if (fb) {
      const ver = typeof RELEASE === 'string' ? RELEASE : '';
      const params = new URLSearchParams({ app: 'neg-loupe', v: ver, lang: currentLang });
      fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
    }
  }

  languageSelect.onchange = () => {
    choice = matchLanguage(languageSelect.value);
    try {
      if (choice) localStorage.setItem(langKey, choice);
      else localStorage.removeItem(langKey);
    } catch {}
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      history.replaceState(null, '', url);
    }
    translate();
  };

  window.addEventListener('languagechange', () => {
    if (!choice) translate();
  });

  // Geometry transform: copy rawOriginalCanvas into srcCanvas honoring rotation + horizontal flip.
  function syncTransformedSource() {
    const rw = rawOriginalCanvas.width;
    const rh = rawOriginalCanvas.height;
    if (!rw || !rh) return false;
    const rotated = prefs.rotation === 90 || prefs.rotation === 270;
    const tw = rotated ? rh : rw;
    const th = rotated ? rw : rh;

    if (srcCanvas.width !== tw || srcCanvas.height !== th) {
      srcCanvas.width = tw;
      srcCanvas.height = th;
      canvas.width = tw;
      canvas.height = th;
      dstImageData = ctx.createImageData(tw, th);
    }

    srcCtx.save();
    srcCtx.setTransform(1, 0, 0, 1, 0, 0);
    srcCtx.clearRect(0, 0, tw, th);
    srcCtx.translate(tw / 2, th / 2);
    if (prefs.flipH) srcCtx.scale(-1, 1);
    srcCtx.rotate((prefs.rotation * Math.PI) / 180);
    srcCtx.drawImage(rawOriginalCanvas, -rw / 2, -rh / 2);
    srcCtx.restore();

    srcImageData = srcCtx.getImageData(0, 0, tw, th);
    return true;
  }

  function recomputeBaseAndLevels(force = false) {
    if (!srcImageData) return;
    const w = srcImageData.width;
    const h = srcImageData.height;
    const targetMode = prefs.mode === 'bw' ? 'bw' : 'color';
    if (force || !manualBase) {
      autoBase = NegLoupePipeline.detectFilmBase(srcImageData.data, w, h, targetMode);
    }
    const activeBase = manualBase || autoBase;
    cachedLevels = NegLoupePipeline.buildAutoLevels(srcImageData.data, w, h, activeBase, targetMode);
    updateBaseChip(activeBase);
  }

  function renderFrame() {
    if (!srcImageData || !dstImageData) return;
    const w = srcImageData.width;
    const h = srcImageData.height;
    const activeBase = manualBase || autoBase;
    const res = NegLoupePipeline.processImageData(srcImageData, dstImageData, w, h, {
      mode: prefs.mode,
      exposure: prefs.exposure,
      contrast: prefs.contrast,
      temp: prefs.temp,
      tint: prefs.tint,
      maskStrength: prefs.maskStrength,
      base: activeBase,
      levels: cachedLevels
    });
    if (res?.base && !manualBase) {
      autoBase = res.base;
      updateBaseChip(res.base);
    }
    ctx.putImageData(dstImageData, 0, 0);
  }

  function loadSample(kind) {
    stopCamera();
    frozen = false;
    setPicking(false);
    setNotice(null);
    manualBase = null;
    const sample = NegLoupePipeline.generateSampleNegativePixels(900, 600, kind);
    rawOriginalCanvas.width = sample.width;
    rawOriginalCanvas.height = sample.height;
    const imgData = new ImageData(sample.data, sample.width, sample.height);
    rawOriginalCtx.putImageData(imgData, 0, 0);
    sourceType = kind === 'bw' ? 'sample-bw' : 'sample-color';
    if (kind === 'bw' && prefs.mode === 'color') prefs.mode = 'bw';
    if (kind === 'color' && prefs.mode === 'bw') prefs.mode = 'color';
    savePrefs();
    updateModeUi();
    updateSourceBadge();
    updateFreezeUi();
    syncTransformedSource();
    recomputeBaseAndLevels(true);
    renderFrame();
  }

  function loadImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast(t('importError'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        stopCamera();
        frozen = false;
        setPicking(false);
        setNotice(null);
        manualBase = null;
        const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(2, Math.round(img.naturalWidth * scale));
        const h = Math.max(2, Math.round(img.naturalHeight * scale));
        rawOriginalCanvas.width = w;
        rawOriginalCanvas.height = h;
        rawOriginalCtx.clearRect(0, 0, w, h);
        rawOriginalCtx.drawImage(img, 0, 0, w, h);
        sourceType = 'import';
        updateSourceBadge();
        updateFreezeUi();
        syncTransformedSource();
        recomputeBaseAndLevels(true);
        renderFrame();
        showToast(t('importDone'));
      };
      img.onerror = () => showToast(t('importError'));
      img.setAttribute('src', String(reader.result || ''));
    };
    reader.onerror = () => showToast(t('importError'));
    reader.readAsDataURL(file);
  }

  // Camera lifecycle
  function stopRaf() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function stopCamera() {
    stopRaf();
    if (stream) {
      for (const track of stream.getTracks()) {
        try { track.stop(); } catch {}
      }
      stream = null;
    }
    video.srcObject = null;
    el('cameraBtn').setAttribute('aria-pressed', 'false');
  }

  function cameraLoop(ts) {
    if (!stream || frozen || document.visibilityState !== 'visible') {
      rafId = 0;
      return;
    }
    if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      const scale = Math.min(1, LIVE_MAX_DIM / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.max(2, Math.round(video.videoWidth * scale));
      const h = Math.max(2, Math.round(video.videoHeight * scale));
      if (rawOriginalCanvas.width !== w || rawOriginalCanvas.height !== h) {
        rawOriginalCanvas.width = w;
        rawOriginalCanvas.height = h;
      }
      rawOriginalCtx.drawImage(video, 0, 0, w, h);
      syncTransformedSource();
      if (!cachedLevels || ts - lastLevelTs > 420) {
        recomputeBaseAndLevels(!manualBase);
        lastLevelTs = ts;
      }
      renderFrame();
    }
    rafId = requestAnimationFrame(cameraLoop);
  }

  async function toggleCamera() {
    if (stream) {
      stopCamera();
      if (sourceType === 'camera') loadSample(prefs.mode === 'bw' ? 'bw' : 'color');
      return;
    }
    const isSecure = location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';
    if (!navigator.mediaDevices?.getUserMedia || !isSecure) {
      setNotice('cameraNeedsHttps');
      showToast(t('cameraUnavailable'));
      return;
    }
    try {
      setNotice(null);
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 960 }
        }
      });
      stream = media;
      video.srcObject = media;
      await video.play();
      frozen = false;
      manualBase = null;
      cachedLevels = null;
      sourceType = 'camera';
      el('cameraBtn').setAttribute('aria-pressed', 'true');
      updateSourceBadge();
      updateFreezeUi();
      lastLevelTs = 0;
      rafId = requestAnimationFrame(cameraLoop);
      showToast(t('cameraReady'));
    } catch {
      stopCamera();
      setNotice('cameraDenied');
      showToast(t('cameraUnavailable'));
    }
  }

  function setPicking(next) {
    picking = Boolean(next);
    el('pickBaseBtn').setAttribute('aria-pressed', picking ? 'true' : 'false');
    stage.classList.toggle('picking', picking);
    pickBanner.hidden = !picking;
  }

  // Export inverted positive as local PNG
  function savePng() {
    const filename = `neg-loupe-${RELEASE}.png`;
    const fallback = () => {
      try {
        const a = document.createElement('a');
        a.setAttribute('href', canvas.toDataURL('image/png'));
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast(t('saved'));
      } catch {
        showToast(t('saveError'));
      }
    };
    if (canvas.toBlob) {
      canvas.toBlob(blob => {
        if (!blob) return fallback();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.setAttribute('href', url);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast(t('saved'));
      }, 'image/png');
    } else {
      fallback();
    }
  }

  async function shareApp() {
    const shareUrl = location.protocol === 'file:'
      ? 'https://peterkuo.github.io/neg-loupe/'
      : location.origin + location.pathname;
    const payload = { title: t('appName'), text: t('shareText'), url: shareUrl };
    if (navigator.share) {
      try {
        await navigator.share(payload);
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        showToast(t('copied'));
        dialog.close();
        return;
      }
    } catch {}
    showToast(shareUrl);
  }

  // Bind controls
  el('help').onclick = () => dialog.showModal();
  el('reloadBtn').onclick = () => {
    stopCamera();
    errorBox.hidden = true;
    prefs = { ...DEFAULT_PREFS };
    savePrefs();
    updateModeUi();
    updateSliderUi();
    loadSample('color');
    showToast(t('resetDone'));
  };
  el('shareBtn').onclick = () => { void shareApp(); };

  el('modeColor').onclick = () => {
    prefs.mode = 'color';
    savePrefs();
    updateModeUi();
    recomputeBaseAndLevels(!manualBase);
    renderFrame();
  };
  el('modeBw').onclick = () => {
    prefs.mode = 'bw';
    savePrefs();
    updateModeUi();
    recomputeBaseAndLevels(!manualBase);
    renderFrame();
  };
  el('modeRaw').onclick = () => {
    prefs.mode = 'raw';
    savePrefs();
    updateModeUi();
    renderFrame();
  };

  toggleAdjustBtn.onclick = () => {
    const open = adjustPanel.classList.toggle('open');
    toggleAdjustBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  const sliderMap = [
    ['exposure', 'exposure', v => Number(v)],
    ['contrast', 'contrast', v => Math.round(Number(v))],
    ['temp', 'temp', v => Math.round(Number(v))],
    ['tint', 'tint', v => Math.round(Number(v))],
    ['maskStrength', 'maskStrength', v => Math.round(Number(v))]
  ];
  for (const [id, key, parse] of sliderMap) {
    el(id).oninput = () => {
      prefs[key] = parse(el(id).value);
      updateSliderUi();
      renderFrame();
    };
    el(id).onchange = () => savePrefs();
  }

  el('sampleColorBtn').onclick = () => { loadSample('color'); showToast(t('sampleColor')); };
  el('sampleBwBtn').onclick = () => { loadSample('bw'); showToast(t('sampleBw')); };

  el('autoBaseBtn').onclick = () => {
    manualBase = null;
    recomputeBaseAndLevels(true);
    renderFrame();
    showToast(t('baseAutoDone'));
  };

  el('baseChip').onclick = () => {
    manualBase = null;
    recomputeBaseAndLevels(true);
    renderFrame();
    showToast(t('baseAutoDone'));
  };

  el('rotateBtn').onclick = () => {
    prefs.rotation = (prefs.rotation + 90) % 360;
    savePrefs();
    syncTransformedSource();
    recomputeBaseAndLevels(!manualBase);
    renderFrame();
  };

  el('flipBtn').onclick = () => {
    prefs.flipH = !prefs.flipH;
    savePrefs();
    updateSliderUi();
    syncTransformedSource();
    recomputeBaseAndLevels(!manualBase);
    renderFrame();
  };

  el('resetAdjustBtn').onclick = () => {
    prefs.exposure = 0;
    prefs.contrast = 0;
    prefs.temp = 0;
    prefs.tint = 0;
    prefs.maskStrength = 100;
    prefs.flipH = false;
    prefs.rotation = 0;
    manualBase = null;
    savePrefs();
    updateSliderUi();
    syncTransformedSource();
    recomputeBaseAndLevels(true);
    renderFrame();
    showToast(t('resetDone'));
  };

  el('cameraBtn').onclick = () => { void toggleCamera(); };
  el('importBtn').onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files?.[0];
    if (file) loadImageFile(file);
    fileInput.value = '';
  };

  el('freezeBtn').onclick = () => {
    frozen = !frozen;
    updateFreezeUi();
    if (stream && !frozen && !rafId) {
      rafId = requestAnimationFrame(cameraLoop);
    }
    showToast(t(frozen ? 'frozenToast' : 'resumedToast'));
  };

  el('pickBaseBtn').onclick = () => setPicking(!picking);
  el('saveBtn').onclick = () => savePng();

  // Sample film base directly from clicked canvas coordinates.
  canvas.addEventListener('click', event => {
    if (!picking || !srcImageData) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    manualBase = NegLoupePipeline.sampleBaseAt(srcImageData.data, srcImageData.width, srcImageData.height, nx, ny);
    setPicking(false);
    recomputeBaseAndLevels(false);
    renderFrame();
    showToast(t('basePicked'));
  });

  // Drag & drop local photo support on the darkroom viewport
  stage.addEventListener('dragover', event => {
    event.preventDefault();
  });
  stage.addEventListener('drop', event => {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) loadImageFile(file);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
    if (event.key === '?' && !dialog.open) {
      event.preventDefault();
      dialog.showModal();
    } else if (event.key === 'Escape' && picking) {
      setPicking(false);
    } else if (event.key === ' ' && !dialog.open && event.target.tagName !== 'BUTTON') {
      event.preventDefault();
      el('freezeBtn').click();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stopRaf();
    } else if (stream && !frozen && !rafId) {
      rafId = requestAnimationFrame(cameraLoop);
    }
  });
  window.addEventListener('pagehide', () => stopCamera());
  window.addEventListener('beforeunload', () => stopCamera());

  // Boot immediately with the built-in 35mm C-41 negative sample
  translate();
  updateModeUi();
  updateSliderUi();
  loadSample(prefs.mode === 'bw' ? 'bw' : 'color');
})();
