/**
 * COBL x Street 11 — Shared Scoreboard Utilities
 * Works 100% offline: clock formatting, Web Audio buzzer, Service Worker registration,
 * and a zero-dependency QR Code SVG generator (Versions 1-6, Byte Mode, ECC-L).
 */
(function (global) {
  'use strict';

  function formatClock(tenths) {
    const t = Math.max(0, Math.floor(Number(tenths) || 0));
    if (t < 600) {
      const secs = Math.floor(t / 10);
      const frac = t % 10;
      return `${String(secs).padStart(2, '0')}.${frac}`;
    }
    const totalSecs = Math.ceil(t / 10);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatShotClock(shotTenths) {
    const t = Math.max(0, Math.floor(Number(shotTenths) || 0));
    if (t < 50) {
      return `${Math.floor(t / 10)}.${t % 10}`;
    }
    return String(Math.ceil(t / 10));
  }

  function formatPeriod(period) {
    const p = Math.max(1, Number(period) || 1);
    if (p <= 4) return `Q${p}`;
    const ot = p - 4;
    return ot === 1 ? 'OT' : `${ot}OT`;
  }

  // Web Audio API Basketball Horn (no external audio file needed)
  let audioCtx = null;
  function playBuzzerSound(durationMs = 950) {
    try {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const dur = durationMs / 1000;
      const master = audioCtx.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.exponentialRampToValueAtTime(0.32, now + 0.04);
      master.gain.setValueAtTime(0.32, now + dur - 0.12);
      master.gain.exponentialRampToValueAtTime(0.001, now + dur);
      master.connect(audioCtx.destination);

      [146.83, 185.0, 220.0].forEach((freq) => {
        const osc = audioCtx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.connect(master);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      });
    } catch (_) {
      // Ignore audio autoplay blocks until first user gesture
    }
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* =========================================================================
   * Compact Zero-Dependency QR Code SVG Generator (Byte Mode, ECC-L, V1-V6)
   * ========================================================================= */
  const QR = (() => {
    const EXP = new Uint8Array(512);
    const LOG = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

    const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

    function rsGenPoly(deg) {
      let poly = [1];
      for (let i = 0; i < deg; i++) {
        const next = new Array(poly.length + 1).fill(0);
        for (let j = 0; j < poly.length; j++) {
          next[j] ^= poly[j];
          next[j + 1] ^= gfMul(poly[j], EXP[i]);
        }
        poly = next;
      }
      return poly;
    }

    function rsRemainder(data, ecLen) {
      const gen = rsGenPoly(ecLen);
      const res = data.concat(new Array(ecLen).fill(0));
      for (let i = 0; i < data.length; i++) {
        const coef = res[i];
        if (coef !== 0) {
          for (let j = 0; j < gen.length; j++) {
            res[i + j] ^= gfMul(gen[j], coef);
          }
        }
      }
      return res.slice(data.length);
    }

    // [version, dataCodewords, ecCodewordsPerBlock, blocks, alignmentCenter]
    const VERSIONS = [
      null,
      [1, 19, 7, 1, []],
      [2, 34, 10, 1, [6, 18]],
      [3, 55, 15, 1, [6, 22]],
      [4, 80, 20, 1, [6, 26]],
      [5, 108, 26, 1, [6, 30]],
      [6, 136, 18, 2, [6, 34]]
    ];

    function encodeMatrix(text) {
      const bytes = Array.from(new TextEncoder().encode(text));
      let spec = null;
      for (let v = 1; v < VERSIONS.length; v++) {
        if (bytes.length + 2 <= VERSIONS[v][1]) {
          spec = VERSIONS[v];
          break;
        }
      }
      if (!spec) spec = VERSIONS[VERSIONS.length - 1];
      const [ver, totalData, ecPerBlock, numBlocks, alignPos] = spec;

      // Build bit stream: 0100 (Byte), 8-bit length, payload, terminator
      const bits = [];
      const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
      };
      pushBits(0b0100, 4);
      pushBits(bytes.length, 8);
      bytes.forEach((b) => pushBits(b, 8));
      for (let i = 0; i < 4 && bits.length < totalData * 8; i++) bits.push(0);
      while (bits.length % 8 !== 0) bits.push(0);

      const data = [];
      for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
        data.push(byte);
      }
      const padBytes = [0xec, 0x11];
      let pi = 0;
      while (data.length < totalData) {
        data.push(padBytes[pi % 2]);
        pi++;
      }

      // Split into blocks & compute ECC
      const blockSize = Math.floor(totalData / numBlocks);
      const dataBlocks = [];
      const ecBlocks = [];
      for (let b = 0; b < numBlocks; b++) {
        const blk = data.slice(b * blockSize, (b + 1) * blockSize);
        dataBlocks.push(blk);
        ecBlocks.push(rsRemainder(blk, ecPerBlock));
      }
      const codewords = [];
      for (let i = 0; i < blockSize; i++) {
        for (let b = 0; b < numBlocks; b++) codewords.push(dataBlocks[b][i]);
      }
      for (let i = 0; i < ecPerBlock; i++) {
        for (let b = 0; b < numBlocks; b++) codewords.push(ecBlocks[b][i]);
      }

      const size = ver * 4 + 17;
      const mat = Array.from({ length: size }, () => new Array(size).fill(null));
      const func = Array.from({ length: size }, () => new Array(size).fill(false));

      const setFunc = (r, c, val) => {
        if (r >= 0 && r < size && c >= 0 && c < size) {
          mat[r][c] = val ? 1 : 0;
          func[r][c] = true;
        }
      };

      const drawFinder = (r0, c0) => {
        for (let dr = -1; dr <= 7; dr++) {
          for (let dc = -1; dc <= 7; dc++) {
            const r = r0 + dr, c = c0 + dc;
            if (r < 0 || r >= size || c < 0 || c >= size) continue;
            const on =
              dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
              (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
            setFunc(r, c, on);
          }
        }
      };

      drawFinder(0, 0);
      drawFinder(0, size - 7);
      drawFinder(size - 7, 0);

      // Timing patterns
      for (let i = 8; i < size - 8; i++) {
        setFunc(6, i, i % 2 === 0);
        setFunc(i, 6, i % 2 === 0);
      }

      // Alignment patterns
      if (alignPos.length) {
        for (const r0 of alignPos) {
          for (const c0 of alignPos) {
            if (func[r0][c0]) continue;
            for (let dr = -2; dr <= 2; dr++) {
              for (let dc = -2; dc <= 2; dc++) {
                const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
                setFunc(r0 + dr, c0 + dc, on);
              }
            }
          }
        }
      }

      // Reserve format info + dark module
      for (let i = 0; i < 9; i++) {
        if (i !== 6) {
          setFunc(8, i, false);
          setFunc(i, 8, false);
        }
      }
      for (let i = 0; i < 8; i++) {
        setFunc(8, size - 1 - i, false);
        setFunc(size - 1 - i, 8, false);
      }
      setFunc(size - 8, 8, true);

      // Place data bits (mask 0: (r + c) % 2 === 0)
      let bitIdx = 0;
      const totalBits = codewords.length * 8;
      let up = true;
      for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col--;
        for (let rowStep = 0; rowStep < size; rowStep++) {
          const r = up ? size - 1 - rowStep : rowStep;
          for (let dc = 0; dc < 2; dc++) {
            const c = col - dc;
            if (func[r][c]) continue;
            let bit = 0;
            if (bitIdx < totalBits) {
              const cw = codewords[bitIdx >> 3];
              bit = (cw >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            if ((r + c) % 2 === 0) bit ^= 1;
            mat[r][c] = bit;
          }
        }
        up = !up;
      }

      // Format info for ECC-L (01) + Mask 0 (000) => 15-bit BCH = 0x77c4 (MSB=14 .. LSB=0)
      const fmtBits = 0x77c4;
      for (let i = 0; i < 15; i++) {
        const bit = (fmtBits >> (14 - i)) & 1;
        // Horizontal: col 0..5, 7, size-8..size-1
        if (i < 6) mat[8][i] = bit;
        else if (i === 6) mat[8][7] = bit;
        else mat[8][size - 15 + i] = bit;
        // Vertical: row size-1..size-7, 8, 7, 5..0
        if (i < 7) mat[size - 1 - i][8] = bit;
        else if (i === 7) mat[8][8] = bit;
        else if (i === 8) mat[7][8] = bit;
        else mat[14 - i][8] = bit;
      }

      return mat;
    }

    function toSvg(text, px = 160) {
      const mat = encodeMatrix(text);
      const n = mat.length;
      const quiet = 2;
      const dim = n + quiet * 2;
      let paths = '';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (mat[r][c]) {
            paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
          }
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${paths}" fill="#081028"/></svg>`;
    }

    return { toSvg };
  })();


  const COBL_TEAMS = [
    { id: 1, name: 'Team 1 - Green', short: 'Green', hex: '#16a34a', logo: './img/teams/team-1.jpg', aliases: ['team 1', 'green'] },
    { id: 2, name: 'Team 2 - Pareng Bay', short: 'Pareng Bay', hex: '#1e293b', logo: './img/teams/team-2.jpg', aliases: ['team 2', 'pareng bay', 'pareng', 'black'] },
    { id: 3, name: 'Team 3 - White Kingsmen', short: 'White Kingsmen', hex: '#cbd5e1', logo: './img/teams/team-3.jpg', aliases: ['team 3', 'white kingsmen', 'kingsmen', 'white'] },
    { id: 4, name: 'Team 4 - Blue Lions', short: 'Blue Lions', hex: '#2563eb', logo: './img/teams/team-4.jpg', aliases: ['team 4', 'blue lions', 'lions', 'blue'] },
    { id: 5, name: 'Team 5 - Orange', short: 'Orange', hex: '#ea580c', logo: './img/teams/team-5.jpg', aliases: ['team 5', 'orange'] },
    { id: 6, name: 'Team 6 - Red Rebels', short: 'Red Rebels', hex: '#dc2626', logo: './img/teams/team-6.jpg', aliases: ['team 6', 'red rebels', 'rebels', 'red'] },
    { id: 7, name: 'Team 7 - Team Aurum', short: 'Team Aurum', hex: '#eab308', logo: './img/teams/team-7.jpg', aliases: ['team 7', 'team aurum', 'aurum', 'gold'] },
    { id: 8, name: 'Team 8 - Greyhounds', short: 'Greyhounds', hex: '#64748b', logo: './img/teams/team-8.jpg', aliases: ['team 8', 'greyhounds', 'grayhounds', 'gray', 'grey'] },
    { id: 9, name: 'Team 9 - Kumpadres', short: 'Kumpadres', hex: '#0d9488', logo: './img/teams/team-9.jpg', aliases: ['team 9', 'kumpadres', 'teal'] },
    { id: 10, name: 'Team 10 - SAESL - Purple', short: 'SAESL', hex: '#9333ea', logo: './img/teams/team-10.jpg', aliases: ['team 10', 'saesl', 'purple'] },
    { id: 11, name: 'Team 11 - The Champs', short: 'The Champs', hex: '#991b1b', logo: './img/teams/team-11.jpg', aliases: ['team 11', 'the champs', 'champs', 'maroon'] }
  ];

  function matchCoblTeam(input) {
    const q = String(input || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!q) return null;
    // 1. Check explicit "team <num>" or "<num>" first (exact number match so 1 != 10/11)
    const numMatch = q.match(/^(?:team\s*|t)?(\d{1,2})(?:\b|\s|-)/i);
    if (numMatch) {
      const id = Number(numMatch[1]);
      const byId = COBL_TEAMS.find((t) => t.id === id);
      if (byId) return byId;
    }
    // 2. Exact name / short / alias match
    for (const t of COBL_TEAMS) {
      if (q === t.name.toLowerCase() || q === t.short.toLowerCase()) return t;
      if (t.aliases.some((a) => q === a)) return t;
    }
    // 3. Partial substring match (at least 3 chars, longest alias first)
    if (q.length >= 3) {
      for (const t of COBL_TEAMS) {
        if (t.name.toLowerCase().includes(q) || t.short.toLowerCase().includes(q)) return t;
        if (t.aliases.some((a) => a.length >= 3 && (q.includes(a) || a.includes(q)))) return t;
      }
    }
    return null;
  }

  global.COBLCommon = {
    COBL_TEAMS,
    matchCoblTeam,
    formatClock,
    formatShotClock,
    formatPeriod,
    playBuzzerSound,
    registerServiceWorker,
    escapeHtml,
    generateQrSvg: QR.toSvg
  };
})(window);
