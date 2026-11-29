# COSMIC AI — Google Play Store Listing & Compliance Guide

## App Details
- **App Name:** COSMIC AI — Bilingual Text & 3D Voice Companion
- **Package ID:** `com.cosmicai.app`
- **Target Age / Content Rating:** **15+** (IARC / Play Console questionnaire — witty comedy banter in Badmash Mode, user-controlled safety Report/Block tools)
- **Live Privacy Policy URL:** `https://ais-pre-ewacjsnpswr655db2sqdfo-986483805469.asia-southeast1.run.app/privacy-policy.html` (also served at `/privacy-policy`)
- **app-ads.txt URL:** `https://ais-pre-ewacjsnpswr655db2sqdfo-986483805469.asia-southeast1.run.app/app-ads.txt` (paste your Unity Publisher ID into `public/app-ads.txt`)

## Short Description (Max 80 chars)
Futuristic Hindi & English AI chat with 3D voice companion & live info.

## Full Play Store Description
Meet **COSMIC AI** — your futuristic bilingual AI companion built for fast Hindi, Hinglish, and English text chat plus an interactive 3D Cosmic Ball voice experience.

### Key Features
- **Instant Futuristic Text Chat:** Switch seamlessly between **Normal Mode** (friendly, calm, helpful assistant) and **Badmash Mode (15+)** (witty Tapori-style entertainment banter & sharp comebacks).
- **3D Cosmic Ball Voice Chamber:** Tap the Voice Wave button anytime to jump into real-time low-latency AI voice conversations with live captions and adjustable speech speed.
- **Live Real-Time Updates:** Ask for current 24K/22K gold prices, live IPL cricket scores, local weather forecasts, or verified news with source citations.
- **Smart Productivity Shortcuts:** Search YouTube, prepare WhatsApp drafts with explicit confirmation before opening, or look up contacts and open the phone dialer safely (`ACTION_DIAL`).
- **Cloud Sync & Safety Controls:** Optional Google Sign-In or Phone OTP login to keep chat history synced, plus built-in **Report / Block** tools on every AI message and one-tap **Delete Account / Clear All Data**.

## Google Play Console — Data Safety Form Summary
1. **Data Collected:**
   - **Audio / Voice & Text Inputs:** Ephemeral processing via encrypted HTTPS/WSS to generate AI responses (user-initiated).
   - **Account Info (Optional Sign-In):** Name, email address, or phone number via Firebase Authentication for synced history & plan status.
   - **Device or Other IDs (`AD_ID`):** Collected by Unity Ads (`TEST_MODE = false`) for rewarded ad delivery and fraud prevention.
   - **App Activity & Diagnostics:** Firebase Analytics & error diagnostics to monitor crashes, ANRs, and latency.
2. **Encryption in Transit:** Yes (HTTPS + WSS only, `usesCleartextTraffic="false"`).
3. **User Data Deletion:** Supported directly inside the app (**Account & Data Controls -> Delete Account & Clear Data**) and via `watchrewards99@gmail.com`.
4. **Permissions Policy Notes:**
   - `CALL_PHONE` removed cleanly in favor of `ACTION_DIAL`.
   - `RECORD_AUDIO` and `READ_CONTACTS` show clear in-app **"Why we need this"** disclosures before Android system prompts, and all core chat features work if declined.

## Suggested Play Store Screenshots (4–6 Screens)
1. **Screen 1:** Futuristic Text Chat welcome view with Cosmic brain emblem & Normal/Badmash toggle.
2. **Screen 2:** Normal Mode live Hindi/English text conversation with real-time Gold price & verified sources.
3. **Screen 3:** Badmash Mode (15+) witty Tapori banter chat bubbles with Report/Copy/Voice actions.
4. **Screen 4:** 3D Cosmic Ball Voice Chamber during active conversation (`SPEAKING` state).
5. **Screen 5:** Unified Text & Voice Chat History drawer with search & filters.
6. **Screen 6:** Account Sign-In & Safety/Privacy Controls (`Delete Account / Clear All Data`).

## Before Building Signed `.aab` Later
1. Generate your release `.jks` keystore and configure signing properties locally (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`).
2. Add your `google-services.json` if enabling native Android Crashlytics SDK alongside web analytics.
3. Replace `REPLACE_WITH_YOUR_UNITY_PUBLISHER_ID` in `public/app-ads.txt`.
4. Run `npm run build`, sync `dist/` -> `app/src/main/assets/cosmic/`, and build `./gradlew bundleRelease`.
