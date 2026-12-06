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

  // 1. Register Service Worker & actively alert on app updates (v1.0.3)
  const APP_VERSION = 'v1.0.5';
  let swRegRef = null;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        swRegRef = reg;

        // If an updated worker is already waiting, alert right away
        if (reg.waiting) {
          notifyAppUpdate(reg, () => reg.waiting.postMessage({ type: 'SKIP_WAITING' }));
        }

        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              notifyAppUpdate(reg, () => nw.postMessage({ type: 'SKIP_WAITING' }));
            }
          });
        });

        // Check for updates whenever the user returns to the app or every 3 minutes
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
        setInterval(() => reg.update().catch(() => {}), 3 * 60 * 1000);
      }).catch(() => {});

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
          refreshing = true;
          window.location.reload();
        }
      });
    });
  }

  function notifyAppUpdate(reg, onUpdate) {
    showUpdateToast(onUpdate);
    if (localStorage.getItem(LS_NOTIF_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted' && reg && reg.showNotification) {
      reg.showNotification('COBLxStreet 11 Basketball Update', {
        body: 'New standings, news, or features are ready. Open the app and tap Update Now!',
        icon: './icons/icon-192.png',
        tag: 'cobl-app-update',
        data: { url: './index.html' }
      }).catch(() => {});
    }
  }

  function showUpdateToast(onUpdate, titleText, subText) {
    if (document.getElementById('coblUpdateBanner')) return;
    const toast = document.createElement('div');
    toast.id = 'coblUpdateBanner';
    toast.style.cssText = 'position:fixed;top:calc(12px + env(safe-area-inset-top, 0px));left:50%;transform:translateX(-50%);z-index:10002;width:min(92vw,420px);background:#06116b;color:#fff;padding:12px 14px;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:space-between;gap:10px;font-family:system-ui,sans-serif;font-size:13px;border:2px solid #facc15;';
    toast.innerHTML = '<div><strong style="color:#facc15;display:block;font-size:13px;">${titleText || "COBLxStreet 11 Basketball Update"}</strong><span style="font-size:12px;color:#e2e8f0;">${subText || "Tap Update Now to load the latest updates."}</span></div><div style="display:flex;align-items:center;gap:6px;flex-shrink:0;"><button type="button" id="coblDoUpdate" style="background:#facc15;color:#06116b;border:none;padding:7px 12px;border-radius:9px;font-weight:800;font-size:12px;cursor:pointer;">Update Now</button><button type="button" id="coblDismissUpdate" aria-label="Dismiss" style="background:rgba(255,255,255,0.12);color:#fff;border:none;width:26px;height:26px;border-radius:50%;font-weight:800;cursor:pointer;">&times;</button></div>';
    toast.querySelector('#coblDoUpdate').onclick = onUpdate;
    toast.querySelector('#coblDismissUpdate').onclick = () => toast.remove();
    document.body.appendChild(toast);
  }

  // 2. Inject Mobile-First CSS + Bottom Tab Bar
  const style = document.createElement('style');
  style.textContent = `
    @media (max-width: 820px) {
      body { padding-bottom: calc(74px + env(safe-area-inset-bottom, 0px)) !important; }
      #coblBottomTabs { display: flex !important; }
      #coblFloatingInstall { bottom: calc(82px + env(safe-area-inset-bottom, 0px)) !important; }
    }
    @media all and (display-mode: standalone) {
      body { padding-bottom: calc(74px + env(safe-area-inset-bottom, 0px)) !important; }
      #coblBottomTabs { display: flex !important; }
    }
    #coblBottomTabs {
      display: none;
      flex-direction: row !important;
      flex-wrap: nowrap !important;
      position: fixed !important;
      left: 0 !important; right: 0 !important; bottom: 0 !important; top: auto !important;
      width: 100% !important;
      height: auto !important;
      margin: 0 !important;
      z-index: 9990 !important;
      background: rgba(6, 17, 107, 0.97) !important;
      backdrop-filter: blur(10px);
      border-top: 1px solid rgba(255,255,255,0.16) !important;
      padding: 6px 4px calc(6px + env(safe-area-inset-bottom, 0px)) !important;
      justify-content: space-around !important;
      align-items: center !important;
      box-sizing: border-box !important;
      font-family: system-ui, -apple-system, sans-serif !important;
    }
    #coblBottomTabs a, #coblBottomTabs button {
      flex: 1 1 0 !important;
      min-width: 0 !important;
      width: auto !important;
      margin: 0 !important;
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 2px !important;
      color: rgba(255,255,255,0.76) !important;
      text-decoration: none !important;
      background: transparent !important;
      border: none !important;
      font-size: 10px !important;
      line-height: 1.1 !important;
      font-weight: 700 !important;
      padding: 4px 2px !important;
      cursor: pointer !important;
      white-space: nowrap !important;
    }
    #coblBottomTabs a.active { color: #facc15; }
    #coblBottomTabs svg { width: 20px; height: 20px; stroke: currentColor; fill: none; stroke-width: 2; }
  `;
  document.head.appendChild(style);

  function mountBottomTabs() {
    if (document.getElementById('coblBottomTabs')) return;
    const path = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    const tabs = [
      { href: 'index.html', label: 'Home', match: ['', 'index.html'], icon: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>' },
      { href: 'standings.html', label: 'Standings', match: ['standings.html'], icon: '<path d="M4 20V10m6 10V4m6 16v-7m4 7H2"/>' },
      { href: 'teams.html', label: 'Teams', match: ['teams.html'], icon: '<path d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z"/>' },
      { href: 'players.html', label: 'Players', match: ['players.html'], icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>' },
      { href: 'schedule.html', label: 'Schedule', match: ['schedule.html', 'results.html'], icon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>' }
    ];
    const nav = document.createElement('div');
    nav.setAttribute('role', 'navigation');
    nav.id = 'coblBottomTabs';
    nav.setAttribute('aria-label', 'Mobile App Navigation');
    nav.innerHTML = tabs.map((t) => {
      const active = t.match.includes(path) ? 'active' : '';
      return `<a href="${t.href}" class="${active}"><svg viewBox="0 0 24 24">${t.icon}</svg><span>${t.label}</span></a>`;
    }).join('') + `<button type="button" id="coblNotifTabBtn" aria-label="Alert Settings"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg><span>Alerts</span></button>`;
    document.body.appendChild(nav);
    document.getElementById('coblNotifTabBtn').addEventListener('click', openSettingsModal);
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
        <button type="button" id="coblCheckUpdateBtn" style="width:100%;padding:9px;border:1px solid rgba(250,204,21,0.5);border-radius:10px;background:rgba(250,204,21,0.12);color:#facc15;font-weight:800;cursor:pointer;margin-bottom:10px;font-size:13px;">Check for App Update</button><div id="coblUpdateStatus" style="font-size:11px;color:#94a3b8;text-align:center;">COBLxStreet 11 Basketball &middot; v1.0.3 &middot; Offline &amp; Auto-Sync Ready</div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#coblSetClose').onclick = () => modal.remove();
    const chkBtn = modal.querySelector('#coblCheckUpdateBtn');
    const stEl = modal.querySelector('#coblUpdateStatus');
    if (chkBtn) chkBtn.onclick = async () => {
      stEl.textContent = 'Checking for updates...';
      if (swRegRef) {
        await swRegRef.update().catch(() => {});
        if (swRegRef.waiting) {
          modal.remove();
          showUpdateToast(() => swRegRef.waiting.postMessage({ type: 'SKIP_WAITING' }));
          return;
        }
      }
      const foundSiteUpdate = await checkSiteOrNewsUpdate(true);
      if (foundSiteUpdate) { modal.remove(); return; }
      stEl.textContent = `You are on the latest version (${APP_VERSION}).`;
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

  // 5. Auto-check weekly League Report JSON for new updates
  async function checkWeeklyReportUpdate() {
    try {
      const res = await fetch(REPORT_URL, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const stamp = data.generated_at || data.updated_at || (data.week ? String(data.week) : '');
      if (!stamp) return;
      const prev = localStorage.getItem(LS_LAST_REPORT_KEY);
      if (prev && prev !== stamp && localStorage.getItem(LS_NOTIF_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        reg.showNotification('New COBL Weekly Report Live!', {
          body: 'Tap to read the latest Season 3 standings, leaders, and takeaways.',
          icon: './icons/icon-192.png',
          data: { url: './index.html#league-news' }
        });
      }
      localStorage.setItem(LS_LAST_REPORT_KEY, stamp);
    } catch (_) {}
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


  // 6. Automatic Website & League News Change Detector (no manual version bump needed)
  const LS_SITE_SIG = 'cobl_site_sig_v1';

  async function fetchSignature(url) {
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      if (!res.ok) return '';
      return res.headers.get('etag') || res.headers.get('last-modified') || res.headers.get('content-length') || '';
    } catch (_) {
      return '';
    }
  }

  async function checkSiteOrNewsUpdate(manual) {
    const [idxSig, repSig, statsSig] = await Promise.all([
      fetchSignature('./index.html'),
      fetchSignature('./data/league-report.json'),
      fetchSignature('./season-stats.json')
    ]);
    const combined = [idxSig, repSig, statsSig].join('|');
    if (!combined.replace(/\|/g, '')) return false;

    const prev = localStorage.getItem(LS_SITE_SIG);
    if (!prev) {
      localStorage.setItem(LS_SITE_SIG, combined);
      return false;
    }
    if (prev !== combined) {
      const doRefresh = () => {
        localStorage.setItem(LS_SITE_SIG, combined);
        window.location.reload();
      };
      showUpdateToast(doRefresh, 'COBLxStreet 11 Basketball Update', 'New league news, standings, or site updates are live.');
      if (localStorage.getItem(LS_NOTIF_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.ready.then((reg) => {
          reg.showNotification('COBLxStreet 11 Basketball Update', {
            body: 'New League News, stats, or website updates are now live!',
            icon: './icons/icon-192.png',
            tag: 'cobl-site-news-update',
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
    wireInstallButtons();
    if (isIOS && !isStandalone) showInstallBanner();
    checkWeeklyReportUpdate();
    checkSiteOrNewsUpdate(false);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkSiteOrNewsUpdate(false); });
    setInterval(() => checkSiteOrNewsUpdate(false), 3 * 60 * 1000);
  });
})();
