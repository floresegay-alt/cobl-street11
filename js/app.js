/* js/app.js — shared loader + Firebase RTDB auto-sync + standings */
const DATA_URL     = 'data/games.json';
const INCOMING_URL = 'data/incoming/index.json';
const ROOKIES_URL  = 'data/rookies.json';
const FB_GAMES_URL = 'https://cobl-street11-default-rtdb.asia-southeast1.firebasedatabase.app/games.json';

let _gamesPromise = null;

async function fetchJson(url, cacheMode = 'default', timeoutMs = 8000){
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, { cache: cacheMode, signal: ctrl ? ctrl.signal : undefined });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function _normTeamKey(s){
  return String(s || '')
    .toLowerCase()
    .replace(/^team\s+\d+\s*[-–—]\s*/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function _matchupKey(g){
  if (!g || !g.date || !g.home || !g.away) return '';
  const a = _normTeamKey(g.home);
  const b = _normTeamKey(g.away);
  if (!a || !b) return '';
  return [g.date, a < b ? a : b, a < b ? b : a].join('|');
}

function _adaptFirebaseEntry(key, raw, rookies){
  if (!raw || typeof raw !== 'object') return null;
  if (raw.status === 'unpublished' || raw.status === 'deleted') return null;
  const unwrapped = (raw.state && raw.state.teams) ? raw.state : raw;
  const isLiveSlot = key === 'livestats_current';
  const isGameOver = raw.status === 'final' || raw.gameOver === true || unwrapped.gameOver === true;
  if (isLiveSlot && !isGameOver) return null;

  if (unwrapped.teams && unwrapped.teams.A && unwrapped.teams.B && window.LiveStatsAdapter) {
    try {
      const adapted = window.LiveStatsAdapter.adapt(unwrapped, {
        rookies,
        meta: {
          id: raw.id || key,
          date: unwrapped.meta?.date || raw.date || new Date().toISOString().slice(0, 10),
          time: unwrapped.meta?.time || raw.time || '',
          venue: unwrapped.meta?.venue || raw.venue || 'Street 11 Court',
          season: unwrapped.meta?.season || raw.season || 3
        }
      });
      adapted.status = isGameOver ? 'final' : (raw.status || 'live');
      if (raw.forfeit || unwrapped.forfeit) adapted.forfeit = true;
      if (raw.defaultedTeam || unwrapped.defaultedTeam) adapted.defaultedTeam = raw.defaultedTeam || unwrapped.defaultedTeam;
      if (raw.winner || unwrapped.winner) adapted.winner = raw.winner || unwrapped.winner;
      return adapted;
    } catch (e) {
      console.warn('Bad Firebase export:', key, e.message);
      return null;
    }
  }

  if (raw.home && raw.away) {
    return Object.assign({ id: raw.id || key }, raw, {
      status: raw.status || (isGameOver ? 'final' : 'scheduled')
    });
  }
  return null;
}

async function loadGames(){
  if (_gamesPromise) return _gamesPromise;
  _gamesPromise = (async () => {
    const byId = new Map();
    const byMatchup = new Map();
    const putGame = (g) => {
      if (!g || !g.id) return;
      const mk = _matchupKey(g);
      if (mk && byMatchup.has(mk)) {
        const oldId = byMatchup.get(mk);
        if (oldId !== g.id) byId.delete(oldId);
      }
      byId.set(g.id, g);
      if (mk) byMatchup.set(mk, g.id);
    };

    const bucket = Math.floor(Date.now() / 60000);
    const [rookieRes, masterRes, manifestRes, fbRes] = await Promise.all([
      fetchJson(ROOKIES_URL, 'default').catch(() => null),
      fetchJson(`${DATA_URL}?v=${bucket}`, 'default').catch(() => null),
      fetchJson(`${INCOMING_URL}?v=${bucket}`, 'default').catch(() => null),
      fetchJson(`${FB_GAMES_URL}?t=${Date.now()}`, 'no-store', 4000).catch(() => null)
    ]);

    const rookies = (rookieRes && Array.isArray(rookieRes.rookies)) ? rookieRes.rookies : [];

    if (Array.isArray(masterRes)) {
      masterRes.forEach(g => putGame(g));
    }

    if (Array.isArray(manifestRes) && manifestRes.length) {
      const files = await Promise.all(
        manifestRes.map(f => fetchJson('data/incoming/' + f, 'default').catch(() => null))
      );
      for (const raw of files) {
        if (!raw) continue;
        try {
          const game = window.LiveStatsAdapter.adapt(raw, { rookies });
          putGame(game);
        } catch (e) {
          console.warn('Bad export:', e.message);
        }
      }
    }

    if (fbRes && typeof fbRes === 'object') {
      const entries = Array.isArray(fbRes)
        ? fbRes.map((v, idx) => [v?.id || String(idx), v])
        : Object.entries(fbRes);
      for (const [k, raw] of entries) {
        const g = _adaptFirebaseEntry(k, raw, rookies);
        if (g) putGame(g);
      }
    }

    return [...byId.values()];
  })();

  try {
    return await _gamesPromise;
  } catch (err) {
    _gamesPromise = null;
    throw err;
  }
}

function computeStandings(games){
  const table = {};
  games.filter(g => g.status === 'final').forEach(g => {
    const hs = Number(g.homeScore) || 0, as = Number(g.awayScore) || 0;
    const isForfeit = !!(g.forfeit || g.defaultedTeam);
    if (!isForfeit && hs === 0 && as === 0) return;
    for (const team of [g.home, g.away]) table[team] ??= { team, wins:0, losses:0, pf:0, pa:0, gp:0 };
    const homeWon = isForfeit && g.winner ? g.winner === g.home : (hs > as);
    const awayWon = isForfeit && g.winner ? g.winner === g.away : (as > hs);
    table[g.home].gp++; table[g.away].gp++;
    table[g.home].wins   += homeWon ? 1 : 0;
    table[g.home].losses += awayWon ? 1 : 0;
    table[g.away].wins   += awayWon ? 1 : 0;
    table[g.away].losses += homeWon ? 1 : 0;
    table[g.home].pf += hs; table[g.home].pa += as;
    table[g.away].pf += as; table[g.away].pa += hs;
  });
  return Object.values(table).map(t => ({
    ...t, diff: t.pf - t.pa, winPct: t.gp ? t.wins / t.gp : 0
  })).sort((a,b) => b.winPct - a.winPct || b.diff - a.diff || b.pf - a.pf);
}

function fmtDate(iso){
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { weekday:'long', month:'long', day:'numeric', year:'numeric' });
}
function esc(s){ return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }