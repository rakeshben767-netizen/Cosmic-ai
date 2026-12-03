# COSMIC AI — Real-Time 3D Voice Companion & Android APK

COSMIC AI is a full-stack real-time voice-to-voice AI companion featuring interactive 3D characters (Blue Knight Normal Mode & Purple Knight Badmash Mode), Gemini Live audio streaming, and safe Android device actions.

---

## Downloading the Android Debug APK

Every push to `main` (or manual workflow dispatch) runs `.github/workflows/build-apk.yml` on GitHub Actions to build BOTH separate APKs, upload them as workflow artifacts, and publish them in a tagged GitHub Release:

- **User App (`app-debug.apk`, `com.cosmicai.app`)**: Standard consumer COSMIC AI app with zero Admin UI.
- **Owner Admin App (`cosmic-admin-debug.apk`, `com.cosmicai.admin`)**: Standalone Owner Console (`COSMIC Admin`) with Live User & Red Hacker Report, Ban ID controls, and built-in Ad-Free Unlimited Both AI modes. Both APKs install side-by-side on the same Android phone.

### Most Reliable Way to Download (Direct via Releases Page & Tag)

1. Open the **GitHub Releases** page for this repository:
   `https://github.com/rakeshben767-netizen/Cosmic-ai/releases`
2. Locate the newest release at the top of the page (tag format `debug-apk-build-<RUN_NUMBER>-<RUN_ATTEMPT>`).
3. Download **`app-debug.apk`** (User App) and **`cosmic-admin-debug.apk`** (Owner Admin App) under **Assets**:
   ```text
   https://github.com/rakeshben767-netizen/Cosmic-ai/releases/latest/download/app-debug.apk
   https://github.com/rakeshben767-netizen/Cosmic-ai/releases/latest/download/cosmic-admin-debug.apk
   ```
4. If GitHub Releases has not finished publishing yet, open **GitHub Actions** (`https://github.com/rakeshben767-netizen/Cosmic-ai/actions`), select the latest run, and download **`app-debug-apk`** or **`cosmic-admin-debug-apk`**.

---

## APK Diagnostic Checklist

- **APK opens to `Error: Page not found`**:
  - Open `https://github.com/rakeshben767-netizen/Cosmic-ai/actions` and confirm that your latest push from AI Studio triggered a **new workflow run** and completed with a green checkmark.
  - Check `https://github.com/rakeshben767-netizen/Cosmic-ai/releases` and make sure you are downloading from the newest `debug-apk-build-<RUN_NUMBER>-1` tag (newer builds bundle separate flavor vaults inside `app/src/user/assets/cosmic/` and `app/src/admin/assets/cosmic/`).
  - Uninstall the previous `COSMIC AI` APK from your phone before installing the newly downloaded APK.
- **Connecting Live Gemini Voice from the APK**:
  - Real-time Gemini Live voice connects to the backend `/live` WebSocket (`server.ts`), preconfigured by default to `https://cosmic-ai-production.up.railway.app`.
  - Hosted backend is live on Railway (`railway.json` + `Dockerfile`).
  - Optionally set `VITE_BACKEND_URL` (or `DEFAULT_ANDROID_BACKEND_URL` in `src/hooks/useCosmicLive.ts`) before building the APK.

---

## Local Web Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` using `.env.example` (`GEMINI_API_KEY`).
3. Start the full-stack server (`server.ts` + Vite):
   ```bash
   npm run dev
   ```
4. Build and sync bundled web assets into the Android project:
   ```bash
   npm run build
   ```
