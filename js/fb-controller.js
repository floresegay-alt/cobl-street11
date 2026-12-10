/**
 * COBL x Street 11 — Zero-Install Controller Script (Firebase RTDB)
 * Runs on iPhone Safari & Samsung Chrome with zero Node.js server required.
 * Includes Wake Lock, haptics, undo/redo, PIN lock, roster, and CSV/PDF export.
 */
(function () {
  'use strict';

  const {
    formatClock,
    formatShotClock,
    formatPeriod,
    escapeHtml,
    COBL_TEAMS,
    matchCoblTeam
  } = window.COBLCommon;

  const {
    createDefaultState,
    saveRoomState,
    loadRoomOnce,
    subscribeRoom
  } = window.COBLFirebaseSync;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const HISTORY_KEY = 'cobl_fb_game_history_v1';
  const params = new URLSearchParams(window.location.search);
  let roomCode = (params.get('room') || localStorage.getItem('cobl_fb_ctrl_room') || '').replace(/\D/g, '').slice(0, 6);
  let pin = localStorage.getItem('cobl_fb_ctrl_pin_' + roomCode) || '';
  let currentState = null;
  let unsub = null;
  let undoStack = [];
  let redoStack = [];
  let localTickTimer = null;

  // Wake Lock API
  let wakeLock = null;
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch (_) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestWakeLock();
  });
  window.addEventListener('touchstart', () => { if (!wakeLock) requestWakeLock(); }, { once: true, passive: true });

  function haptic(ms = 18) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }

  // Tabs
  document.querySelectorAll('.ctrl-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      haptic(10);
      document.querySelectorAll('.ctrl-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.tab;
      document.querySelectorAll('.ctrl-tab-pane').forEach((p) => p.classList.toggle('hide', p.id !== target));
    });
  });

  const statusEl = document.getElementById('ctrlStatus');
  const statusTxt = document.getElementById('ctrlStatusText');
  const joinCard = document.getElementById('ctrlJoinCard');
  const joinMsg = document.getElementById('ctrlJoinMsg');

  function setStatus(online, text) {
    statusEl.classList.toggle('online', online);
    statusTxt.textContent = text;
  }

  function pushUndo() {
    if (!currentState) return;
    undoStack.push(JSON.stringify({ home: currentState.home, away: currentState.away, clock: currentState.clock }));
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function syncClockSnapshot() {
    if (!currentState || !currentState.clock) return;
    const clk = currentState.clock;
    if (clk.running && clk.syncedAt) {
      const elapsed = Math.max(0, Math.floor((Date.now() - clk.syncedAt) / 100));
      clk.tenths = Math.max(0, (Number(clk.tenths) || 0) - elapsed);
    }
    if (clk.shotRunning && clk.syncedAt) {
      const sElapsed = Math.max(0, Math.floor((Date.now() - clk.syncedAt) / 100));
      clk.shotTenths = Math.max(0, (Number(clk.shotTenths) || 0) - sElapsed);
    }
    clk.syncedAt = Date.now();
  }

  async function commitState(recordUndo = false) {
    if (!currentState || !roomCode) return;
    if (recordUndo) pushUndo();
    currentState.clock.syncedAt = Date.now();
    renderState(currentState);
    try {
      await saveRoomState(roomCode, currentState);
    } catch (_) {}
  }

  function isAuthorized(st) {
    if (!st || !st.pinEnabled || !st.pin) return true;
    return String(pin || '') === String(st.pin);
  }

  async function joinRoom(codeOverride, pinOverride) {
    const code = String(codeOverride || roomCode || '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      joinCard.classList.remove('hide');
      return;
    }
    roomCode = code;
    if (pinOverride !== undefined) pin = pinOverride;
    localStorage.setItem('cobl_fb_ctrl_room', roomCode);
    localStorage.setItem('cobl_fb_ctrl_pin_' + roomCode, pin);

    document.getElementById('ctrlHeaderRoom').textContent = roomCode;
    document.getElementById('ctrlRoomInput').value = roomCode;

    if (unsub) unsub();
    let st = await loadRoomOnce(roomCode);
    if (!st) {
      st = createDefaultState(roomCode);
      await saveRoomState(roomCode, st).catch(() => {});
    }

    if (!isAuthorized(st)) {
      joinCard.classList.remove('hide');
      joinMsg.textContent = 'Room is PIN-protected. Enter the controller PIN.';
    } else {
      joinCard.classList.add('hide');
      joinMsg.textContent = '';
      requestWakeLock();
    }

    renderState(st);
    unsub = subscribeRoom(
      roomCode,
      (remote) => {
        if (!currentState || (remote.updatedAt || 0) >= (currentState.updatedAt || 0)) {
          renderState(remote);
        }
      },
      (online) => setStatus(online, online ? 'Connected' : 'Reconnecting…')
    );
  }

  document.getElementById('ctrlJoinBtn').addEventListener('click', () => {
    const code = document.getElementById('ctrlRoomInput').value.trim();
    const p = document.getElementById('ctrlPinInput').value.trim();
    if (code.replace(/\D/g, '').length !== 6) {
      joinMsg.textContent = 'Please enter a valid 6-digit room code.';
      return;
    }
    joinRoom(code, p);
  });

  document.getElementById('ctrlSwitchRoomBtn').addEventListener('click', () => {
    joinCard.classList.toggle('hide');
  });

  function renderClocks() {
    if (!currentState) return;
    const clk = currentState.clock || {};
    const cfg = currentState.settings || {};
    const elapsed = clk.running && clk.syncedAt ? Math.max(0, Math.floor((Date.now() - clk.syncedAt) / 100)) : 0;
    const tenths = Math.max(0, (Number(clk.tenths) || 0) - elapsed);
    const sElapsed = clk.shotRunning && clk.syncedAt ? Math.max(0, Math.floor((Date.now() - clk.syncedAt) / 100)) : 0;
    const shotTenths = Math.max(0, (Number(clk.shotTenths) || 0) - sElapsed);

    document.getElementById('ctrlClockVal').textContent = formatClock(tenths);
    document.getElementById('ctrlShotVal').textContent = cfg.shotClockEnabled === false ? 'OFF' : formatShotClock(shotTenths);
    document.getElementById('ctrlPeriodLbl').textContent = formatPeriod(clk.period);

    const clkBtn = document.getElementById('ctrlClockToggleBtn');
    clkBtn.textContent = clk.running ? 'Pause Clock' : 'Start Clock';
    clkBtn.classList.toggle('btn-green', !clk.running);
    clkBtn.classList.toggle('btn-red', clk.running);

    document.getElementById('ctrlPossBtn').textContent = `Poss: ${clk.possession === 'away' ? 'AWAY ▶' : '◀ HOME'}`;

    // Auto-stop at 0
    if (clk.running && tenths === 0) {
      clk.tenths = 0;
      clk.running = false;
      clk.shotRunning = false;
      clk.shotTenths = shotTenths;
      commitState(false);
    }
  }

  function renderScorerSelect(selId, players) {
    const sel = document.getElementById(selId);
    const prev = sel.value;
    sel.innerHTML = '<option value="">Team Points (No Player)</option>' +
      (players || []).map((p, i) => `<option value="${i}">#${escapeHtml(p.number)} ${escapeHtml(p.name)} (${p.pts || 0})</option>`).join('');
    if (prev !== '' && players[Number(prev)]) sel.value = prev;
  }

  function renderRoster(listId, side, players) {
    const el = document.getElementById(listId);
    el.innerHTML = (players || []).map((p, idx) => `
      <div class="roster-row">
        <input type="text" value="${escapeHtml(p.number)}" data-r-side="${side}" data-r-idx="${idx}" data-r-field="number" maxlength="3" placeholder="#" />
        <input type="text" value="${escapeHtml(p.name)}" data-r-side="${side}" data-r-idx="${idx}" data-r-field="name" maxlength="24" placeholder="Name" />
        <span style="font-size:12px;font-weight:800;color:#ffd60a;">${p.pts || 0}P</span>
        <button type="button" class="btn btn-ghost btn-sm" data-pf-side="${side}" data-pf-idx="${idx}" data-pf-delta="-1">-F</button>
        <button type="button" class="btn btn-red btn-sm" data-pf-side="${side}" data-pf-idx="${idx}" data-pf-delta="1">${p.fouls || 0}F+</button>
      </div>
    `).join('');

    el.querySelectorAll('input[data-r-side]').forEach((inp) => {
      inp.addEventListener('change', () => {
        if (!requireAuth()) return;
        const s = inp.dataset.rSide;
        const i = Number(inp.dataset.rIdx);
        currentState[s].players[i][inp.dataset.rField] = inp.value;
        commitState(false);
      });
    });

    el.querySelectorAll('button[data-pf-side]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!requireAuth()) return;
        haptic(18);
        const s = btn.dataset.pfSide;
        const i = Number(btn.dataset.pfIdx);
        const delta = Number(btn.dataset.pfDelta);
        const pl = currentState[s].players[i];
        if (!pl) return;
        pushUndo();
        const maxF = currentState.settings.foulLimit || 5;
        pl.fouls = Math.max(0, Math.min(maxF, (pl.fouls || 0) + delta));
        if (delta > 0) currentState[s].fouls = Math.max(0, (currentState[s].fouls || 0) + delta);
        commitState(false);
      });
    });
  }

  function renderState(st) {
    currentState = st;
    const cfg = st.settings || {};
    renderClocks();

    document.getElementById('ctrlHomeName').textContent = st.home.name;
    document.getElementById('ctrlHomeScore').textContent = st.home.score;
    document.getElementById('ctrlAwayName').textContent = st.away.name;
    document.getElementById('ctrlAwayScore').textContent = st.away.score;

    document.getElementById('ctrlFoulsHomeTitle').textContent = `${st.home.name} Fouls & TO`;
    document.getElementById('ctrlFoulsAwayTitle').textContent = `${st.away.name} Fouls & TO`;
    document.getElementById('ctrlHomeFoulsVal').textContent = st.home.fouls;
    document.getElementById('ctrlAwayFoulsVal').textContent = st.away.fouls;
    document.getElementById('ctrlHomeToVal').textContent = st.home.timeouts;
    document.getElementById('ctrlAwayToVal').textContent = st.away.timeouts;
    const hfm = document.getElementById('ctrlHomeFoulsMain'); if (hfm) hfm.textContent = st.home.fouls;
    const afm = document.getElementById('ctrlAwayFoulsMain'); if (afm) afm.textContent = st.away.fouls;
    const htm = document.getElementById('ctrlHomeToMain'); if (htm) htm.textContent = st.home.timeouts;
    const atm = document.getElementById('ctrlAwayToMain'); if (atm) atm.textContent = st.away.timeouts;

    document.getElementById('ctrlUndoBtn').disabled = !undoStack.length;
    document.getElementById('ctrlRedoBtn').disabled = !redoStack.length;

    renderScorerSelect('ctrlHomeScorerSel', st.home.players);
    renderScorerSelect('ctrlAwayScorerSel', st.away.players);
    renderRoster('ctrlHomeRosterList', 'home', st.home.players);
    renderRoster('ctrlAwayRosterList', 'away', st.away.players);

    const setIfIdle = (id, val) => {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) el.value = val;
    };
    setIfIdle('ctrlHomeNameInp', st.home.name);
    setIfIdle('ctrlHomeColorInp', st.home.color || '#2563eb');
    setIfIdle('ctrlAwayNameInp', st.away.name);
    setIfIdle('ctrlAwayColorInp', st.away.color || '#dc2626');
    setIfIdle('ctrlThemeSel', cfg.theme || 'dark');
    setIfIdle('ctrlFontSel', cfg.fontStyle || 'anton');
    setIfIdle('ctrlQtrCustomInp', cfg.quarterMinutes || 10);
    setIfIdle('ctrlTimeoutLimitInp', cfg.timeoutsPerHalf || 3);
    setIfIdle('ctrlFoulLimitSel', String(cfg.foulLimit || 5));
    setIfIdle('ctrlShotSecInp', cfg.shotClockSeconds || 24);
    setIfIdle('ctrlShotEnabledSel', cfg.shotClockEnabled === false ? '0' : '1');
    setIfIdle('ctrlSoundSel', cfg.soundEnabled === false ? '0' : '1');
  }

  function requireAuth() {
    if (!currentState) return false;
    if (!isAuthorized(currentState)) {
      joinCard.classList.remove('hide');
      joinMsg.textContent = 'Room is PIN-protected. Enter the controller PIN.';
      return false;
    }
    return true;
  }

  // Score buttons
  document.querySelectorAll('button[data-score]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!requireAuth()) return;
      haptic(18);
      pushUndo();
      const side = btn.dataset.score;
      const delta = Number(btn.dataset.delta);
      currentState[side].score = Math.max(0, (currentState[side].score || 0) + delta);
      const sel = document.getElementById(side === 'home' ? 'ctrlHomeScorerSel' : 'ctrlAwayScorerSel');
      if (sel.value !== '' && currentState[side].players[Number(sel.value)]) {
        const pl = currentState[side].players[Number(sel.value)];
        pl.pts = Math.max(0, (pl.pts || 0) + delta);
      }
      commitState(false);
    });
  });

  // Fouls & Timeouts
  document.querySelectorAll('button[data-foul]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!requireAuth()) return;
      haptic(18);
      pushUndo();
      const side = btn.dataset.foul;
      currentState[side].fouls = Math.max(0, (currentState[side].fouls || 0) + Number(btn.dataset.delta));
      commitState(false);
    });
  });
  document.querySelectorAll('button[data-to]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!requireAuth()) return;
      haptic(18);
      pushUndo();
      const side = btn.dataset.to;
      const maxTo = currentState.settings.timeoutsPerHalf || 5;
      currentState[side].timeouts = Math.max(0, Math.min(maxTo, (currentState[side].timeouts || 0) + Number(btn.dataset.delta)));
      commitState(false);
    });
  });

  // Clocks
  document.getElementById('ctrlClockToggleBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(20);
    syncClockSnapshot();
    if (currentState.clock.tenths <= 0) return;
    currentState.clock.running = !currentState.clock.running;
    if (currentState.settings.shotClockEnabled !== false) {
      currentState.clock.shotRunning = currentState.clock.running && currentState.clock.shotTenths > 0;
    }
    commitState(false);
  });

  document.getElementById('ctrlClockMinus1Btn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(15);
    syncClockSnapshot();
    currentState.clock.tenths = Math.max(0, currentState.clock.tenths - 10);
    commitState(false);
  });
  document.getElementById('ctrlClockPlus1Btn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(15);
    syncClockSnapshot();
    currentState.clock.tenths += 10;
    commitState(false);
  });
  document.querySelectorAll('button[data-clock-adj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!requireAuth()) return;
      haptic(15);
      syncClockSnapshot();
      currentState.clock.tenths = Math.max(0, (currentState.clock.tenths || 0) + Number(btn.dataset.clockAdj));
      commitState(false);
    });
  });
  document.getElementById('ctrlClockResetBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(20);
    currentState.clock.running = false;
    currentState.clock.shotRunning = false;
    const mins = currentState.clock.period > 4 ? currentState.settings.otMinutes : currentState.settings.quarterMinutes;
    currentState.clock.tenths = Math.round((Number(mins) || 10) * 600);
    currentState.clock.shotTenths = Math.round((Number(currentState.settings.shotClockSeconds) || 24) * 10);
    commitState(false);
  });

  document.getElementById('ctrlSetClockBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    const raw = document.getElementById('ctrlSetClockInput').value.trim();
    const m = raw.match(/^(\d{1,2}):(\d{1,2})(?:\.(\d))?$/);
    let tenths = 0;
    if (m) tenths = Number(m[1]) * 600 + Number(m[2]) * 10 + Number(m[3] || 0);
    else if (/^\d+(?:\.\d)?$/.test(raw)) tenths = Math.round(Number(raw) * 10);
    else return;
    currentState.clock.running = false;
    currentState.clock.tenths = Math.max(0, tenths);
    commitState(false);
  });

  document.getElementById('ctrlShotToggleBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(18);
    syncClockSnapshot();
    if (currentState.clock.shotTenths <= 0) return;
    currentState.clock.shotRunning = !currentState.clock.shotRunning;
    commitState(false);
  });
  document.getElementById('ctrlShot24Btn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(18);
    syncClockSnapshot();
    currentState.clock.shotTenths = (currentState.settings.shotClockSeconds || 24) * 10;
    if (currentState.clock.running) currentState.clock.shotRunning = true;
    commitState(false);
  });
  document.getElementById('ctrlShot14Btn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(18);
    syncClockSnapshot();
    currentState.clock.shotTenths = (currentState.settings.shotClockReset14 || 14) * 10;
    if (currentState.clock.running) currentState.clock.shotRunning = true;
    commitState(false);
  });

  document.getElementById('ctrlPrevPeriodBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(18);
    pushUndo();
    currentState.clock.period = Math.max(1, (currentState.clock.period || 1) - 1);
    currentState.clock.running = false;
    currentState.clock.shotRunning = false;
    const mins = currentState.clock.period > 4 ? currentState.settings.otMinutes : currentState.settings.quarterMinutes;
    currentState.clock.tenths = Math.round((Number(mins) || 10) * 600);
    commitState(false);
  });
  document.getElementById('ctrlNextPeriodBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(18);
    pushUndo();
    currentState.clock.period = (currentState.clock.period || 1) + 1;
    currentState.clock.running = false;
    currentState.clock.shotRunning = false;
    const mins = currentState.clock.period > 4 ? currentState.settings.otMinutes : currentState.settings.quarterMinutes;
    currentState.clock.tenths = Math.round((Number(mins) || 10) * 600);
    currentState.home.fouls = 0;
    currentState.away.fouls = 0;
    commitState(false);
  });
  document.getElementById('ctrlPossBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(15);
    currentState.clock.possession = currentState.clock.possession === 'home' ? 'away' : 'home';
    commitState(false);
  });

  document.getElementById('ctrlUndoBtn').addEventListener('click', () => {
    if (!requireAuth() || !undoStack.length) return;
    haptic(15);
    redoStack.push(JSON.stringify({ home: currentState.home, away: currentState.away, clock: currentState.clock }));
    const prev = JSON.parse(undoStack.pop());
    currentState.home = prev.home;
    currentState.away = prev.away;
    currentState.clock = prev.clock;
    commitState(false);
  });
  document.getElementById('ctrlRedoBtn').addEventListener('click', () => {
    if (!requireAuth() || !redoStack.length) return;
    haptic(15);
    undoStack.push(JSON.stringify({ home: currentState.home, away: currentState.away, clock: currentState.clock }));
    const nxt = JSON.parse(redoStack.pop());
    currentState.home = nxt.home;
    currentState.away = nxt.away;
    currentState.clock = nxt.clock;
    commitState(false);
  });
  document.getElementById('ctrlBuzzerBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(35);
    currentState.buzzerSeq = (currentState.buzzerSeq || 0) + 1;
    commitState(false);
  });
  document.getElementById('ctrlSwapBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    haptic(18);
    pushUndo();
    const tmp = currentState.home;
    currentState.home = currentState.away;
    currentState.away = tmp;
    currentState.clock.possession = currentState.clock.possession === 'home' ? 'away' : 'home';
    commitState(false);
  });
  document.getElementById('ctrlResetGameBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    if (!confirm('Reset scores, fouls, timeouts, and clock for a new game?')) return;
    haptic(25);
    pushUndo();
    const fresh = createDefaultState(roomCode);
    fresh.settings = currentState.settings;
    fresh.pin = currentState.pin;
    fresh.pinEnabled = currentState.pinEnabled;
    fresh.home.name = currentState.home.name;
    fresh.home.color = currentState.home.color;
    fresh.home.logo = currentState.home.logo;
    fresh.home.timeouts = currentState.settings.timeoutsPerHalf;
    fresh.home.players = currentState.home.players.map((pl) => ({ ...pl, pts: 0, fouls: 0 }));
    fresh.away.name = currentState.away.name;
    fresh.away.color = currentState.away.color;
    fresh.away.logo = currentState.away.logo;
    fresh.away.timeouts = currentState.settings.timeoutsPerHalf;
    fresh.away.players = currentState.away.players.map((pl) => ({ ...pl, pts: 0, fouls: 0 }));
    fresh.clock.tenths = Math.round((Number(currentState.settings.quarterMinutes) || 10) * 600);
    fresh.clock.shotTenths = Math.round((Number(currentState.settings.shotClockSeconds) || 24) * 10);
    currentState = fresh;
    commitState(false);
  });

  // Roster Add
  ['home', 'away'].forEach((side) => {
    const btnId = side === 'home' ? 'ctrlAddHomePlayerBtn' : 'ctrlAddAwayPlayerBtn';
    document.getElementById(btnId).addEventListener('click', () => {
      if (!requireAuth()) return;
      currentState[side].players.push({ number: String(currentState[side].players.length + 10), name: 'New Player', pts: 0, fouls: 0 });
      commitState(false);
    });
  });

  function readCompressedLogo(fileInput) {
    return new Promise((resolve) => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = 140;
          const sc = Math.min(1, max / img.width, max / img.height);
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * sc));
          c.height = Math.max(1, Math.round(img.height * sc));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/png'));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }


  // Populate COBL team autocomplete list
  const teamsDatalist = document.getElementById('coblTeamsDatalist');
  if (teamsDatalist && Array.isArray(COBL_TEAMS)) {
    teamsDatalist.innerHTML = COBL_TEAMS.map((t) => `<option value="${escapeHtml(t.name)}"></option>`).join('');
  }

  function applyTeamNameAndAutoLogo(side, rawName) {
    if (!currentState || !currentState[side]) return;
    const clean = String(rawName || '').trim().slice(0, 28) || (side === 'home' ? 'HOME' : 'AWAY');
    currentState[side].name = clean;
    const matched = matchCoblTeam(clean);
    const curLogo = String(currentState[side].logo || '');
    const isCustomUploaded = curLogo.startsWith('data:image/');
    if (matched) {
      if (!isCustomUploaded) currentState[side].logo = matched.logo;
      currentState[side].color = matched.hex;
      const colorInp = document.getElementById(side === 'home' ? 'ctrlHomeColorInp' : 'ctrlAwayColorInp');
      if (colorInp) colorInp.value = matched.hex;
    } else if (!isCustomUploaded) {
      currentState[side].logo = '';
    }
  }

  ['home', 'away'].forEach((side) => {
    const inp = document.getElementById(side === 'home' ? 'ctrlHomeNameInp' : 'ctrlAwayNameInp');
    if (!inp) return;
    let timer = null;
    const syncTypedName = () => {
      if (!requireAuth()) return;
      applyTeamNameAndAutoLogo(side, inp.value);
      commitState(false);
    };
    inp.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(syncTypedName, 250);
    });
    inp.addEventListener('change', () => {
      clearTimeout(timer);
      syncTypedName();
    });
  });

  document.getElementById('ctrlSaveHomeBtn').addEventListener('click', async () => {
    if (!requireAuth()) return;
    const logo = await readCompressedLogo(document.getElementById('ctrlHomeLogoFile'));
    applyTeamNameAndAutoLogo('home', document.getElementById('ctrlHomeNameInp').value);
    currentState.home.color = document.getElementById('ctrlHomeColorInp').value;
    if (logo) currentState.home.logo = logo;
    commitState(false);
  });

  document.getElementById('ctrlSaveAwayBtn').addEventListener('click', async () => {
    if (!requireAuth()) return;
    const logo = await readCompressedLogo(document.getElementById('ctrlAwayLogoFile'));
    applyTeamNameAndAutoLogo('away', document.getElementById('ctrlAwayNameInp').value);
    currentState.away.color = document.getElementById('ctrlAwayColorInp').value;
    if (logo) currentState.away.logo = logo;
    commitState(false);
  });

  document.getElementById('ctrlThemeSel').addEventListener('change', (e) => {
    if (!requireAuth()) return;
    currentState.settings.theme = e.target.value;
    commitState(false);
  });
  document.getElementById('ctrlFontSel').addEventListener('change', (e) => {
    if (!requireAuth()) return;
    currentState.settings.fontStyle = e.target.value;
    commitState(false);
  });

  document.getElementById('ctrlQtrPresetSel').addEventListener('change', (e) => {
    if (e.target.value !== 'custom') document.getElementById('ctrlQtrCustomInp').value = e.target.value;
  });
  document.getElementById('ctrlSaveSettingsBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    Object.assign(currentState.settings, {
      quarterMinutes: Number(document.getElementById('ctrlQtrCustomInp').value) || 10,
      timeoutsPerHalf: Number(document.getElementById('ctrlTimeoutLimitInp').value) || 3,
      foulLimit: Number(document.getElementById('ctrlFoulLimitSel').value) || 5,
      shotClockSeconds: Number(document.getElementById('ctrlShotSecInp').value) || 24,
      shotClockEnabled: document.getElementById('ctrlShotEnabledSel').value === '1',
      soundEnabled: document.getElementById('ctrlSoundSel').value === '1'
    });
    commitState(false);
  });

  document.getElementById('ctrlSetPinBtn').addEventListener('click', () => {
    if (!requireAuth()) return;
    const newPin = document.getElementById('ctrlNewPinInp').value.replace(/\D/g, '').slice(0, 6);
    currentState.pin = newPin;
    currentState.pinEnabled = newPin.length >= 4;
    pin = newPin;
    localStorage.setItem('cobl_fb_ctrl_pin_' + roomCode, pin);
    commitState(false);
    alert(newPin.length >= 4 ? `Controller PIN set to ${newPin}` : 'Controller PIN cleared');
  });

  // Game History & Export
  function loadHistory() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch { return []; }
  }
  function renderHistory() {
    const list = loadHistory();
    const el = document.getElementById('ctrlHistoryList');
    if (!list.length) {
      el.innerHTML = '<div style="color:#94a3b8;">No saved games yet.</div>';
      return;
    }
    el.innerHTML = list.slice(0, 10).map((g) => `
      <div style="background:#091229;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);">
        <strong>${escapeHtml(g.home.name)} ${g.home.score} – ${g.away.score} ${escapeHtml(g.away.name)}</strong>
        <div style="font-size:11px;color:#94a3b8;">${new Date(g.savedAt).toLocaleString()} • ${formatPeriod(g.period)}</div>
      </div>
    `).join('');
  }
  renderHistory();

  document.getElementById('ctrlSaveHistoryBtn').addEventListener('click', () => {
    if (!currentState) return;
    const list = loadHistory();
    list.unshift({ savedAt: Date.now(), period: currentState.clock.period, home: currentState.home, away: currentState.away });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 30)));
    renderHistory();
  });

  document.getElementById('ctrlExportCsvBtn').addEventListener('click', () => {
    if (!currentState) return;
    const rows = [['Team', 'Jersey', 'Player', 'Points', 'Fouls']];
    ['home', 'away'].forEach((side) => {
      const t = currentState[side];
      (t.players || []).forEach((p) => rows.push([t.name, p.number, p.name, p.pts || 0, p.fouls || 0]));
    });
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cobl-boxscore-${roomCode || 'game'}.csv`;
    a.click();
  });

  document.getElementById('ctrlExportPdfBtn').addEventListener('click', () => {
    if (!currentState) return;
    const w = window.open('', '_blank');
    if (!w) return;
    const makeTable = (t) => `
      <h3>${escapeHtml(t.name)} (${t.score} PTS • ${t.fouls} Team Fouls)</h3>
      <table border="1" cellspacing="0" cellpadding="6" style="width:100%;border-collapse:collapse;margin-bottom:16px;">
        <tr><th>#</th><th>Player</th><th>PTS</th><th>Fouls</th></tr>
        ${(t.players || []).map((p) => `<tr><td>${escapeHtml(p.number)}</td><td>${escapeHtml(p.name)}</td><td>${p.pts || 0}</td><td>${p.fouls || 0}</td></tr>`).join('')}
      </table>`;
    w.document.write(`<!DOCTYPE html><html><head><title>Box Score</title></head><body style="font-family:sans-serif;padding:24px;">
      <h1>COBL × Street 11 — Official Box Score</h1>
      <p><strong>${escapeHtml(currentState.home.name)} ${currentState.home.score}</strong> vs <strong>${currentState.away.score} ${escapeHtml(currentState.away.name)}</strong> (${formatPeriod(currentState.clock.period)})</p>
      ${makeTable(currentState.home)}${makeTable(currentState.away)}
      <script>window.print();</script></body></html>`);
    w.document.close();
  });

  localTickTimer = setInterval(renderClocks, 100);
  if (roomCode.length === 6) joinRoom(roomCode, pin);
})();
