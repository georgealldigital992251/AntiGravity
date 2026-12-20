# Countdown Timer for Apple iPhone (Installable Web App / PWA)

Run the Countdown Timer directly on your **Apple iPhone** with a fullscreen iPhone app icon — **no Mac, Xcode, or App Store required**.

## Install on Your iPhone (No Mac Needed)

### Option A: From Your Windows PC over Home Wi-Fi
1. Open PowerShell in this folder (run as Administrator to allow LAN access) and run:
   ```powershell
   .\serve.ps1
   ```
2. On your **iPhone** (connected to the same Wi-Fi), open **Safari** and go to the `http://<your-PC-IP>:8080/` URL printed in PowerShell.
3. Tap the **Share** button (square with upward arrow) -> **Add to Home Screen** -> **Add**.
4. Launch **Countdown** directly from your iPhone Home Screen!

### Option B: Host Free via GitHub Pages / Netlify
Upload the contents of this folder (`index.html`, `timer-engine.js`, `manifest.webmanifest`, `sw.js`, `apple-touch-icon.png`, `icon-512.png`) to any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages). Open the HTTPS link in iPhone Safari and tap **Share -> Add to Home Screen** — it will cache automatically and work **100% offline** even in Airplane Mode.

## Features
- **Specific Time** (`HH:MM:SS` + quick presets `30s`, `1m`, `3m`, `5m`, `10m`, `15m`)
- **Random Time Range** (Min & Max `H:M:S`, defaulted to `30s` min – `3m` max, with **Generate Preview**)
- **Restart** & one-tap **Restart with User-Set Time**
- **Repeat & Cycling**: Define exact **Number of Cycles** or **Repeat Infinitely (∞)**, optional **Pause Between Cycles**, and choose **User-Set Specific Time**, **New Random Time (Min–Max)** at the start of every cycle, or **Repeat Same Initial Time**
- **Alert at Zero**: Built-in Web Audio alerts (**Chime**, **Digital Alarm Beep**, **Gentle Bell**, **Silent**) with **Test**, visual flash, optional looping final alarm, optional popup, **Keep screen awake**, and **Cycle History** log.

> Looking for the native SwiftUI Xcode project instead? See the sibling folder `..\CountdownTimeriOS`.
