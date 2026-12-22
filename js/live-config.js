(function(){
  const CACHE_KEY = 'cobl_site_config_v1';
  const REST_URL = 'https://firestore.googleapis.com/v1/projects/cobl-street11/databases/(default)/documents/siteSettings/config';

  function parseFsVal(v){
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return v.booleanValue;
    if ('arrayValue' in v) {
      const vals = (v.arrayValue && v.arrayValue.values) || [];
      return vals.map(parseFsVal);
    }
    if ('mapValue' in v) {
      const out = {};
      const fields = (v.mapValue && v.mapValue.fields) || {};
      Object.keys(fields).forEach(k => { out[k] = parseFsVal(fields[k]); });
      return out;
    }
    return null;
  }

  function stripPrefix(s){
    return String(s || '').replace(/^Team\s+\d+\s*[-–—]\s*/i, '').trim();
  }

  function escRe(s){
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  const DEFAULT_TEAM_NAMES = { 'Team 1 - Green': 'Team 1 - Green Hoopers', 'Team 5 - Orange': 'Team 5 - Orange Street' };
  function buildReplacements(cfg){
    const teamMap = Object.assign({}, DEFAULT_TEAM_NAMES, (cfg && cfg.teamNames) || {});
    const seasonLabel = cfg && cfg.seasonLabel && String(cfg.seasonLabel).trim();
    const fullPairs = [];
    const shortPairs = [];

    Object.keys(teamMap).forEach(orig => {
      const next = String(teamMap[orig] || '').trim();
      if (!next || next === orig) return;
      fullPairs.push([orig, next]);
      const shortOrig = stripPrefix(orig);
      const shortNext = stripPrefix(next);
      if (shortOrig && shortNext && shortOrig !== shortNext && shortOrig.length >= 3) {
        shortPairs.push([shortOrig, shortNext, new RegExp('\\b' + escRe(shortOrig) + '\\b', 'g')]);
      }
    });

    if (seasonLabel && seasonLabel !== 'Season 3') {
      fullPairs.push(['Season 3', seasonLabel]);
      const m = seasonLabel.match(/\d+/);
      if (m) fullPairs.push(['SEASON 3', seasonLabel.toUpperCase()]);
    }
    return { fullPairs, shortPairs };
  }

  function replaceAvoidingTarget(txt, a, b, re){
    if (!txt) return txt;
    if (b.toLowerCase().includes(a.toLowerCase())) {
      const guard = new RegExp(escRe(b), 'gi');
      const kept = [];
      const masked = txt.replace(guard, (m) => {
        kept.push(m);
        return '\u0000COBLKEEP' + (kept.length - 1) + '\u0000';
      });
      const replaced = re ? masked.replace(re, b) : masked.split(a).join(b);
      return replaced.replace(/\u0000COBLKEEP(\d+)\u0000/g, (_, idx) => kept[Number(idx)]);
    }
    return re ? txt.replace(re, b) : txt.split(a).join(b);
  }

  function replaceText(txt, fullPairs, shortPairs){
    let out = txt;
    let changed = false;
    for (const [a, b] of fullPairs) {
      if (out.includes(a)) {
        const next = replaceAvoidingTarget(out, a, b, null);
        if (next !== out) {
          out = next;
          changed = true;
        }
      }
    }
    for (const [a, b, re] of shortPairs) {
      if (out.includes(a)) {
        re.lastIndex = 0;
        const next = replaceAvoidingTarget(out, a, b, re);
        if (next !== out) {
          out = next;
          changed = true;
        }
      }
    }
    return changed ? out : null;
  }

  function applyConfig(cfg){
    if (!cfg || typeof cfg !== 'object') return;
    window.__coblLastCfg = cfg;
    window.__coblSiteConfig = cfg;
    if (typeof window.__coblOnSiteConfig === 'function') {
      try { window.__coblOnSiteConfig(cfg); } catch {}
    }
    const { fullPairs, shortPairs } = buildReplacements(cfg);
    if (!fullPairs.length && !shortPairs.length) return;

    const walk = (root) => {
      if (!root) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        const p = node.parentNode && node.parentNode.tagName;
        if (p === 'SCRIPT' || p === 'STYLE' || p === 'INPUT' || p === 'TEXTAREA') continue;
        const nextVal = replaceText(node.nodeValue, fullPairs, shortPairs);
        if (nextVal !== null) node.nodeValue = nextVal;
      }
    };

    let mutPaused = false;
    const run = () => {
      if (!document.body) return;
      mutPaused = true;
      try { walk(document.body); } finally { mutPaused = false; }
    };
    if (document.body) run();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
    setTimeout(run, 600);
    setTimeout(run, 1600);
    if (typeof MutationObserver === 'function' && !window.__coblLiveConfigObserver) {
      let mutTimer = null;
      const startObs = () => {
        if (!document.body || window.__coblLiveConfigObserver) return;
        const obs = new MutationObserver(() => {
          if (mutPaused) return;
          clearTimeout(mutTimer);
          mutTimer = setTimeout(() => {
            if (window.__coblLastCfg !== undefined) applyConfig(window.__coblLastCfg);
          }, 80);
        });
        obs.observe(document.body, { childList: true, subtree: true });
        window.__coblLiveConfigObserver = obs;
      };
      if (document.body) startObs();
      else document.addEventListener('DOMContentLoaded', startObs);
    }
  }

  window.__coblApplySiteConfig = applyConfig;
  applyConfig({});

  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) applyConfig(JSON.parse(raw));
  } catch {}

  fetch(REST_URL, { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(doc => {
      if (!doc || !doc.fields) return;
      const cfg = {};
      Object.keys(doc.fields).forEach(k => { cfg[k] = parseFsVal(doc.fields[k]); });
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cfg)); } catch {}
      applyConfig(cfg);
    })
    .catch(() => {});
})();
