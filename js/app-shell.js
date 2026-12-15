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

  const REPORT_URL = './data/league-report.json';
  const LS_NOTIF_KEY = 'cobl_alerts_enabled';
  const LS_LAST_REPORT_KEY = 'cobl_last_report_ts';
  const LS_INSTALL_DISMISSED = 'cobl_install_dismissed_at';

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  let deferredInstallPrompt = null;

  // 1. Register Service Worker silently (no app/website update popups)
  const APP_VERSION = 'v1.0.7';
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
    @view-transition { navigation: auto; }
    ::view-transition-old(root) { animation: cobl-vt-out 0.16s ease forwards; }
    ::view-transition-new(root) { animation: cobl-vt-in 0.2s ease forwards; }
    @keyframes cobl-vt-out { from { opacity: 1; } to { opacity: 0; } }
    @keyframes cobl-vt-in { from { opacity: 0; } to { opacity: 1; } }
    #coblBottomTabs { view-transition-name: cobl-bottom-tabs; }
    ::view-transition-old(cobl-bottom-tabs),
    ::view-transition-new(cobl-bottom-tabs) { animation: none; mix-blend-mode: normal; }
    body.cobl-page-leaving { opacity: 0.72; transition: opacity 0.11s ease; }
    @media (max-width: 900px) {
      body {
        padding-top: env(safe-area-inset-top, 0px) !important;
        padding-bottom: calc(84px + env(safe-area-inset-bottom, 0px)) !important;
      }
      #coblBottomTabs { display: flex !important; }
      #coblFloatingInstall { bottom: calc(78px + env(safe-area-inset-bottom, 0px)) !important; }
    }
    @media all and (display-mode: standalone) {
      body {
        padding-top: env(safe-area-inset-top, 0px) !important;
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
    @media (max-width: 900px) {
      nav { padding: 10px 0 !important; margin-bottom: 18px !important; gap: 8px !important; flex-wrap: wrap !important; }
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
      background: rgba(30, 31, 34, 0.92) !important;
      backdrop-filter: blur(18px) !important;
      -webkit-backdrop-filter: blur(18px) !important;
      border: 1px solid rgba(255,255,255,0.12) !important;
      border-radius: 999px !important;
      box-shadow: 0 10px 30px rgba(0,0,0,0.48) !important;
      padding: 5px 6px !important;
      gap: 4px !important;
      justify-content: space-between !important;
      align-items: center !important;
      box-sizing: border-box !important;
      font-family: system-ui, -apple-system, sans-serif !important;
      transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease !important;
      will-change: transform, opacity;
    }
    #coblBottomTabs.cobl-nav-hidden {
      transform: translateY(calc(100% + 28px)) !important;
      opacity: 0 !important;
      pointer-events: none !important;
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
  `;
  document.head.appendChild(style);

  function mountBottomTabs() {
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

    // Auto-hide bottom app nav bar when scrolling down, show when scrolling up
    let lastScrollY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    let scrollTicking = false;
    function updateNavOnScroll() {
      scrollTicking = false;
      const curY = Math.max(0, window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0);
      if (curY <= 60) {
        nav.classList.remove('cobl-nav-hidden');
        lastScrollY = curY;
        return;
      }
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
        <button type="button" id="coblCheckUpdateBtn" style="width:100%;padding:9px;border:1px solid rgba(250,204,21,0.5);border-radius:10px;background:rgba(250,204,21,0.12);color:#facc15;font-weight:800;cursor:pointer;margin-bottom:10px;font-size:13px;">Check for League News Updates</button><div id="coblUpdateStatus" style="font-size:11px;color:#94a3b8;text-align:center;">COBLxStreet 11 Basketball &middot; v1.0.3 &middot; Offline &amp; Auto-Sync Ready</div>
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

  function initSmoothNavigation() {
    const topNav = document.querySelector('nav');
    if (topNav) topNav.style.viewTransitionName = 'cobl-top-nav';

    window.addEventListener('pageshow', () => {
      document.body.classList.remove('cobl-page-leaving');
    });

    const onIntent = (e) => {
      const a = e.target && e.target.closest ? e.target.closest('nav a[href], #coblBottomTabs a[href]') : null;
      if (a) prefetchDoc(a.getAttribute('href'));
    };
    document.addEventListener('pointerenter', onIntent, { capture: true, passive: true });
    document.addEventListener('touchstart', onIntent, { capture: true, passive: true });

    const supportsCrossDocVT = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('view-transition-name', 'none') && 'onpagereveal' in window;
    if (!supportsCrossDocVT) {
      document.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        const a = e.target && e.target.closest ? e.target.closest('nav a[href], #coblBottomTabs a[href]') : null;
        if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
        const href = a.getAttribute('href') || '';
        if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
        try {
          const u = new URL(href, location.href);
          if (u.origin === location.origin && u.pathname !== location.pathname) {
            document.body.classList.add('cobl-page-leaving');
          }
        } catch (_) {}
      });
    }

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

  window.addEventListener('DOMContentLoaded', () => {
    mountBottomTabs();
    initSmoothNavigation();
    wireInstallButtons();
    if (isIOS && !isStandalone) showInstallBanner();
    setTimeout(() => checkSiteOrNewsUpdate(false), 1800);
    setInterval(() => checkSiteOrNewsUpdate(false), 15 * 60 * 1000);
  });
})();