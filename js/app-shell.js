/* COBL x Street 11 — Mobile PWA Shell (js/app-shell.js)
 * Features:
 *   1. Service Worker registration + one-tap Update banner
 *   2. Android Chrome "Install App" prompt + iPhone Safari "Add to Home Screen" guide
 *   3. Mobile-first Bottom Tab Navigation (Home/News, Standings, Teams, Players, Schedule)
 *   4. Push & Weekly Report / Game-Day Alert opt-in + Settings toggle
 *   5. Automatic weekly JSON freshness check (notifies when a new report is published)
 */
(function () {
  if (typeof window === 'undefined') return;

  const isEmbedShell = (() => {
    try {
      return window.self !== window.top || new URLSearchParams(location.search).get('embed') === '1';
    } catch (_) {
      return false;
    }
  })();
  if (isEmbedShell) {
    document.documentElement.classList.add('cobl-embedded');
    const embStyle = document.createElement('style');
    embStyle.textContent = `
      html.cobl-embedded body { padding-top: 0px !important; padding-bottom: calc(84px + env(safe-area-inset-bottom, 0px)) !important; }
      html.cobl-embedded #coblScoreStrip,
      html.cobl-embedded #coblBottomTabs,
      html.cobl-embedded #coblFloatingInstall { display: none !important; }
      html.cobl-embedded nav,
      html.cobl-embedded #coblScoreStrip,
      html.cobl-embedded #coblBottomTabs,
      html.cobl-embedded #coblFloatingInstall { display: none !important; }
      html.cobl-embedded body > .wrap,
      html.cobl-embedded body > section.wrap { margin-top: 8px !important; padding-top: 10px !important; }
    `;
    (document.head || document.documentElement).appendChild(embStyle);

    // Forward scroll position to parent app.html so its glass bottom pill auto-hides smoothly
    let embTick = false;
    const sendScroll = () => {
      embTick = false;
      const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0);
      try { window.parent.postMessage({ type: 'cobl-scroll', y }, location.origin); } catch (_) {}
    };
    window.addEventListener('scroll', () => {
      if (!embTick) { embTick = true; requestAnimationFrame(sendScroll); }
    }, { passive: true });

    // Delegate main tab clicks to parent app.html for true 60fps side-by-side slide
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      try {
        const u = new URL(href, location.href);
        if (u.origin !== location.origin) return;
        const file = (u.pathname.split('/').pop() || 'index.html').toLowerCase();
        if (['', 'index.html', 'schedule.html', 'players.html', 'teams.html', 'standings.html', 'results.html', 'season.html', 'gallery.html', 'boxscore.html'].includes(file)) {
          e.preventDefault();
          window.parent.postMessage({ type: 'cobl-nav', file, href: u.href }, location.origin);
        }
      } catch (_) {}
    }, true);
  }

  const REPORT_URL = './data/league-report.json';
  const LS_NOTIF_KEY = 'cobl_alerts_enabled';
  const LS_LAST_REPORT_KEY = 'cobl_last_report_ts';
  const LS_INSTALL_DISMISSED = 'cobl_install_dismissed_at';

  // Apply saved Facebook-style nav slide direction immediately before first paint
  const NAV_DIR_KEY = 'cobl_nav_dir';
  let initialNavDir = '';
  try {
    const savedDir = sessionStorage.getItem(NAV_DIR_KEY);
    if (savedDir === 'forward' || savedDir === 'back') {
      initialNavDir = savedDir;
      document.documentElement.dataset.coblDir = savedDir;
    }
  } catch (_) {}

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  let deferredInstallPrompt = null;

  // 1. Register Service Worker silently (no app/website update popups)
  const APP_VERSION = 'v1.0.58';
  let swRegRef = null;

  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    let swReloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloading) return;
      swReloading = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
        swRegRef = reg;
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      }).catch(() => {});
    });
  }

  function showNewsAlertToast(titleText, subText) {
    if (document.getElementById('coblUpdateBanner')) return;
    const toast = document.createElement('div');
    toast.id = 'coblUpdateBanner';
    toast.style.cssText = 'position:fixed;top:calc(12px + env(safe-area-inset-top, 0px));left:50%;transform:translateX(-50%);z-index:10002;width:min(92vw,420px);background:#06116b;color:#fff;padding:12px 14px;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:space-between;gap:10px;font-family:system-ui,sans-serif;font-size:13px;border:2px solid #facc15;';
    toast.innerHTML = `<div><strong style="color:#facc15;display:block;font-size:13px;">${titleText}</strong><span style="font-size:12px;color:#e2e8f0;">${subText}</span></div><div style="display:flex;align-items:center;gap:6px;flex-shrink:0;"><a href="./index.html#league-news" id="coblViewNewsBtn" style="background:#facc15;color:#06116b;border:none;padding:7px 12px;border-radius:9px;font-weight:800;font-size:12px;text-decoration:none;white-space:nowrap;">View News</a><button type="button" id="coblDismissUpdate" aria-label="Dismiss" style="background:rgba(255,255,255,0.12);color:#fff;border:none;width:26px;height:26px;border-radius:50%;font-weight:800;cursor:pointer;">&times;</button></div>`;
    toast.querySelector('#coblDismissUpdate').onclick = () => toast.remove();
    document.body.appendChild(toast);
  }

  function initNavTicker() {
    const navLinks = document.querySelector('nav .nav-links');
    if (!navLinks || navLinks.dataset.tickerInit === '1') return;
    const items = Array.from(navLinks.children).filter(el => el.tagName === 'A' || (el.classList && el.classList.contains('nav-dd')));
    if (items.length < 2) return;
    navLinks.dataset.tickerInit = '1';

    const track = document.createElement('div');
    track.className = 'cobl-nav-track';
    const g1 = document.createElement('div');
    g1.className = 'cobl-nav-group';
    items.forEach(item => g1.appendChild(item));

    const g2 = g1.cloneNode(true);
    g2.className = 'cobl-nav-group is-clone';
    g2.setAttribute('aria-hidden', 'true');
    g2.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    g2.querySelectorAll('a').forEach(a => { a.tabIndex = -1; });

    track.appendChild(g1);
    track.appendChild(g2);
    navLinks.appendChild(track);
    track.style.animationDelay = '-' + ((Date.now() % 20000) / 1000).toFixed(2) + 's';
    navLinks.classList.add('is-ticker');

    let pauseTimer = null;
    let navigatingFromTicker = false;
    const lockPaused = () => {
      navLinks.classList.add('is-paused');
      clearTimeout(pauseTimer);
    };
    const scheduleResume = () => {
      if (navigatingFromTicker) return;
      clearTimeout(pauseTimer);
      pauseTimer = setTimeout(() => {
        if (!navigatingFromTicker) navLinks.classList.remove('is-paused');
      }, 2800);
    };
    navLinks.addEventListener('touchstart', lockPaused, { passive: true });
    navLinks.addEventListener('pointerdown', lockPaused, { passive: true });
    navLinks.addEventListener('touchend', scheduleResume, { passive: true });
    navLinks.addEventListener('touchcancel', scheduleResume, { passive: true });
    navLinks.addEventListener('pointerup', scheduleResume, { passive: true });
    navLinks.addEventListener('pointercancel', scheduleResume, { passive: true });
    navLinks.addEventListener('click', (e) => {
      if (e.target && e.target.closest('a')) {
        navigatingFromTicker = true;
        lockPaused();
      }
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNavTicker);
  } else {
    initNavTicker();
  }

  // 2. Inject Mobile-First CSS + Floating Pill Bottom Tab Bar
  const style = document.createElement('style');
  style.textContent = `
    @view-transition { navigation: none; }
    ::view-transition-group(root) { animation-duration: 0.26s; }
    ::view-transition-old(root) {
      animation: cobl-slide-out-left 0.24s cubic-bezier(0.22, 1, 0.36, 1) both;
      z-index: 1;
      mix-blend-mode: normal !important;
    }
    ::view-transition-new(root) {
      animation: cobl-slide-in-right 0.24s cubic-bezier(0.22, 1, 0.36, 1) both;
      z-index: 2;
      mix-blend-mode: normal !important;
    }
    html[data-cobl-dir="back"]::view-transition-old(root) {
      animation: cobl-slide-out-right 0.24s cubic-bezier(0.22, 1, 0.36, 1) both;
      z-index: 1;
    }
    html[data-cobl-dir="back"]::view-transition-new(root) {
      animation: cobl-slide-in-left 0.24s cubic-bezier(0.22, 1, 0.36, 1) both;
      z-index: 2;
    }
    @keyframes cobl-slide-in-right {
      from { transform: translate3d(100%, 0, 0); opacity: 1; }
      to   { transform: translate3d(0, 0, 0); opacity: 1; }
    }
    @keyframes cobl-slide-out-left {
      from { transform: translate3d(0, 0, 0); opacity: 1; }
      to   { transform: translate3d(-24%, 0, 0); opacity: 1; }
    }
    @keyframes cobl-slide-in-left {
      from { transform: translate3d(-100%, 0, 0); opacity: 1; }
      to   { transform: translate3d(0, 0, 0); opacity: 1; }
    }
    @keyframes cobl-slide-out-right {
      from { transform: translate3d(0, 0, 0); opacity: 1; }
      to   { transform: translate3d(24%, 0, 0); opacity: 1; }
    }
    #coblBottomTabs { view-transition-name: none; }
    ::view-transition-group(cobl-bottom-tabs),
    ::view-transition-group(cobl-scoreboard-strip) {
      animation: none !important;
      animation-duration: 0s !important;
      z-index: 10000 !important;
    }
    ::view-transition-old(cobl-bottom-tabs),
    ::view-transition-new(cobl-bottom-tabs),
    ::view-transition-old(cobl-scoreboard-strip),
    ::view-transition-new(cobl-scoreboard-strip) {
      animation: none !important;
      opacity: 1 !important;
      mix-blend-mode: normal !important;
    }
    ::view-transition-old(cobl-bottom-tabs),
    ::view-transition-old(cobl-scoreboard-strip) { z-index: 1 !important; }
    ::view-transition-new(cobl-bottom-tabs),
    ::view-transition-new(cobl-scoreboard-strip) { z-index: 2 !important; }
    ::view-transition-image-pair(cobl-bottom-tabs),
    ::view-transition-image-pair(cobl-scoreboard-strip) {
      isolation: isolate;
      animation: none !important;
    }
    /* Facebook-style full directional slide (content only — nav bars & scoreboard strip stay steady) */
    html[data-cobl-dir="forward"] body.cobl-page-leaving > :not(#coblBottomTabs):not(#coblScoreStrip):not(#coblFloatingInstall):not(nav) {
      transform: translate3d(-26%, 0, 0);
      transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
      will-change: transform;
    }
    html[data-cobl-dir="back"] body.cobl-page-leaving > :not(#coblBottomTabs):not(#coblScoreStrip):not(#coblFloatingInstall):not(nav) {
      transform: translate3d(26%, 0, 0);
      transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
      will-change: transform;
    }
    html[data-cobl-dir="forward"] body.cobl-page-entering > :not(#coblBottomTabs):not(#coblScoreStrip):not(#coblFloatingInstall):not(nav) {
      animation: cobl-fb-in-right 0.26s cubic-bezier(0.22, 1, 0.36, 1) both;
      will-change: transform;
    }
    html[data-cobl-dir="back"] body.cobl-page-entering > :not(#coblBottomTabs):not(#coblScoreStrip):not(#coblFloatingInstall):not(nav) {
      animation: cobl-fb-in-left 0.26s cubic-bezier(0.22, 1, 0.36, 1) both;
      will-change: transform;
    }
    @keyframes cobl-fb-in-right {
      from { transform: translate3d(100%, 0, 0); opacity: 1; }
      to   { transform: translate3d(0, 0, 0); opacity: 1; }
    }
    @keyframes cobl-fb-in-left {
      from { transform: translate3d(-100%, 0, 0); opacity: 1; }
      to   { transform: translate3d(0, 0, 0); opacity: 1; }
    }
    body.cobl-page-leaving > #coblBottomTabs,
    body.cobl-page-leaving > #coblScoreStrip,
    body.cobl-page-leaving > nav,
    body.cobl-page-entering > #coblBottomTabs,
    body.cobl-page-entering > #coblScoreStrip,
    body.cobl-page-entering > nav {
      opacity: 1 !important;
      transform: translate3d(0, 0, 0) !important;
      animation: none !important;
      transition: none !important;
    }
    @media (prefers-reduced-motion: reduce) {
      ::view-transition-old(root),
      ::view-transition-new(root),
      html[data-cobl-dir] body.cobl-page-entering > *,
      html[data-cobl-dir] body.cobl-page-leaving > * {
        animation: none !important;
        transition: none !important;
        transform: none !important;
      }
    }
    @media (max-width: 900px) {
      html {
        padding-top: 0px !important;
        padding-bottom: 0px !important;
      }
      body {
        padding-top: 0px !important;
        padding-bottom: calc(84px + env(safe-area-inset-bottom, 0px)) !important;
      }
      #coblBottomTabs { display: flex !important; }
      #coblFloatingInstall { bottom: calc(78px + env(safe-area-inset-bottom, 0px)) !important; }
    }
    @media all and (display-mode: standalone) {
      html {
        padding-top: 0px !important;
        padding-bottom: 0px !important;
      }
      body {
        padding-top: 0px !important;
        padding-bottom: calc(84px + env(safe-area-inset-bottom, 0px)) !important;
      }
      #coblBottomTabs { display: flex !important; }
    }
    @media (max-width: 380px) {
      #coblBottomTabs {
        left: 8px !important; right: 8px !important;
        height: 50px !important;
        padding: 4px 5px !important;
      }
      #coblBottomTabs a, #coblBottomTabs button { height: 40px !important; }
      #coblBottomTabs svg { width: 20px !important; height: 20px !important; }
      #coblBottomTabs .cobl-tab-avatar { width: 25px !important; height: 25px !important; }
    }
    nav { transform: translate3d(0, 0, 0); -webkit-backface-visibility: hidden; backface-visibility: hidden; }
    @media (max-width: 900px) {
      nav { margin-top: 0px !important; padding: 10px 0 !important; margin-bottom: 18px !important; gap: 8px !important; flex-wrap: wrap !important; }
      body > .wrap, body > section.wrap { margin-top: 8px !important; padding-top: 0px !important; }
      nav .nav-links {
        width: 100% !important;
        flex-wrap: nowrap !important;
        overflow: hidden !important;
        padding-bottom: 2px !important;
        position: relative !important;
        -webkit-mask-image: linear-gradient(to right, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%) !important;
        mask-image: linear-gradient(to right, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%) !important;
      }
      nav .nav-links.is-ticker .cobl-nav-track {
        display: flex !important;
        align-items: center !important;
        width: max-content !important;
        animation: cobl-nav-ticker 20s linear infinite !important;
        will-change: transform;
      }
      nav .nav-links.is-ticker .cobl-nav-group {
        display: flex !important;
        align-items: center !important;
        gap: 16px !important;
        padding-right: 16px !important;
        flex-shrink: 0 !important;
      }
      nav .nav-links.is-ticker:hover .cobl-nav-track,
      nav .nav-links.is-ticker:active .cobl-nav-track,
      nav .nav-links.is-ticker.is-paused .cobl-nav-track {
        animation-play-state: paused !important;
      }
      @keyframes cobl-nav-ticker {
        0% { transform: translateX(0); }
        100% { transform: translateX(-50%); }
      }
      nav .nav-links::-webkit-scrollbar { display: none !important; }
      .wrap:has(> nav) { padding-left: 16px !important; padding-right: 16px !important; }
      nav .nav-links a { touch-action: manipulation !important; flex-shrink: 0 !important; white-space: nowrap !important; }
      nav .nav-links.is-ticker a:active, #coblBottomTabs a:active, #coblBottomTabs button:active { transform: none !important; }
      nav .nav-links.is-ticker .nav-dd { display: inline-flex !important; align-items: center !important; flex-shrink: 0 !important; position: static !important; }
      nav .nav-links.is-ticker .nav-dd-menu { display: none !important; }
    }
    @media (min-width: 769px) {
      .cobl-nav-track { display: contents !important; }
      .cobl-nav-group { display: contents !important; }
      .cobl-nav-group.is-clone { display: none !important; }
    }
    @media (max-height: 500px) and (orientation: landscape) {
      #coblBottomTabs { height: 46px !important; bottom: 6px !important; padding: 3px 6px !important; max-width: 400px !important; }
      #coblBottomTabs a, #coblBottomTabs button { height: 38px !important; }
      #coblBottomTabs svg { width: 19px !important; height: 19px !important; }
      #coblBottomTabs .cobl-tab-avatar { width: 24px !important; height: 24px !important; }
    }
    html, body { overscroll-behavior-y: contain; }
    #coblBottomTabs {
      display: none;
      flex-direction: row !important;
      flex-wrap: nowrap !important;
      position: fixed !important;
      left: 12px !important; right: 12px !important;
      bottom: calc(10px + env(safe-area-inset-bottom, 0px)) !important;
      top: auto !important;
      width: auto !important;
      max-width: 460px !important;
      height: 56px !important;
      margin: 0 auto !important;
      z-index: 9990 !important;
      background: rgba(30, 31, 34, 0.78) !important;
      backdrop-filter: blur(18px) saturate(160%) !important;
      -webkit-backdrop-filter: blur(18px) saturate(160%) !important;
      border: 1px solid rgba(255,255,255,0.18) !important;
      border-radius: 999px !important;
      box-shadow: 0 10px 30px rgba(0,0,0,0.46), inset 0 1px 0 rgba(255,255,255,0.20) !important;
      padding: 5px 6px !important;
      gap: 4px !important;
      justify-content: space-between !important;
      align-items: center !important;
      box-sizing: border-box !important;
      font-family: system-ui, -apple-system, sans-serif !important;
      opacity: 1 !important;
      visibility: visible !important;
      transform: translate3d(0, 0, 0) !important;
      translate: none !important;
      scale: none !important;
      rotate: none !important;
      -webkit-backface-visibility: hidden;
      backface-visibility: hidden;
      isolation: isolate;
      contain: layout style;
      transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease !important;
      will-change: transform, opacity;
    }
    body.cobl-page-leaving #coblBottomTabs,
    body.cobl-page-entering #coblBottomTabs {
      background: rgba(30, 31, 34, 0.90) !important;
      backdrop-filter: blur(18px) saturate(160%) !important;
      -webkit-backdrop-filter: blur(18px) saturate(160%) !important;
      transition: none !important;
    }
    #coblBottomTabs.cobl-nav-hidden {
      transform: translate3d(0, calc(100% + 28px), 0) !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    #coblBottomTabs.cobl-nav-locked {
      transform: translate3d(0, 0, 0) !important;
      opacity: 1 !important;
      visibility: visible !important;
      pointer-events: auto !important;
      transition: none !important;
    }
    #coblBottomTabs a, #coblBottomTabs button {
      flex: 1 1 0 !important;
      min-width: 0 !important;
      height: 44px !important;
      margin: 0 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      color: rgba(255,255,255,0.82) !important;
      text-decoration: none !important;
      background: transparent !important;
      border: none !important;
      border-radius: 999px !important;
      padding: 0 !important;
      cursor: pointer !important;
      transition: background 0.18s ease, transform 0.12s ease !important;
      -webkit-tap-highlight-color: transparent !important;
      touch-action: manipulation !important;
    }
    #coblBottomTabs a:active, #coblBottomTabs button:active {
      transform: scale(0.94);
    }
    #coblBottomTabs a.active {
      background: rgba(255,255,255,0.16) !important;
      color: #ffffff !important;
    }
    #coblBottomTabs svg {
      width: 23px;
      height: 23px;
      stroke: currentColor;
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    #coblBottomTabs a.active svg.cobl-fill-active {
      fill: currentColor;
      stroke: currentColor;
    }
    #coblBottomTabs .cobl-tab-avatar {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 2px solid #ffffff;
      object-fit: cover;
      display: block;
      background: #06116b;
    }

    /* ESPN-Style Top Scoreboard Strip */
    html, body { overflow-x: clip !important; }
    #coblScoreStrip {
      view-transition-name: none;
      width: 100%;
      background: #ffffff;
      color: #0b1330;
      border-bottom: 1px solid #dde2f0;
      box-shadow: 0 2px 10px rgba(11,19,48,0.08);
      font-family: Poppins, system-ui, sans-serif;
      position: sticky;
      top: 0;
      padding-top: env(safe-area-inset-top, 0px);
      z-index: 60;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) #coblScoreStrip {
        background: #0b122b;
        color: #f4f6ff;
        border-bottom-color: #1f2a52;
      }
    }
    :root[data-theme="dark"] #coblScoreStrip {
      background: #0b122b;
      color: #f4f6ff;
      border-bottom-color: #1f2a52;
    }
    .cobl-ss-inner {
      max-width: 1280px;
      margin: 0 auto;
      display: flex;
      align-items: stretch;
      height: 62px;
      position: relative;
    }
    .cobl-ss-filter-wrap {
      display: flex;
      align-items: center;
      padding: 0 10px 0 12px;
      border-right: 1px solid rgba(128,140,175,0.22);
      flex-shrink: 0;
    }
    .cobl-ss-select {
      appearance: none;
      -webkit-appearance: none;
      background: rgba(27,63,216,0.07) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%234b5575' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E") no-repeat right 9px center;
      color: inherit;
      border: 1px solid rgba(128,140,175,0.35);
      border-radius: 999px;
      padding: 5px 26px 5px 11px;
      font-size: 11px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      outline: none;
    }
    .cobl-ss-track {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: stretch;
      overflow-x: auto;
      overflow-y: hidden;
      scroll-behavior: smooth;
      scrollbar-width: none;
      -ms-overflow-style: none;
      -webkit-overflow-scrolling: touch;
    }
    .cobl-ss-track::-webkit-scrollbar { display: none; }
    .cobl-ss-card {
      flex: 0 0 auto;
      min-width: 162px;
      max-width: 186px;
      padding: 6px 11px;
      border-right: 1px solid rgba(128,140,175,0.22);
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      text-decoration: none;
      color: inherit;
      transition: background 0.14s ease;
    }
    .cobl-ss-card:hover { background: rgba(27,63,216,0.06); }
    .cobl-ss-status {
      font-size: 10px;
      font-weight: 600;
      color: #64748b;
      display: flex;
      align-items: center;
      gap: 5px;
      line-height: 1.1;
      white-space: nowrap;
    }
    .cobl-ss-status.is-live { color: #dc2626; font-weight: 700; }
    .cobl-ss-dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: #dc2626;
      animation: cobl-ss-pulse 1.2s ease-in-out infinite;
      flex-shrink: 0;
    }
    @keyframes cobl-ss-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
    .cobl-ss-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      line-height: 1.25;
      color: #64748b;
    }
    .cobl-ss-row.is-win { color: inherit; font-weight: 700; }
    .cobl-ss-row.is-upcoming { color: inherit; font-weight: 600; }
    .cobl-ss-logo {
      width: 15px; height: 15px; border-radius: 50%;
      object-fit: cover; background: #fff;
      border: 1px solid rgba(128,140,175,0.3);
      flex-shrink: 0;
    }
    .cobl-ss-badge {
      width: 15px; height: 15px; border-radius: 50%;
      display: none; align-items: center; justify-content: center;
      font-family: Anton, Impact, sans-serif;
      font-size: 7.5px; line-height: 1; flex-shrink: 0;
    }
    .cobl-ss-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cobl-ss-score {
      font-variant-numeric: tabular-nums;
      min-width: 18px;
      text-align: right;
    }
    .cobl-ss-win-arrow {
      width: 0; height: 0;
      border-top: 3.5px solid transparent;
      border-bottom: 3.5px solid transparent;
      border-right: 4.5px solid currentColor;
      margin-left: 1px;
      flex-shrink: 0;
    }
    .cobl-ss-no-arrow { width: 5.5px; flex-shrink: 0; }
    .cobl-ss-arrow {
      width: 28px;
      border: 0;
      background: transparent;
      color: inherit;
      opacity: 0.65;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      font-size: 16px;
      padding: 0;
    }
    .cobl-ss-arrow:hover { opacity: 1; background: rgba(128,140,175,0.1); }
    .cobl-ss-empty {
      display: flex;
      align-items: center;
      padding: 0 16px;
      font-size: 11.5px;
      color: #64748b;
      white-space: nowrap;
    }
    @media (max-width: 640px) {
      .cobl-ss-inner { height: 58px; }
      .cobl-ss-filter-wrap { padding: 0 7px 0 8px; }
      .cobl-ss-select { font-size: 10.5px; padding: 4px 22px 4px 9px; }
      .cobl-ss-card { min-width: 146px; padding: 5px 9px; }
      .cobl-ss-arrow { display: none; }
    }

  `;
  document.head.appendChild(style);

  function mountBottomTabs() {
    if (isEmbedShell) return;
    if (document.getElementById('coblBottomTabs')) return;
    const path = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    const tabs = [
      { href: 'index.html', label: 'Home', match: ['', 'index.html'], fillActive: true, icon: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>' },
      { href: 'schedule.html', label: 'Schedule', match: ['schedule.html', 'results.html'], fillActive: false, icon: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>' },
      { href: 'players.html', label: 'Players', match: ['players.html'], fillActive: false, icon: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.8c2.4.4 4.5 2 4.5 5.2"/>' },
      { href: 'teams.html', label: 'Teams', match: ['teams.html'], fillActive: true, icon: '<path d="M12 3l7 4v5c0 4.8-3.2 7.8-7 9-3.8-1.2-7-4.2-7-9V7l7-4z"/>' },
      { href: 'standings.html', label: 'Standings', match: ['standings.html'], fillActive: false, icon: '<path d="M5 20v-7M12 20V5M19 20v-10M2 20h20"/>' }
    ];
    const nav = document.createElement('div');
    nav.setAttribute('role', 'navigation');
    nav.id = 'coblBottomTabs';
    nav.setAttribute('aria-label', 'Mobile App Navigation');
    nav.innerHTML = tabs.map((t) => {
      const active = t.match.includes(path) ? 'active' : '';
      const cls = t.fillActive ? 'cobl-fill-active' : '';
      return `<a href="${t.href}" class="${active}" title="${t.label}" aria-label="${t.label}"><svg class="${cls}" viewBox="0 0 24 24">${t.icon}</svg></a>`;
    }).join('') + `<button type="button" id="coblNotifTabBtn" title="App & Alerts" aria-label="App & Alert Settings"><img class="cobl-tab-avatar" src="./icons/icon-192.png" alt="COBL"></button>`;
    document.body.appendChild(nav);
    document.getElementById('coblNotifTabBtn').addEventListener('click', openSettingsModal);

    // Hide bottom nav on scroll (thumb swipe up / reading down); show on swipe down or near top.
    // Keep strictly pinned visible while touching/clicking the nav bar or right after switching pages.
    let lastScrollY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    let scrollTicking = false;
    let isTouchingNav = false;
    let navKeepVisibleUntil = Date.now() + 1800;

    const pinNavVisible = (holdMs) => {
      nav.classList.remove('cobl-nav-hidden');
      nav.classList.add('cobl-nav-locked');
      navKeepVisibleUntil = Math.max(navKeepVisibleUntil, Date.now() + (holdMs || 2200));
    };
    const releaseNavLock = () => {
      isTouchingNav = false;
      navKeepVisibleUntil = Math.max(navKeepVisibleUntil, Date.now() + 1400);
      setTimeout(() => {
        if (!isTouchingNav && Date.now() >= navKeepVisibleUntil - 100) {
          nav.classList.remove('cobl-nav-locked');
        }
      }, 1500);
    };
    ['touchstart', 'pointerdown', 'mousedown', 'focusin'].forEach((evt) => {
      nav.addEventListener(evt, () => {
        isTouchingNav = true;
        pinNavVisible(2500);
      }, { passive: true });
    });
    ['touchend', 'touchcancel', 'pointerup', 'pointercancel', 'mouseup'].forEach((evt) => {
      nav.addEventListener(evt, releaseNavLock, { passive: true });
    });
    nav.addEventListener('click', () => pinNavVisible(3000), true);

    const topNavEl = document.querySelector('nav');
    if (topNavEl) {
      ['touchstart', 'pointerdown', 'click'].forEach((evt) => {
        topNavEl.addEventListener(evt, () => pinNavVisible(2500), { passive: true });
      });
    }

    function updateNavOnScroll() {
      scrollTicking = false;
      const curY = Math.max(0, window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0);
      if (isTouchingNav || Date.now() < navKeepVisibleUntil || curY <= 60) {
        nav.classList.remove('cobl-nav-hidden');
        lastScrollY = curY;
        return;
      }
      nav.classList.remove('cobl-nav-locked');
      const delta = curY - lastScrollY;
      if (delta > 8) {
        nav.classList.add('cobl-nav-hidden');
        lastScrollY = curY;
      } else if (delta < -6) {
        nav.classList.remove('cobl-nav-hidden');
        lastScrollY = curY;
      }
    }
    window.addEventListener('scroll', () => {
      if (!scrollTicking) {
        scrollTicking = true;
        requestAnimationFrame(updateNavOnScroll);
      }
    }, { passive: true });
  }

  // 3. Install App Prompt (Android Chrome + iOS Safari instructions)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    showInstallBanner();
  });

  function showInstallBanner() {
    if (isStandalone || document.getElementById('coblFloatingInstall')) return;
    const dismissedAt = Number(localStorage.getItem(LS_INSTALL_DISMISSED) || 0);
    if (Date.now() - dismissedAt < 3 * 24 * 60 * 60 * 1000) return;

    const btnWrap = document.createElement('div');
    btnWrap.id = 'coblFloatingInstall';
    btnWrap.style.cssText = 'position:fixed;right:14px;bottom:16px;z-index:9989;display:flex;align-items:center;gap:6px;background:#facc15;color:#06116b;padding:8px 12px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,0.3);font-family:system-ui,sans-serif;font-size:12px;font-weight:800;';
    btnWrap.innerHTML = `
      <button type="button" id="coblInstallAction" style="background:none;border:none;color:#06116b;font-weight:800;font-size:12px;cursor:pointer;display:flex;align-items:center;gap:6px;">
        <span>Install COBL App</span>
      </button>
      <button type="button" id="coblInstallClose" aria-label="Dismiss" style="background:rgba(6,17,107,0.14);border:none;color:#06116b;width:20px;height:20px;border-radius:50%;font-weight:800;cursor:pointer;line-height:1;">&times;</button>
    `;
    document.body.appendChild(btnWrap);

    document.getElementById('coblInstallClose').onclick = () => {
      localStorage.setItem(LS_INSTALL_DISMISSED, String(Date.now()));
      btnWrap.remove();
    };
    document.getElementById('coblInstallAction').onclick = triggerInstall;
  }

  async function triggerInstall() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      const el = document.getElementById('coblFloatingInstall');
      if (el) el.remove();
    } else if (isIOS) {
      showIOSInstallModal();
    } else {
      alert('To install: open your browser menu (⋮) and tap "Install app" or "Add to Home screen".');
    }
  }

  function showIOSInstallModal() {
    const modal = document.createElement('div');
    modal.style.cssText = 'position:fixed;inset:0;z-index:10001;background:rgba(2,6,23,0.75);display:flex;align-items:flex-end;justify-content:center;padding:16px;font-family:system-ui,sans-serif;';
    modal.innerHTML = `
      <div style="width:100%;max-width:420px;background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,0.15);border-radius:16px;padding:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="font-size:16px;color:#facc15;">Install COBLxStreet 11 Basketball on iPhone</strong>
          <button type="button" id="coblIosClose" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer;">&times;</button>
        </div>
        <ol style="margin:0 0 12px 18px;padding:0;font-size:14px;line-height:1.6;color:#cbd5e1;">
          <li>Tap the <strong>Share</strong> button (square with up arrow) in Safari.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
          <li>Tap <strong>Add</strong> in the top-right corner.</li>
        </ol>
        <button type="button" id="coblIosOk" style="width:100%;padding:10px;border:none;border-radius:10px;background:#facc15;color:#06116b;font-weight:800;cursor:pointer;">Got it</button>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#coblIosClose').onclick = () => modal.remove();
    modal.querySelector('#coblIosOk').onclick = () => modal.remove();
  }

  // 4. Push Notifications & Weekly Report Auto-Check Settings Modal
  function openSettingsModal() {
    const existing = document.getElementById('coblSettingsModal');
    if (existing) existing.remove();
    const enabled = localStorage.getItem(LS_NOTIF_KEY) === '1';
    const perm = ('Notification' in window) ? Notification.permission : 'unsupported';

    const modal = document.createElement('div');
    modal.id = 'coblSettingsModal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:10001;background:rgba(2,6,23,0.75);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,sans-serif;';
    modal.innerHTML = `
      <div style="width:100%;max-width:400px;background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,0.16);border-radius:16px;padding:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <strong style="font-size:16px;">App &amp; Alert Settings</strong>
          <button type="button" id="coblSetClose" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer;">&times;</button>
        </div>
        <label style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#1e293b;border-radius:10px;margin-bottom:12px;cursor:pointer;">
          <span style="font-size:13px;">
            <strong>Weekly Report &amp; Game-Day Alerts</strong><br>
            <small style="color:#94a3b8;">Status: ${perm === 'unsupported' ? 'Not supported' : perm}</small>
          </span>
          <input type="checkbox" id="coblNotifToggle" ${enabled ? 'checked' : ''} style="width:18px;height:18px;accent-color:#facc15;">
        </label>
        ${!isStandalone ? '<button type="button" id="coblModalInstall" style="width:100%;padding:10px;border:none;border-radius:10px;background:#facc15;color:#06116b;font-weight:800;cursor:pointer;margin-bottom:8px;">Install COBL App</button>' : ''}
        <button type="button" id="coblCheckUpdateBtn" style="width:100%;padding:9px;border:1px solid rgba(250,204,21,0.5);border-radius:10px;background:rgba(250,204,21,0.12);color:#facc15;font-weight:800;cursor:pointer;margin-bottom:10px;font-size:13px;">Check for League News Updates</button><div id="coblUpdateStatus" style="font-size:11px;color:#94a3b8;text-align:center;">COBLxStreet 11 Basketball &middot; ${APP_VERSION} &middot; Offline &amp; Auto-Sync Ready</div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#coblSetClose').onclick = () => modal.remove();
    const chkBtn = modal.querySelector('#coblCheckUpdateBtn');
    const stEl = modal.querySelector('#coblUpdateStatus');
    if (chkBtn) chkBtn.onclick = async () => {
      stEl.textContent = 'Checking for updates...';
      const foundNews = await checkSiteOrNewsUpdate(true);
      if (foundNews) { modal.remove(); return; }
      stEl.textContent = 'You are up to date with the latest League News.';
    };
    const instBtn = modal.querySelector('#coblModalInstall');
    if (instBtn) instBtn.onclick = () => { modal.remove(); triggerInstall(); };

    modal.querySelector('#coblNotifToggle').onchange = async (e) => {
      if (e.target.checked) {
        if ('Notification' in window) {
          const res = await Notification.requestPermission();
          if (res === 'granted') {
            localStorage.setItem(LS_NOTIF_KEY, '1');
            if ('serviceWorker' in navigator) {
              const reg = await navigator.serviceWorker.ready;
              reg.showNotification('COBL Alerts Enabled', {
                body: 'You will be notified when new weekly League Reports drop!',
                icon: './icons/icon-192.png'
              });
            }
          } else {
            e.target.checked = false;
            localStorage.setItem(LS_NOTIF_KEY, '0');
          }
        }
      } else {
        localStorage.setItem(LS_NOTIF_KEY, '0');
      }
    };
  }

  // 5. Smooth Page Transitions & Smart Document Prefetching
  const prefetchedDocs = new Set();
  function prefetchDoc(rawHref) {
    if (!rawHref) return;
    try {
      if (navigator.connection && (navigator.connection.saveData || navigator.connection.effectiveType === '2g')) return;
      const u = new URL(rawHref, location.href);
      if (u.origin !== location.origin) return;
      if (!/\.html?$/i.test(u.pathname) && !u.pathname.endsWith('/')) return;
      const clean = u.origin + u.pathname;
      if (clean === location.origin + location.pathname || prefetchedDocs.has(clean)) return;
      if (prefetchedDocs.size >= 12) return;
      prefetchedDocs.add(clean);
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.as = 'document';
      link.href = clean;
      document.head.appendChild(link);
    } catch (_) {}
  }

  const NAV_TAB_ORDER = {
    '': 0,
    'index.html': 0,
    'schedule.html': 1,
    'results.html': 1,
    'players.html': 2,
    'teams.html': 3,
    'standings.html': 4,
    'season.html': 5,
    'gallery.html': 6,
    'boxscore.html': 8
  };

  function getNavIndex(pathname) {
    const file = (String(pathname || '').split('/').pop() || 'index.html').toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAV_TAB_ORDER, file) ? NAV_TAB_ORDER[file] : -1;
  }

  function setNavDirection(dir) {
    try { sessionStorage.setItem(NAV_DIR_KEY, dir); } catch (_) {}
    document.documentElement.dataset.coblDir = dir;
  }

  function clearNavDirection() {
    try { sessionStorage.removeItem(NAV_DIR_KEY); } catch (_) {}
  }

  let smoothNavInitialized = false;
  function initSmoothNavigation() {
    if (smoothNavInitialized) return;
    smoothNavInitialized = true;
    const topNav = document.querySelector('nav');
    if (topNav) topNav.style.viewTransitionName = 'none';

    const supportsCrossDocVT = false; // Use lightweight content-only slide (zero nav flicker, zero snapshot lag)

    // Cross-document View Transition arrival hook
    if (supportsCrossDocVT) {
      window.addEventListener('pagereveal', () => {
        try {
          const dir = sessionStorage.getItem(NAV_DIR_KEY);
          if (dir === 'forward' || dir === 'back') {
            document.documentElement.dataset.coblDir = dir;
          }
        } catch (_) {}
        const bt = document.getElementById('coblBottomTabs');
        if (bt) {
          bt.classList.remove('cobl-nav-hidden');
          bt.classList.add('cobl-nav-locked');
          setTimeout(() => bt.classList.remove('cobl-nav-locked'), 1200);
        }
        setTimeout(clearNavDirection, 400);
      });
    } else if (initialNavDir) {
      // Fallback smooth slide-in from left/right on arrival (nav stays completely still)
      document.body.classList.add('cobl-page-entering');
      clearNavDirection();
      setTimeout(() => {
        document.body.classList.remove('cobl-page-entering');
      }, 340);
    }

    window.addEventListener('pageshow', () => {
      document.body.classList.remove('cobl-page-leaving');
      const bt = document.getElementById('coblBottomTabs');
      if (bt) {
        bt.classList.remove('cobl-nav-hidden');
        bt.classList.add('cobl-nav-locked');
        setTimeout(() => bt.classList.remove('cobl-nav-locked'), 1200);
      }
    });

    const onIntent = (e) => {
      const a = e.target && e.target.closest ? e.target.closest('nav a[href], #coblBottomTabs a[href]') : null;
      if (a) prefetchDoc(a.getAttribute('href'));
    };
    document.addEventListener('pointerenter', onIntent, { capture: true, passive: true });
    document.addEventListener('touchstart', onIntent, { capture: true, passive: true });

    // Compute Facebook-style directional left/right transition on any nav link tap
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const a = e.target && e.target.closest ? e.target.closest('nav a[href], #coblBottomTabs a[href]') : null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;

      const bt = document.getElementById('coblBottomTabs');
      if (bt) {
        bt.classList.remove('cobl-nav-hidden');
        bt.classList.add('cobl-nav-locked');
      }

      try {
        const u = new URL(href, location.href);
        if (u.origin === location.origin && u.pathname !== location.pathname) {
          const curIdx = getNavIndex(location.pathname);
          const nextIdx = getNavIndex(u.pathname);
          const dir = (curIdx !== -1 && nextIdx !== -1)
            ? (nextIdx >= curIdx ? 'forward' : 'back')
            : 'forward';
          setNavDirection(dir);
          if (!supportsCrossDocVT) {
            document.body.classList.add('cobl-page-leaving');
          }
        }
      } catch (_) {}
    }, true);

    setTimeout(() => {
      ['index.html', 'schedule.html', 'teams.html', 'standings.html', 'players.html', 'results.html'].forEach(prefetchDoc);
    }, 1200);
  }

  function wireInstallButtons() {
    document.querySelectorAll('[data-install-app]').forEach((btn) => {
      if (isStandalone) {
        btn.style.display = 'none';
        return;
      }
      btn.addEventListener('click', triggerInstall);
    });
  }

  // 6. Throttled, Deduplicated League News & Report Checker (max once per 10 mins)
  const LS_NEWS_SIG = 'cobl_league_news_hash_v2';
  const LS_NEWS_COOLDOWN = 'cobl_league_news_last_notif_v2';
  const LS_BG_CHECK_TS = 'cobl_bg_check_ts_v1';
  const BG_CHECK_INTERVAL = 10 * 60 * 1000;

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  async function fetchText(url, forceFresh) {
    try {
      const bucket = Math.floor(Date.now() / 60000);
      const sep = url.includes('?') ? '&' : '?';
      const target = forceFresh ? `${url}${sep}t=${Date.now()}` : `${url}${sep}v=${bucket}`;
      const res = await fetch(target, { cache: forceFresh ? 'no-store' : 'default' });
      if (!res.ok) return '';
      return await res.text();
    } catch (_) {
      return '';
    }
  }

  function processWeeklyReportText(repText) {
    if (!repText) return;
    try {
      const data = JSON.parse(repText);
      const stamp = data.generated_at || data.updated_at || (data.week ? String(data.week) : '');
      if (!stamp) return;
      const prev = localStorage.getItem(LS_LAST_REPORT_KEY);
      if (prev && prev !== stamp && localStorage.getItem(LS_NOTIF_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.ready.then((reg) => {
          reg.showNotification('New COBL Weekly Report Live!', {
            body: 'Tap to read the latest Season 3 standings, leaders, and takeaways.',
            icon: './icons/icon-192.png',
            data: { url: './index.html#league-news' }
          }).catch(() => {});
        }).catch(() => {});
      }
      localStorage.setItem(LS_LAST_REPORT_KEY, stamp);
    } catch (_) {}
  }

  async function checkSiteOrNewsUpdate(force = false) {
    const lastRun = Number(localStorage.getItem(LS_BG_CHECK_TS) || 0);
    if (!force && (Date.now() - lastRun < BG_CHECK_INTERVAL)) return false;
    localStorage.setItem(LS_BG_CHECK_TS, String(Date.now()));

    const [repBody, recapBody, statsBody] = await Promise.all([
      fetchText(REPORT_URL, force),
      fetchText('./data/game-recaps.json', force),
      fetchText('./season-stats.json', force)
    ]);
    processWeeklyReportText(repBody);

    const combined = [
      repBody ? hashStr(repBody) : '',
      recapBody ? hashStr(recapBody) : '',
      statsBody ? hashStr(statsBody) : ''
    ].join('|');
    if (!combined.replace(/\|/g, '')) return false;

    const prev = localStorage.getItem(LS_NEWS_SIG);
    if (!prev) {
      localStorage.setItem(LS_NEWS_SIG, combined);
      return false;
    }
    if (prev !== combined) {
      localStorage.setItem(LS_NEWS_SIG, combined);
      const lastNotif = Number(localStorage.getItem(LS_NEWS_COOLDOWN) || 0);
      if (!force && Date.now() - lastNotif < 30 * 60 * 1000) return false;
      localStorage.setItem(LS_NEWS_COOLDOWN, String(Date.now()));
      showNewsAlertToast('COBLxStreet 11 League News Update', 'New league news, game recaps, or standings are live.');
      if (localStorage.getItem(LS_NOTIF_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.ready.then((reg) => {
          reg.showNotification('COBLxStreet 11 League News Update', {
            body: 'New league news, game recaps, or standings are now live!',
            icon: './icons/icon-192.png',
            tag: 'cobl-league-news-update',
            data: { url: './index.html#league-news' }
          }).catch(() => {});
        }).catch(() => {});
      }
      return true;
    }
    return false;
  }

  function bootShellEarly() {
    if (!document.body) return;
    mountBottomTabs();
    initSmoothNavigation();
  }
  if (document.body) {
    bootShellEarly();
  } else {
    document.addEventListener('DOMContentLoaded', bootShellEarly, { once: true });
  }
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => {
      bootShellEarly();
      wireInstallButtons();
      if (isIOS && !isStandalone) showInstallBanner();
      setTimeout(() => checkSiteOrNewsUpdate(false), 1800);
      setInterval(() => checkSiteOrNewsUpdate(false), 15 * 60 * 1000);
    });
  } else {
    bootShellEarly();
    wireInstallButtons();
    if (isIOS && !isStandalone) showInstallBanner();
    setTimeout(() => checkSiteOrNewsUpdate(false), 1800);
    setInterval(() => checkSiteOrNewsUpdate(false), 15 * 60 * 1000);
  }

  // 5. ESPN-Style Live & Recent Scoreboard Strip (All Pages)
  function initScoreboardStrip() {
    if (isEmbedShell) return;
    if (document.getElementById('coblScoreStrip')) return;
    if (/\/(livestats|display|controller|scoreboard-overlay)\.html$/i.test(location.pathname)) return;
    const RTDB = 'https://cobl-street11-default-rtdb.asia-southeast1.firebasedatabase.app';
    const STRIP_CACHE_KEY = 'cobl_scoreboard_strip_v1';
    const FILTER_KEY = 'cobl_scoreboard_strip_filter';
    const TEAM_COLORS = {
      '1': { bg: '#22c55e', fg: '#fff' },
      '2': { bg: '#111111', fg: '#fff' },
      '3': { bg: '#ffffff', fg: '#0b1330' },
      '4': { bg: '#1b3fd8', fg: '#fff' },
      '5': { bg: '#f97316', fg: '#fff' },
      '6': { bg: '#ef4444', fg: '#fff' },
      '7': { bg: '#eab308', fg: '#0b1330' },
      '8': { bg: '#64748b', fg: '#fff' },
      '9': { bg: '#1e293b', fg: '#fff' },
      '10': { bg: '#7c3aed', fg: '#fff' },
      '11': { bg: '#0f766e', fg: '#fff' }
    };
    const ACTUAL_TEAM_NAMES = {
      '1': 'Green',
      '2': 'Pareng Bay',
      '3': 'White Kingsmen',
      '4': 'Blue Lions',
      '5': 'Orange Street',
      '6': 'Red Rebels',
      '7': 'Team Aurum',
      '8': 'Greyhounds',
      '9': 'Kumpadres',
      '10': 'SAESL',
      '11': 'The Champs'
    };

    const escStrip = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const teamNumFromName = (raw, explicitNum) => {
      if (explicitNum) return String(explicitNum);
      const m = String(raw || '').match(/^Team\s+(\d+)/i);
      if (m) return m[1];
      const low = String(raw || '').toLowerCase();
      if (low.includes('green')) return '1';
      if (low.includes('pareng') || low.includes('cyan')) return '2';
      if (low.includes('kingsmen') || low.includes('white')) return '3';
      if (low.includes('blue')) return '4';
      if (low.includes('orange')) return '5';
      if (low.includes('red')) return '6';
      if (low.includes('aurum') || low.includes('yellow')) return '7';
      if (low.includes('greyhound') || low.includes('gray') || low.includes('grey')) return '8';
      if (low.includes('kumpadre')) return '9';
      if (low.includes('saesl') || low.includes('purple')) return '10';
      if (low.includes('champs')) return '11';
      return '';
    };
    const shortTeamName = (raw, explicitNum) => {
      let name = String(raw || '').replace(/^Team\s+\d+\s*[-–—]\s*/i, '').replace(/^S[AE]{2}SL\s*[-–—]\s*Purple$/i, 'SAESL').trim();
      const cfg = window.__coblSiteConfig;
      if (cfg && cfg.teamNames) {
        const mapped = cfg.teamNames[raw] || cfg.teamNames[name];
        if (mapped) return String(mapped).replace(/^Team\s+\d+\s*[-–—]\s*/i, '').trim() || name || 'TBD';
      }
      const num = teamNumFromName(raw, explicitNum);
      if (num && ACTUAL_TEAM_NAMES[num]) return ACTUAL_TEAM_NAMES[num];
      return name || 'TBD';
    };
    const teamLogoHtml = (raw, explicitNum) => {
      const num = teamNumFromName(raw, explicitNum);
      const tc = TEAM_COLORS[num] || { bg: '#1b3fd8', fg: '#fff' };
      const badge = `<span class="cobl-ss-badge" style="background:${tc.bg};color:${tc.fg};${tc.bg==='#ffffff'?'border:1px solid #cbd5e1;':''}${num?'':'display:inline-flex;'}">T${escStrip(num||'?')}</span>`;
      if (!num) return badge;
      return `<img class="cobl-ss-logo" src="img/teams/team-${escStrip(num)}.jpg" alt="" loading="lazy" onerror="if(!this.dataset.triedPng&&this.src.endsWith('.jpg')){this.dataset.triedPng='1';this.src=this.src.replace(/\.jpg$/i,'.png');return;}this.style.display='none';this.nextElementSibling.style.display='inline-flex';">${badge}`;
    };

    const bar = document.createElement('div');
    bar.id = 'coblScoreStrip';
    bar.setAttribute('aria-label', 'COBL Live & Recent Scoreboard');
    bar.innerHTML = `
      <div class="cobl-ss-inner">
        <div class="cobl-ss-filter-wrap">
          <select id="coblStripFilter" class="cobl-ss-select" aria-label="Filter scoreboard games">
            <option value="all">All Games</option>
            <option value="live">Live</option>
            <option value="final">Finals</option>
            <option value="upcoming">Upcoming</option>
          </select>
        </div>
        <button type="button" class="cobl-ss-arrow" id="coblSsPrev" aria-label="Scroll scores left">&#8249;</button>
        <div class="cobl-ss-track" id="coblSsTrack"></div>
        <button type="button" class="cobl-ss-arrow" id="coblSsNext" aria-label="Scroll scores right">&#8250;</button>
      </div>
    `;
    document.body.insertBefore(bar, document.body.firstChild);

    const track = document.getElementById('coblSsTrack');
    const filterEl = document.getElementById('coblStripFilter');
    try {
      const savedFilter = localStorage.getItem(FILTER_KEY);
      if (savedFilter && ['all','live','final','upcoming'].includes(savedFilter)) filterEl.value = savedFilter;
    } catch {}

    document.getElementById('coblSsPrev').addEventListener('click', () => { track.scrollBy({ left: -340, behavior: 'smooth' }); });
    document.getElementById('coblSsNext').addEventListener('click', () => { track.scrollBy({ left: 340, behavior: 'smooth' }); });

    let latestItems = [];
    const renderItems = (items) => {
      latestItems = items || [];
      const mode = filterEl.value || 'all';
      const filtered = latestItems.filter(it => mode === 'all' || it.kind === mode);
      if (!filtered.length) {
        track.innerHTML = `<div class="cobl-ss-empty">${mode === 'live' ? 'No live game right now' : 'No games in this view'}</div>`;
        return;
      }
      track.innerHTML = filtered.map(it => {
        const isLive = it.kind === 'live';
        const isUp = it.kind === 'upcoming';
        const aScore = isUp ? '-' : Number(it.awayScore ?? 0);
        const hScore = isUp ? '-' : Number(it.homeScore ?? 0);
        const aWin = !isUp && !isLive && (aScore > hScore || it.winner === 'away');
        const hWin = !isUp && !isLive && (hScore > aScore || it.winner === 'home');
        const aCls = isUp ? 'is-upcoming' : (aWin || isLive ? 'is-win' : '');
        const hCls = isUp ? 'is-upcoming' : (hWin || isLive ? 'is-win' : '');
        return `
          <a class="cobl-ss-card" href="${escStrip(it.href)}">
            <div class="cobl-ss-status ${isLive ? 'is-live' : ''}">
              ${isLive ? '<span class="cobl-ss-dot"></span>' : ''}
              <span>${escStrip(it.statusText)}</span>
            </div>
            <div class="cobl-ss-row ${aCls}">
              ${teamLogoHtml(it.away, it.awayNum)}
              <span class="cobl-ss-name">${escStrip(shortTeamName(it.away, it.awayNum))}</span>
              <span class="cobl-ss-score">${aScore}</span>
              ${aWin ? '<span class="cobl-ss-win-arrow"></span>' : '<span class="cobl-ss-no-arrow"></span>'}
            </div>
            <div class="cobl-ss-row ${hCls}">
              ${teamLogoHtml(it.home, it.homeNum)}
              <span class="cobl-ss-name">${escStrip(shortTeamName(it.home, it.homeNum))}</span>
              <span class="cobl-ss-score">${hScore}</span>
              ${hWin ? '<span class="cobl-ss-win-arrow"></span>' : '<span class="cobl-ss-no-arrow"></span>'}
            </div>
          </a>
        `;
      }).join('');
    };

    filterEl.addEventListener('change', () => {
      try { localStorage.setItem(FILTER_KEY, filterEl.value); } catch {}
      renderItems(latestItems);
    });

    try {
      const cached = JSON.parse(localStorage.getItem(STRIP_CACHE_KEY) || 'null');
      if (Array.isArray(cached) && cached.length) renderItems(cached);
    } catch {}

    const safeJson = (url) => fetch(url, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
    const fmtSchedDate = (d, t) => {
      if (!d) return t || 'Upcoming';
      const dt = new Date(d + 'T12:00:00');
      const mo = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][dt.getMonth()] || '';
      const shortD = mo ? `${mo} ${dt.getDate()}` : d;
      return t ? `${shortD} · ${t}` : shortD;
    };
    const sumTeamPts = (team) => {
      if (!team) return 0;
      if (typeof team.score === 'number') return team.score;
      if (typeof team.pts === 'number') return team.pts;
      if (Array.isArray(team.players)) {
        return team.players.reduce((s, p) => s + (Number(p.fgm2)||0)*2 + (Number(p.fgm3)||0)*3 + (Number(p.ftm)||0) + (Number(p.manualPts)||0), 0);
      }
      return 0;
    };

    async function refreshStrip() {
      const [liveState, liveRoot, fbGames, staticGames, sched] = await Promise.all([
        safeJson(RTDB + '/live/state.json?t=' + Date.now()),
        safeJson(RTDB + '/live.json?t=' + Date.now()),
        safeJson(RTDB + '/games.json?t=' + Date.now()),
        safeJson('data/games.json'),
        safeJson('schedule.json')
      ]);

      const items = [];
      const liveObj = (liveState && liveState.teams) ? liveState : ((liveRoot && liveRoot.state && liveRoot.state.teams) ? liveRoot.state : ((liveRoot && liveRoot.teams) ? liveRoot : null));
      if (liveObj && liveObj.teams && liveObj.teams.A && liveObj.teams.B && !liveObj.gameOver && liveObj.status !== 'final') {
        const q = liveObj.quarter === 'HT' || liveObj.quarter === 'HALFTIME' ? 'HT' : (liveObj.quarter ? (String(liveObj.quarter).match(/^Q|^OT/i) ? liveObj.quarter : 'Q' + liveObj.quarter) : 'LIVE');
        const clk = liveObj.clock || liveObj.gameClock || '';
        items.push({
          kind: 'live',
          statusText: clk ? `LIVE · ${q} ${clk}` : `LIVE · ${q}`,
          away: liveObj.teams.A.name || 'Team A',
          home: liveObj.teams.B.name || 'Team B',
          awayScore: sumTeamPts(liveObj.teams.A),
          homeScore: sumTeamPts(liveObj.teams.B),
          href: 'results.html'
        });
      }

      const finals = [];
      const seenMatchups = new Set();
      const normM = (d, a, b) => [d||'', String(a||'').toLowerCase().replace(/^team\s+\d+\s*[-–—]\s*/i,'').trim(), String(b||'').toLowerCase().replace(/^team\s+\d+\s*[-–—]\s*/i,'').trim()].sort().join('|');
      const pushFinal = (g, id) => {
        if (!g || g.status === 'unpublished' || g.status === 'deleted') return;
        const unwrapped = (g.state && g.state.teams) ? g.state : g;
        let away = g.away || (unwrapped.teams && unwrapped.teams.A && unwrapped.teams.A.name) || '';
        let home = g.home || (unwrapped.teams && unwrapped.teams.B && unwrapped.teams.B.name) || '';
        let awayScore = g.awayScore ?? g.scoreA ?? (unwrapped.teams && sumTeamPts(unwrapped.teams.A));
        let homeScore = g.homeScore ?? g.scoreB ?? (unwrapped.teams && sumTeamPts(unwrapped.teams.B));
        if (!away || !home) return;
        awayScore = Number(awayScore || 0);
        homeScore = Number(homeScore || 0);
        const isForfeit = Boolean(g.forfeit || unwrapped.forfeit || g.defaultedTeam || unwrapped.defaultedTeam);
        if (awayScore === 0 && homeScore === 0 && !isForfeit) return;
        const isOver = g.status === 'final' || g.gameOver === true || unwrapped.gameOver === true || (awayScore > 0 || homeScore > 0);
        if (!isOver) return;
        const date = g.date || (unwrapped.meta && unwrapped.meta.date) || '';
        const mk = normM(date, away, home);
        if (seenMatchups.has(mk)) return;
        seenMatchups.add(mk);
        let winner = '';
        if (awayScore > homeScore) winner = 'away';
        else if (homeScore > awayScore) winner = 'home';
        else if (g.winner === home || unwrapped.winner === home) winner = 'home';
        else if (g.winner === away || unwrapped.winner === away) winner = 'away';
        finals.push({
          kind: 'final',
          date,
          statusText: isForfeit ? 'Final (Default)' : 'Final',
          away, home, awayScore, homeScore, winner,
          href: id ? `boxscore.html?id=${encodeURIComponent(id)}` : 'results.html'
        });
      };

      if (fbGames && typeof fbGames === 'object') {
        Object.keys(fbGames).forEach(k => {
          if (k === 'livestats_current' && !(fbGames[k] && (fbGames[k].gameOver || fbGames[k].status === 'final'))) return;
          pushFinal(fbGames[k], k);
        });
      }
      if (Array.isArray(staticGames)) {
        staticGames.forEach(g => pushFinal(g, g.id));
      }
      finals.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      items.push(...finals.slice(0, 12));

      const schedGames = (sched && Array.isArray(sched.games)) ? sched.games : (Array.isArray(sched) ? sched : []);
      schedGames
        .filter(g => g && String(g.status || '').toLowerCase() !== 'final' && g.scoreA == null && g.scoreB == null)
        .slice(0, 8)
        .forEach(g => {
          const parts = String(g.matchup || g.matchupShort || '').split(/\s+vs\.?\s+/i);
          if (parts.length < 2) return;
          items.push({
            kind: 'upcoming',
            statusText: fmtSchedDate(g.date, g.time),
            away: parts[0].trim(),
            home: parts[1].trim(),
            awayNum: g.teamA,
            homeNum: g.teamB,
            href: 'schedule.html'
          });
        });

      try { localStorage.setItem(STRIP_CACHE_KEY, JSON.stringify(items)); } catch {}
      renderItems(items);
    }

    refreshStrip();
    setInterval(refreshStrip, 25000);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initScoreboardStrip);
  } else {
    initScoreboardStrip();
  }

})();

/* Centralized Teams Dropdown (single source of truth across all 8 pages — v1.0.58) */
(function initSharedTeamsDropdown(){
  function fill(){
    const dd = document.getElementById('teamsDropdownCard');
    if (!dd || dd.dataset.filled) return;
    dd.dataset.filled = '1';
    const TEAMS = [
      [1,'Team 1 - Green','#22c55e','#fff'],
      [2,'Team 2 - Pareng Bay','#111111','#fff'],
      [3,'Team 3 - White Kingsmen','#ffffff','#0b1330'],
      [4,'Team 4 - Blue Lions','#1b3fd8','#fff'],
      [5,'Team 5 - Orange Street','#f97316','#fff'],
      [6,'Team 6 - Red','#ef4444','#fff'],
      [7,'Team 7 - Team Aurum','#eab308','#0b1330'],
      [8,'Team 8 - Gray','#9ca3af','#fff'],
      [9,'Team 9 - Kumpadres','#14b8a6','#fff'],
      [10,'Team 10 - SEASL - Purple','#a855f7','#fff'],
      [11,'Team 11 - Maroon','#800000','#fff']
    ];
    dd.innerHTML = TEAMS.map(([id,name,bg,fg]) =>
      `<a class="nav-dd-item" href="standings.html?team=${encodeURIComponent(name)}">` +
        `<img src="img/teams/team-${id}.jpg" alt="" loading="lazy" decoding="async" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex'">` +
        `<span class="nav-dd-badge" style="display:none;background:${bg};color:${fg};${bg==='#ffffff'?'border:1px solid #cbd5e1':''}">T${id}</span>` +
        `<span>${String(name||'').replace(/^Team\s+\d+\s*[-–—]\s*/i,'').trim()}</span>` +
      `</a>`
    ).join('');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
  else fill();
})();

/* Forward team card clicks inside app.html straight to Standings Team Card modal (v1.0.58) */
(function initTeamCardLinkBridge(){
  if (window.self === window.top) return;
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-team-tile]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    const m = href.match(/[?&]team=([^&]+)/);
    if (!m) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const team = decodeURIComponent(m[1]);
    window.parent.postMessage({ type: 'cobl:open-team-in-standings', team, fromTeams: true }, '*');
  }, true);
})();

/* ===== EXACT STANDINGS WATER-GLASS THEME (ALL PAGES — v1.0.58) ===== */
(function initExactStandingsGlass(){
  const STYLE_ID = 'cobl-universal-water-glass-v49';
  function inject(){
    if (document.getElementById(STYLE_ID)) return;
    const css = `
      /* Keep page wrappers & inner table rows 100% transparent so backgrounds glow through */
      .wrap, main, .page-wrap, tbody, tr, td, .pcard .body, .pcard .meta, .pcard-body,
      .tm-body, .tb-modal-body, .prof-body, .prof-kpis-strip, .prof-matches-body {
        background: transparent !important;
      }

      /* Exact Standings liquid-glass recipe (blur 14px + saturate 165% + bright specular rim) */
      .pcard, .card, .tcard, .team-card, .team-tile, .mcard, .acard,
      .impact-card, .cmp-panel, .panel, .mcell-card, .week-group, .cal-day,
      .board, .bp-card, .note, .empty, .dcard, .h2h-box, .top3-row,
      .table-wrap, .sec-card, .news-card, .gal-pre-card, .game-card,
      .recap-card, .standings-wrap, .modal-card, .prof-head, .ticker-wrap, .sub-hero {
        background: linear-gradient(155deg, rgba(255,255,255,0.15) 0%, rgba(12,20,46,0.28) 54%, rgba(6,12,30,0.38) 100%) !important;
        backdrop-filter: blur(6px) saturate(140%) !important;
        -webkit-backdrop-filter: blur(6px) saturate(140%) !important;
        border: 1px solid rgba(255,255,255,0.34) !important;
        border-top-color: rgba(255,255,255,0.58) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(255,255,255,0.08), 0 10px 28px rgba(0,0,0,0.28) !important;
        color: #f8fbff !important;
      }

      /* Leader Hero Cards keep subtle gold / rookie blue rim */
      .leader-card {
        background: linear-gradient(155deg, rgba(255,214,10,0.16) 0%, rgba(12,20,46,0.30) 54%, rgba(6,12,30,0.40) 100%) !important;
        backdrop-filter: blur(6px) saturate(140%) !important;
        -webkit-backdrop-filter: blur(6px) saturate(140%) !important;
        border: 1px solid rgba(255,214,10,0.48) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.32), 0 12px 32px rgba(0,0,0,0.30) !important;
      }
      .leader-card.rookie {
        background: linear-gradient(155deg, rgba(96,165,250,0.18) 0%, rgba(12,20,46,0.30) 54%, rgba(6,12,30,0.40) 100%) !important;
        border-color: rgba(96,165,250,0.50) !important;
      }

      /* Crisp header cells & subtle row dividers (matching Standings table look) */
      .table-wrap thead th, .brow.hd {
        background: rgba(255,255,255,0.08) !important;
        color: #ffd60a !important;
        border-bottom: 1px solid rgba(255,255,255,0.22) !important;
      }
      .table-wrap tbody tr, .brow:not(.hd) {
        border-bottom: 1px solid rgba(255,255,255,0.14) !important;
      }
      .table-wrap tbody tr:hover, .brow:not(.hd):hover {
        background: rgba(255,255,255,0.10) !important;
      }

      /* Transparent frosted search bar, selects, filter pills & chips */
      input[type="search"], input[type="text"], select, .search-input, .prof-filter-select,
      .filter-btn, .tab-btn, .dtab, .spill, .cal-pill, .league-pill, .bp-chip, .kpi-box, .prof-kpi, .lstat, .bp-player-row {
        background: rgba(255,255,255,0.07) !important;
        backdrop-filter: blur(12px) saturate(160%) !important;
        -webkit-backdrop-filter: blur(12px) saturate(160%) !important;
        border: 1px solid rgba(255,255,255,0.24) !important;
        color: #f8fbff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.26) !important;
      }
      input::placeholder { color: rgba(235,242,255,0.72) !important; }
      .filter-btn.active, .tab-btn.active, .dtab.active, .spill.active {
        background: linear-gradient(145deg, rgba(27,63,216,0.72), rgba(37,99,235,0.58)) !important;
        border-color: rgba(255,255,255,0.48) !important;
        color: #fff !important;
      }

      /* Crisp high-contrast typography over bright & glowing areas */
      .pcard *, .card *, .tcard *, .team-tile *, .panel *, .board *, .bp-card *, .mcard *, .table-wrap th, .table-wrap td {
        text-shadow: 0 1px 6px rgba(0,0,0,0.78), 0 0 10px rgba(0,0,0,0.35);
      }
      
      /* Water-glass Tiebreaker box inline formula chips & text readability (v1.0.58) */
      .tiebreaker-box code, #tiebreakers code {
        background: rgba(255,255,255,0.14) !important;
        border: 1px solid rgba(255,214,10,0.38) !important;
        color: #ffd60a !important;
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border-radius: 6px !important;
        padding: 1px 6px !important;
      }
      .tiebreaker-box *, #tiebreakers * {
        text-shadow: 0 1px 4px rgba(0,0,0,0.58);
      }
      .tiebreaker-box p, .tiebreaker-box li, #tiebreakers p, #tiebreakers li {
        color: rgba(240,245,255,0.92) !important;
      }


      /* Override inline solid colors on player-auth buttons with translucent tinted water glass (v1.0.49) */
      #coblAdminBtn {
        background: linear-gradient(145deg, rgba(245,158,11,0.34), rgba(180,83,9,0.28)) !important;
        border: 1px solid rgba(251,191,36,0.55) !important;
        color: #fff7d6 !important;
        backdrop-filter: blur(14px) saturate(165%) !important;
        -webkit-backdrop-filter: blur(14px) saturate(165%) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 8px 20px rgba(0,0,0,0.22) !important;
      }
      #coblDownloadCsvBtn {
        background: linear-gradient(145deg, rgba(14,165,233,0.34), rgba(3,105,161,0.28)) !important;
        border: 1px solid rgba(125,211,252,0.55) !important;
        color: #f0f9ff !important;
        backdrop-filter: blur(14px) saturate(165%) !important;
        -webkit-backdrop-filter: blur(14px) saturate(165%) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 8px 20px rgba(0,0,0,0.22) !important;
      }
      #coblRegOpenBtn {
        background: linear-gradient(145deg, rgba(20,184,166,0.34), rgba(15,118,110,0.28)) !important;
        border: 1px solid rgba(94,234,212,0.50) !important;
        color: #f0fdfa !important;
        backdrop-filter: blur(14px) saturate(165%) !important;
        -webkit-backdrop-filter: blur(14px) saturate(165%) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 8px 20px rgba(0,0,0,0.22) !important;
      }
      #coblAuthOpenBtn {
        background: linear-gradient(145deg, rgba(37,99,235,0.38), rgba(29,78,216,0.30)) !important;
        border: 1px solid rgba(147,197,253,0.55) !important;
        color: #eff6ff !important;
        backdrop-filter: blur(14px) saturate(165%) !important;
        -webkit-backdrop-filter: blur(14px) saturate(165%) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35), 0 8px 20px rgba(0,0,0,0.22) !important;
      }
      .pcard .pos, .pcard .team, .pcard small, .team-rec, .bp-pteam, .pl-tm {
        color: rgba(235,242,255,0.90) !important;
      }
    `;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  else inject();
})();

/* ===== UNIVERSAL ZERO-CRASH LIQUID WATER GLASS (ALL PAGES — v1.0.58) =====
 * Uses pure CSS translucent gradients + specular borders + inner highlights
 * (NO per-card backdrop-filter GPU layers -> eliminates iOS Safari OOM crashes!)
 */
(function initUniversalWaterGlass(){
  const STYLE_ID = 'cobl-universal-water-glass-v51';
  function inject(){
    if (document.getElementById(STYLE_ID)) return;
    const css = `
      .wrap, main, .page-wrap { background: transparent !important; }

      /* Pure lightweight water-glass cards (ZERO GPU blur layers = zero iOS crashes!) */
      .pcard, .card, .tcard, .team-card, .team-tile, .mcard, .acard,
      .impact-card, .cmp-panel, .panel, .mcell-card, .week-group, .cal-day,
      .board, .bp-card, .note, .empty, .dcard, .h2h-box, .top3-row,
      .table-wrap, .sec-card, .news-card, .gal-pre-card, .game-card,
      .recap-card, .standings-wrap, .modal-card, .prof-head,
      .cap-outside, .gal-cap, .lb-meta {
        background: linear-gradient(155deg, rgba(255,255,255,0.16) 0%, rgba(16,22,44,0.34) 55%, rgba(8,12,28,0.46) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.26) !important;
        border-top-color: rgba(255,255,255,0.48) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(255,255,255,0.08), 0 8px 22px rgba(0,0,0,0.24) !important;
        color: #f8fbff !important;
      }

      /* Leader Hero Cards */
      .leader-card {
        background: linear-gradient(145deg, rgba(255,214,10,0.18) 0%, rgba(16,28,72,0.40) 55%, rgba(6,12,32,0.50) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,214,10,0.48) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.32), 0 10px 26px rgba(0,0,0,0.28) !important;
      }
      .leader-card.rookie {
        background: linear-gradient(145deg, rgba(96,165,250,0.20) 0%, rgba(16,28,72,0.40) 55%, rgba(6,12,32,0.50) 100%) !important;
        border-color: rgba(96,165,250,0.50) !important;
      }

      /* Lightweight glass inputs & buttons (no GPU blur stack) */
      input[type="search"], input[type="text"], select, .search-input, .prof-filter-select {
        background: rgba(255,255,255,0.13) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.28) !important;
        color: #ffffff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.24) !important;
      }
      input::placeholder { color: rgba(230,238,255,0.75) !important; }

      .filter-btn, .tab-btn, .dtab, .spill, .cal-pill, .league-pill, .bp-chip, .kpi-box, .prof-kpi, .lstat, .bp-player-row {
        background: rgba(255,255,255,0.13) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.24) !important;
        color: #f8fbff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.26) !important;
      }
      .filter-btn.active, .tab-btn.active, .dtab.active, .spill.active {
        background: linear-gradient(145deg, rgba(27,63,216,0.78), rgba(37,99,235,0.64)) !important;
        border-color: rgba(255,255,255,0.48) !important;
        color: #fff !important;
      }
      .pcard .body, .pcard .meta, .pcard-body, .tm-body, .tb-modal-body { background: transparent !important; }
      .table-wrap thead th, .brow.hd { background: rgba(255,255,255,0.10) !important; color: #ffd60a !important; }
      .table-wrap tbody tr:hover, .brow:not(.hd):hover { background: rgba(255,255,255,0.09) !important; }
      .pcard *, .card *, .tcard *, .team-tile *, .panel *, .board *, .bp-card *, .mcard *, .cap-outside *, .table-wrap th, .table-wrap td {
        text-shadow: 0 1px 4px rgba(0,0,0,0.62);
      }
      
      /* Water-glass Tiebreaker box inline formula chips & text readability (v1.0.58) */
      .tiebreaker-box code, #tiebreakers code {
        background: rgba(255,255,255,0.14) !important;
        border: 1px solid rgba(255,214,10,0.38) !important;
        color: #ffd60a !important;
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        border-radius: 6px !important;
        padding: 1px 6px !important;
      }
      .tiebreaker-box *, #tiebreakers * {
        text-shadow: 0 1px 4px rgba(0,0,0,0.58);
      }
      .tiebreaker-box p, .tiebreaker-box li, #tiebreakers p, #tiebreakers li {
        color: rgba(240,245,255,0.92) !important;
      }

      .pcard .pos, .pcard .team, .pcard small, .team-rec, .bp-pteam, .pl-tm { color: rgba(235,242,255,0.88) !important; }
    `;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  else inject();
})();
/* ===== UNIVERSAL CRYSTAL GLASS — USER-TUNED (ALL PAGES — v1.0.58) ===== */
(function initUniversalWaterGlass(){
  const STYLE_ID = 'cobl-universal-water-glass-v49';
  function inject(){
    const old = document.getElementById('cobl-universal-water-glass-v49');
    if (old) old.remove();
    if (document.getElementById(STYLE_ID)) return;
    const css = `
      /* Keep page wrappers transparent so HD backgrounds shine right through */
      .wrap, main, .page-wrap { background: transparent !important; }

      /* User-tuned crystal glass: tint rgba(14,22,46,0.30) · blur(16px) saturate(175%) · shine 0.35 */
      .pcard, .card, .tcard, .team-card, .team-tile, .mcard, .acard,
      .impact-card, .cmp-panel, .panel, .mcell-card, .week-group, .cal-day,
      .board, .bp-card, .note, .empty, .dcard, .h2h-box, .top3-row,
      .table-wrap, .sec-card, .news-card, .gal-pre-card, .game-card,
      .recap-card, .standings-wrap, .modal-card, .prof-head {
        background: linear-gradient(155deg, rgba(255,255,255,0.35) 0%, rgba(14,22,46,0.30) 48%, rgba(14,22,46,0.38) 100%) !important;
        backdrop-filter: blur(16px) saturate(175%) !important;
        -webkit-backdrop-filter: blur(16px) saturate(175%) !important;
        border: 1px solid rgba(255,255,255,0.35) !important;
        border-top-color: rgba(255,255,255,0.62) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.45), inset 0 -1px 0 rgba(255,255,255,0.12), 0 10px 26px rgba(0,0,0,0.28) !important;
        color: #f8fbff !important;
      }

      /* Leader Hero Cards */
      .leader-card {
        background: linear-gradient(145deg, rgba(255,214,10,0.24) 0%, rgba(14,22,46,0.30) 55%, rgba(14,22,46,0.40) 100%) !important;
        backdrop-filter: blur(16px) saturate(175%) !important;
        -webkit-backdrop-filter: blur(16px) saturate(175%) !important;
        border: 1px solid rgba(255,214,10,0.55) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.42), 0 12px 30px rgba(0,0,0,0.30) !important;
      }
      .leader-card.rookie {
        background: linear-gradient(145deg, rgba(96,165,250,0.26) 0%, rgba(14,22,46,0.30) 55%, rgba(14,22,46,0.40) 100%) !important;
        border-color: rgba(96,165,250,0.55) !important;
      }

      /* Crystal-glass search bar, inputs & dropdowns */
      input[type="search"], input[type="text"], select, .search-input, .prof-filter-select {
        background: rgba(14,22,46,0.30) !important;
        backdrop-filter: blur(16px) saturate(175%) !important;
        -webkit-backdrop-filter: blur(16px) saturate(175%) !important;
        border: 1px solid rgba(255,255,255,0.35) !important;
        color: #ffffff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.35) !important;
      }
      input::placeholder { color: rgba(240,245,255,0.80) !important; }

      /* Crystal-glass pills & action buttons */
      .filter-btn, .tab-btn, .dtab, .spill, .cal-pill, .league-pill, .bp-chip, .kpi-box, .prof-kpi, .lstat, .bp-player-row {
        background: linear-gradient(155deg, rgba(255,255,255,0.24) 0%, rgba(14,22,46,0.30) 100%) !important;
        backdrop-filter: blur(16px) saturate(175%) !important;
        -webkit-backdrop-filter: blur(16px) saturate(175%) !important;
        border: 1px solid rgba(255,255,255,0.35) !important;
        color: #f8fbff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.38) !important;
      }
      .filter-btn.active, .tab-btn.active, .dtab.active, .spill.active {
        background: linear-gradient(145deg, rgba(27,63,216,0.72), rgba(37,99,235,0.58)) !important;
        border-color: rgba(255,255,255,0.55) !important;
        color: #fff !important;
      }
      .pcard .body, .pcard .meta, .pcard-body, .tm-body, .tb-modal-body {
        background: transparent !important;
      }
      .table-wrap thead th, .brow.hd {
        background: rgba(14,22,46,0.34) !important;
        color: #ffd60a !important;
      }
      .table-wrap tbody tr:hover, .brow:not(.hd):hover {
        background: rgba(255,255,255,0.12) !important;
      }
      /* Crisp legible text over clear crystal glass */
      .pcard *, .card *, .tcard *, .team-tile *, .panel *, .board *, .bp-card *, .mcard *, .table-wrap th, .table-wrap td {
        text-shadow: 0 1px 5px rgba(0,0,0,0.78);
      }
      .pcard .pos, .pcard .team, .pcard small, .team-rec, .bp-pteam, .pl-tm {
        color: rgba(242,247,255,0.92) !important;
      }
    `;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  else inject();
})();

/* ===== UNIVERSAL ZERO-CRASH GLASS — OPTION 3 (ALL PAGES — v1.0.49) ===== */
(function initUniversalZeroCrashGlass(){
  const STYLE_ID = 'cobl-universal-zero-crash-glass-v49';
  function inject(){
    if (document.getElementById(STYLE_ID)) return;
    const css = `
      /* Keep page wrappers transparent so HD backgrounds shine right through */
      .wrap, main, .page-wrap { background: transparent !important; }

      /* Option 3: Zero-Crash Glass (rgba 0.16 / 0.34 / 0.46, NO GPU blur on cards — fast & iOS-safe!) */
      .pcard, .card, .tcard, .team-card, .team-tile, .mcard, .acard,
      .impact-card, .cmp-panel, .panel, .mcell-card, .week-group, .cal-day,
      .board, .bp-card, .note, .empty, .dcard, .h2h-box, .top3-row,
      .table-wrap, .sec-card, .news-card, .gal-pre-card, .game-card,
      .recap-card, .standings-wrap, .modal-card, .prof-head {
        background: linear-gradient(155deg, rgba(255,255,255,0.16) 0%, rgba(16,22,44,0.34) 55%, rgba(8,12,28,0.46) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.26) !important;
        border-top-color: rgba(255,255,255,0.46) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.34), 0 8px 22px rgba(0,0,0,0.24) !important;
        color: #f8fbff !important;
      }

      /* Leader Hero Cards */
      .leader-card {
        background: linear-gradient(145deg, rgba(255,214,10,0.18) 0%, rgba(16,22,44,0.40) 55%, rgba(8,12,28,0.52) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,214,10,0.48) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.32), 0 10px 26px rgba(0,0,0,0.28) !important;
      }
      .leader-card.rookie {
        background: linear-gradient(145deg, rgba(96,165,250,0.20) 0%, rgba(16,22,44,0.40) 55%, rgba(8,12,28,0.52) 100%) !important;
        border-color: rgba(96,165,250,0.50) !important;
      }

      /* Search bars, inputs & selects (Option 3 zero-crash glass) */
      input[type="search"], input[type="text"], select, .search-input, .prof-filter-select {
        background: rgba(16,22,44,0.42) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.28) !important;
        color: #ffffff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.24) !important;
      }
      input::placeholder { color: rgba(230,238,255,0.74) !important; }

      /* Pills, filter tabs & mini stat boxes */
      .filter-btn, .tab-btn, .dtab, .spill, .cal-pill, .league-pill, .bp-chip, .kpi-box, .prof-kpi, .lstat, .bp-player-row {
        background: rgba(16,22,44,0.38) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.24) !important;
        color: #f8fbff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.26) !important;
      }
      .filter-btn.active, .tab-btn.active, .dtab.active, .spill.active {
        background: linear-gradient(145deg, rgba(27,63,216,0.76), rgba(37,99,235,0.62)) !important;
        border-color: rgba(255,255,255,0.48) !important;
        color: #fff !important;
      }
      .pcard .body, .pcard .meta, .pcard-body, .tm-body, .tb-modal-body {
        background: transparent !important;
      }
      .table-wrap thead th, .brow.hd {
        background: rgba(255,255,255,0.10) !important;
        color: #ffd60a !important;
      }
      .table-wrap tbody tr:hover, .brow:not(.hd):hover {
        background: rgba(255,255,255,0.09) !important;
      }
      /* Crisp text legibility over vivid HD backgrounds */
      .pcard *, .card *, .tcard *, .team-tile *, .panel *, .board *, .bp-card *, .mcard *, .table-wrap th, .table-wrap td {
        text-shadow: 0 1px 4px rgba(0,0,0,0.58);
      }
      .pcard .pos, .pcard .team, .pcard small, .team-rec, .bp-pteam, .pl-tm {
        color: rgba(235,242,255,0.88) !important;
      }
    `;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  else inject();
})();
/* ===== UNIFORM ZERO-CRASH WATER GLASS — OPTION 3 (ALL PAGES — v1.0.49) ===== */
(function initUniversalWaterGlass(){
  const STYLE_ID = 'cobl-universal-water-glass-v49';
  function inject(){
    if (document.getElementById(STYLE_ID)) return;
    const css = `
      /* Keep page wrappers transparent so HD backgrounds shine right through */
      .wrap, main, .page-wrap { background: transparent !important; }

      /* Option 3 — Zero-Crash Water Glass (uniform across all 8 pages, zero iOS GPU blur crash) */
      .pcard, .card, .tcard, .team-card, .team-tile, .mcard, .acard,
      .impact-card, .cmp-panel, .panel, .mcell-card, .week-group, .cal-day,
      .board, .bp-card, .note, .empty, .dcard, .h2h-box, .top3-row,
      .table-wrap, .sec-card, .news-card, .gal-pre-card, .game-card,
      .recap-card, .standings-wrap, .modal-card, .prof-head {
        background: linear-gradient(155deg, rgba(255,255,255,0.16) 0%, rgba(16,22,44,0.34) 55%, rgba(8,12,28,0.46) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.26) !important;
        border-top-color: rgba(255,255,255,0.46) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(255,255,255,0.08), 0 8px 22px rgba(0,0,0,0.24) !important;
        color: #f8fbff !important;
      }

      /* Leader Hero Cards (Option 3 tinted) */
      .leader-card {
        background: linear-gradient(145deg, rgba(255,214,10,0.16) 0%, rgba(16,22,44,0.38) 55%, rgba(8,12,28,0.50) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,214,10,0.48) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.30), 0 10px 26px rgba(0,0,0,0.28) !important;
      }
      .leader-card.rookie {
        background: linear-gradient(145deg, rgba(96,165,250,0.18) 0%, rgba(16,22,44,0.38) 55%, rgba(8,12,28,0.50) 100%) !important;
        border-color: rgba(96,165,250,0.50) !important;
      }

      /* Uniform transparent search bar, inputs & select dropdowns */
      input[type="search"], input[type="text"], select, .search-input, .prof-filter-select {
        background: linear-gradient(155deg, rgba(255,255,255,0.14) 0%, rgba(16,22,44,0.34) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.26) !important;
        border-top-color: rgba(255,255,255,0.44) !important;
        color: #ffffff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.26) !important;
      }
      input::placeholder { color: rgba(230,238,255,0.75) !important; }

      /* Uniform pills & action controls */
      .filter-btn, .tab-btn, .dtab, .spill, .cal-pill, .league-pill, .bp-chip, .kpi-box, .prof-kpi, .lstat, .bp-player-row {
        background: linear-gradient(155deg, rgba(255,255,255,0.14) 0%, rgba(16,22,44,0.32) 100%) !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        border: 1px solid rgba(255,255,255,0.24) !important;
        border-top-color: rgba(255,255,255,0.40) !important;
        color: #f8fbff !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.24) !important;
      }
      .filter-btn.active, .tab-btn.active, .dtab.active, .spill.active {
        background: linear-gradient(145deg, rgba(27,63,216,0.78), rgba(37,99,235,0.64)) !important;
        border-color: rgba(255,255,255,0.50) !important;
        color: #fff !important;
      }
      .pcard .body, .pcard .meta, .pcard-body, .tm-body, .tb-modal-body {
        background: transparent !important;
      }
      .table-wrap thead th, .brow.hd {
        background: rgba(255,255,255,0.10) !important;
        color: #ffd60a !important;
      }
      .table-wrap tbody tr:hover, .brow:not(.hd):hover {
        background: rgba(255,255,255,0.09) !important;
      }
      .pcard *, .card *, .tcard *, .team-tile *, .panel *, .board *, .bp-card *, .mcard *, .table-wrap th, .table-wrap td {
        text-shadow: 0 1px 4px rgba(0,0,0,0.58);
      }
      .pcard .pos, .pcard .team, .pcard small, .team-rec, .bp-pteam, .pl-tm {
        color: rgba(235,242,255,0.88) !important;
      }
    `;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
  else inject();
})();
