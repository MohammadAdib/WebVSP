# WebVSP: the desktop app

The web app as a desktop app (Electron) for Windows, macOS and Linux, with both of WebVSP's sites inside: OpenVSP at
the root and the legacy OpenVSP 3.43 in `legacy/`, as on GitHub Pages. It serves them itself, so it works offline.

```
web/desktop/
  main.cjs              the app: serves the site (app://webvsp/, cross-origin isolated), windows, file access, updates
  preload.cjs           window.desktop, the page's side of it (web/frontend/src/api/desktop.ts)
  electron-builder.mjs  installers; GitHub Releases as the update feed
  build/                icons (scripts/icons.py makes them) and installer.nsh (Windows: File Explorer previews)
  thumbnails/           File Explorer previews of .vsp3 files: vspthumb.cjs and the thumbnail handler (dll/)
  scripts/              site.mjs (puts the site together), smoke.mjs + smoke.cjs (checks a build), shots.cjs
```

## What it adds to the web app

- **Its own window.** The page's top bar is the title bar, and the system's buttons sit on it (`titleBarOverlay`;
  the page leaves room for them: `html.desktop` in `index.css`).
- **Files by their paths.** The computer's own file choosers, and reading and writing through the app
  (`desktop.ts`'s `DiskFile` stands in for a browser's file handle), so File › Save, File › Open Recent and
  VSPAERO's results (saved next to the model) work without the browser's permission prompts.
- **`.vsp3` files open in it** (`fileAssociations`), one model per window: a window with nothing in it takes the
  next one. Closing a window with unsaved changes asks first.
- **Previews in File Explorer** (Windows). A `.vsp3` holds OpenVSP's parameters, not shapes, so only OpenVSP can
  draw it: `vspthumb` (`web/wasm/engine/thumb.cpp`, OpenVSP compiled to WebAssembly and built with the engine)
  tessellates the model as the 3D view does and draws it into a PNG. The thumbnail handler (`thumbnails/dll`, a
  Rust `IThumbnailProvider`) runs it with the app's own Node (`ELECTRON_RUN_AS_NODE`), the model piped in and
  the PNG piped back, two at a time at most. The installer (`build/installer.nsh`) copies the handler in under
  a name of its own per version (Explorer keeps it loaded) and registers it for this Windows account.
- **Updates** from GitHub Releases (`electron-updater`): downloaded in the background, then the page asks to
  restart (`DesktopApp.tsx`); put off, they install when the app closes. Unsigned Mac builds link to the release
  instead.
- **Both OpenVSPs.** *Help › OpenVSP …* moves the window to the other site (`web/frontend/src/sites.ts`); a new
  window opens the one used last.

## Build and run

Build the engine and both sites first: `web/wasm/build_wasm.ps1` (it also builds `vspthumb` into `thumbnails/`),
`npm run build` in `web/frontend` here and in a checkout of the `legacy` branch (`../WebVSP-legacy` beside this
one, or pass its `dist`). Then:

```powershell
cd web\desktop
npm ci
npm run site       # site\ = web\frontend\dist + the legacy site's dist in site\legacy
npm start          # runs it
npm run pack       # release\win-unpacked (or mac, linux-unpacked)
npm run dist       # the installers
npm run smoke      # checks the packaged app: opens and saves a model, the title bar, Help, both OpenVSPs, previews
```

On Windows, `npm run pack` and `dist` need the thumbnail handler built first (Rust, MSVC toolchain):

```powershell
cd thumbnails\dll; cargo build --release --lib
# The handler as Explorer calls it, without installing anything:
$env:WEBVSP_THUMBS_APP = "..\..\release\win-unpacked\WebVSP.exe"; $env:WEBVSP_THUMBS_SCRIPT = "..\..\release\win-unpacked\resources\thumbnails\vspthumb.cjs"
cargo run --release --example comtest -- target\release\webvsp_thumbs.dll model.vsp3 preview.png 256
```

`npm run smoke -- --dev` checks `main.cjs` with `site\` as it is, without packaging. `scripts/shots.cjs` takes the
README's screenshots of the window (see its header).

## Releases

Every push to `main` that changes the app releases it: `.github/workflows/pages.yml` builds the engine and both
sites, deploys them to GitHub Pages, and builds the installers from the same site on Windows, macOS and Linux
(smoke-testing each), as version `1.0.<run number>`. They go to a draft release, which is published once every
platform has uploaded; installed apps update to it.
