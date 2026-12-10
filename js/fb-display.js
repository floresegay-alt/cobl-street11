/**
 * COBL x Street 11 — Zero-Install Display Script (Firebase RTDB)
 * Smooth 100ms local clock interpolation, Fullscreen API, 3s cursor hide, QR code, buzzer.
 */
(function () {
  'use strict';

  const {
    formatClock,
    formatShotClock,
    formatPeriod,
    playBuzzerSound,
    escapeHtml,
    generateQrSvg,
    matchCoblTeam
  } = window.COBLCommon;

  const {
    createDefaultState,
    generateRoomCode,
    saveRoomState,
    loadRoomOnce,
    subscribeRoom
  } = window.COBLFirebaseSync;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const params = new URLSearchParams(window.location.search);
  let roomCode = (params.get('room') || localStorage.getItem('cobl_fb_disp_room') || '').replace(/\D/g, '').slice(0, 6);
  if (roomCode.length !== 6) roomCode = generateRoomCode();
  localStorage.setItem('cobl_fb_disp_room', roomCode);
  if (!params.get('room')) {
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    history.replaceState(null, '', url.toString());
  }

  let currentState = null;
  let lastBuzzerSeq = 0;
  let lastAutoBuzzedAt = 0;

  const shellEl = document.getElementById('dispShell');
  const connDot = document.getElementById('dispConnDot');
  const fsBtn = document.getElementById('dispFullscreenBtn');
  const qrToggleBtn = document.getElementById('dispToggleQrBtn');
  const footerEl = document.getElementById('dispFooter');

  // Cursor auto-hide after 3s
  let cursorTimer = null;
  function resetCursorTimer() {
    document.body.classList.remove('cursor-hidden');
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => document.body.classList.add('cursor-hidden'), 3000);
  }
  ['mousemove', 'mousedown', 'keydown', 'touchstart'].forEach((ev) => {
    window.addEventListener(ev, resetCursorTimer, { passive: true });
  });
  resetCursorTimer();

  // Fullscreen API
  fsBtn.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (_) {}
  });
  document.addEventListener('fullscreenchange', () => {
    fsBtn.textContent = document.fullscreenElement ? 'Exit Fullscreen' : 'Fullscreen (F11)';
  });

  qrToggleBtn.addEventListener('click', () => {
    const hidden = footerEl.classList.toggle('hide');
    qrToggleBtn.textContent = hidden ? 'Show QR' : 'Hide QR';
  });

  // Render QR code pointing to controller.html?room=XXXXXX
  function renderQr() {
    document.getElementById('dispRoomCode').textContent = roomCode;
    document.getElementById('dispJoinRoom').textContent = roomCode;
    const base = window.location.href.split('?')[0].replace(/\/[^/]*$/, '/');
    const joinUrl = `${base}controller.html?room=${roomCode}`;
    document.getElementById('dispJoinUrl').textContent = joinUrl;
    document.getElementById('dispQrBox').innerHTML = generateQrSvg(joinUrl, 120);
  }
  renderQr();

  function renderTimeouts(el, remaining, total) {
    const max = Math.max(1, Number(total) || 3);
    const rem = Math.max(0, Math.min(max, Number(remaining) || 0));
    let html = '';
    for (let i = 0; i < max; i++) {
      html += `<span class="to-dot ${i < rem ? '' : 'used'}"></span>`;
    }
    el.innerHTML = html;
  }

  function renderPlayerFouls(el, players, foulLimit) {
    const limit = Number(foulLimit) || 5;
    const list = (players || []).filter((p) => (p.fouls || 0) > 0);
    el.innerHTML = list.map((p) => {
      const f = Number(p.fouls) || 0;
      const cls = f >= limit ? 'out' : f === limit - 1 ? 'warn' : '';
      return `<span class="pf-chip ${cls}">#${escapeHtml(p.number)} ${escapeHtml(p.name)} <strong>${f}F</strong></span>`;
    }).join('');
  }

  function renderTeamLogo(imgEl, badgeEl, name, logoUrl) {
    const initials = (String(name || 'T').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || 'T').toUpperCase();
    badgeEl.textContent = initials;
    let resolved = logoUrl && String(logoUrl).trim() ? String(logoUrl).trim() : '';
    if (!resolved && typeof matchCoblTeam === 'function') {
      const matched = matchCoblTeam(name);
      if (matched) resolved = matched.logo;
    }
    if (resolved) {
      imgEl.src = resolved;
      imgEl.onload = () => { imgEl.classList.remove('hide'); badgeEl.classList.add('hide'); };
      imgEl.onerror = () => { imgEl.classList.add('hide'); badgeEl.classList.remove('hide'); };
    } else {
      imgEl.classList.add('hide');
      badgeEl.classList.remove('hide');
    }
  }

  function getInterpolatedClocks(st) {
    const clk = st.clock || {};
    const elapsedTenths = clk.running && clk.syncedAt
      ? Math.max(0, Math.floor((Date.now() - clk.syncedAt) / 100))
      : 0;
    const tenths = Math.max(0, (Number(clk.tenths) || 0) - elapsedTenths);
    const shotElapsed = clk.shotRunning && clk.syncedAt
      ? Math.max(0, Math.floor((Date.now() - clk.syncedAt) / 100))
      : 0;
    const shotTenths = Math.max(0, (Number(clk.shotTenths) || 0) - shotElapsed);
    return { tenths, shotTenths, period: clk.period || 1, possession: clk.possession || 'home' };
  }

  function renderClockOnly() {
    if (!currentState) return;
    const cfg = currentState.settings || {};
    const ic = getInterpolatedClocks(currentState);
    const clockEl = document.getElementById('dispGameClock');
    clockEl.textContent = formatClock(ic.tenths);
    clockEl.classList.toggle('is-urgent', ic.tenths > 0 && ic.tenths < 600);
    document.getElementById('dispPeriod').textContent = formatPeriod(ic.period);

    const shotBox = document.getElementById('dispShotBox');
    const shotEnabled = cfg.shotClockEnabled !== false;
    shotBox.classList.toggle('hide', !shotEnabled);
    if (shotEnabled) {
      document.getElementById('dispShotClock').textContent = formatShotClock(ic.shotTenths);
    }

    document.getElementById('dispPossHome').classList.toggle('active', ic.possession === 'home');
    document.getElementById('dispPossAway').classList.toggle('active', ic.possession === 'away');
    const cBtn = document.getElementById('dispClockToggleBtn');
    if (cBtn) {
      cBtn.textContent = currentState.clock.running ? 'Pause Clock' : 'Start Clock';
      cBtn.classList.toggle('red', !!currentState.clock.running);
      cBtn.classList.toggle('green', !currentState.clock.running);
    }

    // Trigger buzzer if interpolated clock just hit 0 while running
    if (currentState.clock.running && ic.tenths === 0 && Date.now() - lastAutoBuzzedAt > 3000) {
      lastAutoBuzzedAt = Date.now();
      triggerBuzzer();
    }
  }

  function renderState(st) {
    currentState = st;
    const cfg = st.settings || {};

    document.body.classList.remove('theme-dark', 'theme-light', 'theme-team');
    document.body.classList.add(`theme-${cfg.theme || 'dark'}`);
    document.body.classList.remove('font-anton', 'font-oswald', 'font-system');
    document.body.classList.add(`font-${cfg.fontStyle || 'anton'}`);
    document.documentElement.style.setProperty('--home-color', st.home.color || '#2563eb');
    document.documentElement.style.setProperty('--away-color', st.away.color || '#dc2626');

    document.getElementById('dispHomeName').textContent = st.home.name || 'HOME';
    document.getElementById('dispHomeScore').textContent = st.home.score ?? 0;
    document.getElementById('dispHomeFouls').textContent = st.home.fouls ?? 0;
    document.getElementById('dispHomeBonus').classList.toggle('active', (st.home.fouls || 0) >= (cfg.bonusThreshold || 5));
    renderTimeouts(document.getElementById('dispHomeTimeouts'), st.home.timeouts, cfg.timeoutsPerHalf);
    renderPlayerFouls(document.getElementById('dispHomePlayerFouls'), st.home.players, cfg.foulLimit);
    renderTeamLogo(document.getElementById('dispHomeLogo'), document.getElementById('dispHomeBadge'), st.home.name, st.home.logo);

    document.getElementById('dispAwayName').textContent = st.away.name || 'AWAY';
    document.getElementById('dispAwayScore').textContent = st.away.score ?? 0;
    document.getElementById('dispAwayFouls').textContent = st.away.fouls ?? 0;
    document.getElementById('dispAwayBonus').classList.toggle('active', (st.away.fouls || 0) >= (cfg.bonusThreshold || 5));
    renderTimeouts(document.getElementById('dispAwayTimeouts'), st.away.timeouts, cfg.timeoutsPerHalf);
    renderPlayerFouls(document.getElementById('dispAwayPlayerFouls'), st.away.players, cfg.foulLimit);
    renderTeamLogo(document.getElementById('dispAwayLogo'), document.getElementById('dispAwayBadge'), st.away.name, st.away.logo);

    if (st.buzzerSeq && st.buzzerSeq > lastBuzzerSeq) {
      if (lastBuzzerSeq !== 0) triggerBuzzer();
      lastBuzzerSeq = st.buzzerSeq;
    } else if (st.buzzerSeq === 0) {
      lastBuzzerSeq = 0;
    }

    renderClockOnly();
  }

  function triggerBuzzer() {
    shellEl.classList.remove('is-buzzer');
    void shellEl.offsetWidth;
    shellEl.classList.add('is-buzzer');
    if (!currentState || !currentState.settings || currentState.settings.soundEnabled !== false) {
      playBuzzerSound(950);
    }
  }


  // 1-Phone On-Screen Controls Toggle & Actions
  const ctrlToggleBtn = document.getElementById('dispToggleCtrlBtn');
  let controlsOn = params.get('ctrl') === '1' || localStorage.getItem('cobl_disp_ctrl_on') === '1';
  function applyControlsMode() {
    document.body.classList.toggle('disp-controls-on', controlsOn);
    if (ctrlToggleBtn) {
      ctrlToggleBtn.classList.toggle('is-active', controlsOn);
      ctrlToggleBtn.textContent = controlsOn ? 'Hide Controls' : '1-Phone Controls';
    }
  }
  applyControlsMode();
  if (ctrlToggleBtn) {
    ctrlToggleBtn.addEventListener('click', () => {
      controlsOn = !controlsOn;
      localStorage.setItem('cobl_disp_ctrl_on', controlsOn ? '1' : '0');
      applyControlsMode();
    });
  }

  async function mutateDisplayState(mutator) {
    if (!currentState) return;
    const next = JSON.parse(JSON.stringify(currentState));
    const ic = getInterpolatedClocks(next);
    next.clock.tenths = ic.tenths;
    next.clock.shotTenths = ic.shotTenths;
    next.clock.syncedAt = Date.now();
    mutator(next);
    renderState(next);
    try { await saveRoomState(roomCode, next); } catch (_) {}
  }

  document.querySelectorAll('[data-dscore]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const side = btn.getAttribute('data-dscore');
      const delta = Number(btn.getAttribute('data-ddelta')) || 0;
      mutateDisplayState((st) => {
        st[side].score = Math.max(0, (Number(st[side].score) || 0) + delta);
      });
    });
  });

  document.querySelectorAll('[data-dfoul]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const side = btn.getAttribute('data-dfoul');
      const delta = Number(btn.getAttribute('data-ddelta')) || 0;
      mutateDisplayState((st) => {
        st[side].fouls = Math.max(0, (Number(st[side].fouls) || 0) + delta);
      });
    });
  });

  document.querySelectorAll('[data-dto]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const side = btn.getAttribute('data-dto');
      const delta = Number(btn.getAttribute('data-ddelta')) || 0;
      const limit = (currentState && currentState.settings && currentState.settings.timeoutsPerHalf) || 3;
      mutateDisplayState((st) => {
        st[side].timeouts = Math.max(0, Math.min(limit, (Number(st[side].timeouts) || 0) + delta));
      });
    });
  });

  const dispClockToggleBtn = document.getElementById('dispClockToggleBtn');
  if (dispClockToggleBtn) {
    dispClockToggleBtn.addEventListener('click', () => {
      mutateDisplayState((st) => {
        const willRun = !st.clock.running;
        st.clock.running = willRun;
        st.clock.shotRunning = willRun && (st.settings?.shotClockEnabled !== false);
      });
    });
  }
  const dispShot24Btn = document.getElementById('dispShot24Btn');
  if (dispShot24Btn) {
    dispShot24Btn.addEventListener('click', () => {
      mutateDisplayState((st) => {
        st.clock.shotTenths = (Number(st.settings?.shotClockSeconds) || 24) * 10;
      });
    });
  }
  const dispShot14Btn = document.getElementById('dispShot14Btn');
  if (dispShot14Btn) {
    dispShot14Btn.addEventListener('click', () => {
      mutateDisplayState((st) => {
        st.clock.shotTenths = 140;
      });
    });
  }
  const dispPrevQtrBtn = document.getElementById('dispPrevQtrBtn');
  if (dispPrevQtrBtn) {
    dispPrevQtrBtn.addEventListener('click', () => {
      mutateDisplayState((st) => {
        st.clock.period = Math.max(1, (Number(st.clock.period) || 1) - 1);
      });
    });
  }
  const dispNextQtrBtn = document.getElementById('dispNextQtrBtn');
  if (dispNextQtrBtn) {
    dispNextQtrBtn.addEventListener('click', () => {
      mutateDisplayState((st) => {
        st.clock.period = Math.min(9, (Number(st.clock.period) || 1) + 1);
      });
    });
  }
  const dispPossToggleBtn = document.getElementById('dispPossToggleBtn');
  if (dispPossToggleBtn) {
    dispPossToggleBtn.addEventListener('click', () => {
      mutateDisplayState((st) => {
        st.clock.possession = st.clock.possession === 'home' ? 'away' : 'home';
      });
    });
  }
  const dispResetClockBtn = document.getElementById('dispResetClockBtn');
  if (dispResetClockBtn) {
    dispResetClockBtn.addEventListener('click', () => {
      mutateDisplayState((st) => {
        st.clock.running = false;
        st.clock.shotRunning = false;
        st.clock.tenths = (Number(st.settings?.quarterMinutes) || 10) * 600;
        st.clock.shotTenths = (Number(st.settings?.shotClockSeconds) || 24) * 10;
      });
    });
  }
  const dispBuzzerBtn = document.getElementById('dispBuzzerBtn');
  if (dispBuzzerBtn) {
    dispBuzzerBtn.addEventListener('click', () => {
      triggerBuzzer();
      mutateDisplayState((st) => {
        st.buzzerSeq = (Number(st.buzzerSeq) || 0) + 1;
      });
    });
  }
  const dispResetGameBtn = document.getElementById('dispResetGameBtn');
  if (dispResetGameBtn) {
    dispResetGameBtn.addEventListener('click', () => {
      if (!confirm('Reset scores, fouls, timeouts, and clock to start a new game?')) return;
      const def = createDefaultState(roomCode);
      mutateDisplayState((st) => {
        st.home.score = 0; st.home.fouls = 0; st.home.timeouts = st.settings?.timeoutsPerHalf || 3;
        st.away.score = 0; st.away.fouls = 0; st.away.timeouts = st.settings?.timeoutsPerHalf || 3;
        st.clock = def.clock;
        st.clock.tenths = (Number(st.settings?.quarterMinutes) || 10) * 600;
        st.clock.shotTenths = (Number(st.settings?.shotClockSeconds) || 24) * 10;
      });
    });
  }

  async function init() {
    const existing = await loadRoomOnce(roomCode);
    if (!existing) {
      const def = createDefaultState(roomCode);
      await saveRoomState(roomCode, def).catch(() => {});
      renderState(def);
    } else {
      lastBuzzerSeq = existing.buzzerSeq || 0;
      renderState(existing);
    }

    subscribeRoom(
      roomCode,
      (st) => renderState(st),
      (online) => connDot.classList.toggle('online', online)
    );

    setInterval(renderClockOnly, 100);
  }

  init();
})();
