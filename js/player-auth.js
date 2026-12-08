(function(){
  // Paste your Firebase Web App config from Firebase Console -> Project Settings -> Your apps
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyD5pJKHvMyuBu2f34E4qIksfZzSbjXIP2s",
    authDomain: "cobl-street11.firebaseapp.com",
    databaseURL: "https://cobl-street11-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "cobl-street11",
    storageBucket: "cobl-street11.firebasestorage.app",
    messagingSenderId: "97562040111",
    appId: "1:97562040111:web:ce5f693a678dcf4538f3da"
  };

  const isConfigured = FIREBASE_CONFIG.apiKey && !FIREBASE_CONFIG.apiKey.startsWith('PASTE_');
  let auth = null, db = null, currentUser = null, firestoreProfiles = {}, pendingPhotoData = null;
  function compressPhoto(file){
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          const size = 600;
          const side = Math.min(img.width, img.height);
          const sx = Math.floor((img.width - side) / 2);
          const sy = Math.floor((img.height - side) / 2);
          const c = document.createElement('canvas');
          c.width = size; c.height = size;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#0b1330';
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          resolve(c.toDataURL('image/jpeg', 0.90));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));

  function initFirebase(){
    if (!isConfigured || !window.firebase) return false;
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
    return true;
  }

  window.COBLPlayerAuth = {
    isConfigured: () => isConfigured,
    async loadProfiles(){
      if (!initFirebase()) return {};
      try {
        const snap = await db.collection('players').get();
        firestoreProfiles = {};
        snap.forEach(doc => { firestoreProfiles[doc.id] = doc.data(); });
      } catch (e) {
        console.warn('Firestore profiles load skipped:', e.message);
      }
      return firestoreProfiles;
    },
    applyToRoster(playersObj){
      if (!playersObj) return;
      Object.keys(firestoreProfiles).forEach(pid => {
        if (!playersObj[pid]) return;
        const ov = firestoreProfiles[pid];
        if (ov.position) playersObj[pid].position = ov.position;
        if (ov.bio != null) playersObj[pid].bio = ov.bio;
        if (ov.nickname != null) playersObj[pid].nickname = ov.nickname;
        if (ov.photo) playersObj[pid].photo = ov.photo;
      });
    },
    mountUI(getPlayersMap, onUpdated){
      const host = document.getElementById('playerAuthBar');
      if (!host) return;
      let openBtn = document.getElementById('coblAuthOpenBtn');
      if (!openBtn) {
        openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'filter-btn';
        openBtn.id = 'coblAuthOpenBtn';
        openBtn.style.cssText = 'margin-left:auto;background:#1b3fd8;color:#fff;border-color:#1b3fd8;';
        openBtn.textContent = 'Player Sign In / Edit Profile';
        host.appendChild(openBtn);
      }
      this.loadProfiles().then(() => {
        const map = getPlayersMap();
        if (map && Object.keys(map).length) {
          this.applyToRoster(map);
          if (typeof onUpdated === 'function') onUpdated();
        }
      });

      let modal = document.getElementById('coblAuthModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'coblAuthModal';
        modal.style.cssText = 'display:none;position:fixed;inset:0;z-index:9999;background:rgba(5,8,20,.72);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:16px;';
        modal.innerHTML = `
          <div style="background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,.16);border-radius:16px;max-width:460px;width:100%;padding:22px;position:relative;box-shadow:0 20px 50px rgba(0,0,0,.5);max-height:90vh;overflow:auto;">
            <button type="button" id="coblAuthClose" style="position:absolute;top:12px;right:14px;background:transparent;border:0;color:#94a3b8;font-size:22px;cursor:pointer;">&times;</button>
            <h3 style="margin:0 0 6px;font-size:20px;color:#fff;">Player Profile Portal</h3>
            <p id="coblAuthStatus" style="margin:0 0 14px;font-size:13px;color:#94a3b8;">Sign in with Email/Password or Google, then verify your Claim Code to edit your profile.</p>
            <div id="coblAuthMsg" style="display:none;margin-bottom:12px;padding:9px 12px;border-radius:8px;font-size:13px;"></div>
            <div id="coblSignInPane">
              <button type="button" id="coblGoogleBtn" style="width:100%;padding:10px 14px;border-radius:8px;border:1px solid #334155;background:#fff;color:#0f172a;font-weight:700;cursor:pointer;margin-bottom:12px;">Continue with Google</button>
              <div style="text-align:center;font-size:12px;color:#64748b;margin-bottom:10px;">OR USE EMAIL &amp; PASSWORD</div>
              <input id="coblEmail" type="email" placeholder="Email address" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:8px;">
              <input id="coblPass" type="password" placeholder="Password (min 6 chars)" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
              <div style="display:flex;gap:8px;">
                <button type="button" id="coblEmailSignIn" style="flex:1;padding:9px;border-radius:8px;border:0;background:#1b3fd8;color:#fff;font-weight:700;cursor:pointer;">Sign In</button>
                <button type="button" id="coblEmailSignUp" style="flex:1;padding:9px;border-radius:8px;border:1px solid #475569;background:transparent;color:#e2e8f0;font-weight:700;cursor:pointer;">Create Account</button>
              </div>
            </div>
            <div id="coblEditPane" style="display:none;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid #1e293b;">
                <span id="coblSignedAs" style="font-size:12.5px;color:#93c5fd;"></span>
                <button type="button" id="coblSignOutBtn" style="background:transparent;border:1px solid #475569;color:#cbd5e1;border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer;">Sign Out</button>
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Select Your Player Card</label>
              <select id="coblPlayerSelect" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;"></select>
              <div id="coblClaimWrap">
                <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">6-Character Claim Code</label>
                <input id="coblClaimInput" type="text" maxlength="12" placeholder="Enter your player claim code" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;text-transform:uppercase;">
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Position</label>
              <select id="coblEditPos" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                <option value="">Keep current</option>
                <option>Point Guard</option><option>Shooting Guard</option><option>Small Forward</option><option>Power Forward</option><option>Center</option>
              </select>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Nickname / Jersey Name</label>
              <input id="coblEditNick" type="text" placeholder="Optional nickname" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Profile Photo (Optional)</label>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
                <img id="coblPhotoPreview" src="" alt="" style="display:none;width:44px;height:44px;border-radius:8px;object-fit:cover;border:1px solid #475569;">
                <input id="coblEditPhoto" type="file" accept="image/*" style="flex:1;font-size:12px;color:#cbd5e1;">
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Player Bio</label>
              <textarea id="coblEditBio" rows="3" placeholder="Short basketball bio or motto..." style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:12px;"></textarea>
              <button type="button" id="coblSaveProfileBtn" style="width:100%;padding:10px;border-radius:8px;border:0;background:#facc15;color:#111827;font-weight:800;cursor:pointer;">Save Profile to Live Roster</button>
            </div>
          </div>`;
        document.body.appendChild(modal);
      }

      const showMsg = (txt, ok) => {
        const m = document.getElementById('coblAuthMsg');
        m.style.display = 'block';
        m.style.background = ok ? 'rgba(22,163,74,.2)' : 'rgba(220,38,38,.2)';
        m.style.color = ok ? '#86efac' : '#fca5a5';
        m.textContent = txt;
      };

      const populatePlayers = () => {
        const sel = document.getElementById('coblPlayerSelect');
        const map = getPlayersMap() || {};
        const entries = Object.entries(map).sort((a,b) => (a[1].team||'').localeCompare(b[1].team||'') || (a[1].name||'').localeCompare(b[1].name||''));
        sel.innerHTML = entries.map(([id, p]) => `<option value="${esc(id)}">${esc(p.team)} — #${esc(p.number)} ${esc(p.name)}</option>`).join('');
        syncSelectedPlayer();
      };

      const syncSelectedPlayer = () => {
        const pid = document.getElementById('coblPlayerSelect').value;
        const map = getPlayersMap() || {};
        const p = map[pid] || {};
        const ov = firestoreProfiles[pid] || {};
        const alreadyOwned = currentUser && ov.ownerUid === currentUser.uid;
        document.getElementById('coblClaimWrap').style.display = alreadyOwned ? 'none' : 'block';
        document.getElementById('coblEditPos').value = ov.position || p.position || '';
        document.getElementById('coblEditNick').value = ov.nickname || p.nickname || '';
        document.getElementById('coblEditBio').value = ov.bio || p.bio || '';
        pendingPhotoData = null;
        const prev = document.getElementById('coblPhotoPreview');
        const curPhoto = ov.photo || p.photo || '';
        if (curPhoto) { prev.src = curPhoto; prev.style.display = 'block'; } else { prev.style.display = 'none'; }
        const fIn = document.getElementById('coblEditPhoto');
        if (fIn) fIn.value = '';
      };

      document.getElementById('coblAuthOpenBtn').onclick = () => {
        if (!initFirebase()) {
          modal.style.display = 'flex';
          document.getElementById('coblSignInPane').style.display = 'none';
          document.getElementById('coblEditPane').style.display = 'none';
          showMsg('Firebase Web App config (apiKey & appId) has not been added to js/player-auth.js yet.', false);
          return;
        }
        populatePlayers();
        modal.style.display = 'flex';
      };
      document.getElementById('coblAuthClose').onclick = () => { modal.style.display = 'none'; };
      document.getElementById('coblPlayerSelect').onchange = syncSelectedPlayer;
      document.getElementById('coblEditPhoto').onchange = async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          pendingPhotoData = await compressPhoto(file);
          const prev = document.getElementById('coblPhotoPreview');
          prev.src = pendingPhotoData;
          prev.style.display = 'block';
        } catch (err) { showMsg(err.message, false); }
      };

      if (!initFirebase()) return;

      auth.onAuthStateChanged(user => {
        currentUser = user;
        const btn = document.getElementById('coblAuthOpenBtn');
        if (user) {
          btn.textContent = 'Edit My Profile';
          document.getElementById('coblSignInPane').style.display = 'none';
          document.getElementById('coblEditPane').style.display = 'block';
          document.getElementById('coblSignedAs').textContent = `Signed in as ${user.email || user.displayName}`;
          populatePlayers();
        } else {
          btn.textContent = 'Player Sign In / Edit Profile';
          document.getElementById('coblSignInPane').style.display = 'block';
          document.getElementById('coblEditPane').style.display = 'none';
        }
      });

      document.getElementById('coblGoogleBtn').onclick = async () => {
        try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
        catch (e) { showMsg(e.message, false); }
      };
      document.getElementById('coblEmailSignIn').onclick = async () => {
        const em = document.getElementById('coblEmail').value.trim();
        const pw = document.getElementById('coblPass').value;
        try { await auth.signInWithEmailAndPassword(em, pw); }
        catch (e) { showMsg(e.message, false); }
      };
      document.getElementById('coblEmailSignUp').onclick = async () => {
        const em = document.getElementById('coblEmail').value.trim();
        const pw = document.getElementById('coblPass').value;
        try { await auth.createUserWithEmailAndPassword(em, pw); }
        catch (e) { showMsg(e.message, false); }
      };
      document.getElementById('coblSignOutBtn').onclick = () => auth.signOut();

      document.getElementById('coblSaveProfileBtn').onclick = async () => {
        if (!currentUser) return;
        const pid = document.getElementById('coblPlayerSelect').value;
        const code = document.getElementById('coblClaimInput').value.trim().toUpperCase();
        const pos = document.getElementById('coblEditPos').value;
        const nick = document.getElementById('coblEditNick').value.trim();
        const bio = document.getElementById('coblEditBio').value.trim();
        const existing = firestoreProfiles[pid];
        try {
          if (!existing || existing.ownerUid !== currentUser.uid) {
            if (!code) { showMsg('Please enter your 6-character claim code.', false); return; }
            const cDoc = await db.collection('claimCodes').doc(pid).get();
            if (!cDoc.exists || String(cDoc.data().code).toUpperCase() !== code) {
              showMsg('Invalid claim code for this player.', false);
              return;
            }
          }
          const payload = {
            ownerUid: currentUser.uid,
            position: pos,
            nickname: nick,
            bio: bio,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          };
          if (pendingPhotoData) payload.photo = pendingPhotoData;
          if (!existing) payload.claimCode = code;
          await db.collection('players').doc(pid).set(payload, { merge: true });
          firestoreProfiles[pid] = Object.assign({}, firestoreProfiles[pid] || {}, payload);
          COBLPlayerAuth.applyToRoster(getPlayersMap());
          if (typeof onUpdated === 'function') onUpdated();
          showMsg('Profile saved! Live roster updated.', true);
          syncSelectedPlayer();
        } catch (e) {
          showMsg(e.message, false);
        }
      };
    }
  };
})();
