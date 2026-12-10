/**
 * COBL x Street 11 — Firebase RTDB Sync Layer (Zero Node.js Needed)
 * Uses existing COBL Firebase project (Spark free plan) with 6-digit rooms
 * stored under /live/state/boards/<roomCode>.
 */
(function (global) {
  'use strict';

  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyD5pJKHvMyuBu2f34E4qIksfZzSbjXIP2s",
    authDomain: "cobl-street11.firebaseapp.com",
    databaseURL: "https://cobl-street11-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "cobl-street11",
    storageBucket: "cobl-street11.firebasestorage.app",
    messagingSenderId: "97562040111",
    appId: "1:97562040111:web:ce5f693a678dcf4538f3da"
  };

  // Matches COBL RTDB rule: "live": { ".write": "newData.child('key').val() === 'CalleOnse'", "state": { ".read": true } }
  const LIVE_WRITE_KEY = 'CalleOnse';

  if (typeof firebase !== 'undefined' && !firebase.apps.length) {
    firebase.initializeApp(FIREBASE_CONFIG);
  }
  const db = typeof firebase !== 'undefined' ? firebase.database() : null;

  function createDefaultState(roomCode) {
    return {
      roomCode,
      pin: '',
      pinEnabled: false,
      buzzerSeq: 0,
      settings: {
        quarterMinutes: 10,
        otMinutes: 5,
        timeoutsPerHalf: 3,
        foulLimit: 5,
        bonusThreshold: 5,
        shotClockSeconds: 24,
        shotClockReset14: 14,
        shotClockEnabled: true,
        soundEnabled: true,
        theme: 'dark',
        fontStyle: 'anton'
      },
      clock: {
        tenths: 10 * 60 * 10,
        running: false,
        shotTenths: 24 * 10,
        shotRunning: false,
        period: 1,
        possession: 'home',
        syncedAt: Date.now()
      },
      home: {
        name: 'HOME',
        color: '#2563eb',
        logo: '',
        score: 0,
        fouls: 0,
        timeouts: 3,
        players: [
          { number: '1', name: 'Player 1', pts: 0, fouls: 0 },
          { number: '4', name: 'Player 4', pts: 0, fouls: 0 },
          { number: '7', name: 'Player 7', pts: 0, fouls: 0 },
          { number: '11', name: 'Player 11', pts: 0, fouls: 0 },
          { number: '23', name: 'Player 23', pts: 0, fouls: 0 }
        ]
      },
      away: {
        name: 'AWAY',
        color: '#dc2626',
        logo: '',
        score: 0,
        fouls: 0,
        timeouts: 3,
        players: [
          { number: '2', name: 'Player 2', pts: 0, fouls: 0 },
          { number: '5', name: 'Player 5', pts: 0, fouls: 0 },
          { number: '9', name: 'Player 9', pts: 0, fouls: 0 },
          { number: '14', name: 'Player 14', pts: 0, fouls: 0 },
          { number: '30', name: 'Player 30', pts: 0, fouls: 0 }
        ]
      },
      updatedAt: Date.now()
    };
  }

  function generateRoomCode() {
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  async function saveRoomState(roomCode, state) {
    if (!db || !roomCode) return;
    state.updatedAt = Date.now();
    await db.ref('live').update({
      key: LIVE_WRITE_KEY,
      [`state/boards/${roomCode}`]: state
    });
  }

  async function loadRoomOnce(roomCode) {
    if (!db || !roomCode) return null;
    const snap = await db.ref(`live/state/boards/${roomCode}`).once('value');
    return snap.val();
  }

  function subscribeRoom(roomCode, onState, onConn) {
    if (!db || !roomCode) return () => {};
    const ref = db.ref(`live/state/boards/${roomCode}`);
    const cb = (snap) => {
      const val = snap.val();
      if (val) onState(val);
    };
    ref.on('value', cb);

    const connRef = db.ref('.info/connected');
    const connCb = (snap) => {
      if (typeof onConn === 'function') onConn(!!snap.val());
    };
    connRef.on('value', connCb);

    return () => {
      ref.off('value', cb);
      connRef.off('value', connCb);
    };
  }

  global.COBLFirebaseSync = {
    createDefaultState,
    generateRoomCode,
    saveRoomState,
    loadRoomOnce,
    subscribeRoom
  };
})(window);
