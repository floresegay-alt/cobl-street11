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

  function applyConfig(cfg){
    if (!cfg || typeof cfg !== 'object') return;
    window.__coblSiteConfig = cfg;
    if (typeof window.__coblOnSiteConfig === 'function') {
      try { window.__coblOnSiteConfig(cfg); } catch {}
    }
    const teamMap = cfg.teamNames || {};
    const seasonLabel = cfg.seasonLabel && String(cfg.seasonLabel).trim();

    const replacements = [];
    Object.keys(teamMap).forEach(orig => {
      const next = String(teamMap[orig] || '').trim();
      if (next && next !== orig) replacements.push([orig, next]);
    });
    if (seasonLabel && seasonLabel !== 'Season 3') {
      replacements.push(['Season 3', seasonLabel]);
      const m = seasonLabel.match(/\d+/);
      if (m) replacements.push(['SEASON 3', seasonLabel.toUpperCase()]);
    }
    if (!replacements.length) return;

    const walk = (root) => {
      if (!root) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        const p = node.parentNode && node.parentNode.tagName;
        if (p === 'SCRIPT' || p === 'STYLE' || p === 'INPUT' || p === 'TEXTAREA' || p === 'OPTION') continue;
        let txt = node.nodeValue;
        let changed = false;
        for (const [a, b] of replacements) {
          if (txt.includes(a)) {
            txt = txt.split(a).join(b);
            changed = true;
          }
        }
        if (changed) node.nodeValue = txt;
      }
    };

    const run = () => walk(document.body);
    if (document.body) run();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
    setTimeout(run, 600);
    setTimeout(run, 1600);
  }

  window.__coblApplySiteConfig = applyConfig;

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