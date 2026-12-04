# Jeopardy Live — TV Cast Board, Phone Buzzers & Custom Board Studio

A modern Vite Progressive Web App (PWA) for hosting living-room Jeopardy games with **phones as low-latency buzzers**, a **full-screen 16:9 castable TV board**, a **Firebase Realtime Database backend**, **GitHub Pages hosting**, and a built-in **Custom Jeopardy Board Studio**.

## Features

- **Full-Screen TV Display (`#/tv/:roomCode`)**:
  - One-click **Cast / Open TV Board** via the Web Presentation API (Chromecast / external display) with automatic clean pop-out TV window fallback for HDMI, AirPlay, or Chrome Tab Casting.
  - Built-in scannable QR code on the TV lobby (plus on-demand mid-game QR toggle) so guests join instantly with their phone camera.
  - Studio perimeter buzzer lights on the left and right edges of the screen whenever buzzers are armed.
  - Offline-ready Web Audio API synthesized broadcast sound effects (board chime, Daily Double fanfare, buzzer lock-in, correct/incorrect cues, and 30-second Final Jeopardy cadence).
  - Screen Wake Lock keeps the TV and phones awake during gameplay.
- **Mobile-First Phone Buzzers (`#/play/:roomCode`)**:
  - Installable PWA with tactile dome buzzer, zero-delay `pointerdown` response, and haptic vibration feedback.
  - Authentic 250ms early-buzz lockout penalty if tapped before the Host opens buzzers.
  - Atomic Firebase Realtime Database transactions + `.info/serverTimeOffset` clock-skew compensation for fair buzz-in order with millisecond reaction times.
  - Automatic **Daily Double Wager Pad** and **Final Jeopardy Secret Wager & Response Pad** right on each player's phone.
- **Host Control Deck (`#/host/:roomCode`)**:
  - Interactive clue picker with Host-only Daily Double (`DD`) indicators and Host-only Answer Box (never leaked to TV or players until revealed).
  - Keyboard shortcuts: `Space` (open/lock buzzers), `C` (correct), `X` (incorrect), `R` (reveal answer on TV), `Esc` (return to board).
  - Live score adjustments, Daily Double director, and step-by-step Final Jeopardy grading flow.
- **Custom Jeopardy Board Studio (`#/studio`)**:
  - Visual interactive grid editor with 3–6 categories, customizable dollar values (`$200–$1000` or `$400–$2000`), Daily Double toggles, optional visual image clues, and Final Jeopardy editor.
  - Syncs custom boards to `localStorage` and Firebase Realtime Database, plus JSON Export/Import to share boards with friends.
- **Zero-Setup Local Demo Mode**:
  - Works out of the box across multiple browser tabs via `BroadcastChannel` even before Firebase is configured.

---

## Firebase Cloud Firestore &amp; Auth Setup

1. Create a free project in the [Firebase Console](https://console.firebase.google.com/).
2. Enable **Authentication → Sign-in method** for **Google** and **Email/Password**.
   - Under **Authentication → Settings → Authorized domains**, add your GitHub Pages domain (`<username>.github.io`) so Google Sign-In works in production.
3. Go to **Build → Firestore Database → Create Database**.
4. Open the **Rules** tab, replace everything with `firestore.rules`, and click **Publish**:
   ```javascript
   rules_version = '2';

   service cloud.firestore {
     match /databases/{database}/documents {
       match /rooms/{roomCode} {
         allow read, write: if true;
       }

       match /boards/{boardId} {
         allow read: if resource.data.visibility == 'public'
                     || (request.auth != null && resource.data.ownerId == request.auth.uid);

         allow create: if request.auth != null
                       && request.resource.data.ownerId == request.auth.uid
                       && request.resource.data.visibility in ['public', 'private'];

         allow update: if request.auth != null
                       && resource.data.ownerId == request.auth.uid
                       && request.resource.data.ownerId == request.auth.uid
                       && request.resource.data.visibility in ['public', 'private'];

         allow delete: if request.auth != null
                       && resource.data.ownerId == request.auth.uid;
       }

       match /{document=**} {
         allow read, write: if false;
       }
     }
   }
   ```
5. Connect your Firebase config via `src/services/firebaseConfig.ts`, `.env` / GitHub Secrets, or the in-app **Firebase Setup** modal.

---

## GitHub Pages Deployment

A GitHub Actions workflow is already included at `.github/workflows/deploy.yml`:

1. Push this repository to GitHub (`main` branch).
2. In your GitHub repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. (Optional) Add your `VITE_FIREBASE_*` keys under **Settings → Secrets and variables → Actions** so every deployed visitor automatically connects to your Firebase Realtime Database.
4. Push to `main` (or trigger the workflow manually) — your PWA will deploy to `https://<username>.github.io/<repo>/`.

---

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```
