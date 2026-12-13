(function () {
  'use strict';

  let cachedEditorCssText = null;

  async function getEditorCss() {
    if (cachedEditorCssText) return cachedEditorCssText;
    try {
      const url = chrome.runtime.getURL('editor-styles.css');
      const res = await fetch(url);
      cachedEditorCssText = await res.text();
    } catch (e) {
      cachedEditorCssText = '';
    }
    return cachedEditorCssText;
  }

  function applyThermalEffect(ctx, width, height) {
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
      let r = 0, g = 0, b = 0;
      if (lum < 0.25) { const t = lum / 0.25; g = Math.round(t * 255); b = 255; }
      else if (lum < 0.5) { const t = (lum - 0.25) / 0.25; g = 255; b = Math.round((1 - t) * 255); }
      else if (lum < 0.75) { const t = (lum - 0.5) / 0.25; r = Math.round(t * 255); g = 255; }
      else { const t = (lum - 0.75) / 0.25; r = 255; g = Math.round((1 - t) * 255); }
      data[i] = r; data[i + 1] = g; data[i + 2] = b;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function applyImageFilter(targetCtx, width, height, filterName) {
    if (filterName === 'none') return;
    if (filterName === 'thermal') { applyThermalEffect(targetCtx, width, height); return; }
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = width; tempCanvas.height = height;
    tempCanvas.getContext('2d', { alpha: true }).drawImage(targetCtx.canvas, 0, 0);
    targetCtx.save();
    targetCtx.clearRect(0, 0, width, height);
    if (filterName === 'grayscale') targetCtx.filter = 'grayscale(100%)';
    else if (filterName === 'sepia') targetCtx.filter = 'sepia(100%)';
    else if (filterName === 'invert') targetCtx.filter = 'invert(100%)';
    else if (filterName === 'contrast') targetCtx.filter = 'contrast(155%) saturate(120%)';
    targetCtx.drawImage(tempCanvas, 0, 0);
    targetCtx.restore();
  }

  function buildEdgeMap(imageData) {
    const w = imageData.width, h = imageData.height, data = imageData.data;
    const gray = new Float32Array(w * h);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    const edges = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      const rowOffset = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = rowOffset + x;
        const gx = -gray[idx - w - 1] + gray[idx - w + 1] - 2 * gray[idx - 1] + 2 * gray[idx + 1] - gray[idx + w - 1] + gray[idx + w + 1];
        const gy = -gray[idx - w - 1] - 2 * gray[idx - w] - gray[idx - w + 1] + gray[idx + w - 1] + 2 * gray[idx + w] + gray[idx + w + 1];
        edges[idx] = Math.hypot(gx, gy);
      }
    }
    return { edges, width: w, height: h };
  }

  function snapToStrongestEdge(edgeMap, rawX, rawY, radius) {
    if (!edgeMap) return { x: rawX, y: rawY };
    const { edges, width, height } = edgeMap;
    const cx = Math.round(rawX), cy = Math.round(rawY), r = Math.max(4, Math.round(radius));
    let bestX = cx, bestY = cy, bestScore = -1;
    for (let y = Math.max(1, cy - r); y <= Math.min(height - 2, cy + r); y++) {
      const row = y * width;
      for (let x = Math.max(1, cx - r); x <= Math.min(width - 2, cx + r); x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > r) continue;
        const weightedScore = edges[row + x] / (1 + dist * 0.18);
        if (weightedScore > bestScore) { bestScore = weightedScore; bestX = x; bestY = y; }
      }
    }
    return bestScore > 22 ? { x: bestX, y: bestY } : { x: rawX, y: rawY };
  }

  async function openImageEditor(sourceCanvas) {
    const existing = document.getElementById('msp-editor-host');
    if (existing) existing.remove();

    const editorCss = await getEditorCss();
    const host = document.createElement('div');
    host.id = 'msp-editor-host';
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = editorCss;
    shadow.appendChild(style);

    const modal = document.createElement('div');
    modal.className = 'msp-modal';
    modal.innerHTML = `
      <div class="msp-toolbar" title="Drag to move window">
        <div class="msp-toolbar-row">
          <div class="msp-tool-group">
            <span class="msp-drag-handle">::</span>
            <button type="button" class="msp-tool-btn active" data-tool="pen" title="Freehand Pen">
              <svg viewBox="0 0 24 24"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/></svg>
              <span>Pen</span>
            </button>
            <button type="button" class="msp-tool-btn" data-tool="arrow" title="Arrow">
              <svg viewBox="0 0 24 24"><line x1="5" y1="19" x2="19" y2="5"/><polyline points="9 5 19 5 19 15"/></svg>
              <span>Arrow</span>
            </button>
            <button type="button" class="msp-tool-btn" data-tool="rect" title="Rectangle">
              <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
              <span>Box</span>
            </button>
            <button type="button" class="msp-tool-btn" data-tool="circle" title="Circle / Oval">
              <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>
              <span>Circle</span>
            </button>
            <button type="button" class="msp-tool-btn" data-tool="blur" title="Blur Tool">
              <svg viewBox="0 0 24 24"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>
              <span>Blur</span>
            </button>
            <select class="msp-select msp-blur-mode msp-hidden" title="Blur Mode">
              <option value="area" selected>Mode: Select Area</option>
              <option value="full">Mode: Full Image</option>
            </select>
            <div class="msp-blur-slider-wrap msp-hidden" style="display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.18); border-radius: 6px; padding: 3px 8px;" title="Blur Intensity (1px step)">
              <input type="range" class="msp-blur-slider" min="1" max="60" step="1" value="12" style="width: 85px; accent-color: #e11d48; cursor: pointer; margin: 0;">
              <span class="msp-blur-val" style="color: #ffffff; font-size: 11.5px; font-weight: 700; min-width: 34px; text-align: center;">12px</span>
            </div>
            <button type="button" class="msp-tool-btn cut-confirm msp-hidden" data-action="apply-full-blur">Apply Blur</button>
            <div class="msp-divider"></div>
            <button type="button" class="msp-tool-btn" data-tool="text" title="Add, Drag & Double-Click to Edit Text">
              <svg viewBox="0 0 24 24"><polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>
              <span>Text</span>
            </button>
            <select class="msp-select msp-font-select msp-hidden" title="Font Style">
              <option value="sans-serif" selected>Font: Modern</option>
              <option value="Tahoma, Arial, sans-serif">Font: Clean Sharp</option>
              <option value="Georgia, 'Times New Roman', serif">Font: Classic Serif</option>
              <option value="'Courier New', monospace">Font: Monospace</option>
              <option value="'Comic Sans MS', cursive">Font: Handwriting</option>
            </select>
            <input type="color" class="msp-color-picker" value="#ff1e42" title="Stroke &amp; Font Color">
            <select class="msp-select msp-size-select" title="Font &amp; Stroke Size">
              <option value="3">Thin / Small</option>
              <option value="6" selected>Medium</option>
              <option value="12">Thick / Large</option>
              <option value="20">Extra Bold</option>
            </select>
            <span class="msp-res-badge" style="color: #ffffff; background: #27273a; border: 1px solid rgba(255,255,255,0.28); font-size: 12.5px; font-weight: 700; padding: 4px 9px; letter-spacing: 0.4px;" title="Image Resolution">${sourceCanvas.width} × ${sourceCanvas.height} px</span>
          </div>
          <div class="msp-tool-group">
            <button type="button" class="msp-tool-btn" data-action="undo">Undo</button>
            <button type="button" class="msp-tool-btn" data-action="clear">Reset</button>
            <div class="msp-divider"></div>
            <button type="button" class="msp-tool-btn copy" data-action="copy">Copy</button>
            <button type="button" class="msp-tool-btn primary" data-action="save">Save PNG</button>
            <button type="button" class="msp-tool-btn close" data-action="close">Close</button>
          </div>
        </div>
        <div class="msp-toolbar-row">
          <div class="msp-tool-group">
            <span class="msp-group-label">Select:</span>
            <button type="button" class="msp-tool-btn" data-tool="sel-rect" title="Box Selection">
              <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" stroke-dasharray="3 3"/></svg>
            </button>
            <button type="button" class="msp-tool-btn" data-tool="sel-circle" title="Circle Selection">
              <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/></svg>
            </button>
            <button type="button" class="msp-tool-btn" data-tool="sel-free" title="Freehand Lasso Selection">
              <svg viewBox="0 0 24 24"><path d="M7 22a5 5 0 0 1-2-4"/><path d="M3.3 14A6.8 6.8 0 0 1 2 10c0-4.4 4.5-8 10-8s10 3.6 10 8-4.5 8-10 8a12 12 0 0 1-5-1"/><circle cx="5" cy="18" r="2"/></svg>
            </button>
            <button type="button" class="msp-tool-btn" data-tool="sel-magnet" title="Magnetic Edge-Snap Selection">
              <svg viewBox="0 0 24 24"><path d="M6 15v-2a6 6 0 1 1 12 0v2"/><path d="M6 15h4v4H6z"/><path d="M14 15h4v4h-4z"/></svg>
            </button>
            <select class="msp-select msp-feather-select" title="Selection Edge Feather">
              <option value="0" selected>Feather: 0px</option>
              <option value="5">Feather: 5px</option>
              <option value="12">Feather: 12px</option>
              <option value="25">Feather: 25px</option>
              <option value="40">Feather: 40px</option>
            </select>
            <button type="button" class="msp-tool-btn cut-confirm msp-hidden" data-action="apply-cut">Cut</button>
            <button type="button" class="msp-tool-btn msp-hidden" data-action="cancel-cut">Cancel</button>
          </div>

          <div class="msp-tool-group">
            <span class="msp-group-label">Filter:</span>
            <select class="msp-select msp-filter-select" title="Image Filter">
              <option value="none" selected>Normal</option>
              <option value="thermal">Thermal</option>
              <option value="grayscale">B&amp;W</option>
              <option value="sepia">Sepia</option>
              <option value="invert">Invert</option>
              <option value="contrast">High Contrast</option>
            </select>
          </div>
        </div>
      </div>
      <div class="msp-canvas-wrap">
        <canvas class="msp-canvas"></canvas>
      </div>
      <div class="msp-toast">Copied to clipboard!</div>
    `;
    shadow.appendChild(modal);
    const container = document.fullscreenElement || document.body || document.documentElement;
    container.appendChild(host);
    const toolbar = shadow.querySelector('.msp-toolbar');
    const canvasWrap = shadow.querySelector('.msp-canvas-wrap');
    const canvas = shadow.querySelector('.msp-canvas');
    const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });

    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sourceCanvas, 0, 0);

    function fitModalToImageResolution() {
      const natW = canvas.width;
      const natH = canvas.height;
      const padTotal = 20;
      const minToolbarWidth = 680;

      const maxViewportW = Math.floor(window.innerWidth * 0.96);
      const maxViewportH = Math.floor(window.innerHeight * 0.96);

      let displayW = natW;
      let displayH = natH;

      const initialModalW = Math.min(maxViewportW, Math.max(displayW + padTotal, minToolbarWidth));
      modal.style.width = `${initialModalW}px`;
      const toolbarHeight = toolbar.offsetHeight || 76;

      const availCanvasW = Math.max(80, maxViewportW - padTotal);
      const availCanvasH = Math.max(80, maxViewportH - toolbarHeight - padTotal);

      if (displayW > availCanvasW || displayH > availCanvasH) {
        const scale = Math.min(availCanvasW / natW, availCanvasH / natH);
        displayW = Math.max(1, Math.round(natW * scale));
        displayH = Math.max(1, Math.round(natH * scale));
      }

      const finalModalW = Math.min(maxViewportW, Math.max(displayW + padTotal, minToolbarWidth));
      const wrapH = displayH + padTotal;

      canvas.style.width = `${displayW}px`;
      canvas.style.height = `${displayH}px`;
      canvasWrap.style.width = `${finalModalW}px`;
      canvasWrap.style.height = `${wrapH}px`;
      modal.style.width = `${finalModalW}px`;
    }

    fitModalToImageResolution();
    requestAnimationFrame(fitModalToImageResolution);
    window.addEventListener('resize', fitModalToImageResolution);

    let isDraggingModal = false, dragStartX = 0, dragStartY = 0;

    toolbar.addEventListener('mousedown', (e) => {
      if (e.target.closest('button, input, select')) return;
      e.stopPropagation();
      isDraggingModal = true;
      const rect = modal.getBoundingClientRect();
      modal.style.transform = 'none';
      modal.style.left = `${rect.left}px`;
      modal.style.top = `${rect.top}px`;
      dragStartX = e.clientX - rect.left;
      dragStartY = e.clientY - rect.top;
    });

    // ★ السحب بدون قيود — يمكن تحريك النافذة خارج حدود الشاشة
    const onModalDrag = (e) => {
      if (!isDraggingModal) return;
      modal.style.left = `${e.clientX - dragStartX}px`;
      modal.style.top = `${e.clientY - dragStartY}px`;
    };
    const onModalDragEnd = () => { isDraggingModal = false; };
    window.addEventListener('mousemove', onModalDrag);
    window.addEventListener('mouseup', onModalDragEnd);
    const baseImageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let cachedEdgeMap = null;
    let textObjects = [];
    const history = [{ imageData: baseImageData, filter: 'none', texts: [] }];
    let currentTool = 'pen', currentColor = '#ff1e42', currentSize = 6, currentFilter = 'none', currentFeather = 0;
    let currentBlurAmount = 12, currentBlurMode = 'area', currentFontFamily = 'sans-serif';
    let isDrawing = false, startX = 0, startY = 0, snapshotBeforeShape = null, activeSelection = null;
    let draggingTextObj = null, dragTextOffsetX = 0, dragTextOffsetY = 0, hoveredTextObj = null;

    const colorPicker = shadow.querySelector('.msp-color-picker');
    const sizeSelect = shadow.querySelector('.msp-size-select');
    const fontSelect = shadow.querySelector('.msp-font-select');
    const blurModeSelect = shadow.querySelector('.msp-blur-mode');
    const blurSliderWrap = shadow.querySelector('.msp-blur-slider-wrap');
    const blurSlider = shadow.querySelector('.msp-blur-slider');
    const blurValLabel = shadow.querySelector('.msp-blur-val');
    const applyFullBlurBtn = shadow.querySelector('[data-action="apply-full-blur"]');
    const filterSelect = shadow.querySelector('.msp-filter-select');
    const featherSelect = shadow.querySelector('.msp-feather-select');
    const applyCutBtn = shadow.querySelector('[data-action="apply-cut"]');
    const cancelCutBtn = shadow.querySelector('[data-action="cancel-cut"]');
    const toast = shadow.querySelector('.msp-toast');

    try {
      chrome.storage?.local?.get(['mspColor', 'mspSize', 'mspFont'], (prefs) => {
        if (prefs?.mspColor) { currentColor = prefs.mspColor; colorPicker.value = currentColor; }
        if (prefs?.mspSize) { currentSize = parseInt(prefs.mspSize, 10); sizeSelect.value = String(currentSize); }
        if (prefs?.mspFont) { currentFontFamily = prefs.mspFont; fontSelect.value = currentFontFamily; }
      });
    } catch (e) {}

    function showToast(msg, isError = false) {
      toast.textContent = msg;
      toast.style.background = isError ? '#ef4444' : '#10b981';
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 2200);
    }

    function cloneTexts(list) {
      return list.map((t) => ({ ...t }));
    }

    function measureTextBounds(tObj) {
      const fFamily = tObj.fontFamily || 'sans-serif';
      ctx.save();
      ctx.font = `bold ${tObj.fontSize}px ${fFamily}`;
      const metrics = ctx.measureText(tObj.text);
      ctx.restore();
      const width = Math.max(20, metrics.width);
      const height = Math.max(20, tObj.fontSize * 1.15);
      return { x: tObj.x, y: tObj.y, width, height };
    }

    function renderAllTexts(showOutlines = false) {
      for (const tObj of textObjects) {
        const isRtl = /[\u0600-\u06FF]/.test(tObj.text);
        const fFamily = tObj.fontFamily || 'sans-serif';
        ctx.save();
        ctx.font = `bold ${tObj.fontSize}px ${fFamily}`;
        ctx.fillStyle = tObj.color;
        ctx.textBaseline = 'top';
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.textAlign = 'left';
        ctx.fillText(tObj.text, tObj.x, tObj.y);
        ctx.restore();

        if (showOutlines && (tObj === hoveredTextObj || tObj === draggingTextObj)) {
          const b = measureTextBounds(tObj);
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = Math.max(1.5, canvas.width / 700);
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(b.x - 4, b.y - 4, b.width + 8, b.height + 6);
          ctx.restore();
        }
      }
    }
    function redrawCurrentFrame(showTextGuides = false) {
      const latest = history[history.length - 1];
      ctx.putImageData(latest.imageData, 0, 0);
      renderAllTexts(showTextGuides);
    }

    function bakeTextsIntoBaseLayer() {
      if (textObjects.length === 0) return;
      const latest = history[history.length - 1];
      ctx.putImageData(latest.imageData, 0, 0);
      renderAllTexts(false);
      textObjects = [];
      hoveredTextObj = null;
      draggingTextObj = null;
      cachedEdgeMap = null;
      history.push({ imageData: ctx.getImageData(0, 0, canvas.width, canvas.height), filter: currentFilter, texts: [] });
    }

    function findTextAtPoint(px, py) {
      for (let i = textObjects.length - 1; i >= 0; i--) {
        const b = measureTextBounds(textObjects[i]);
        if (px >= b.x - 8 && px <= b.x + b.width + 8 && py >= b.y - 8 && py <= b.y + b.height + 8) {
          return textObjects[i];
        }
      }
      return null;
    }

    function openTextEditorInput(clientX, clientY, drawX, drawY, existingTextObj = null) {
      const existingInput = shadow.querySelector('.msp-text-input');
      if (existingInput && existingInput.parentNode) {
        try { existingInput.parentNode.removeChild(existingInput); } catch (err) {}
      }

      const input = document.createElement('input');
      input.type = 'text';
      input.dir = 'auto';
      input.className = 'msp-text-input';
      input.placeholder = 'Type & press Enter';

      const activeColor = existingTextObj ? existingTextObj.color : currentColor;
      const activeFont = existingTextObj ? (existingTextObj.fontFamily || currentFontFamily) : currentFontFamily;
      const displayFontSize = Math.max(15, currentSize * 2.6);

      input.style.fontSize = `${displayFontSize}px`;
      input.style.fontFamily = activeFont;
      input.style.color = activeColor;
      input.style.width = '190px';
      input.style.minWidth = '120px';

      if (existingTextObj) {
        input.value = existingTextObj.text;
        const idx = textObjects.indexOf(existingTextObj);
        if (idx !== -1) textObjects.splice(idx, 1);
        redrawCurrentFrame(true);
      }

      const canvasRect = canvas.getBoundingClientRect();
      const boxWidth = 195;
      const boxHeight = displayFontSize + 16;

      const clampedClientX = Math.max(canvasRect.left + 2, Math.min(canvasRect.right - boxWidth - 2, clientX));
      const clampedClientY = Math.max(canvasRect.top + 2, Math.min(canvasRect.bottom - boxHeight - 2, clientY));

      input.style.left = `${Math.round(clampedClientX)}px`;
      input.style.top = `${Math.round(clampedClientY)}px`;

      shadow.appendChild(input);
      setTimeout(() => {
        input.focus();
        if (existingTextObj) input.select();
      }, 10);

      let committed = false;
      const finishText = (save) => {
        if (committed) return;
        committed = true;
        const val = input.value.trim();
        if (input && input.parentNode) {
          try { input.parentNode.removeChild(input); } catch (err) {}
        }
        if (save && val) {
          textObjects.push({
            text: val,
            x: drawX,
            y: drawY,
            color: currentColor,
            fontSize: Math.round(Math.max(24, currentSize * 5 * (canvas.width / 1280))),
            fontFamily: currentFontFamily
          });
          const latest = history[history.length - 1];
          history.push({ imageData: latest.imageData, filter: currentFilter, texts: cloneTexts(textObjects) });
          redrawCurrentFrame(true);
        } else if (!save && existingTextObj) {
          textObjects.push(existingTextObj);
          redrawCurrentFrame(true);
        } else if (save && !val && existingTextObj) {
          const latest = history[history.length - 1];
          history.push({ imageData: latest.imageData, filter: currentFilter, texts: cloneTexts(textObjects) });
          redrawCurrentFrame(true);
        }
      };

      input.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter') finishText(true);
        if (ev.key === 'Escape') finishText(false);
      });
      input.addEventListener('blur', () => finishText(true));
    }
    function clearSelectionOverlay() {
      if (activeSelection && snapshotBeforeShape) ctx.putImageData(snapshotBeforeShape, 0, 0);
      activeSelection = null;
      applyCutBtn.classList.add('msp-hidden');
      cancelCutBtn.classList.add('msp-hidden');
    }

    function getCanvasCoords(e) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * (canvas.width / rect.width))),
        y: Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * (canvas.height / rect.height)))
      };
    }

    function drawArrowShape(fromX, fromY, toX, toY, lineWidth) {
      const headlen = Math.max(16, lineWidth * 3.5);
      const angle = Math.atan2(toY - fromY, toX - fromX);
      ctx.beginPath(); ctx.moveTo(fromX, fromY); ctx.lineTo(toX, toY); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(toX, toY);
      ctx.lineTo(toX - headlen * Math.cos(angle - Math.PI / 6), toY - headlen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(toX - headlen * Math.cos(angle + Math.PI / 6), toY - headlen * Math.sin(angle + Math.PI / 6));
      ctx.closePath(); ctx.fillStyle = currentColor; ctx.fill();
    }

    function drawCircleShape(fromX, fromY, toX, toY) {
      ctx.beginPath();
      ctx.ellipse((fromX + toX) / 2, (fromY + toY) / 2, Math.abs(toX - fromX) / 2, Math.abs(toY - fromY) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    function applyRegionBlur(x1, y1, x2, y2, previewMode = false) {
      if (!snapshotBeforeShape) return;
      ctx.putImageData(snapshotBeforeShape, 0, 0);
      const rx = Math.round(Math.min(x1, x2));
      const ry = Math.round(Math.min(y1, y2));
      const rw = Math.round(Math.abs(x2 - x1));
      const rh = Math.round(Math.abs(y2 - y1));
      if (rw < 4 || rh < 4) return;

      const scaleFactor = Math.max(1, canvas.width / 1000);
      const blurPx = Math.round(currentBlurAmount * scaleFactor);

      const cleanCanvas = document.createElement('canvas');
      cleanCanvas.width = canvas.width;
      cleanCanvas.height = canvas.height;
      cleanCanvas.getContext('2d').putImageData(snapshotBeforeShape, 0, 0);

      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.filter = `blur(${blurPx}px)`;
      ctx.drawImage(cleanCanvas, 0, 0);
      ctx.restore();

      if (previewMode) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = Math.max(1.5, canvas.width / 600);
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
      }
    }

    function applyFullImageBlur(isLivePreview = false) {
      if (!isLivePreview) bakeTextsIntoBaseLayer();
      const sourceLayer = history[history.length - 1].imageData;
      const scaleFactor = Math.max(1, canvas.width / 1000);
      const blurPx = Math.round(currentBlurAmount * scaleFactor);

      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = canvas.width;
      tempCanvas.height = canvas.height;
      tempCanvas.getContext('2d').putImageData(sourceLayer, 0, 0);

      ctx.save();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.filter = `blur(${blurPx}px)`;
      ctx.drawImage(tempCanvas, -blurPx, -blurPx, canvas.width + blurPx * 2, canvas.height + blurPx * 2);
      ctx.restore();

      if (!isLivePreview) {
        cachedEdgeMap = null;
        history.push({ imageData: ctx.getImageData(0, 0, canvas.width, canvas.height), filter: currentFilter, texts: [] });
        showToast(`Full image blur (${currentBlurAmount}px) applied!`);
      }
    }
    function buildSelectionPath(targetCtx, sel) {
      targetCtx.beginPath();
      if (sel.type === 'sel-rect') targetCtx.rect(sel.x1, sel.y1, sel.x2 - sel.x1, sel.y2 - sel.y1);
      else if (sel.type === 'sel-circle') targetCtx.ellipse((sel.x1 + sel.x2) / 2, (sel.y1 + sel.y2) / 2, Math.abs(sel.x2 - sel.x1) / 2, Math.abs(sel.y2 - sel.y1) / 2, 0, 0, Math.PI * 2);
      else if ((sel.type === 'sel-free' || sel.type === 'sel-magnet') && sel.points.length > 2) {
        targetCtx.moveTo(sel.points[0].x, sel.points[0].y);
        for (let i = 1; i < sel.points.length; i++) targetCtx.lineTo(sel.points[i].x, sel.points[i].y);
        targetCtx.closePath();
      }
    }

    function renderSelectionPreview(sel) {
      ctx.putImageData(snapshotBeforeShape, 0, 0);
      const dashScale = Math.max(4, Math.round(canvas.width / 180));
      ctx.save();
      ctx.lineWidth = Math.max(2, canvas.width / 450);
      ctx.setLineDash([dashScale * 2, dashScale]);
      ctx.strokeStyle = '#ffffff'; buildSelectionPath(ctx, sel); ctx.stroke();
      ctx.lineDashOffset = dashScale;
      ctx.strokeStyle = '#000000'; buildSelectionPath(ctx, sel); ctx.stroke();
      ctx.restore();
    }

    function executeCutWithFeather() {
      if (!activeSelection || !snapshotBeforeShape) return;
      const w = canvas.width, h = canvas.height;
      const featherRadius = currentFeather * Math.max(1, w / 1000);
      const cleanCanvas = document.createElement('canvas'); cleanCanvas.width = w; cleanCanvas.height = h;
      cleanCanvas.getContext('2d').putImageData(snapshotBeforeShape, 0, 0);
      const maskCanvas = document.createElement('canvas'); maskCanvas.width = w; maskCanvas.height = h;
      const maskCtx = maskCanvas.getContext('2d');
      maskCtx.save();
      if (featherRadius > 0) maskCtx.filter = `blur(${Math.round(featherRadius)}px)`;
      maskCtx.fillStyle = '#ffffff'; buildSelectionPath(maskCtx, activeSelection); maskCtx.fill();
      maskCtx.restore();
      ctx.clearRect(0, 0, w, h); ctx.save(); ctx.drawImage(maskCanvas, 0, 0);
      ctx.globalCompositeOperation = 'source-in'; ctx.drawImage(cleanCanvas, 0, 0); ctx.restore();
      activeSelection = null; applyCutBtn.classList.add('msp-hidden'); cancelCutBtn.classList.add('msp-hidden');
      history.push({ imageData: ctx.getImageData(0, 0, w, h), filter: currentFilter, texts: [] });
      showToast('Selection cut applied!');
    }

    colorPicker.addEventListener('input', (e) => {
      currentColor = e.target.value;
      try { chrome.storage?.local?.set({ mspColor: currentColor }); } catch (err) {}
    });
    sizeSelect.addEventListener('change', (e) => {
      currentSize = parseInt(e.target.value, 10);
      try { chrome.storage?.local?.set({ mspSize: currentSize }); } catch (err) {}
    });
    fontSelect.addEventListener('change', (e) => {
      currentFontFamily = e.target.value;
      try { chrome.storage?.local?.set({ mspFont: currentFontFamily }); } catch (err) {}
    });
    blurSlider.addEventListener('input', (e) => {
      currentBlurAmount = parseInt(e.target.value, 10);
      blurValLabel.textContent = `${currentBlurAmount}px`;
      if (currentTool === 'blur' && currentBlurMode === 'full') {
        applyFullImageBlur(true);
      }
    });
    blurModeSelect.addEventListener('change', (e) => {
      currentBlurMode = e.target.value;
      if (currentBlurMode === 'full') {
        applyFullBlurBtn.classList.remove('msp-hidden');
        applyFullImageBlur(true);
      } else {
        applyFullBlurBtn.classList.add('msp-hidden');
        redrawCurrentFrame(false);
      }
    });
    applyFullBlurBtn.addEventListener('click', () => applyFullImageBlur(false));
    featherSelect.addEventListener('change', (e) => { currentFeather = parseInt(e.target.value, 10); });

    filterSelect.addEventListener('change', (e) => {
      clearSelectionOverlay();
      bakeTextsIntoBaseLayer();
      const selectedFilter = e.target.value;
      ctx.putImageData(baseImageData, 0, 0);
      applyImageFilter(ctx, canvas.width, canvas.height, selectedFilter);
      currentFilter = selectedFilter; cachedEdgeMap = null;
      history.push({ imageData: ctx.getImageData(0, 0, canvas.width, canvas.height), filter: currentFilter, texts: [] });
    });
    shadow.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearSelectionOverlay();
        const toolName = btn.dataset.tool;
        if (toolName === 'text') {
          fontSelect.classList.remove('msp-hidden');
          canvas.style.cursor = 'text';
        } else {
          fontSelect.classList.add('msp-hidden');
          bakeTextsIntoBaseLayer();
          canvas.style.cursor = 'crosshair';
        }
        shadow.querySelectorAll('[data-tool]').forEach((b) => { b.classList.remove('active'); b.classList.remove('sel-active'); });
        if (toolName === 'blur') {
          blurModeSelect.classList.remove('msp-hidden');
          blurSliderWrap.classList.remove('msp-hidden');
          if (currentBlurMode === 'full') applyFullBlurBtn.classList.remove('msp-hidden');
          else applyFullBlurBtn.classList.add('msp-hidden');
        } else {
          if (currentTool === 'blur' && currentBlurMode === 'full') redrawCurrentFrame(false);
          blurModeSelect.classList.add('msp-hidden');
          blurSliderWrap.classList.add('msp-hidden');
          applyFullBlurBtn.classList.add('msp-hidden');
        }

        if (toolName.startsWith('sel-')) {
          btn.classList.add('sel-active');
          if (toolName === 'sel-magnet' && !cachedEdgeMap) cachedEdgeMap = buildEdgeMap(ctx.getImageData(0, 0, canvas.width, canvas.height));
        } else btn.classList.add('active');
        currentTool = toolName;
      });
    });

    applyCutBtn.addEventListener('click', executeCutWithFeather);
    cancelCutBtn.addEventListener('click', clearSelectionOverlay);
    let lastMoveX = 0, lastMoveY = 0, didDragTextMove = false;

    canvas.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (currentTool !== 'text') return;
      const { x, y } = getCanvasCoords(e);
      const hitText = findTextAtPoint(x, y);
      if (hitText) {
        draggingTextObj = null;
        const rect = canvas.getBoundingClientRect();
        const screenX = rect.left + (hitText.x * (rect.width / canvas.width));
        const screenY = rect.top + (hitText.y * (rect.height / canvas.height));
        openTextEditorInput(screenX, screenY, hitText.x, hitText.y, hitText);
      }
    });

    canvas.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      const { x, y } = getCanvasCoords(e);
      if (currentTool === 'text') {
        clearSelectionOverlay();
        const hitText = findTextAtPoint(x, y);
        if (hitText) {
          draggingTextObj = hitText;
          didDragTextMove = false;
          dragTextOffsetX = x - hitText.x;
          dragTextOffsetY = y - hitText.y;
          canvas.style.cursor = 'grabbing';
          redrawCurrentFrame(true);
          return;
        }

        openTextEditorInput(e.clientX, e.clientY, x, y, null);
        return;
      }

      if (currentTool === 'blur' && currentBlurMode === 'full') {
        applyFullImageBlur(false);
        return;
      }

      if (currentTool.startsWith('sel-')) {
        clearSelectionOverlay(); isDrawing = true; snapshotBeforeShape = ctx.getImageData(0, 0, canvas.width, canvas.height);
        if (currentTool === 'sel-magnet') {
          if (!cachedEdgeMap) cachedEdgeMap = buildEdgeMap(snapshotBeforeShape);
          activeSelection = { type: 'sel-magnet', points: [snapToStrongestEdge(cachedEdgeMap, x, y, Math.max(10, canvas.width / 80))] };
        } else if (currentTool === 'sel-free') activeSelection = { type: 'sel-free', points: [{ x, y }] };
        else { startX = x; startY = y; activeSelection = { type: currentTool, x1: x, y1: y, x2: x, y2: y }; }
        return;
      }

      isDrawing = true; startX = x; startY = y; lastMoveX = x; lastMoveY = y;
      ctx.strokeStyle = currentColor; ctx.lineWidth = currentSize * Math.max(1, canvas.width / 1000);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (currentTool === 'pen') { ctx.beginPath(); ctx.moveTo(x, y); }
      else snapshotBeforeShape = ctx.getImageData(0, 0, canvas.width, canvas.height);
    });
    canvas.addEventListener('mousemove', (e) => {
      const { x, y } = getCanvasCoords(e);
      if (currentTool === 'text' && !isDrawing) {
        if (draggingTextObj) {
          didDragTextMove = true;
          const b = measureTextBounds(draggingTextObj);
          draggingTextObj.x = Math.max(0, Math.min(canvas.width - b.width, x - dragTextOffsetX));
          draggingTextObj.y = Math.max(0, Math.min(canvas.height - b.height, y - dragTextOffsetY));
          redrawCurrentFrame(true);
        } else {
          const hit = findTextAtPoint(x, y);
          if (hit !== hoveredTextObj) {
            hoveredTextObj = hit;
            canvas.style.cursor = hit ? 'grab' : 'text';
            redrawCurrentFrame(true);
          }
        }
        return;
      }

      if (!isDrawing) return;
      lastMoveX = x; lastMoveY = y;
      if (currentTool.startsWith('sel-') && activeSelection) {
        if (currentTool === 'sel-rect' || currentTool === 'sel-circle') { activeSelection.x2 = x; activeSelection.y2 = y; }
        else if (currentTool === 'sel-free') activeSelection.points.push({ x, y });
        else if (currentTool === 'sel-magnet') {
          const snapped = snapToStrongestEdge(cachedEdgeMap, x, y, Math.max(10, canvas.width / 80));
          const lastPt = activeSelection.points[activeSelection.points.length - 1];
          if (Math.hypot(snapped.x - lastPt.x, snapped.y - lastPt.y) >= 2) activeSelection.points.push(snapped);
        }
        renderSelectionPreview(activeSelection); return;
      }
      if (currentTool === 'pen') { ctx.lineTo(x, y); ctx.stroke(); }
      else if (currentTool === 'rect') { ctx.putImageData(snapshotBeforeShape, 0, 0); ctx.strokeRect(startX, startY, x - startX, y - startY); }
      else if (currentTool === 'circle') { ctx.putImageData(snapshotBeforeShape, 0, 0); drawCircleShape(startX, startY, x, y); }
      else if (currentTool === 'arrow') { ctx.putImageData(snapshotBeforeShape, 0, 0); drawArrowShape(startX, startY, x, y, ctx.lineWidth); }
      else if (currentTool === 'blur' && currentBlurMode === 'area') { applyRegionBlur(startX, startY, x, y, true); }
    });

    const onDrawEnd = () => {
      if (draggingTextObj) {
        draggingTextObj = null;
        canvas.style.cursor = hoveredTextObj ? 'grab' : 'text';
        if (didDragTextMove) {
          const latest = history[history.length - 1];
          history.push({ imageData: latest.imageData, filter: currentFilter, texts: cloneTexts(textObjects) });
        }
        redrawCurrentFrame(true);
        return;
      }
      if (!isDrawing) return; isDrawing = false;
      if (currentTool.startsWith('sel-') && activeSelection) {
        const isValid = (activeSelection.type === 'sel-rect' || activeSelection.type === 'sel-circle')
          ? (Math.abs(activeSelection.x2 - activeSelection.x1) > 6 && Math.abs(activeSelection.y2 - activeSelection.y1) > 6)
          : (activeSelection.points && activeSelection.points.length > 5);
        if (isValid) { renderSelectionPreview(activeSelection); applyCutBtn.classList.remove('msp-hidden'); cancelCutBtn.classList.remove('msp-hidden'); }
        else clearSelectionOverlay();
        return;
      }
      if (currentTool === 'blur' && currentBlurMode === 'area') {
        applyRegionBlur(startX, startY, lastMoveX, lastMoveY, false);
      }
      cachedEdgeMap = null;
      history.push({ imageData: ctx.getImageData(0, 0, canvas.width, canvas.height), filter: currentFilter, texts: cloneTexts(textObjects) });
    };
    window.addEventListener('mouseup', onDrawEnd);
    shadow.querySelector('[data-action="undo"]').addEventListener('click', () => {
      if (activeSelection) { clearSelectionOverlay(); return; }
      if (history.length > 1) {
        history.pop();
        const prev = history[history.length - 1];
        textObjects = cloneTexts(prev.texts || []);
        hoveredTextObj = null;
        draggingTextObj = null;
        ctx.putImageData(prev.imageData, 0, 0);
        renderAllTexts(currentTool === 'text');
        currentFilter = prev.filter;
        filterSelect.value = currentFilter;
        cachedEdgeMap = null;
      }
    });

    shadow.querySelector('[data-action="clear"]').addEventListener('click', () => {
      clearSelectionOverlay();
      if (history.length > 1) {
        const orig = history[0];
        history.length = 1;
        textObjects = [];
        hoveredTextObj = null;
        draggingTextObj = null;
        ctx.putImageData(orig.imageData, 0, 0);
        currentFilter = 'none';
        filterSelect.value = 'none';
        cachedEdgeMap = null;
      }
    });

    shadow.querySelector('[data-action="copy"]').addEventListener('click', () => {
      clearSelectionOverlay();
      bakeTextsIntoBaseLayer();
      const dataUrl = canvas.toDataURL('image/png');
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); showToast('Copied to clipboard!'); }
        catch (err) {
          chrome.runtime.sendMessage({ action: 'COPY_TO_CLIPBOARD_BG', dataUrl }, (res) => {
            if (res && res.success) showToast('Copied to clipboard!'); else showToast('Copy failed. Please use Save PNG.', true);
          });
        }
      }, 'image/png');
    });

    shadow.querySelector('[data-action="save"]').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearSelectionOverlay();
      bakeTextsIntoBaseLayer();
      const filename = `media-snap-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      const dataUrl = canvas.toDataURL('image/png');

      const fallbackAnchorDownload = () => {
        try {
          const link = document.createElement('a');
          link.href = dataUrl;
          link.download = filename;
          link.style.display = 'none';
          (document.body || document.documentElement).appendChild(link);
          link.click();
          setTimeout(() => link.remove(), 500);
          showToast('Saved high-res PNG!');
        } catch (err) {
          showToast('Save failed!', true);
        }
      };

      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) {
        chrome.runtime.sendMessage({ action: 'DOWNLOAD_IMAGE_URL', dataUrl, url: dataUrl, filename }, (res) => {
          if (chrome.runtime.lastError || !res || !res.success) {
            fallbackAnchorDownload();
          } else {
            showToast('Saved high-res PNG!');
          }
        });
      } else {
        fallbackAnchorDownload();
      }
    });

    const closeEditorModal = () => {
      const openInput = shadow.querySelector('.msp-text-input');
      if (openInput && openInput.parentNode) {
        try { openInput.parentNode.removeChild(openInput); } catch (err) {}
      }
      window.removeEventListener('resize', fitModalToImageResolution);
      window.removeEventListener('mousemove', onModalDrag);
      window.removeEventListener('mouseup', onModalDragEnd);
      window.removeEventListener('mouseup', onDrawEnd);
      window.removeEventListener('keydown', onEditorKeyDown, true);
      host.remove();
    };

    const onEditorKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        if (shadow.querySelector('.msp-text-input')) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (activeSelection) {
          clearSelectionOverlay();
        } else {
          closeEditorModal();
        }
      }
    };

    window.addEventListener('keydown', onEditorKeyDown, true);
    shadow.querySelector('[data-action="close"]').addEventListener('click', closeEditorModal);
  }

  window.MSPEditor = {
    openImageEditor
  };
})();