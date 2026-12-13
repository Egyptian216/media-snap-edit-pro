(function () {
  'use strict';

  function checkIfSiteDisabled(callback) {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      callback(false);
      return;
    }
    chrome.runtime.sendMessage(
      { action: 'CHECK_SITE_DISABLED', fallbackUrl: window.location.href },
      (res) => {
        if (chrome.runtime.lastError) {
          callback(false);
          return;
        }
        callback(Boolean(res?.disabled));
      }
    );
  }

  checkIfSiteDisabled((isDisabled) => {
    if (isDisabled) return;
    startMediaSnapExtension();
  });

  function startMediaSnapExtension() {
    const mediaRegistry = new Map();

    const STRICT_AD_KEYWORDS = /(^|[-_])(ad|ads|advert|advertisement|sponsor|sponsored|promo|banner|commercial|preroll|midroll|outstream|ima-ad|ad-showing|ad-interrupting)([-_]|$)/i;
    const AD_BANNER_SIZES = new Set([
      '728x90', '300x250', '160x600', '320x50', '300x600', '970x90', '970x250', '468x60', '250x250', '120x600'
    ]);

    let rafPending = false;
    let lastMouseEvent = null;

    const BUTTON_CSS = `
      :host {
        all: initial;
        display: block !important;
        position: fixed !important;
        z-index: 2147483646 !important;
        pointer-events: none !important;
      }
      .msp-snap-btn {
        background: rgba(15, 15, 20, 0.92) !important;
        color: #ffffff !important;
        border: 1px solid rgba(255, 255, 255, 0.42) !important;
        border-radius: 8px !important;
        padding: 6px 9px !important;
        margin: 0 !important;
        cursor: pointer !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 5px !important;
        opacity: 0;
        visibility: hidden;
        transform: scale(0.92);
        transition: opacity 0.14s ease, transform 0.14s ease, background-color 0.2s ease, visibility 0.14s !important;
        backdrop-filter: blur(8px) !important;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55) !important;
        pointer-events: auto !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      }
      .msp-snap-btn.msp-visible {
        opacity: 1 !important;
        visibility: visible !important;
        transform: scale(1) !important;
      }
      .msp-snap-btn:hover {
        background: rgba(225, 29, 72, 0.96) !important;
        transform: scale(1.05) !important;
      }
      .msp-snap-btn svg {
        width: 16px !important;
        height: 16px !important;
        fill: currentColor !important;
        pointer-events: none !important;
        display: block !important;
        flex-shrink: 0 !important;
      }
      .msp-mode-tag {
        font-size: 9px !important;
        font-weight: 800 !important;
        letter-spacing: 0.4px !important;
        padding: 1px 4px !important;
        border-radius: 4px !important;
        line-height: 1.2 !important;
        text-transform: uppercase !important;
        pointer-events: none !important;
      }
      .msp-mode-tag.vid { background: #e11d48 !important; color: #ffffff !important; }
      .msp-mode-tag.poster { background: #2563eb !important; color: #ffffff !important; }
      .msp-mode-tag.img { background: #10b981 !important; color: #ffffff !important; }

      /* ★ الزر الصغير للصور/الفيديوهات الصغيرة جداً */
      .msp-snap-btn.msp-compact {
        padding: 3px 5px !important;
        border-radius: 6px !important;
        gap: 3px !important;
      }
      .msp-snap-btn.msp-compact svg {
        width: 12px !important;
        height: 12px !important;
      }
      .msp-snap-btn.msp-compact .msp-mode-tag {
        font-size: 8px !important;
        padding: 0 3px !important;
        letter-spacing: 0.2px !important;
      }
    `;

    window.addEventListener('message', (event) => {
      if (!event.data || typeof event.data !== 'object') return;

      if (event.data.type === 'MSP_OPEN_TOP_EDITOR' && window === window.top) {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 0, 0);
          window.MSPEditor.openImageEditor(canvas);
        };
        img.src = event.data.dataUrl;
        return;
      }

      if (event.data.type === 'MSP_CROP_FROM_TOP' && window === window.top) {
        const { rect } = event.data;
        const dpr = window.devicePixelRatio || 1;
        if (typeof chrome === 'undefined' || !chrome.runtime?.id) return;

        chrome.runtime.sendMessage({ action: 'CAPTURE_TAB_FALLBACK' }, (response) => {
          if (chrome.runtime.lastError || !response || !response.success) return;
          const capturedImg = new Image();
          capturedImg.onload = () => {
            const canvas = document.createElement('canvas');
            const cropX = Math.max(0, Math.round(rect.left * dpr));
            const cropY = Math.max(0, Math.round(rect.top * dpr));
            const cropW = Math.min(capturedImg.width - cropX, Math.round(rect.width * dpr));
            const cropH = Math.min(capturedImg.height - cropY, Math.round(rect.height * dpr));
            if (cropW <= 0 || cropH <= 0) return;
            canvas.width = cropW;
            canvas.height = cropH;
            const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(capturedImg, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
            window.MSPEditor.openImageEditor(canvas);
          };
          capturedImg.src = response.dataUrl;
        });
        return;
      }

      if (event.data.type === 'MSP_BUBBLE_CROP_RECT') {
        const iframes = document.querySelectorAll('iframe');
        for (const iframe of iframes) {
          if (iframe.contentWindow === event.source) {
            const frameRect = iframe.getBoundingClientRect();
            const adjustedRect = {
              left: event.data.rect.left + frameRect.left + (iframe.clientLeft || 0),
              top: event.data.rect.top + frameRect.top + (iframe.clientTop || 0),
              width: event.data.rect.width,
              height: event.data.rect.height
            };
            if (window === window.top) {
              window.postMessage({ type: 'MSP_CROP_FROM_TOP', rect: adjustedRect }, '*');
            } else {
              window.parent.postMessage({ type: 'MSP_BUBBLE_CROP_RECT', rect: adjustedRect }, '*');
            }
            break;
          }
        }
      }
    });

    function launchEditor(canvas) {
      try {
        if (window === window.top) {
          window.MSPEditor.openImageEditor(canvas);
          return true;
        } else {
          const dataUrl = canvas.toDataURL('image/png');
          window.top.postMessage({
            type: 'MSP_OPEN_TOP_EDITOR',
            dataUrl
          }, '*');
          return true;
        }
      } catch (err) {
        return false;
      }
    }

    function extractBgImageUrl(el) {
      if (!el || el.nodeType !== 1) return null;
      try {
        const bg = window.getComputedStyle(el).backgroundImage;
        if (!bg || bg === 'none' || !bg.includes('url(')) return null;
        const match = bg.match(/url\(["']?(.*?)["']?\)/);
        if (match && match[1] && !match[1].startsWith('data:image/svg')) return match[1];
      } catch (e) {}
      return null;
    }

    function parseLargestSrcsetUrl(srcsetStr) {
      if (!srcsetStr) return null;
      let bestUrl = null, maxScore = 0;
      for (const item of srcsetStr.split(',')) {
        const parts = item.trim().split(/\s+/);
        if (!parts[0]) continue;
        const descriptor = parts[1] || '1x';
        let score = descriptor.endsWith('w') ? (parseInt(descriptor, 10) || 1) : ((parseFloat(descriptor) || 1) * 1000);
        if (score >= maxScore) { maxScore = score; bestUrl = parts[0]; }
      }
      return bestUrl;
    }

    function upgradeImageUrlToMaxRes(rawUrl) {
      if (!rawUrl || !rawUrl.startsWith('http')) return rawUrl;
      try {
        const u = new URL(rawUrl);

        // ★ YouTube thumbnails → maxresdefault
        if (/i\.ytimg\.com|img\.youtube\.com/i.test(u.hostname)) {
          const m = u.pathname.match(/\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//);
          if (m) {
            return `https://i.ytimg.com/vi/${m[1]}/maxresdefault.jpg`;
          }
        }

        if (/googleusercontent\.com|ggpht\.com|bp\.blogspot\.com/i.test(u.hostname)) {
          return rawUrl.replace(/=([swh]\d+[^/?#]*)/i, '=s0');
        }
        if (/pbs\.twimg\.com\/media/i.test(rawUrl)) {
          u.searchParams.set('name', 'orig');
          return u.toString();
        }
        const cleanPathname = u.pathname
          .replace(/-\d{2,4}x\d{2,4}(?=\.[a-zA-Z]{3,4}$)/i, '')
          .replace(/_(thumb|small|medium|compact|grande|pico|icon|mini|preview|lowres)(?=\.[a-zA-Z]{3,4}$)/i, '');
        if (cleanPathname !== u.pathname) {
          u.pathname = cleanPathname;
          return u.toString();
        }

        const resizeParams = ['w', 'width', 'h', 'height', 'size', 'resize', 'fit', 'crop', 'quality', 'q', 'dpr', 'scale'];
        let modified = false;
        for (const param of resizeParams) {
          if (u.searchParams.has(param)) {
            u.searchParams.delete(param);
            modified = true;
          }
        }
        if (modified) return u.toString();
      } catch (e) {}
      return rawUrl;
    }

    function gatherImageUrls(el) {
      const urls = new Set();
      const addUrl = (u) => {
        if (!u || typeof u !== 'string') return;
        const trimmed = u.trim();
        if (!trimmed || trimmed.startsWith('data:image/svg') || trimmed.startsWith('blob:')) return;
        try {
          const abs = new URL(trimmed, window.location.href).href;
          const upgraded = upgradeImageUrlToMaxRes(abs);
          if (upgraded !== abs) urls.add(upgraded);
          urls.add(abs);
        } catch (e) {}
      };

      if (el.tagName === 'VIDEO' && el.poster) {
        addUrl(el.poster);
      }

      const anchor = el.closest('a');
      if (anchor && anchor.href) {
        try {
          const u = new URL(anchor.href, window.location.href);
          const imgurl = u.searchParams.get('imgurl');
          if (imgurl) addUrl(imgurl);
          if (/\.(jpe?g|png|webp|avif|bmp)(\?.*)?$/i.test(u.pathname)) addUrl(u.href);
        } catch (e) {}
      }

      const highResAttrs = ['data-full-src', 'data-original', 'data-zoom-image', 'data-large-file', 'data-high-res-src', 'data-src', 'data-lazy-src', 'data-iurl'];
      [el, el.parentElement].forEach((node) => {
        if (!node) return;
        for (const attr of highResAttrs) {
          const val = node.getAttribute?.(attr);
          if (val) addUrl(val);
        }
      });

      const picture = el.closest('picture');
      if (picture) {
        picture.querySelectorAll('source[srcset]').forEach((srcEl) => addUrl(parseLargestSrcsetUrl(srcEl.getAttribute('srcset'))));
      }
      if (el.srcset) addUrl(parseLargestSrcsetUrl(el.srcset));

      if (el.tagName === 'IMG') addUrl(el.currentSrc || el.src);
      else if (el.tagName !== 'VIDEO') addUrl(extractBgImageUrl(el));

      return Array.from(urls);
    }

    function getClippedMediaRect(el) {
      const raw = el.getBoundingClientRect();
      let left = raw.left;
      let top = raw.top;
      let right = raw.right;
      let bottom = raw.bottom;

      let parent = el.parentElement || (el.getRootNode && el.getRootNode().host);
      for (let i = 0; i < 10 && parent && parent !== document.body && parent !== document.documentElement; i++) {
        try {
          const style = window.getComputedStyle(parent);
          const ovX = style.overflowX;
          const ovY = style.overflowY;
          if (ovX === 'hidden' || ovX === 'clip' || ovX === 'scroll' || ovX === 'auto' ||
              ovY === 'hidden' || ovY === 'clip' || ovY === 'scroll' || ovY === 'auto') {
            const pRect = parent.getBoundingClientRect();
            if (pRect.width > 0 && pRect.height > 0) {
              left = Math.max(left, pRect.left);
              top = Math.max(top, pRect.top);
              right = Math.min(right, pRect.right);
              bottom = Math.min(bottom, pRect.bottom);
            }
          }
        } catch (e) {}
        parent = parent.parentElement || (parent.getRootNode && parent.getRootNode().host);
      }

      left = Math.max(0, left);
      top = Math.max(0, top);
      right = Math.min(window.innerWidth, right);
      bottom = Math.min(window.innerHeight, bottom);

      return {
        left,
        top,
        right,
        bottom,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top)
      };
    }

    function findAllMediaDeep(root = document, results = []) {
      if (!root) return results;
      try {
        const mediaEls = root.querySelectorAll('video, img, canvas');
        for (let i = 0; i < mediaEls.length; i++) {
          const el = mediaEls[i];
          if (!el.closest('#msp-editor-host') && !el.closest('#msp-floating-btn-host')) {
            results.push(el);
          }
        }
        const bgCandidates = root.querySelectorAll('div[style*="background"], a[style*="background"], span[style*="background"], figure[style*="background"]');
        for (let i = 0; i < bgCandidates.length; i++) {
          if (!bgCandidates[i].closest('#msp-editor-host') && extractBgImageUrl(bgCandidates[i])) {
            results.push(bgCandidates[i]);
          }
        }
        const allElements = root.querySelectorAll('*');
        for (let i = 0; i < allElements.length; i++) {
          if (allElements[i].shadowRoot) {
            findAllMediaDeep(allElements[i].shadowRoot, results);
          }
        }
      } catch (e) {}
      return results;
    }

    function isElementInViewport(rect) {
      return (
        rect.width >= 65 &&
        rect.height >= 55 &&
        rect.bottom > 4 &&
        rect.top < window.innerHeight - 4 &&
        rect.right > 4 &&
        rect.left < window.innerWidth - 4
      );
    }

    function hasAdAncestor(el) {
      if (el.closest && el.closest('ins.adsbygoogle, [data-ad-status], .taboola, .outbrain')) return true;
      let current = el;
      for (let i = 0; i < 6 && current; i++) {
        const id = current.id || '';
        const cls = typeof current.className === 'string' ? current.className : '';
        if (STRICT_AD_KEYWORDS.test(id) || STRICT_AD_KEYWORDS.test(cls)) return true;
        current = current.parentElement || (current.getRootNode && current.getRootNode().host);
      }
      return false;
    }

    function isEligibleMedia(el) {
      if (!el || !el.isConnected) return false;
      if (el.closest && (el.closest('#msp-editor-host') || el.closest('#msp-floating-btn-host'))) return false;

      const rect = getClippedMediaRect(el);
      if (!isElementInViewport(rect)) return false;

      const sizeKey = `${Math.round(rect.width)}x${Math.round(rect.height)}`;
      if (AD_BANNER_SIZES.has(sizeKey)) return false;

      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return false;

      // ★ لا نطبّق فحص الإعلانات على المصغرات داخل روابط فيديو معروفة
      const isVideoThumb = el.tagName === 'IMG' && (
        el.closest('a[href*="watch"], a[href*="/video/"], a[href*="youtu"], a[href*="vimeo"]') ||
        /i\.ytimg\.com|img\.youtube\.com/i.test(el.currentSrc || el.src || '')
      );
      if (!isVideoThumb && hasAdAncestor(el)) return false;

      const tag = el.tagName;
      if (tag === 'VIDEO') {
        if (rect.width < 150 || rect.height < 110) return false;
        if (el.muted && el.autoplay && !el.controls && el.duration > 0 && el.duration < 8) return false;
        return true;
      }

      if (tag === 'IMG') {
        const hasSrc = Boolean(el.currentSrc || el.src || el.srcset || el.getAttribute('data-src'));
        if (!hasSrc) return false;
        if (el.complete && el.naturalWidth > 0 && (el.naturalWidth < 65 || el.naturalHeight < 55)) return false;
        return true;
      }

      if (tag === 'CANVAS') {
        return el.width >= 65 && el.height >= 55;
      }

      return Boolean(extractBgImageUrl(el));
    }

    function isVideoIdleBeforePlay(video) {
      if (!video || video.tagName !== 'VIDEO') return false;
      const isPlayingOrPlayed = !video.paused || video.currentTime > 0.15 || (video.played && video.played.length > 0);
      if (isPlayingOrPlayed && video.readyState >= 2 && video.videoWidth > 0) {
        return false;
      }
      const notStartedYet = video.paused && video.currentTime <= 0.15 && (!video.played || video.played.length === 0);
      const streamNotLoaded = video.readyState < 2 || !video.videoWidth || !video.videoHeight;
      return notStartedYet || streamNotLoaded;
    }

    function findVideoPosterVisual(video) {
      const vRect = getClippedMediaRect(video);
      const candidates = [];

      let container = video.parentElement;
      for (let i = 0; i < 5 && container && container !== document.body; i++) {
        container.querySelectorAll('img').forEach((img) => candidates.push(img));
        container.querySelectorAll('[style*="background"]').forEach((bgEl) => {
          if (extractBgImageUrl(bgEl)) candidates.push(bgEl);
        });
        container = container.parentElement;
      }

      for (const cand of candidates) {
        if (cand === video || !cand.isConnected) continue;
        const r = getClippedMediaRect(cand);
        if (r.width >= vRect.width * 0.65 && r.height >= vRect.height * 0.65) {
          const style = window.getComputedStyle(cand);
          if (style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity) > 0.05) {
            return cand;
          }
        }
      }
      return null;
    }

    function loadCleanCanvasFromUrl(src) {
      return new Promise((resolve, reject) => {
        if (!src) { reject(new Error('Empty URL')); return; }
        const ghost = new Image();
        ghost.crossOrigin = 'anonymous';
        const timer = setTimeout(() => reject(new Error('Timeout')), 2200);

        ghost.onload = () => {
          clearTimeout(timer);
          try {
            const canvas = document.createElement('canvas');
            canvas.width = ghost.naturalWidth; canvas.height = ghost.naturalHeight;
            const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
            ctx.imageSmoothingEnabled = false; ctx.drawImage(ghost, 0, 0); ctx.getImageData(0, 0, 1, 1);
            resolve(canvas);
          } catch (err) { fallbackToBg(); }
        };
        ghost.onerror = () => { clearTimeout(timer); fallbackToBg(); };

        function fallbackToBg() {
          if (!src.startsWith('http') || typeof chrome === 'undefined' || !chrome.runtime?.id) {
            reject(new Error('Cannot fetch'));
            return;
          }
          chrome.runtime.sendMessage({ action: 'FETCH_IMAGE_BG', url: src }, (res) => {
            if (chrome.runtime.lastError || !res || !res.success) { reject(new Error('BG fetch failed')); return; }
            const cleanImg = new Image();
            cleanImg.onload = () => {
              const canvas = document.createElement('canvas');
              canvas.width = cleanImg.naturalWidth; canvas.height = cleanImg.naturalHeight;
              const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
              ctx.imageSmoothingEnabled = false; ctx.drawImage(cleanImg, 0, 0);
              resolve(canvas);
            };
            cleanImg.onerror = () => reject(new Error('Decode error'));
            cleanImg.src = res.dataUrl;
          });
        }
        ghost.src = src;
      });
    }
    function extractNativeViaGhostVideo(video) {
      return new Promise((resolve, reject) => {
        const src = video.currentSrc || video.src;
        if (!src || src.startsWith('blob:') || src.startsWith('data:')) {
          reject(new Error('No direct media URL'));
          return;
        }

        const ghost = document.createElement('video');
        ghost.crossOrigin = 'anonymous';
        ghost.muted = true;
        ghost.preload = 'metadata';
        ghost.src = src;

        const cleanup = () => {
          ghost.onloadedmetadata = null;
          ghost.onseeked = null;
          ghost.onerror = null;
          ghost.removeAttribute('src');
          ghost.load();
        };

        const timer = setTimeout(() => { cleanup(); reject(new Error('Timeout')); }, 900);

        ghost.onloadedmetadata = () => { ghost.currentTime = video.currentTime; };
        ghost.onseeked = () => {
          clearTimeout(timer);
          try {
            const canvas = document.createElement('canvas');
            canvas.width = ghost.videoWidth || video.videoWidth;
            canvas.height = ghost.videoHeight || video.videoHeight;
            const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(ghost, 0, 0, canvas.width, canvas.height);
            ctx.getImageData(0, 0, 1, 1);
            cleanup();
            resolve(canvas);
          } catch (err) { cleanup(); reject(err); }
        };
        ghost.onerror = () => { clearTimeout(timer); cleanup(); reject(new Error('Load error')); };
      });
    }

    async function captureImageTarget(el) {
      const candidateUrls = gatherImageUrls(el);
      let bestCanvas = null, bestPixels = 0;

      for (const url of candidateUrls) {
        try {
          const candCanvas = await loadCleanCanvasFromUrl(url);
          const pixels = candCanvas.width * candCanvas.height;
          if (pixels > bestPixels) { bestPixels = pixels; bestCanvas = candCanvas; }
          if (candCanvas.width >= 1600 && bestCanvas) break;
        } catch (e) {}
      }

      if (el.tagName === 'IMG' && el.naturalWidth && el.naturalHeight) {
        const currentPixels = el.naturalWidth * el.naturalHeight;
        if (currentPixels > bestPixels) {
          try {
            const baseCanvas = document.createElement('canvas');
            baseCanvas.width = el.naturalWidth; baseCanvas.height = el.naturalHeight;
            const ctx = baseCanvas.getContext('2d', { alpha: true, willReadFrequently: true });
            ctx.imageSmoothingEnabled = false; ctx.drawImage(el, 0, 0); ctx.getImageData(0, 0, 1, 1);
            bestCanvas = baseCanvas; bestPixels = currentPixels;
          } catch (e) {}
        }
      }

      // ★ أولوية قصوى لمصغرة YouTube بالدقة الأعلى
      if (el.tagName === 'IMG') {
        const srcUrl = el.currentSrc || el.src || '';
        const m = srcUrl.match(/\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//);
        if (m) {
          const maxres = `https://i.ytimg.com/vi/${m[1]}/maxresdefault.jpg`;
          try {
            const candCanvas = await loadCleanCanvasFromUrl(maxres);
            const pixels = candCanvas.width * candCanvas.height;
            if (pixels > bestPixels) { bestPixels = pixels; bestCanvas = candCanvas; }
          } catch (e) {
            // maxres غير متاح لهذا الفيديو
          }
        }
      }

      if (bestCanvas) {
        return launchEditor(bestCanvas);
      }
      return false;
    }

    async function captureViaTabFallback(el, hostEl, btn) {
      if (btn) btn.classList.remove('msp-visible');
      if (hostEl) hostEl.style.setProperty('display', 'none', 'important');

      await new Promise((r) => setTimeout(r, 90));
      const rect = getClippedMediaRect(el);
      const plainRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };

      if (window !== window.top) {
        window.parent.postMessage({ type: 'MSP_BUBBLE_CROP_RECT', rect: plainRect }, '*');
        setTimeout(() => {
          if (hostEl) hostEl.style.setProperty('display', 'block', 'important');
        }, 250);
        return;
      }

      const dpr = window.devicePixelRatio || 1;
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
        if (hostEl) hostEl.style.setProperty('display', 'block', 'important');
        return;
      }

      chrome.runtime.sendMessage({ action: 'CAPTURE_TAB_FALLBACK' }, (response) => {
        if (hostEl) hostEl.style.setProperty('display', 'block', 'important');
        if (chrome.runtime.lastError || !response || !response.success) {
          alert('Cannot capture screenshot: Protected by browser DRM or restricted page.');
          return;
        }
        const capturedImg = new Image();
        capturedImg.onload = () => {
          const canvas = document.createElement('canvas');
          const cropX = Math.max(0, Math.round(plainRect.left * dpr));
          const cropY = Math.max(0, Math.round(plainRect.top * dpr));
          const cropW = Math.min(capturedImg.width - cropX, Math.round(plainRect.width * dpr));
          const cropH = Math.min(capturedImg.height - cropY, Math.round(plainRect.height * dpr));
          if (cropW <= 0 || cropH <= 0) return;
          canvas.width = cropW; canvas.height = cropH;
          const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(capturedImg, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
          launchEditor(canvas);
        };
        capturedImg.src = response.dataUrl;
      });
    }

    let isCapturingNow = false;

    async function captureMedia(el, hostEl, btn) {
      if (!el || isCapturingNow) return;
      isCapturingNow = true;

      const modeTag = btn?.querySelector('.msp-mode-tag');
      const prevText = modeTag ? modeTag.textContent : '';
      if (modeTag) modeTag.textContent = '...';

      try {
        const tag = el.tagName;

        if (tag === 'VIDEO') {
          if (isVideoIdleBeforePlay(el)) {
            const posterOverlay = findVideoPosterVisual(el);
            if (posterOverlay) {
              const ok = await captureImageTarget(posterOverlay);
              if (ok) return;
            }
            const okVideoPoster = await captureImageTarget(el);
            if (okVideoPoster) return;
          }

          const width = el.videoWidth;
          const height = el.videoHeight;
          if (width && height) {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(el, 0, 0, width, height);
              ctx.getImageData(0, 0, 1, 1);
              if (launchEditor(canvas)) return;
            } catch (err) {
              try {
                const nativeCanvas = await extractNativeViaGhostVideo(el);
                if (launchEditor(nativeCanvas)) return;
              } catch (ghostErr) {}
            }
          }

          await captureViaTabFallback(el, hostEl, btn);
          return;
        }

        if (tag === 'CANVAS') {
          if (el.width && el.height) {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = el.width; canvas.height = el.height;
              const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
              ctx.imageSmoothingEnabled = false; ctx.drawImage(el, 0, 0, el.width, el.height); ctx.getImageData(0, 0, 1, 1);
              if (launchEditor(canvas)) return;
            } catch (err) {}
          }
          await captureViaTabFallback(el, hostEl, btn);
          return;
        }

        const captured = await captureImageTarget(el);
        if (!captured) {
          await captureViaTabFallback(el, hostEl, btn);
        }
      } finally {
        isCapturingNow = false;
        if (modeTag && prevText) modeTag.textContent = prevText;
      }
    }
    let floatingUI = null, activeTargetMedia = null, lastRightClickedTarget = null;
    let isPointerOverButton = false;

    const resizeObserver = new ResizeObserver(() => {
      if (activeTargetMedia && floatingUI && floatingUI.btn.classList.contains('msp-visible')) {
        const fits = clampButtonInsideFrame(activeTargetMedia, floatingUI);
        if (!fits && !isPointerOverButton) floatingUI.btn.classList.remove('msp-visible');
      }
    });

    function ensureFloatingButton() {
      if (floatingUI && floatingUI.hostEl.isConnected) return floatingUI;
      const hostEl = document.createElement('div');
      hostEl.id = 'msp-floating-btn-host';
      const shadow = hostEl.attachShadow({ mode: 'closed' });
      const styleEl = document.createElement('style'); styleEl.textContent = BUTTON_CSS;

      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'msp-snap-btn';
      btn.title = 'Capture & Edit High-Res Media (Alt+X)';
      btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 2L7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.65 0-3 1.35-3 3s1.35 3 3 3 3-1.35 3-3-1.35-3-3-3z"/></svg> <span class="msp-mode-tag img">IMG</span>`;

      const modeTag = btn.querySelector('.msp-mode-tag');

      btn.addEventListener('pointerenter', () => { isPointerOverButton = true; });
      btn.addEventListener('pointerleave', () => { isPointerOverButton = false; });

      const triggerCapture = (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (activeTargetMedia) {
          captureMedia(activeTargetMedia, hostEl, btn);
        }
      };

      btn.addEventListener('pointerdown', triggerCapture);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      });

      shadow.appendChild(styleEl); shadow.appendChild(btn);
      const container = document.fullscreenElement || document.body || document.documentElement;
      if (container) container.appendChild(hostEl);
      floatingUI = { hostEl, btn, modeTag };
      return floatingUI;
    }

    function updateButtonModeBadge(target, ui) {
      if (!ui || !ui.modeTag) return;
      if (target.tagName === 'VIDEO') {
        if (isVideoIdleBeforePlay(target)) {
          ui.modeTag.textContent = 'POSTER';
          ui.modeTag.className = 'msp-mode-tag poster';
        } else {
          ui.modeTag.textContent = 'VID';
          ui.modeTag.className = 'msp-mode-tag vid';
        }
      } else {
        ui.modeTag.textContent = 'IMG';
        ui.modeTag.className = 'msp-mode-tag img';
      }
    }

    function findMediaAtPoint(x, y) {
      const candidates = new Set();
      try {
        const stack = document.elementsFromPoint(x, y);
        for (let i = 0; i < stack.length; i++) {
          let curr = stack[i];

          // ★ إذا كان العنصر رابط فيديو، ابحث عن <img> مصغرة داخله
          const videoLink = curr.closest?.('a[href*="watch"], a[href*="/video/"], a[href*="youtu"], a[href*="vimeo"], a[href*="dailymotion"]');
          if (videoLink) {
            const thumbImg = videoLink.querySelector('img');
            if (thumbImg) candidates.add(thumbImg);
          }
          // YouTube thumbnail wrapper
          const thumbWrapper = curr.closest?.('ytd-thumbnail, yt-image, .yt-core-image');
          if (thumbWrapper) {
            const img = thumbWrapper.querySelector('img') || thumbWrapper;
            if (img) candidates.add(img);
          }

          for (let up = 0; up < 7 && curr && curr !== document.body && curr !== document.documentElement; up++) {
            if (curr.tagName === 'VIDEO' || curr.tagName === 'IMG' || curr.tagName === 'CANVAS' || extractBgImageUrl(curr)) {
              candidates.add(curr);
            }
            const innerMedia = curr.querySelectorAll?.('video, img, canvas');
            if (innerMedia) {
              for (let j = 0; j < innerMedia.length; j++) candidates.add(innerMedia[j]);
            }
            curr = curr.parentElement;
          }
        }
      } catch (e) {}

      for (const el of mediaRegistry.keys()) candidates.add(el);

      let bestActiveVideo = null, smallestActiveVideoArea = Infinity;
      let bestIdleVideo = null, smallestIdleVideoArea = Infinity;
      let bestVisual = null, smallestVisualArea = Infinity;

      for (const el of candidates) {
        if (!isEligibleMedia(el)) continue;
        const rect = getClippedMediaRect(el);
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          const area = rect.width * rect.height;
          if (el.tagName === 'VIDEO') {
            if (!isVideoIdleBeforePlay(el)) {
              if (area < smallestActiveVideoArea) {
                smallestActiveVideoArea = area;
                bestActiveVideo = el;
              }
            } else {
              if (area < smallestIdleVideoArea) {
                smallestIdleVideoArea = area;
                bestIdleVideo = el;
              }
            }
          } else {
            if (area < smallestVisualArea) {
              smallestVisualArea = area;
              bestVisual = el;
            }
          }
        }
      }

      if (bestActiveVideo) return bestActiveVideo;

      if (bestIdleVideo) {
        if (bestVisual) {
          const vRect = getClippedMediaRect(bestIdleVideo);
          const isSmallCardThumb = !bestIdleVideo.controls && vRect.width < 260 && vRect.height < 260;
          if (isSmallCardThumb) return bestVisual;
        }
        return bestIdleVideo;
      }

      // ★ أولوية للمصغرات داخل روابط الفيديو المعروفة
      let bestVideoThumb = null;
      let bestThumbArea = Infinity;
      for (const el of candidates) {
        if (el.tagName !== 'IMG') continue;
        if (!isEligibleMedia(el)) continue;
        const rect = getClippedMediaRect(el);
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          const isThumb = el.closest('a[href*="watch"], a[href*="youtu"]') ||
                          /i\.ytimg\.com/.test(el.currentSrc || el.src || '');
          if (isThumb) {
            const area = rect.width * rect.height;
            if (area < bestThumbArea) { bestThumbArea = area; bestVideoThumb = el; }
          }
        }
      }
      if (bestVideoThumb) return bestVideoThumb;

      return bestVisual;
    }

    function syncMedia() {
      if (!document.body && !document.documentElement) return;
      const items = findAllMediaDeep(document);
      for (let i = 0; i < items.length; i++) {
        if (isEligibleMedia(items[i])) mediaRegistry.set(items[i], true);
      }
      for (const el of mediaRegistry.keys()) {
        if (!el.isConnected) mediaRegistry.delete(el);
      }
    }

    function clampButtonInsideFrame(target, ui) {
      const rect = getClippedMediaRect(target);
      const isVideo = target.tagName === 'VIDEO';
      const margin = isVideo ? 12 : 8;

      const btnWidth = ui.btn.offsetWidth || 68;
      const btnHeight = ui.btn.offsetHeight || 30;

      const visibleLeft = Math.max(4, rect.left + margin);
      const visibleRight = Math.min(window.innerWidth - 4, rect.right - margin);
      const visibleTop = Math.max(4, rect.top + margin);
      const visibleBottom = Math.min(window.innerHeight - 4, rect.bottom - margin);

      if (visibleRight - visibleLeft < btnWidth || visibleBottom - visibleTop < btnHeight) {
        return false;
      }

      const clampedLeft = Math.max(visibleLeft, Math.min(visibleRight - btnWidth, rect.right - btnWidth - margin));
      const clampedTop = Math.max(visibleTop, Math.min(visibleBottom - btnHeight, rect.top + margin));

      ui.hostEl.style.left = `${Math.round(clampedLeft)}px`;
      ui.hostEl.style.top = `${Math.round(clampedTop)}px`;
      return true;
    }

    function updateButtonPositions() {
      rafPending = false;
      if (!lastMouseEvent) return;
      const ui = ensureFloatingButton();
      if (!ui) return;

      if (isPointerOverButton && activeTargetMedia && activeTargetMedia.isConnected) {
        return;
      }

      const mouseX = lastMouseEvent.clientX, mouseY = lastMouseEvent.clientY;
      try {
        const hoveredTop = document.elementFromPoint(mouseX, mouseY);
        if (hoveredTop && hoveredTop.id === 'msp-floating-btn-host') return;
      } catch (e) {}

      if (activeTargetMedia && activeTargetMedia.isConnected && ui.btn.classList.contains('msp-visible')) {
        const curRect = getClippedMediaRect(activeTargetMedia);
        if (mouseX >= curRect.left && mouseX <= curRect.right && mouseY >= curRect.top && mouseY <= curRect.bottom) {
          const btnRect = ui.hostEl.getBoundingClientRect();
          if (Math.abs(mouseX - btnRect.left) < 90 && Math.abs(mouseY - btnRect.top) < 60) {
            return;
          }
        }
      }

      const target = findMediaAtPoint(mouseX, mouseY);
      if (!target) {
        activeTargetMedia = null;
        ui.btn.classList.remove('msp-visible');
        return;
      }

      if (target.tagName === 'VIDEO') {
        const rect = getClippedMediaRect(target);
        const hotzoneWidth = Math.min(rect.width, 190);
        const hotzoneHeight = Math.min(rect.height, 140);
        const hotzoneLeft = rect.right - hotzoneWidth;
        const hotzoneBottom = rect.top + hotzoneHeight;
        if (mouseX < hotzoneLeft || mouseY > hotzoneBottom) {
          activeTargetMedia = null;
          ui.btn.classList.remove('msp-visible');
          return;
        }
      }

      if (activeTargetMedia !== target) {
        resizeObserver.disconnect();
        resizeObserver.observe(target);
        activeTargetMedia = target;
      }

      updateButtonModeBadge(target, ui);

      // ★ تصغير الزر إذا كان الهدف صغيراً جداً
      const targetRect = getClippedMediaRect(target);
      const targetArea = targetRect.width * targetRect.height;
      const SMALL_TARGET_AREA_THRESHOLD = 120 * 90; // 10,800 px²
      if (targetArea < SMALL_TARGET_AREA_THRESHOLD) {
        ui.btn.classList.add('msp-compact');
      } else {
        ui.btn.classList.remove('msp-compact');
      }

      const activeContainer = document.fullscreenElement || document.body || document.documentElement;
      if (ui.hostEl.parentElement !== activeContainer) activeContainer.appendChild(ui.hostEl);

      const fitsInside = clampButtonInsideFrame(target, ui);
      if (!fitsInside) {
        activeTargetMedia = null;
        ui.btn.classList.remove('msp-visible');
        return;
      }

      ui.btn.classList.add('msp-visible');
    }

    const onPointerActivity = (e) => {
      lastMouseEvent = e;
      if (!rafPending) { rafPending = true; requestAnimationFrame(updateButtonPositions); }
    };

    window.addEventListener('pointermove', onPointerActivity, { passive: true, capture: true });
    window.addEventListener('mousemove', onPointerActivity, { passive: true, capture: true });

    window.addEventListener('contextmenu', (e) => {
      lastRightClickedTarget = findMediaAtPoint(e.clientX, e.clientY) || e.target;
    }, { passive: true, capture: true });

    window.addEventListener('keydown', (e) => {
      if (e.altKey && (e.key === 'x' || e.key === 'X' || e.code === 'KeyX') && activeTargetMedia) {
        e.preventDefault();
        captureMedia(activeTargetMedia, floatingUI?.hostEl, floatingUI?.btn);
      }
    }, true);

    try {
      chrome.runtime?.onMessage?.addListener((msg) => {
        if (msg && msg.action === 'TRIGGER_CONTEXT_CAPTURE') {
          const target = lastRightClickedTarget || activeTargetMedia;
          if (target) captureMedia(target, floatingUI?.hostEl, floatingUI?.btn);
        }
      });
    } catch (e) {}

    window.addEventListener('scroll', () => {
      if (isPointerOverButton) return;
      if (floatingUI) floatingUI.btn.classList.remove('msp-visible');
      activeTargetMedia = null;
    }, { passive: true, capture: true });

    document.addEventListener('mouseleave', () => {
      if (isPointerOverButton) return;
      if (floatingUI) floatingUI.btn.classList.remove('msp-visible');
      activeTargetMedia = null;
    });

    let syncDebounceTimer = null;
    function scheduleSyncMedia() {
      if (syncDebounceTimer) return;
      syncDebounceTimer = setTimeout(() => {
        syncDebounceTimer = null;
        syncMedia();
      }, 450);
    }

    function initObserver() {
      syncMedia();
      const observer = new MutationObserver(scheduleSyncMedia);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    setInterval(syncMedia, 2500);
    if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', initObserver);
    else initObserver();
  }
})();