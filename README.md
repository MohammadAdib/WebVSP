<table width="100%">
<tr>
<td valign="middle" width="220">

<img width="200" height="200" alt="WebVSP" src="docs/images/webvsp-icon.png" />

</td>
<td valign="middle">

[OpenVSP](https://openvsp.org), NASA's parametric aircraft geometry tool, in a web browser.

**Open it: https://mohammadadib.github.io/WebVSP/**

On OpenVSP 3.43 instead (the `legacy` branch): https://mohammadadib.github.io/WebVSP/legacy/

Nothing to install. OpenVSP and all of its functionality, compiled to WebAssembly, runs in the browser tab on any device that can access the webpage!

Or [install the desktop app](#install) for Windows, macOS or Linux: it works offline, opens `.vsp3` files from your computer, and on Windows shows a preview of each one in File Explorer.

</td>
</tr>
</table>

<img width="2880" height="1728" alt="WebVSP screenshot" src="docs/images/screenshot-1.png" />
<img width="2880" height="1728" alt="WebVSP screenshot" src="docs/images/screenshot-2.png" />
<img width="2880" height="1728" alt="WebVSP screenshot" src="docs/images/screenshot-3.png" />
<img width="2880" height="1728" alt="WebVSP screenshot" src="docs/images/screenshot-4.png" />
<img width="2880" height="1728" alt="WebVSP split into four views" src="docs/images/screenshot-split-views.png" />


## Install

### Desktop app

<img width="2880" height="1728" alt="The WebVSP desktop app on Windows" src="docs/images/desktop-1.png" />

| Platform | File on the [latest release](https://github.com/MohammadAdib/WebVSP/releases/latest) |
| --- | --- |
| Windows 10 / 11 | `WebVSP-Setup-<version>.exe` |
| macOS, Apple silicon | `WebVSP-<version>-arm64.dmg` |
| macOS, Intel | `WebVSP-<version>-x64.dmg` |
| Linux (x64) | `WebVSP-<version>-x86_64.AppImage` |

- **Windows:** installs for your account only, no admin needed. The installer isn't code-signed yet, so
  SmartScreen may ask first: *More info › Run anyway*.
- **macOS:** the app isn't notarized yet. After the first launch is blocked, open
  *System Settings › Privacy & Security* and click *Open Anyway*.
- **Linux:** make the AppImage executable (`chmod +x`) and run it. If it doesn't start on a recent Ubuntu,
  install `libfuse2` (`libfuse2t64` on 24.04 and later).

It's the web app with both OpenVSPs inside, so it works offline, and its top bar is the window's title bar.

- **`.vsp3` files open in it:** double-click one (or *Open with › WebVSP*), and each model gets a window of its
  own. File › Save writes to the file itself, File › Open Recent remembers your models, and VSPAERO's results
  are saved next to the model.
- **Previews in File Explorer (Windows):** each `.vsp3` file shows a picture of the model, drawn by OpenVSP from
  the file.
- **Updates:** a new version is released with every change. The app looks for one when it starts and downloads
  it in the background, then asks whether to restart and update now. Choose *Later* and it updates when you
  close it. Unsigned Mac builds can't update themselves, so on a Mac it links to the new version instead.
  *Help › Check for Updates* looks right away.

<img width="464" alt="Previews of .vsp3 files, as the desktop app draws them for File Explorer" src="docs/images/previews.png" />

<img width="2880" height="1728" alt="Help: switching between OpenVSP 3.57.1 and 3.43.3" src="docs/images/desktop-2.png" />

### From the browser

In Chrome or Edge, the install button in the address bar makes the web app an app of its own, in its own
window. It opens `.vsp3` files from your computer too, each in a window of its own.


## What you get

- OpenVSP's screens, menus and analyses, including VSPAERO (single-threaded, timed in its
  window's title bar) with a results viewer in the page.
- Two OpenVSPs: 3.57.1 and 3.43.3. *Help › OpenVSP 3.57.1* or *OpenVSP 3.43.3* switches between them,
  on the web and in the desktop app.
- OpenVSP's plots with their axis numbers and the x / y under the mouse; scroll to zoom, drag to
  pan, double-click to reset.
- A 3D view with orbit, pan and zoom to the cursor, a view toolbar, Blender numpad keys and
  orthographic or perspective views.
- Click to select, Shift- or Ctrl-click to select several, click on nothing to deselect.
- Move arrows on the selection, snapped to a 1-unit grid, with one undo per move.
- A Cylinder component (as in TitanVSP), set by just its length and diameter.
- Blender's keys for the selection: G to move, R to rotate and S to scale (X/Y/Z to hold an
  axis for G and R, type a value), Shift+D to duplicate, A / Alt+A to select all or none, H / Shift+H / Alt+H to hide
  and show, Z / Shift+Z for wireframe or shaded, X / Delete to delete (it asks first). The
  keyboard button by the 3D view's toolbar lists them all.
- The desktop's selection boxes, cross sections, outlines, CG and other drawings.
- Files are opened and saved through the browser; in Chrome and Edge, Save overwrites the file,
  and VSPAERO's results can be saved next to the model.
  Each tab is its own window with its own model.

Not available yet: multithreaded VSPAERO.

See [CHANGES.md](CHANGES.md) for everything WebVSP adds.

## Build and develop

- [web/README.md](web/README.md): building, running and deploying the web app.
- [web/wasm/README.md](web/wasm/README.md): the WebAssembly build of OpenVSP.
- [web/desktop/README.md](web/desktop/README.md): the desktop app, its File Explorer previews and its releases.
- [AGENTS.md](AGENTS.md): how the code fits together, for contributors and coding agents.

To build desktop OpenVSP itself, see the
[OpenVSP repository](https://github.com/OpenVSP/OpenVSP) and its build instructions.

## Source and license

WebVSP is a fork of OpenVSP 3.57.1 ([CHANGELOG.md](CHANGELOG.md) is OpenVSP's history); the
`legacy` branch is the same on OpenVSP 3.43.3.
Everything outside `web/` is OpenVSP, with small changes for the web app. OpenVSP is available
under the NASA Open Source Agreement (NOSA) version 1.3; see [LICENSE](LICENSE).
