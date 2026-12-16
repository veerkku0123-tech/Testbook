(() => {
  // --- VEER_ZOOM_SCROLL_FIX_START ---
  (() => {
    const injectZoomScrollFix = () => {
      if (document.getElementById('veer-zoom-scroll-fix')) return;
      const st = document.createElement('style');
      st.id = 'veer-zoom-scroll-fix';
      st.textContent = `
        html, body {
          height: auto !important;
          min-height: 100% !important;
          overflow-y: auto !important;
          overscroll-behavior: auto !important;
          -webkit-overflow-scrolling: touch;
        }
        .overscroll-contain {
          overscroll-behavior: auto !important;
        }
        #root .h-dvh:not(.z-50) {
          position: relative !important;
          height: auto !important;
          min-height: 100dvh !important;
          overflow: visible !important;
        }
        #root .h-dvh:not(.z-50) > .overflow-y-auto,
        #root .h-dvh:not(.z-50) > div > .overflow-y-auto,
        #root .h-dvh:not(.z-50) .min-h-0.overflow-y-auto,
        #root .h-dvh:not(.z-50) .flex-1.overflow-y-auto {
          overflow-y: visible !important;
          max-height: none !important;
          overscroll-behavior: auto !important;
        }
        #root .z-50 .overflow-y-auto {
          overflow-y: auto !important;
          overscroll-behavior: auto !important;
          -webkit-overflow-scrolling: touch;
        }
        button, a, select, input {
          touch-action: pan-x pan-y pinch-zoom !important;
        }
      `;
      (document.head || document.documentElement).appendChild(st);
    };
    if (document.head) injectZoomScrollFix();
    else document.addEventListener('DOMContentLoaded', injectZoomScrollFix);
  })();
  // --- VEER_ZOOM_SCROLL_FIX_END ---

  window.addEventListener('unhandledrejection', (e) => {
    if (e && e.reason && String(e.reason).includes('AbortError')) e.preventDefault();
  });

  try {
    const origSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      try { return origSet.call(this, k, v); } catch { /* quota guard */ }
    };
  } catch {}

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((r) => r.update()).catch(() => {});
    });
  }

  let toastEl = null;
  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText =
        'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);z-index:99999;' +
        'background:rgba(15,23,42,0.94);color:#fff;padding:10px 18px;border-radius:999px;' +
        'font-size:13px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.28);' +
        'pointer-events:none;transition:opacity 0.2s ease;opacity:0;white-space:nowrap;';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (toastEl) toastEl.style.opacity = '0'; }, 1800);
  }

  const screenStack = ['home'];
  const scrollMap = new Map();
  let silentPops = 0;
  let isHandlingBack = false;
  let backLockUntil = 0;
  let lastExitWarnAt = 0;

  function norm(el) {
    return (el && el.textContent ? el.textContent : '').replace(/\s+/g, ' ').trim();
  }

  function findBtn(root, pred) {
    const btns = (root || document).querySelectorAll('button');
    for (const b of btns) {
      if (b.offsetParent !== null && pred(b, norm(b))) return b;
    }
    return null;
  }

  function getOverlayModal() {
    const dialogs = document.querySelectorAll('[role="dialog"], div.fixed.inset-0.z-50');
    for (let i = dialogs.length - 1; i >= 0; i--) {
      if (dialogs[i].offsetParent !== null) return dialogs[i];
    }
    return null;
  }

  function getScreenKey() {
    const root = document.getElementById('root');
    if (!root || !root.children.length) return null;

    const modal = getOverlayModal();
    if (modal) {
      const heading = modal.querySelector('h2, h3');
      return 'modal:' + (norm(heading) || 'dialog');
    }

    const h1 = norm(root.querySelector('h1'));
    const h2 = norm(root.querySelector('h2'));

    // Exam / Test Runner screen
    if (findBtn(root, (_, t) => t === 'Submit' || t === 'Submit Test') && findBtn(root, (_, t) => t === 'Exit' || t === 'Back')) {
      return 'exam:' + (h1 || h2 || 'active');
    }

    // Back button inside Package / Test Result / Review view
    const backBtn = findBtn(root, (b, t) =>
      t === 'Back' ||
      t.startsWith('Back to ') ||
      !!b.querySelector('svg.lucide-arrow-left')
    );
    if (backBtn) {
      return 'sub:' + (h1 || h2 || norm(backBtn));
    }

    // Secondary tabs (Question Bank / Bookmarks / History / Saved)
    const activeTab = root.querySelector('header button.bg-blue-600, nav button.bg-blue-600, header button[aria-current="page"], nav button[aria-current="page"]');
    const tabTxt = norm(activeTab).toLowerCase();
    if (tabTxt && !tabTxt.includes('package') && !tabTxt.includes('batch') && !tabTxt.includes('home')) {
      return 'tab:' + tabTxt;
    }
    if (/question bank|bookmark|attempt history|history|saved/i.test(h1)) {
      return 'tab:' + h1.toLowerCase();
    }

    return 'home';
  }

  function triggerSingleBackStep() {
    const root = document.getElementById('root') || document;

    const modal = getOverlayModal();
    if (modal) {
      const closeBtn =
        modal.querySelector('button[aria-label*="Close" i]') ||
        findBtn(modal, (_, t) => t === 'Cancel' || t === 'Close' || t === 'Continue Test' || t === 'Start Learning') ||
        modal.querySelector('button svg.lucide-x')?.closest('button');
      if (closeBtn) {
        closeBtn.click();
        return 'modal-closed';
      }
    }

    const exitBtn = findBtn(root, (_, t) => t === 'Exit');
    if (exitBtn && findBtn(root, (_, t) => t === 'Submit' || t === 'Submit Test')) {
      exitBtn.click();
      return 'opened-confirm';
    }

    const backBtn = findBtn(root, (b, t) =>
      t === 'Back' ||
      t.startsWith('Back to ') ||
      !!b.querySelector('svg.lucide-arrow-left')
    );
    if (backBtn) {
      backBtn.click();
      return 'step-back';
    }

    // Switch back to main Packages/Batches tab
    const homeTab = findBtn(document, (b, t) => {
      if (!b.closest('header, nav')) return false;
      const tl = t.toLowerCase();
      return tl === 'packages' || tl === 'batches' || tl === 'exams' || tl === 'home' || tl.includes('veer prime');
    });
    if (homeTab) {
      homeTab.click();
      return 'step-back';
    }

    return 'at-home';
  }

  try { history.replaceState({ veerIdx: 0, key: 'home' }, ''); } catch {}

  function syncDomChange() {
    const key = getScreenKey();
    if (!key) return;

    const topKey = screenStack[screenStack.length - 1];
    if (key === topKey) return;

    if (isHandlingBack) {
      const idx = screenStack.lastIndexOf(key);
      if (idx !== -1) screenStack.length = idx + 1;
      else screenStack[screenStack.length - 1] = key;
      const savedY = scrollMap.get(key);
      if (typeof savedY === 'number') requestAnimationFrame(() => window.scrollTo(0, savedY));
      return;
    }

    const existingIdx = screenStack.lastIndexOf(key);
    if (existingIdx !== -1 && existingIdx < screenStack.length - 1) {
      const stepsBack = (screenStack.length - 1) - existingIdx;
      screenStack.length = existingIdx + 1;
      const savedY = scrollMap.get(key);
      if (typeof savedY === 'number') requestAnimationFrame(() => window.scrollTo(0, savedY));
      silentPops += 1;
      try { history.go(-stepsBack); } catch { silentPops = Math.max(0, silentPops - 1); }
      return;
    }

    if (key.startsWith('tab:') && topKey.startsWith('tab:')) {
      screenStack[screenStack.length - 1] = key;
      try { history.replaceState({ veerIdx: screenStack.length - 1, key }, ''); } catch {}
      return;
    }

    scrollMap.set(topKey, window.scrollY || 0);
    screenStack.push(key);
    try { history.pushState({ veerIdx: screenStack.length - 1, key }, ''); } catch {}
  }

  let obsTimer = null;
  function startObserver() {
    const root = document.getElementById('root');
    if (!root) return;
    new MutationObserver(() => {
      clearTimeout(obsTimer);
      obsTimer = setTimeout(syncDomChange, 60);
    }).observe(root, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
  else startObserver();

  window.addEventListener('popstate', () => {
    if (silentPops > 0) {
      silentPops -= 1;
      return;
    }

    const now = Date.now();
    if (now < backLockUntil) return;
    backLockUntil = now + 300;
    isHandlingBack = true;

    const currentKey = getScreenKey() || 'home';
    if (currentKey === 'home') {
      isHandlingBack = false;
      if (now - lastExitWarnAt < 2000) return;
      lastExitWarnAt = now;
      showToast('Exit karne ke liye ek baar aur Back dabaye');
      try { history.pushState({ veerIdx: 0, key: 'home' }, ''); } catch {}
      return;
    }

    const result = triggerSingleBackStep();
    if (result === 'step-back' || result === 'modal-closed' || result === 'opened-confirm') {
      if (screenStack.length > 1) screenStack.pop();
    }

    setTimeout(() => {
      isHandlingBack = false;
      const landed = getScreenKey();
      if (landed) {
        const y = scrollMap.get(landed);
        if (typeof y === 'number') window.scrollTo(0, y);
      }
    }, 320);
  });
})();
