# COBL x Street 11 — Player Sign-In & Live Profile Setup

1. **Enable Auth & Firestore in Firebase Console (`cobl-street11`):**
   - Go to **Authentication -> Sign-in method** and enable **Email/Password** and **Google**.
   - Under **Authentication -> Settings -> Authorized domains**, confirm `floresegay-alt.github.io` is listed.
   - Go to **Firestore Database -> Create database** (Production mode) and paste the rules from `firestore.rules`.

2. **Add your Firebase Web App keys to `js/player-auth.js`:**
   - In Firebase Console -> **Project Settings -> Your apps -> Web app**, copy `apiKey`, `messagingSenderId`, and `appId` into `FIREBASE_CONFIG` at the top of `js/player-auth.js` (or paste them in chat and I will pre-fill them for you).

3. **Upload your site files:**
   - Upload `players.html` and `js/player-auth.js` to your GitHub repo.
   - **Keep `player-claim-codes.csv` private** (do NOT upload it to GitHub Pages). Import its `playerId` + `code` pairs into Firestore collection `claimCodes` and share each player's 6-character code with them.
