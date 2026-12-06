/* js/tracker.js — COBL x Street 11 Privacy-Friendly Real-Time Visitor Tracker (Firebase Only) */
(function () {
  'use strict';

  // Uses your existing COBL x Street 11 Firebase Realtime Database
  const DB_URL = 'https://cobl-street11-default-rtdb.asia-southeast1.firebasedatabase.app';
  const ACTIVE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
  const DEDUPE_MS = 60 * 1000;            // Prevent duplicate page-view counting within 60s
  const HEARTBEAT_MS = 45 * 1000;         // Keep presence alive every 45s

  // 1. Bot Filtering: ignore common crawlers, previews, and headless browsers
  const ua = navigator.userAgent || '';
  if (/bot|crawl|spider|slurp|mediapartners|facebookexternalhit|whatsapp|telegram|lighthouse|pagespeed|headless|phantom|selenium|puppeteer|playwright/i.test(ua) || navigator.webdriver) {
    return;
  }

  // 2. GDPR-style Privacy Notice Banner (no raw IP, no names/emails stored)
  const CONSENT_KEY = 'cobl_privacy_ok';
  function showPrivacyBanner() {
    if (localStorage.getItem(CONSENT_KEY)) return;
    const bar = document.createElement('div');
    bar.id = 'coblPrivacyBanner';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Privacy notice');
    bar.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:720px;margin:0 auto;background:#0b1330;color:#fff;border:1px solid rgba(255,214,10,.45);border-radius:14px;padding:12px 16px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;font:500 13px/1.45 Inter,Arial,sans-serif;box-shadow:0 12px 30px rgba(0,0,0,.35)';
    bar.innerHTML = '<span>We use anonymous session counts and approximate city/country lookup to show live visitor stats. No raw IP addresses, names, or emails are stored.</span><button type="button" style="background:#ffd60a;color:#0b1330;border:0;border-radius:999px;padding:7px 16px;font-weight:800;cursor:pointer;font-size:12px">Got it</button>';
    bar.querySelector('button').addEventListener('click', function () {
      localStorage.setItem(CONSENT_KEY, '1');
      bar.remove();
    });
    document.body.appendChild(bar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showPrivacyBanner);
  else showPrivacyBanner();

  // 3. Random Anonymous Session ID & Unique Visitor ID
  function randId(prefix) {
    const arr = new Uint8Array(8);
    (window.crypto || window.msCrypto).getRandomValues(arr);
    return prefix + Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
  }
  let sessionId = sessionStorage.getItem('cobl_sid');
  if (!sessionId) { sessionId = randId('s_'); sessionStorage.setItem('cobl_sid', sessionId); }

  let visitorId = localStorage.getItem('cobl_vid');
  if (!visitorId) { visitorId = randId('v_'); localStorage.setItem('cobl_vid', visitorId); }

  // 4. Device & Browser Detection
  function getDeviceType() {
    if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(ua)) return 'tablet';
    if (/mobi|iphone|ipod|android.*mobile|blackberry|iemobile|opera mini/i.test(ua)) return 'mobile';
    return 'desktop';
  }
  function getBrowser() {
    if (/edg\//i.test(ua)) return 'Edge';
    if (/opr\//i.test(ua) || /opera/i.test(ua)) return 'Opera';
    if (/chrome|crios/i.test(ua)) return 'Chrome';
    if (/firefox|fxios/i.test(ua)) return 'Firefox';
    if (/safari/i.test(ua)) return 'Safari';
    return 'Other';
  }

  // 5. Approximate Country/City Lookup (raw IP is never saved or transmitted to Firebase)
  async function getApproxGeo() {
    const cached = sessionStorage.getItem('cobl_geo');
    if (cached) { try { return JSON.parse(cached); } catch {} }
    try {
      const r = await fetch('https://ipapi.co/json/', { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        const geo = {
          country: String(d.country_name || 'Unknown'),
          countryCode: String(d.country_code || ''),
          city: String(d.city || 'Unknown')
        };
        sessionStorage.setItem('cobl_geo', JSON.stringify(geo));
        return geo;
      }
    } catch {}
    return { country: 'Unknown', countryCode: '', city: 'Unknown' };
  }

  // 6. Date Keys (UTC / Local-safe buckets for Today, Week, Month, All-Time)
  function dateKeys(now) {
    const d = new Date(now);
    const day = d.toISOString().slice(0, 10); // YYYY-MM-DD
    const month = day.slice(0, 7);            // YYYY-MM
    const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    tmp.setUTCDate(tmp.getUTCDate() + 4 - (tmp.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
    const week = `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
    return { day, week, month };
  }

  // 7. Record Visit + Presence Heartbeat
  const pagePath = location.pathname.replace(/\/+$/, '') || '/';
  async function recordVisit() {
    const now = Date.now();
    const dedupeKey = 'cobl_last_' + pagePath;
    const lastHit = Number(sessionStorage.getItem(dedupeKey) || 0);
    const geo = await getApproxGeo();
    const { day, week, month } = dateKeys(now);

    // Update live presence (5-min active window)
    fetch(`${DB_URL}/analytics/active/${encodeURIComponent(sessionId)}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ts: now,
        page: pagePath,
        country: geo.country,
        city: geo.city,
        device: getDeviceType(),
        browser: getBrowser()
      })
    }).catch(() => {});

    // Skip duplicate pageview write if same page hit within 60s
    if (now - lastHit < DEDUPE_MS) return;
    sessionStorage.setItem(dedupeKey, String(now));

    const visit = {
      ts: now,
      iso: new Date(now).toISOString(),
      day,
      week,
      month,
      page: pagePath,
      referrer: document.referrer ? (() => { try { return new URL(document.referrer).hostname; } catch { return 'direct'; } })() : 'direct',
      country: geo.country,
      countryCode: geo.countryCode,
      city: geo.city,
      device: getDeviceType(),
      browser: getBrowser(),
      sessionId,
      visitorId
    };

    fetch(`${DB_URL}/analytics/visits.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(visit)
    }).catch(() => {});
  }

  recordVisit();
  setInterval(() => {
    const now = Date.now();
    fetch(`${DB_URL}/analytics/active/${encodeURIComponent(sessionId)}/ts.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(now)
    }).catch(() => {});
  }, HEARTBEAT_MS);

  // 8. Real-Time Live Counter Widget (updates automatically without page refresh)
  function mountLiveCounter() {
    const targets = document.querySelectorAll('[data-live-visitors]');
    if (!targets.length) return;

    function updateText(count) {
      targets.forEach(el => {
        el.textContent = `${count} online now`;
      });
    }

    function countActive(obj) {
      if (!obj || typeof obj !== 'object') return 0;
      const cutoff = Date.now() - ACTIVE_WINDOW_MS;
      return Object.values(obj).filter(v => v && Number(v.ts) >= cutoff).length;
    }

    let activeMap = {};
    if (typeof EventSource !== 'undefined') {
      const es = new EventSource(`${DB_URL}/analytics/active.json`);
      const apply = (path, data) => {
        if (path === '/') activeMap = data || {};
        else {
          const seg = path.split('/').filter(Boolean);
          if (seg.length === 1) {
            if (data === null) delete activeMap[seg[0]];
            else activeMap[seg[0]] = data;
          } else if (seg.length === 2 && activeMap[seg[0]]) {
            activeMap[seg[0]][seg[1]] = data;
          }
        }
        updateText(countActive(activeMap));
      };
      es.addEventListener('put', e => { const m = JSON.parse(e.data); apply(m.path, m.data); });
      es.addEventListener('patch', e => { const m = JSON.parse(e.data); Object.entries(m.data || {}).forEach(([k, v]) => apply('/' + k, v)); });
    }
    setInterval(() => updateText(countActive(activeMap)), 15000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountLiveCounter);
  else mountLiveCounter();
})();
