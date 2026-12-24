(function(){
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyD5pJKHvMyuBu2f34E4qIksfZzSbjXIP2s",
    authDomain: "cobl-street11.firebaseapp.com",
    databaseURL: "https://cobl-street11-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "cobl-street11",
    storageBucket: "cobl-street11.firebasestorage.app",
    messagingSenderId: "97562040111",
    appId: "1:97562040111:web:ce5f693a678dcf4538f3da"
  };

  const ADMIN_EMAIL = "floresegay@gmail.com";
  // Optional: Paste your free Google Apps Script Web App URL here for 100% automatic emails on approval
  const EMAIL_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbzCwWlaB7_zqh-7feks0EaiiZmPRW0ak2cxfEsHuxrgDPXTowf-mncOYyK74HNh2kJXJg/exec";

  async function sendClaimEmail(toEmail, playerName, teamName, jerseyNum, claimCode){
    const subject = `COBL x Street 11 — Your Player Claim Code (${claimCode})`;
    const body = [
      `Hi ${playerName},`,
      ``,
      `Welcome to COBL x Street 11! Your registration has been approved (${teamName}, #${jerseyNum}).`,
      ``,
      `Your 6-character Claim Code: ${claimCode}`,
      ``,
      `Please keep this code. You can use it anytime when signing in on the COBL x Street 11 website or app to update your profile (position, jersey name, rookie/veteran status, nickname, photo, and bio).`,
      ``,
      `Update your profile here: https://floresegay-alt.github.io/cobl-street11/players.html`
    ].join('\n');
    if (EMAIL_WEBHOOK_URL && toEmail) {
      try {
        await fetch(EMAIL_WEBHOOK_URL, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ to: toEmail, subject, body, playerName, teamName, jerseyNum, claimCode })
        });
        return { sent: true, mailto: null };
      } catch {}
    }
    const mailto = toEmail
      ? `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
      : null;
    return { sent: false, mailto };
  }
  const TEAMS_LIST = [
    "Undrafted / Trade Block",
    "Team 1 - Green Hoopers",
    "Team 2 - Pareng Bay",
    "Team 3 - White Kingsmen",
    "Team 4 - Blue Lions",
    "Team 5 - Orange",
    "Team 6 - Red Rebels",
    "Team 7 - Team Aurum",
    "Team 8 - Greyhounds",
    "Team 9 - Kumpadres",
    "Team 10 - Aero Bulls - Purple",
    "Team 11 - The Champs"
  ];
  function getTeamsList(){
    const cfg = window.__coblSiteConfig;
    if (cfg && Array.isArray(cfg.teamsList) && cfg.teamsList.length) {
      const cleaned = cfg.teamsList.map(t => String(t || '').trim()).filter(t => t && t !== 'Undrafted / Trade Block');
      if (cleaned.length) return ['Undrafted / Trade Block', ...cleaned];
    }
    return TEAMS_LIST.slice();
  }

  const isConfigured = FIREBASE_CONFIG.apiKey && !FIREBASE_CONFIG.apiKey.startsWith('PASTE_');
  const FS_CACHE_KEY = 'cobl_fs_profiles_v1';
  const ROSTER_CACHE_KEY = 'cobl_roster_overrides_v1';
  let auth = null, db = null, currentUser = null, firestoreProfiles = {}, rosterOverrides = {}, pendingPhotoData = null, pendingRegPhotoData = null;
  try { const c = localStorage.getItem(FS_CACHE_KEY); if (c) firestoreProfiles = JSON.parse(c) || {}; } catch {}
  try { const r = localStorage.getItem(ROSTER_CACHE_KEY); if (r) rosterOverrides = JSON.parse(r) || {}; } catch {}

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
  const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'player';
  const genClaimCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  };

  function initFirebase(){
    if (!isConfigured || !window.firebase) return false;
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
    return true;
  }

  function isAdmin(){
    return !!(currentUser && String(currentUser.email || '').trim().toLowerCase() === ADMIN_EMAIL);
  }

  window.COBLPlayerAuth = {
    isConfigured: () => isConfigured,
    async loadProfiles(){
      if (!initFirebase()) return {};
      try {
        const [pSnap, rSnap] = await Promise.all([
          db.collection('players').get(),
          db.collection('rosterOverrides').get().catch(() => null)
        ]);
        firestoreProfiles = {};
        pSnap.forEach(doc => { firestoreProfiles[doc.id] = doc.data(); });
        try { localStorage.setItem(FS_CACHE_KEY, JSON.stringify(firestoreProfiles)); } catch {}
        if (rSnap) {
          rosterOverrides = {};
          rSnap.forEach(doc => { rosterOverrides[doc.id] = doc.data(); });
          try { localStorage.setItem(ROSTER_CACHE_KEY, JSON.stringify(rosterOverrides)); } catch {}
        }
      } catch (e) {
        console.warn('Firestore profiles load skipped:', e.message);
      }
      return firestoreProfiles;
    },
    applyToRoster(playersObj){
      if (!playersObj) return;
      Object.keys(rosterOverrides).forEach(pid => {
        const ov = rosterOverrides[pid];
        if (!ov) return;
        if (ov.deleted) {
          delete playersObj[pid];
          return;
        }
        if (!playersObj[pid]) {
          playersObj[pid] = {
            name: ov.name || 'New Player',
            team: ov.team || 'Undrafted / Trade Block',
            number: ov.number != null ? ov.number : 0,
            position: ov.position || '',
            jerseyName: ov.jerseyName || '',
            rookie: ov.rookie === true,
            availability: ov.availability || '',
            classification: ov.classification || '',
            photo: ov.photo || '',
            undrafted: (ov.team || 'Undrafted / Trade Block') === 'Undrafted / Trade Block'
          };
        } else {
          if (ov.team) {
            playersObj[pid].team = ov.team;
            playersObj[pid].undrafted = ov.team === 'Undrafted / Trade Block';
          }
          if (ov.name) playersObj[pid].name = ov.name;
          if (ov.number != null) playersObj[pid].number = ov.number;
          if (ov.position) playersObj[pid].position = ov.position;
          if (ov.jerseyName != null) playersObj[pid].jerseyName = ov.jerseyName;
          if (ov.availability != null) playersObj[pid].availability = ov.availability;
          if (ov.rookie != null) playersObj[pid].rookie = ov.rookie;
          if (ov.photo) playersObj[pid].photo = ov.photo;
        }
      });
      Object.keys(firestoreProfiles).forEach(pid => {
        if (!playersObj[pid]) return;
        const ov = firestoreProfiles[pid];
        if (ov.position) playersObj[pid].position = ov.position;
        if (ov.bio != null) playersObj[pid].bio = ov.bio;
        if (ov.nickname != null) playersObj[pid].nickname = ov.nickname;
        if (ov.jerseyName != null) playersObj[pid].jerseyName = ov.jerseyName;
        if (ov.rookie !== undefined) playersObj[pid].rookie = ov.rookie === true || ov.rookie === 'true';
        if (ov.classification != null) playersObj[pid].classification = ov.classification;
        if (ov.photo) playersObj[pid].photo = ov.photo;
      });
    },
    mountUI(getPlayersMap, onUpdated){
      if (!document.getElementById('cobl-auth-responsive-css')) {
        const rs = document.createElement('style');
        rs.id = 'cobl-auth-responsive-css';
        rs.textContent = `
          #playerAuthBar button, #coblAuthModal button, #coblRegModal button, #coblAdminModal button, #coblConfirmModal button {
            touch-action: manipulation;
            -webkit-tap-highlight-color: transparent;
          }
          #coblAuthModal > div, #coblRegModal > div, #coblAdminModal > div {
            max-height: 90vh;
            overflow-y: auto;
            -webkit-overflow-scrolling: touch;
          }
          @media (max-width: 560px) {
            #playerAuthBar { flex-direction: column; align-items: stretch !important; gap: 8px !important; }
            #coblAuthActions { margin-left: 0 !important; width: 100%; justify-content: flex-start; }
            #coblAuthActions .filter-btn { flex: 1 1 auto; text-align: center; }
            #coblRegForm > div[style*="grid-template-columns"],
            #coblEditPane div[style*="grid-template-columns"] {
              grid-template-columns: 1fr !important;
            }
            #coblAuthModal input, #coblAuthModal select, #coblAuthModal textarea,
            #coblRegModal input, #coblRegModal select, #coblRegModal textarea,
            #coblAdminModal input, #coblAdminModal select, #coblAdminModal textarea {
              font-size: 16px !important;
            }
          }
        `;
        document.head.appendChild(rs);
      }
      const host = document.getElementById('playerAuthBar');
      if (!host) return;

      // Action buttons container on the right side of playerAuthBar
      let actionsWrap = document.getElementById('coblAuthActions');
      if (!actionsWrap) {
        actionsWrap = document.createElement('div');
        actionsWrap.id = 'coblAuthActions';
        actionsWrap.style.cssText = 'margin-left:auto;display:flex;flex-wrap:wrap;gap:8px;align-items:center;';
        host.appendChild(actionsWrap);
      }

      if (!document.getElementById('coblAdminBtn')) {
        const adminBtn = document.createElement('button');
        adminBtn.type = 'button';
        adminBtn.className = 'filter-btn';
        adminBtn.id = 'coblAdminBtn';
        adminBtn.style.cssText = 'display:none;background:#f59e0b;color:#111827;border-color:#f59e0b;';
        adminBtn.textContent = 'Admin: Approvals & Draft';
        actionsWrap.appendChild(adminBtn);
      }

      if (!document.getElementById('coblDownloadCsvBtn')) {
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'filter-btn';
        dlBtn.id = 'coblDownloadCsvBtn';
        dlBtn.style.cssText = 'display:none;background:#0ea5e9;color:#fff;border-color:#0ea5e9;';
        dlBtn.textContent = 'Download Players CSV';
        actionsWrap.appendChild(dlBtn);
      }

      if (!document.getElementById('coblRegOpenBtn')) {
        const regBtn = document.createElement('button');
        regBtn.type = 'button';
        regBtn.className = 'filter-btn';
        regBtn.id = 'coblRegOpenBtn';
        regBtn.style.cssText = 'background:#0f766e;color:#fff;border-color:#0f766e;';
        regBtn.textContent = 'Register (Draft Pool)';
        actionsWrap.appendChild(regBtn);
      }

      if (!document.getElementById('coblAuthOpenBtn')) {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'filter-btn';
        openBtn.id = 'coblAuthOpenBtn';
        openBtn.style.cssText = 'background:#1b3fd8;color:#fff;border-color:#1b3fd8;';
        openBtn.textContent = 'Player Sign In / Edit Profile';
        actionsWrap.appendChild(openBtn);
      }

      this.loadProfiles().then(() => {
        const map = getPlayersMap();
        if (map && Object.keys(map).length) {
          this.applyToRoster(map);
          if (typeof onUpdated === 'function') onUpdated();
        }
      });

      // 1. Player Profile Portal Modal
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
              <div id="coblAdminNameWrap" style="display:none;">
                <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Player Full Name (Admin)</label>
                <input id="coblEditName" type="text" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Position</label>
              <select id="coblEditPos" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                <option value="">Keep current</option>
                <option>Point Guard</option><option>Shooting Guard</option><option>Small Forward</option><option>Power Forward</option><option>Center</option>
              </select>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Rookie / Veteran</label>
                  <select id="coblEditRookie" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;">
                    <option value="false">Veteran</option>
                    <option value="true">Rookie</option>
                  </select>
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Jersey Name</label>
                  <input id="coblEditJerseyName" type="text" placeholder="Name on jersey" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;">
                </div>
              </div>
              <div id="coblAdminClassWrap" style="display:none;margin-bottom:10px;">
                <label style="display:block;font-size:12px;color:#facc15;margin-bottom:4px;">Player Classification (Admin Only)</label>
                <input id="coblEditClass" type="text" list="coblClassList" placeholder="e.g. A, B, C" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #f59e0b;background:#1e293b;color:#fff;">
                <datalist id="coblClassList"><option value="A"><option value="B"><option value="C"></datalist>
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Nickname</label>
              <input id="coblEditNick" type="text" placeholder="Optional nickname" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Profile Photo (Optional)</label>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
                <img id="coblPhotoPreview" src="" alt="" style="display:none;width:44px;height:44px;border-radius:8px;object-fit:cover;border:1px solid #475569;">
                <input id="coblEditPhoto" type="file" accept="image/*" style="flex:1;font-size:12px;color:#cbd5e1;">
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Player Bio</label>
              <textarea id="coblEditBio" rows="3" placeholder="Short basketball bio or motto..." style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:12px;"></textarea>
              <button type="button" id="coblSaveProfileBtn" style="width:100%;padding:10px;border-radius:8px;border:0;background:#facc15;color:#111827;font-weight:800;cursor:pointer;">Save Profile to Live Roster</button>
              <button type="button" id="coblDeletePlayerBtn" style="display:none;width:100%;margin-top:8px;padding:9px;border-radius:8px;border:1px solid #ef4444;background:rgba(239,68,68,0.14);color:#fca5a5;font-weight:700;cursor:pointer;">Delete Player from Roster</button>
            </div>
          </div>`;
        document.body.appendChild(modal);
      }

      // 2. Player Registration Modal (Google Form Format, Subject to Admin Approval)
      let regModal = document.getElementById('coblRegModal');
      if (!regModal) {
        regModal = document.createElement('div');
        regModal.id = 'coblRegModal';
        regModal.style.cssText = 'display:none;position:fixed;inset:0;z-index:9999;background:rgba(5,8,20,.72);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:16px;';
        regModal.innerHTML = `
          <div style="background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,.16);border-radius:16px;max-width:520px;width:100%;padding:22px;position:relative;box-shadow:0 20px 50px rgba(0,0,0,.5);max-height:90vh;overflow:auto;">
            <button type="button" id="coblRegClose" style="position:absolute;top:12px;right:14px;background:transparent;border:0;color:#94a3b8;font-size:22px;cursor:pointer;">&times;</button>
            <h3 style="margin:0 0 6px;font-size:20px;color:#fff;">COBL Player Registration</h3>
            <p style="margin:0 0 14px;font-size:13px;color:#94a3b8;">Submit your details for the Undrafted / Draft Pool. Entries appear on the roster after league admin approval.</p>
            <div id="coblRegMsg" style="display:none;margin-bottom:12px;padding:9px 12px;border-radius:8px;font-size:13px;"></div>
            <form id="coblRegForm">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Participant Full Name *</label>
                  <input name="fullName" required type="text" placeholder="e.g. Juan Dela Cruz" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Email Address *</label>
                  <input name="email" required type="email" placeholder="player@email.com" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                </div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Contact Phone Number *</label>
                  <input name="phone" required type="text" placeholder="e.g. 9123 4567" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Player Position *</label>
                  <select name="position" required style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                    <option value="">Select position</option>
                    <option>Point Guard</option><option>Shooting Guard</option><option>Small Forward</option><option>Power Forward</option><option>Center</option>
                  </select>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Played in Calle Onse before? *</label>
                  <select name="playedBefore" required style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                    <option value="No">No (Rookie)</option>
                    <option value="Yes">Yes (Veteran)</option>
                  </select>
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Availability *</label>
                  <select name="availability" required style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                    <option>Both Saturday and Sunday</option>
                    <option>Saturday Only</option>
                    <option>Sunday Only</option>
                  </select>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Preferred Jersey # *</label>
                  <input name="jerseyNumber" required type="number" min="0" max="999" placeholder="e.g. 23" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Jersey Name *</label>
                  <input name="jerseyName" required type="text" placeholder="Name on jersey" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                </div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Upper Jersey Size *</label>
                  <select name="upperSize" required style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                    <option>Small</option><option>Medium</option><option selected>Large</option><option>XL</option><option>2XL</option><option>3XL</option><option>4XL</option>
                  </select>
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Short Size *</label>
                  <select name="shortSize" required style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                    <option>Small</option><option>Medium</option><option selected>Large</option><option>XL</option><option>2XL</option><option>3XL</option><option>4XL</option>
                  </select>
                </div>
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Allergies or Medical Conditions (State "None" if N/A)</label>
              <input name="medical" type="text" value="None" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Emergency Contact Name</label>
                  <input name="emergencyName" type="text" placeholder="Full name" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Relationship to Player</label>
                  <input name="emergencyRel" type="text" placeholder="e.g. Spouse, Sibling" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;">
                </div>
              </div>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Emergency Contact Phone Number</label>
              <input name="emergencyPhone" type="text" placeholder="Phone number" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:14px;">
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Facial Photo (Required — Clear Face Shot) *</label>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
                <img id="coblRegPhotoPreview" src="" alt="" style="display:none;width:52px;height:52px;border-radius:8px;object-fit:cover;border:1px solid #475569;">
                <input id="coblRegPhoto" name="regPhoto" required type="file" accept="image/*" style="flex:1;font-size:12px;color:#cbd5e1;">
              </div>
              <button type="submit" style="width:100%;padding:11px;border-radius:8px;border:0;background:#10b981;color:#06281e;font-weight:800;cursor:pointer;">Submit Registration for Approval</button>
            </form>
          </div>`;
        document.body.appendChild(regModal);
      }

      // 3. Admin Approvals & Draft/Trade Modal (floresegay@gmail.com only)
      let adminModal = document.getElementById('coblAdminModal');
      if (!adminModal) {
        adminModal = document.createElement('div');
        adminModal.id = 'coblAdminModal';
        adminModal.style.cssText = 'display:none;position:fixed;inset:0;z-index:9999;background:rgba(5,8,20,.78);backdrop-filter:blur(4px);align-items:center;justify-content:center;padding:16px;';
        adminModal.innerHTML = `
          <div style="background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,.16);border-radius:16px;max-width:680px;width:100%;padding:22px;position:relative;box-shadow:0 20px 50px rgba(0,0,0,.5);max-height:90vh;overflow:auto;">
            <button type="button" id="coblAdminClose" style="position:absolute;top:12px;right:14px;background:transparent;border:0;color:#94a3b8;font-size:22px;cursor:pointer;">&times;</button>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-right:28px;margin-bottom:8px;flex-wrap:wrap;">
              <h3 style="margin:0;font-size:20px;color:#facc15;">Admin: Approvals &amp; Draft / Trade</h3>
              <button type="button" id="coblAdminSignOutBtn" style="padding:5px 12px;border-radius:8px;border:1px solid rgba(239,68,68,0.5);background:rgba(239,68,68,0.14);color:#fca5a5;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;">Sign Out</button>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
              <button type="button" id="coblTabPending" class="filter-btn active" style="background:#1b3fd8;color:#fff;border-color:#1b3fd8;">Pending Approvals</button>
              <button type="button" id="coblTabTrade" class="filter-btn">Draft / Trade / Delete</button>
              <button type="button" id="coblTabSite" class="filter-btn">Teams &amp; Season</button>
            </div>
            <div id="coblAdminMsg" style="display:none;margin-bottom:12px;padding:9px 12px;border-radius:8px;font-size:13px;"></div>
            <div id="coblPendingPane">Loading pending registrations...</div>
            <div id="coblTradePane" style="display:none;">
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Player to Trade / Move</label>
              <select id="coblTradePlayer" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;"></select>
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Swap With Another Player (Optional — 2-Way Team Swap)</label>
              <select id="coblTradeSwapWith" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:10px;"></select>
              <div id="coblSwapPreview" style="display:none;padding:10px 12px;border-radius:8px;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.35);color:#fde68a;font-size:12.5px;margin-bottom:12px;line-height:1.5;"></div>
              <div id="coblDirectMoveRow" style="display:grid;grid-template-columns:2fr 1fr;gap:10px;margin-bottom:12px;">
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Assign Team</label>
                  <select id="coblTradeTeam" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;"></select>
                </div>
                <div>
                  <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Jersey #</label>
                  <input id="coblTradeNum" type="number" min="0" max="999" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;">
                </div>
              </div>
              <button type="button" id="coblTradeSave" style="width:100%;padding:10px;border-radius:8px;border:0;background:#facc15;color:#111827;font-weight:800;cursor:pointer;">Approve &amp; Save Trade</button>
              <button type="button" id="coblTradeClaimCode" style="width:100%;margin-top:8px;padding:9px;border-radius:8px;border:1px solid #38bdf8;background:rgba(56,189,248,0.14);color:#7dd3fc;font-weight:700;cursor:pointer;">View / Generate Claim Code</button>
              <button type="button" id="coblTradeDelete" style="width:100%;margin-top:8px;padding:9px;border-radius:8px;border:1px solid #ef4444;background:rgba(239,68,68,0.14);color:#fca5a5;font-weight:700;cursor:pointer;">Delete Selected Player</button>
            </div>
            <div id="coblSitePane" style="display:none;">
              <label style="display:block;font-size:12px;color:#94a3b8;margin-bottom:4px;">Season Title / Number (e.g. Season 3, Season 4)</label>
              <input id="coblSiteSeason" type="text" value="Season 3" style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff;margin-bottom:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <label style="font-size:12px;color:#94a3b8;">Teams (<span id="coblTeamCount">11</span> active) — Edit, Add, or Delete</label>
                <button type="button" id="coblAddTeamBtn" style="padding:4px 10px;border-radius:6px;border:1px solid #38bdf8;background:rgba(56,189,248,0.15);color:#38bdf8;font-size:11px;font-weight:800;cursor:pointer;">+ Add Team</button>
              </div>
              <div id="coblSiteTeamsList" style="display:grid;gap:8px;margin-bottom:12px;"></div>
              <button type="button" id="coblSiteSave" style="width:100%;padding:10px;border-radius:8px;border:0;background:#10b981;color:#06281e;font-weight:800;cursor:pointer;">Save Teams &amp; Season to Backend</button>
            </div>
          </div>`;
        document.body.appendChild(adminModal);
      }

      const showConfirmModal = (title, message, confirmLabel='Delete') => {
        return new Promise((resolve) => {
          let cm = document.getElementById('coblConfirmModal');
          if (!cm) {
            cm = document.createElement('div');
            cm.id = 'coblConfirmModal';
            cm.style.cssText = 'display:none;position:fixed;inset:0;z-index:10050;background:rgba(2,6,23,0.84);align-items:center;justify-content:center;padding:16px;';
            cm.innerHTML = `
              <div style="width:100%;max-width:380px;background:#0f172a;color:#f8fafc;border:1px solid #ef4444;border-radius:14px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,0.65);font-family:inherit;">
                <h4 id="coblConfirmTitle" style="margin:0 0 8px;font-size:17px;color:#fca5a5;">Confirm</h4>
                <p id="coblConfirmMsg" style="margin:0 0 18px;font-size:13px;line-height:1.5;color:#cbd5e1;"></p>
                <div style="display:flex;gap:10px;justify-content:flex-end;">
                  <button type="button" id="coblConfirmCancel" style="padding:8px 14px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#e2e8f0;font-weight:700;cursor:pointer;">Cancel</button>
                  <button type="button" id="coblConfirmOk" style="padding:8px 16px;border-radius:8px;border:0;background:#ef4444;color:#fff;font-weight:800;cursor:pointer;">Delete</button>
                </div>
              </div>`;
            document.body.appendChild(cm);
          }
          document.getElementById('coblConfirmTitle').textContent = title || 'Confirm Action';
          document.getElementById('coblConfirmMsg').textContent = message || 'Are you sure?';
          const okBtn = document.getElementById('coblConfirmOk');
          const cancelBtn = document.getElementById('coblConfirmCancel');
          okBtn.textContent = confirmLabel;
          cm.style.display = 'flex';
          const cleanup = (res) => {
            cm.style.display = 'none';
            okBtn.onclick = null;
            cancelBtn.onclick = null;
            cm.onclick = null;
            resolve(res);
          };
          okBtn.onclick = () => cleanup(true);
          cancelBtn.onclick = () => cleanup(false);
          cm.onclick = (e) => { if (e.target === cm) cleanup(false); };
        });
      };

      const showMsg = (txt, ok, elId='coblAuthMsg') => {
        const m = document.getElementById(elId);
        if (!m) return;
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
        const adminMode = isAdmin();
        const alreadyOwned = adminMode || (currentUser && ov.ownerUid === currentUser.uid);
        document.getElementById('coblClaimWrap').style.display = alreadyOwned ? 'none' : 'block';
        document.getElementById('coblAdminNameWrap').style.display = adminMode ? 'block' : 'none';
        document.getElementById('coblAdminClassWrap').style.display = adminMode ? 'block' : 'none';
        document.getElementById('coblDeletePlayerBtn').style.display = adminMode ? 'block' : 'none';
        if (adminMode) {
          document.getElementById('coblEditName').value = p.name || '';
          document.getElementById('coblEditClass').value = (ov.classification != null ? ov.classification : p.classification) || '';
        }
        document.getElementById('coblEditPos').value = ov.position || p.position || '';
        const isRookie = ov.rookie !== undefined ? (ov.rookie === true || ov.rookie === 'true') : (p.rookie === true);
        document.getElementById('coblEditRookie').value = isRookie ? 'true' : 'false';
        document.getElementById('coblEditJerseyName').value = (ov.jerseyName != null ? ov.jerseyName : p.jerseyName) || '';
        document.getElementById('coblEditNick').value = ov.nickname || p.nickname || '';
        document.getElementById('coblEditBio').value = ov.bio || p.bio || '';
        pendingPhotoData = null;
        const prev = document.getElementById('coblPhotoPreview');
        const curPhoto = ov.photo || p.photo || '';
        if (curPhoto) { prev.src = curPhoto; prev.style.display = 'block'; } else { prev.style.display = 'none'; }
        const fIn = document.getElementById('coblEditPhoto');
        if (fIn) fIn.value = '';
      };

      const loadPendingAdmin = async () => {
        if (!isAdmin() || !db) return;
        const pane = document.getElementById('coblPendingPane');
        pane.innerHTML = 'Loading pending registrations...';
        try {
          const snap = await db.collection('pendingRegistrations').where('status', '==', 'pending').get();
          const items = [];
          snap.forEach(d => items.push({ id: d.id, ...d.data() }));
          const adminBtn = document.getElementById('coblAdminBtn');
          if (adminBtn) adminBtn.textContent = items.length ? `Admin: Approvals (${items.length})` : 'Admin: Approvals & Draft';
          if (!items.length) {
            pane.innerHTML = '<div style="padding:16px;text-align:center;color:#94a3b8;border:1px dashed #334155;border-radius:10px;">No pending registrations right now.</div>';
            return;
          }
          const teamOpts = getTeamsList().map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
          pane.innerHTML = items.map(it => `
            <div style="border:1px solid #334155;border-radius:10px;padding:12px;margin-bottom:10px;background:#1e293b;">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
                ${it.photo ? `<img src="${esc(it.photo)}" alt="" style="width:48px;height:48px;border-radius:8px;object-fit:cover;border:1px solid #475569;flex-shrink:0;">` : ''}
                <div style="flex:1;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <b style="font-size:15px;color:#fff;">${esc(it.fullName)}</b>
                <span style="font-size:12px;color:#facc15;">#${esc(it.jerseyNumber)} &bull; ${esc(it.position)} &bull; ${it.playedBefore === 'Yes' ? 'Veteran' : 'Rookie'}</span>
                </div>
              </div>
              <div style="font-size:12px;color:#cbd5e1;line-height:1.5;margin-bottom:8px;">
                ${it.email ? `Email: <b>${esc(it.email)}</b> &bull; ` : ''}Phone: <b>${esc(it.phone)}</b> &bull; Jersey: <b>${esc(it.jerseyName)}</b> (${esc(it.upperSize)} / ${esc(it.shortSize)})<br>
                Availability: <b>${esc(it.availability)}</b> &bull; Medical: ${esc(it.medical || 'None')}<br>
                Emergency: ${esc(it.emergencyName || 'N/A')} (${esc(it.emergencyRel || 'N/A')}) — ${esc(it.emergencyPhone || 'N/A')}
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <select data-reg-team="${esc(it.id)}" style="flex:1;min-width:170px;padding:6px 8px;border-radius:6px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:12px;">${teamOpts}</select>
                <button type="button" data-reg-approve="${esc(it.id)}" style="padding:6px 12px;border-radius:6px;border:0;background:#10b981;color:#06281e;font-weight:700;cursor:pointer;font-size:12px;">Approve</button>
                <button type="button" data-reg-reject="${esc(it.id)}" style="padding:6px 12px;border-radius:6px;border:0;background:#ef4444;color:#fff;font-weight:700;cursor:pointer;font-size:12px;">Reject</button>
              </div>
            </div>
          `).join('');

          pane.querySelectorAll('[data-reg-approve]').forEach(btn => {
            btn.onclick = async () => {
              const regId = btn.getAttribute('data-reg-approve');
              const it = items.find(x => x.id === regId);
              const selTeam = pane.querySelector(`[data-reg-team="${regId}"]`).value;
              const pid = `reg-${slugify(it.fullName)}-${regId.slice(0,5)}`;
              const pub = {
                name: it.fullName,
                team: selTeam,
                number: Number(it.jerseyNumber) || 0,
                position: it.position || '',
                jerseyName: it.jerseyName || '',
                rookie: it.playedBefore !== 'Yes',
                availability: it.availability || '',
                undrafted: selTeam === 'Undrafted / Trade Block',
                approvedAt: firebase.firestore.FieldValue.serverTimestamp()
              };
              if (it.photo) pub.photo = it.photo;
              const claimCode = genClaimCode();
              await db.collection('rosterOverrides').doc(pid).set(pub, { merge: true });
              await db.collection('claimCodes').doc(pid).set({ code: claimCode, name: it.fullName, team: selTeam, number: pub.number });
              await db.collection('pendingRegistrations').doc(regId).update({ status: 'approved', assignedTeam: selTeam, playerId: pid, claimCode });
              rosterOverrides[pid] = pub;
              try { localStorage.setItem(ROSTER_CACHE_KEY, JSON.stringify(rosterOverrides)); } catch {}
              COBLPlayerAuth.applyToRoster(getPlayersMap());
              if (typeof onUpdated === 'function') onUpdated();
              const emailRes = await sendClaimEmail(it.email || '', it.fullName, selTeam, pub.number, claimCode);
              if (emailRes.sent) {
                showMsg(`Approved ${it.fullName} to ${selTeam}! Claim Code ${claimCode} auto-emailed to ${it.email}.`, true, 'coblAdminMsg');
              } else {
                const msgEl = document.getElementById('coblAdminMsg');
                showMsg(`Approved ${it.fullName} to ${selTeam}! Claim Code: ${claimCode}`, true, 'coblAdminMsg');
                if (msgEl && emailRes.mailto) {
                  const link = document.createElement('a');
                  link.href = emailRes.mailto;
                  link.textContent = `Email Claim Code to ${it.email}`;
                  link.style.cssText = 'display:inline-block;margin-left:10px;padding:3px 9px;border-radius:6px;background:#38bdf8;color:#082f49;font-weight:800;text-decoration:none;font-size:12px;';
                  msgEl.appendChild(link);
                }
              }
              loadPendingAdmin();
              populateTradePane();
            };
          });

          pane.querySelectorAll('[data-reg-reject]').forEach(btn => {
            btn.onclick = async () => {
              const regId = btn.getAttribute('data-reg-reject');
              const ok = await showConfirmModal('Reject Registration', 'Are you sure you want to reject and remove this pending registration?', 'Reject');
              if (!ok) return;
              await db.collection('pendingRegistrations').doc(regId).update({ status: 'rejected' });
              showMsg('Registration rejected.', true, 'coblAdminMsg');
              loadPendingAdmin();
            };
          });
        } catch (e) {
          pane.innerHTML = `<div style="color:#fca5a5;">Error loading pending registrations: ${esc(e.message)}</div>`;
        }
      };

      const populateTradePane = (preselectId) => {
        const pSel = document.getElementById('coblTradePlayer');
        const sSel = document.getElementById('coblTradeSwapWith');
        const tSel = document.getElementById('coblTradeTeam');
        const nIn = document.getElementById('coblTradeNum');
        const prev = document.getElementById('coblSwapPreview');
        const dirRow = document.getElementById('coblDirectMoveRow');
        const map = getPlayersMap() || {};
        const list = Object.entries(map).sort((a,b) => {
          const au = (a[1].team === 'Undrafted / Trade Block') ? 0 : 1;
          const bu = (b[1].team === 'Undrafted / Trade Block') ? 0 : 1;
          return au - bu || (a[1].team||'').localeCompare(b[1].team||'') || (a[1].name||'').localeCompare(b[1].name||'');
        });
        const opts = list.map(([id, p]) => `<option value="${esc(id)}">${esc(p.team)} — #${esc(p.number)} ${esc(p.name)}</option>`).join('');
        pSel.innerHTML = opts;
        if (preselectId && map[preselectId]) pSel.value = preselectId;
        sSel.innerHTML = `<option value="">— No swap (just move player to team below) —</option>` + opts;
        tSel.innerHTML = getTeamsList().map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
        const syncTrade = () => {
          const pA = map[pSel.value] || {};
          const swapId = sSel.value;
          if (swapId && swapId !== pSel.value && map[swapId]) {
            const pB = map[swapId];
            dirRow.style.display = 'none';
            prev.style.display = 'block';
            prev.innerHTML = `<b>2-Way Swap Preview:</b><br>&bull; <b>${esc(pA.name)}</b> moves to <b>${esc(pB.team)}</b><br>&bull; <b>${esc(pB.name)}</b> moves to <b>${esc(pA.team)}</b>`;
          } else {
            dirRow.style.display = 'grid';
            prev.style.display = 'none';
            tSel.value = pA.team || 'Undrafted / Trade Block';
            nIn.value = pA.number != null ? pA.number : 0;
          }
        };
        pSel.onchange = syncTrade;
        sSel.onchange = syncTrade;
        syncTrade();
      };

      document.getElementById('coblAuthOpenBtn').onclick = () => {
        if (!initFirebase()) {
          modal.style.display = 'flex';
          document.getElementById('coblSignInPane').style.display = 'none';
          document.getElementById('coblEditPane').style.display = 'none';
          showMsg('Firebase Web App config has not been added to js/player-auth.js yet.', false);
          return;
        }
        populatePlayers();
        modal.style.display = 'flex';
      };
      document.getElementById('coblAuthClose').onclick = () => { modal.style.display = 'none'; };
      document.getElementById('coblRegOpenBtn').onclick = () => {
        initFirebase();
        document.getElementById('coblRegMsg').style.display = 'none';
        regModal.style.display = 'flex';
      };
      document.getElementById('coblRegClose').onclick = () => { regModal.style.display = 'none'; };
      const _admBtn = document.getElementById('coblAdminBtn');
      if (_admBtn) {
        _admBtn.onclick = (e) => {
          if (!isAdmin()) {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            return false;
          }
          const msg = document.getElementById('coblAdminMsg');
          if (msg) msg.style.display = 'none';
          const pp = document.getElementById('coblPendingPane');
          const tp = document.getElementById('coblTradePane');
          if (pp) pp.style.display = 'block';
          if (tp) tp.style.display = 'none';
          if (typeof loadPendingAdmin === 'function') loadPendingAdmin();
          adminModal.style.display = 'flex';
        };
      }
      document.getElementById('coblAdminClose').onclick = () => { adminModal.style.display = 'none'; };
      const adminSignOutBtn = document.getElementById('coblAdminSignOutBtn');
      if (adminSignOutBtn) {
        adminSignOutBtn.onclick = async () => {
          const ok = await showConfirmModal(
            'Sign Out of Admin',
            'Are you sure you want to sign out of your admin account? You will need to sign back in to manage approvals, drafts, trades, or teams.',
            'Sign Out'
          );
          if (!ok) return;
          adminModal.style.display = 'none';
          try { await auth.signOut(); } catch (e) { console.error(e); }
        };
      }
      const renderSiteTeamRows = (teamsArr, teamMap) => {
        const wrap = document.getElementById('coblSiteTeamsList');
        const countEl = document.getElementById('coblTeamCount');
        const renderRow = (t, idx) => {
          const val = (teamMap && teamMap[t]) || t;
          const label = t.includes(' - ') ? t.split(' - ')[0] : `Team ${idx + 1}`;
          return `<div class="cobl-site-team-row" style="display:flex;align-items:center;gap:8px;"><span style="font-size:11px;color:#94a3b8;min-width:64px;">${esc(label)}</span><input class="cobl-site-team-input" data-team-orig="${esc(t)}" type="text" value="${esc(val)}" style="flex:1;padding:7px 10px;border-radius:7px;border:1px solid #334155;background:#1e293b;color:#fff;font-size:13px;"><button type="button" class="cobl-del-team-btn" style="padding:6px 9px;border-radius:6px;border:1px solid #ef4444;background:rgba(239,68,68,0.14);color:#fca5a5;font-size:11px;font-weight:700;cursor:pointer;">Del</button></div>`;
        };
        wrap.innerHTML = teamsArr.map((t, idx) => renderRow(t, idx)).join('');
        const updateCount = () => {
          if (countEl) countEl.textContent = wrap.querySelectorAll('.cobl-site-team-row').length;
        };
        updateCount();
        wrap.querySelectorAll('.cobl-del-team-btn').forEach(btn => {
          btn.onclick = async () => {
            const row = btn.closest('.cobl-site-team-row');
            const name = row.querySelector('.cobl-site-team-input').value.trim() || 'this team';
            const ok = await showConfirmModal('Delete Team', `Are you sure you want to delete "${name}" from the active teams list?`, 'Delete Team');
            if (!ok) return;
            row.remove();
            updateCount();
          };
        });
      };

      const populateSitePane = async () => {
        const cfg = Object.assign({ seasonLabel: 'Season 3', teamNames: {} }, window.__coblSiteConfig || {});
        if (db) {
          try {
            const snap = await db.collection('siteSettings').doc('config').get();
            if (snap.exists) Object.assign(cfg, snap.data());
          } catch {}
        }
        document.getElementById('coblSiteSeason').value = cfg.seasonLabel || 'Season 3';
        const baseTeams = (Array.isArray(cfg.teamsList) && cfg.teamsList.length)
          ? cfg.teamsList.filter(t => t && t !== 'Undrafted / Trade Block')
          : TEAMS_LIST.filter(t => t !== 'Undrafted / Trade Block');
        renderSiteTeamRows(baseTeams, cfg.teamNames || {});
      };

      document.getElementById('coblAddTeamBtn').onclick = () => {
        const wrap = document.getElementById('coblSiteTeamsList');
        const currentInputs = [...wrap.querySelectorAll('.cobl-site-team-input')];
        const nextNum = currentInputs.length + 1;
        const newTeam = `Team ${nextNum} - New Team`;
        const currentList = currentInputs.map(inp => inp.value.trim()).filter(Boolean);
        currentList.push(newTeam);
        renderSiteTeamRows(currentList, {});
      };

      const deletePlayerById = async (pid, msgElId) => {
        if (!isAdmin() || !db || !pid) return;
        const map = getPlayersMap() || {};
        const p = map[pid];
        if (!p) return;
        const ok = await showConfirmModal('Delete Player', `Are you sure you want to delete ${p.name} (#${p.number}, ${p.team}) from the live roster?`, 'Delete Player');
        if (!ok) return;
        try {
          const ov = { deleted: true, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
          await db.collection('rosterOverrides').doc(pid).set(ov, { merge: true });
          rosterOverrides[pid] = ov;
          try { localStorage.setItem(ROSTER_CACHE_KEY, JSON.stringify(rosterOverrides)); } catch {}
          COBLPlayerAuth.applyToRoster(map);
          if (typeof onUpdated === 'function') onUpdated();
          populatePlayers();
          populateTradePane();
          showMsg(`Deleted ${p.name} from live roster.`, true, msgElId);
        } catch (e) {
          showMsg(e.message, false, msgElId);
        }
      };

      document.getElementById('coblTabPending').onclick = () => {
        document.getElementById('coblPendingPane').style.display = 'block';
        document.getElementById('coblTradePane').style.display = 'none';
        document.getElementById('coblSitePane').style.display = 'none';
        if (typeof loadPendingAdmin === 'function') loadPendingAdmin();
      };
      document.getElementById('coblTabTrade').onclick = () => {
        document.getElementById('coblPendingPane').style.display = 'none';
        document.getElementById('coblSitePane').style.display = 'none';
        document.getElementById('coblTradePane').style.display = 'block';
        document.getElementById('coblSitePane').style.display = 'none';
        populateTradePane();
      };
      document.getElementById('coblTabSite').onclick = () => {
        document.getElementById('coblPendingPane').style.display = 'none';
        document.getElementById('coblTradePane').style.display = 'none';
        document.getElementById('coblSitePane').style.display = 'block';
        populateSitePane();
      };
      document.getElementById('coblTradeDelete').onclick = () => deletePlayerById(document.getElementById('coblTradePlayer').value, 'coblAdminMsg');
      document.getElementById('coblTradeClaimCode').onclick = async () => {
        if (!isAdmin() || !db) return;
        const pid = document.getElementById('coblTradePlayer').value;
        const map = getPlayersMap() || {};
        const p = map[pid] || {};
        try {
          const doc = await db.collection('claimCodes').doc(pid).get();
          if (doc.exists && doc.data().code) {
            showMsg(`Claim Code for ${p.name}: ${doc.data().code}`, true, 'coblAdminMsg');
          } else {
            const code = genClaimCode();
            await db.collection('claimCodes').doc(pid).set({ code, name: p.name || '', team: p.team || '', number: p.number ?? 0 });
            showMsg(`Generated Claim Code for ${p.name}: ${code}`, true, 'coblAdminMsg');
          }
        } catch (e) {
          showMsg(e.message, false, 'coblAdminMsg');
        }
      };
      document.getElementById('coblDeletePlayerBtn').onclick = () => deletePlayerById(document.getElementById('coblPlayerSelect').value, 'coblAuthMsg');
      document.getElementById('coblSiteSave').onclick = async () => {
        if (!isAdmin() || !db) return;
        const seasonLabel = document.getElementById('coblSiteSeason').value.trim() || 'Season 3';
        const teamNames = {};
        const teamsList = [];
        document.querySelectorAll('#coblSiteTeamsList .cobl-site-team-input').forEach(inp => {
          const orig = inp.getAttribute('data-team-orig');
          const val = inp.value.trim() || orig;
          if (val) {
            teamsList.push(val);
            if (orig) teamNames[orig] = val;
          }
        });
        try {
          await db.collection('siteSettings').doc('config').set({
            seasonLabel,
            teamNames,
            teamsList,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          const cfg = { seasonLabel, teamNames, teamsList };
          try { localStorage.setItem('cobl_site_config_v1', JSON.stringify(cfg)); } catch {}
          if (window.__coblApplySiteConfig) window.__coblApplySiteConfig(cfg);
          showMsg('Saved team names & season to backend!', true, 'coblAdminMsg');
        } catch (e) {
          showMsg(e.message, false, 'coblAdminMsg');
        }
      };

      document.getElementById('coblTradeSave').onclick = async () => {
        if (!isAdmin() || !db) return;
        const pid = document.getElementById('coblTradePlayer').value;
        const swapId = document.getElementById('coblTradeSwapWith').value;
        const map = getPlayersMap() || {};
        const cur = map[pid] || {};
        try {
          if (swapId && swapId !== pid && map[swapId]) {
            const pB = map[swapId];
            const teamA = cur.team || 'Undrafted / Trade Block';
            const teamB = pB.team || 'Undrafted / Trade Block';
            const ovA = { name: cur.name || '', team: teamB, number: cur.number ?? 0, undrafted: teamB === 'Undrafted / Trade Block', updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
            const ovB = { name: pB.name || '', team: teamA, number: pB.number ?? 0, undrafted: teamA === 'Undrafted / Trade Block', updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
            const batch = db.batch();
            batch.set(db.collection('rosterOverrides').doc(pid), ovA, { merge: true });
            batch.set(db.collection('rosterOverrides').doc(swapId), ovB, { merge: true });
            await batch.commit();
            rosterOverrides[pid] = Object.assign({}, rosterOverrides[pid] || {}, ovA);
            rosterOverrides[swapId] = Object.assign({}, rosterOverrides[swapId] || {}, ovB);
            try { localStorage.setItem(ROSTER_CACHE_KEY, JSON.stringify(rosterOverrides)); } catch {}
            COBLPlayerAuth.applyToRoster(map);
            if (typeof onUpdated === 'function') onUpdated();
            showMsg(`Swapped ${cur.name} (${teamB}) and ${pB.name} (${teamA})!`, true, 'coblAdminMsg');
            populateTradePane(pid);
          } else {
            const newTeam = document.getElementById('coblTradeTeam').value;
            const newNum = Number(document.getElementById('coblTradeNum').value) || 0;
            const ov = {
              name: cur.name || '',
              team: newTeam,
              number: newNum,
              undrafted: newTeam === 'Undrafted / Trade Block',
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            };
            await db.collection('rosterOverrides').doc(pid).set(ov, { merge: true });
            rosterOverrides[pid] = Object.assign({}, rosterOverrides[pid] || {}, ov);
            try { localStorage.setItem(ROSTER_CACHE_KEY, JSON.stringify(rosterOverrides)); } catch {}
            COBLPlayerAuth.applyToRoster(map);
            if (typeof onUpdated === 'function') onUpdated();
            showMsg(`Moved ${cur.name} to ${newTeam} (#${newNum})!`, true, 'coblAdminMsg');
            populateTradePane(pid);
          }
        } catch (e) {
          showMsg(e.message, false, 'coblAdminMsg');
        }
      };

      window.COBLPlayerAuth.openTradeFor = (pid) => {
        if (!isAdmin()) return;
        document.getElementById('coblAdminMsg').style.display = 'none';
        document.getElementById('coblPendingPane').style.display = 'none';
        document.getElementById('coblTradePane').style.display = 'block';
        populateTradePane(pid);
        adminModal.style.display = 'flex';
      };

      const regPhotoInput = document.getElementById('coblRegPhoto');
      if (regPhotoInput) {
        regPhotoInput.onchange = async (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) { pendingRegPhotoData = null; return; }
          try {
            pendingRegPhotoData = await compressPhoto(file);
            const prev = document.getElementById('coblRegPhotoPreview');
            if (prev) { prev.src = pendingRegPhotoData; prev.style.display = 'block'; }
          } catch (err) {
            pendingRegPhotoData = null;
            showMsg(err.message, false, 'coblRegMsg');
          }
        };
      }

      document.getElementById('coblRegForm').onsubmit = async (e) => {
        e.preventDefault();
        if (!initFirebase() || !db) {
          showMsg('Database is still loading. Please try again in a moment.', false, 'coblRegMsg');
          return;
        }
        if (!pendingRegPhotoData) {
          const f = regPhotoInput && regPhotoInput.files && regPhotoInput.files[0];
          if (f) {
            try { pendingRegPhotoData = await compressPhoto(f); } catch {}
          }
        }
        if (!pendingRegPhotoData) {
          showMsg('Please upload a clear facial photo before submitting.', false, 'coblRegMsg');
          return;
        }
        const fd = new FormData(e.target);
        const payload = {
          fullName: String(fd.get('fullName') || '').trim(),
          email: String(fd.get('email') || '').trim(),
          phone: String(fd.get('phone') || '').trim(),
          position: String(fd.get('position') || '').trim(),
          playedBefore: String(fd.get('playedBefore') || 'No'),
          availability: String(fd.get('availability') || 'Both Saturday and Sunday'),
          jerseyNumber: Number(fd.get('jerseyNumber')) || 0,
          jerseyName: String(fd.get('jerseyName') || '').trim(),
          upperSize: String(fd.get('upperSize') || 'Large'),
          shortSize: String(fd.get('shortSize') || 'Large'),
          medical: String(fd.get('medical') || 'None').trim(),
          emergencyName: String(fd.get('emergencyName') || '').trim(),
          emergencyRel: String(fd.get('emergencyRel') || '').trim(),
          emergencyPhone: String(fd.get('emergencyPhone') || '').trim(),
          photo: pendingRegPhotoData,
          status: 'pending',
          submittedAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        try {
          await db.collection('pendingRegistrations').add(payload);
          e.target.reset();
          pendingRegPhotoData = null;
          const regPrev = document.getElementById('coblRegPhotoPreview');
          if (regPrev) { regPrev.style.display = 'none'; regPrev.src = ''; }
          showMsg('Registration submitted! Your profile will appear in Undrafted / Trade Block once approved by the league admin.', true, 'coblRegMsg');
        } catch (err) {
          showMsg('Could not submit registration: ' + err.message, false, 'coblRegMsg');
        }
      };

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
        const adminBtn = document.getElementById('coblAdminBtn');
        if (user) {
          btn.textContent = 'Edit My Profile';
          document.getElementById('coblSignInPane').style.display = 'none';
          document.getElementById('coblEditPane').style.display = 'block';
          document.getElementById('coblSignedAs').textContent = `Signed in as ${user.email || user.displayName}`;
          populatePlayers();
          document.body.classList.toggle('cobl-admin', isAdmin());
          if (adminBtn) { const _isAdm = isAdmin(); adminBtn.disabled = !_isAdm; adminBtn.setAttribute('aria-disabled', _isAdm ? 'false' : 'true'); adminBtn.tabIndex = _isAdm ? 0 : -1; adminBtn.style.display = _isAdm ? 'inline-flex' : 'none'; adminBtn.style.pointerEvents = _isAdm ? 'auto' : 'none'; adminBtn.style.opacity = _isAdm ? '1' : '0.42'; adminBtn.style.cursor = _isAdm ? 'pointer' : 'not-allowed'; }
          const dlBtnOn = document.getElementById('coblDownloadCsvBtn');
          if (dlBtnOn) dlBtnOn.style.display = isAdmin() ? 'inline-block' : 'none';
          if (isAdmin()) {
            db.collection('pendingRegistrations').where('status', '==', 'pending').get()
              .then(s => { if (adminBtn && s.size) adminBtn.textContent = `Admin: Approvals (${s.size})`; })
              .catch(() => {});
          }
        } else {
          btn.textContent = 'Player Sign In / Edit Profile';
          document.getElementById('coblSignInPane').style.display = 'block';
          document.getElementById('coblEditPane').style.display = 'none';
          document.body.classList.remove('cobl-admin');
          if (adminBtn) adminBtn.style.display = 'none';
          const dlBtnOff = document.getElementById('coblDownloadCsvBtn');
          if (dlBtnOff) dlBtnOff.style.display = 'none';
        }
      });

      const dlBtnEl = document.getElementById('coblDownloadCsvBtn');
      if (dlBtnEl) {
        dlBtnEl.onclick = () => {
          if (!isAdmin()) return;
          const map = getPlayersMap() || {};
          const csvCell = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
          const headers = ['ID','Name','Team','Number','Position','Rookie/Veteran','Classification','Jersey Name','Nickname','Availability','Bio'];
          const rows = [headers.map(csvCell).join(',')];
          Object.keys(map).sort((a,b) => (map[a].team||'').localeCompare(map[b].team||'', undefined, {numeric:true}) || (map[a].name||'').localeCompare(map[b].name||'')).forEach(id => {
            const p = map[id] || {};
            rows.push([
              id,
              p.name || '',
              p.team || '',
              p.number != null ? p.number : '',
              p.position || '',
              p.rookie ? 'Rookie' : 'Veteran',
              p.classification || '',
              p.jerseyName || '',
              p.nickname || '',
              p.availability || '',
              p.bio || ''
            ].map(csvCell).join(','));
          });
          const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'cobl-all-players-details.csv';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
      }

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
        const rookie = document.getElementById('coblEditRookie').value === 'true';
        const jerseyName = document.getElementById('coblEditJerseyName').value.trim();
        const nick = document.getElementById('coblEditNick').value.trim();
        const bio = document.getElementById('coblEditBio').value.trim();
        const existing = firestoreProfiles[pid];
        try {
          const adminEditing = isAdmin();
          if (!adminEditing && (!existing || existing.ownerUid !== currentUser.uid)) {
            if (!code) { showMsg('Please enter your 6-character claim code.', false); return; }
            const cDoc = await db.collection('claimCodes').doc(pid).get();
            if (!cDoc.exists || String(cDoc.data().code).toUpperCase() !== code) {
              showMsg('Invalid claim code for this player.', false);
              return;
            }
          }
          const payload = {
            position: pos,
            rookie: rookie,
            jerseyName: jerseyName,
            nickname: nick,
            bio: bio,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          };
          if (adminEditing) {
            payload.classification = document.getElementById('coblEditClass').value.trim();
          }
          if (!adminEditing) {
            payload.ownerUid = currentUser.uid;
            if (!existing || !existing.ownerUid) payload.claimCode = code;
          } else {
            if (existing && existing.ownerUid) payload.ownerUid = existing.ownerUid;
            const newName = document.getElementById('coblEditName').value.trim();
            if (newName) {
              const rov = { name: newName, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
              await db.collection('rosterOverrides').doc(pid).set(rov, { merge: true });
              rosterOverrides[pid] = Object.assign({}, rosterOverrides[pid] || {}, rov);
              try { localStorage.setItem(ROSTER_CACHE_KEY, JSON.stringify(rosterOverrides)); } catch {}
            }
          }
          if (pendingPhotoData) payload.photo = pendingPhotoData;
          await db.collection('players').doc(pid).set(payload, { merge: true });
          firestoreProfiles[pid] = Object.assign({}, firestoreProfiles[pid] || {}, payload);
          try { localStorage.setItem(FS_CACHE_KEY, JSON.stringify(firestoreProfiles)); } catch {}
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
