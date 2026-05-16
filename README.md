# Dither Cam

Realtime dither camera (Svelte 5 + Vite + TypeScript). Pixel-faithful GPU/CPU
renderers, configurable canvas effects and HUD overlays.

## Running on Windows

### 1. Install Node.js

This project targets **Node 24** (see `.nvmrc`).

- Easiest: download the LTS/24 installer from <https://nodejs.org> and run it.
- Or with [nvm-windows](https://github.com/coreybutler/nvm-windows):
  ```powershell
  nvm install 24
  nvm use 24
  ```

Verify in PowerShell or Command Prompt:

```powershell
node --version
npm --version
```

### 2. Install dependencies

From the project folder:

```powershell
cd C:\path\to\dither
npm install
```

### 3. Start the dev server

```powershell
npm run dev
```

Vite prints a local URL, e.g. `http://localhost:5173`. Open it in Chrome or
Edge. The camera works on `localhost` without HTTPS.

> If Windows Defender Firewall pops up, allow Node.js on private networks so the
> dev server can bind.

### 4. (Optional) Open it from your phone

The dev server listens on all interfaces (`--host 0.0.0.0`).

1. Find your PC's LAN IP: `ipconfig` → IPv4 Address (e.g. `192.168.1.50`).
2. On the phone, browse to `http://192.168.1.50:5173`.

Phones (especially iPhone/Safari) **require HTTPS or localhost** for camera
access, so plain LAN HTTP will not get the camera. Options:

- Build and host over HTTPS:
  ```powershell
  npm run build
  npm run preview
  ```
  then put it behind an HTTPS tunnel (e.g. `npx localtunnel --port 4173` or
  Cloudflare Tunnel), or deploy `dist/` to GitHub Pages / Netlify / Vercel.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with HMR |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run check` | Svelte + TypeScript validation |
| `npm run lint` | ESLint (Prettier-enforced) |
| `npm run test` | Unit tests (Vitest) |
| `npm run test:browser` | Browser-mode tests (Chromium) |
| `npm run test:cov` | Unit tests with coverage |

## Using the app

1. Click **Start camera** and allow camera access.
2. Adjust Mode, Pixel size, Contrast, Colors, etc. in the HUD.
3. **Renderer**: `Auto` picks GPU when WebGL2 is available; `CPU`/`GPU` force
   one. Floyd–Steinberg always runs on the CPU renderer.
4. Settings persist in the browser (localStorage); the FPS readout is in the
   HUD header.

## Troubleshooting (Windows)

- **`npm` not recognized** — reopen the terminal after installing Node, or add
  Node to `PATH`.
- **Script execution disabled in PowerShell** — run:
  ```powershell
  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
  ```
- **Camera offline / blocked** — check the browser's site permissions
  (camera) and Windows Settings → Privacy → Camera → allow desktop apps.
- **Port 5173 in use** — `npm run dev -- --port 5174`.
- **Browser tests fail to launch** — install the Chromium binary:
  `npx playwright install chromium`.
