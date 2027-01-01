// WebVSP desktop app: the web app's two sites (OpenVSP at the root, the legacy OpenVSP 3.43 at /legacy) served from
// inside the app, so it works offline, with real file paths, .vsp3 files opened from the computer, the page's top bar
// as the window's title bar, and updates from GitHub Releases. The page's side: web/frontend/src/api/desktop.ts.
'use strict'

const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, screen, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const ORIGIN = 'app://webvsp'
/** The site as deployed (scripts/site.mjs puts it together): the web app at its root, the legacy site in legacy/. */
const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.resolve(process.env.WEBVSP_SITE || path.join(__dirname, 'site'))
/** The sites, by path. A new window opens the one used last (the page switches with Help's version items). */
const SITES = ['/', '/legacy/']
const RELEASES = 'https://github.com/MohammadAdib/WebVSP/releases'
/** Unsigned macOS builds can't replace themselves (Squirrel.Mac checks the signature); they link to the release instead. */
const MAC_SIGNED = false
/** Height of the page's top bar (the first row of .app in web/frontend/src/index.css), which is also the title bar. */
const BAR = 34
const mac = process.platform === 'darwin'

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
])
// Launch speed: Chromium starts its helper processes one at a time, and where security software checks each new
// process every one costs a few hundred ms. The network service only serves the bundled page and the update check
// here, so it runs inside this process instead of getting its own.
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2')

/** Automated check (scripts/smoke.mjs): a folder to report to. */
const smoke = process.env.WEBVSP_SMOKE
/** Tests keep their own settings, and their windows don't take the focus from whatever you're doing. */
const testing = process.env.WEBVSP_DATA
if (testing) {
  app.setPath('userData', path.resolve(testing))
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion') // they still draw behind other windows
}

// ------------------------------------------------------------------ models on the command line, one instance
const MODEL = /\.vsp3$/i
/** The models named on a command line. */
function models(argv, cwd) {
  const out = []
  for (const a of argv) {
    if (a.startsWith('-')) continue
    const p = path.resolve(cwd, a)
    if (MODEL.test(p) && fs.statSync(p, { throwIfNoEntry: false })?.isFile()) out.push(p)
  }
  return out
}
const args = models(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd())

/**
 * Each window: whether its page is listening yet, what it should open once it is, and what it last said about its
 * model (`blank`: no file and no changes, so a model opened from the computer can go there instead of a new window).
 */
const windows = new Map()
/** The window used last. */
let current = null
/** Models that arrive before there's a window (macOS sends them early). */
const early = [...args]

if (!app.requestSingleInstanceLock({ args })) {
  app.quit()
} else {
  app.on('second-instance', (_e, _argv, _cwd, sent) => {
    const paths = sent?.args ?? []
    if (paths.length) return void paths.forEach((p) => openModel(p))
    // Started again without a model: the window there is comes forward
    if (!current) return void createWindow()
    if (current.isMinimized()) current.restore()
    current.focus()
  })
  app.on('open-file', (e, p) => {
    e.preventDefault()
    if (MODEL.test(p)) openModel(p)
  })
  app.whenReady().then(start)
}
app.on('window-all-closed', () => app.quit())

/** One model per window, as the web app installed from a browser has it: a model goes to the window used last if
 *  that has nothing in it yet, otherwise to a new window. */
function openModel(p) {
  if (!app.isReady()) return void early.push(p)
  const state = windows.get(current)
  if (state?.blank && !state.claimed && !state.closing) {
    remember({ folder: path.dirname(p) })
    state.claimed = true
    if (state.ready) current.webContents.send('desktop:open', [p])
    else state.paths.push(p)
    if (current.isMinimized()) current.restore()
    current.focus()
    return
  }
  createWindow([p])
}

function start() {
  protocol.handle('app', serve)
  // The page has its own menus and shortcuts. macOS still needs the standard ones for Quit, Hide and text fields.
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
  const first = early.splice(0)
  createWindow(first.slice(0, 1))
  first.slice(1).forEach((p) => createWindow([p]))
  app.on('activate', () => windows.size || createWindow())
  if (!testing) setTimeout(() => void checkForUpdates(), 8000) // keeps it off the launch path
}

// ------------------------------------------------------------------ the page
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
/** OpenVSP runs on threads of its own in the page, which needs it cross-origin isolated (SharedArrayBuffer). On the
 *  web a service worker adds these; here every response has them. */
const ISOLATION = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
  'cross-origin-resource-policy': 'same-origin',
}
/** The page reads and writes files on the disk, so it may only run the code it came with. */
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'", // compiling OpenVSP; Emscripten's bindings (embind) build their calls with eval
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

/** Serves the site: app://webvsp/... → <resources>/web/... */
async function serve(req) {
  const url = new URL(req.url)
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
  if (!rel || rel.endsWith('/')) rel += 'index.html'
  const file = path.resolve(WEB, rel)
  if (url.host !== 'webvsp' || !file.startsWith(WEB + path.sep)) return new Response('Forbidden', { status: 403 })
  try {
    const st = await fs.promises.stat(file)
    if (st.isDirectory()) return Response.redirect(`${ORIGIN}/${rel}/`, 301)
    const res = await net.fetch(pathToFileURL(file).toString())
    const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
    const headers = { 'content-type': type, 'content-length': String(st.size), 'cache-control': 'no-cache', ...ISOLATION }
    if (type.startsWith('text/html')) headers['content-security-policy'] = POLICY
    return new Response(res.body, { status: 200, headers })
  } catch {
    return new Response('Not found', { status: 404, headers: ISOLATION })
  }
}

// ------------------------------------------------------------------ windows
const stateFile = () => path.join(app.getPath('userData'), 'window.json')
/** Size and place of the last window, the site it showed, and the folder files were last opened or saved in (every file chooser starts there). */
let saved = null
function remembered() {
  try {
    saved ??= JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
  } catch {
    saved ??= {}
  }
  return saved
}
function remember(patch) {
  Object.assign(remembered(), patch)
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(saved))
  } catch {}
}
/** The last place, unless it was on a screen that's no longer there. A first window fills most of the screen. */
function place({ x, y, width, height }) {
  const area = screen.getPrimaryDisplay().workAreaSize
  width ??= Math.min(1600, Math.round(area.width * 0.9))
  height ??= Math.min(1000, Math.round(area.height * 0.9))
  const visible = screen.getAllDisplays().some(({ workArea: a }) => x < a.x + a.width - 80 && x + width > a.x + 80 && y >= a.y - 10 && y < a.y + a.height - BAR)
  return visible ? { x, y, width, height } : { width, height }
}

function createWindow(paths = []) {
  const last = remembered()
  const near = current && !current.isDestroyed() ? current.getNormalBounds() : null
  const win = new BrowserWindow({
    ...place(near ? { ...near, x: near.x + 28, y: near.y + 28 } : last),
    minWidth: 900,
    minHeight: 560,
    title: 'WebVSP',
    backgroundColor: '#1e1e1e',
    show: false,
    // No system title bar: the page's top bar takes its place, and the system draws its own buttons over the end of
    // it (with Windows' snap layouts); the page leaves room for them (index.css, html.desktop)
    titleBarStyle: 'hidden',
    titleBarOverlay: mac ? { height: BAR } : { color: '#00000000', symbolColor: '#bdbdbd', height: BAR - 1 },
    ...(mac && { trafficLightPosition: { x: 12, y: 10 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false },
  })
  const state = { ready: false, paths: [...paths], blank: !paths.length, claimed: false, unsaved: false, closing: false }
  windows.set(win, state)
  // A model opened from the computer is where the next file chooser starts, as one picked in a chooser is
  if (paths.length) remember({ folder: path.dirname(paths.at(-1)) })
  current = win
  if (last.maximized && !near) win.maximize()
  if (testing) win.showInactive()
  else win.show()

  win.on('focus', () => (current = win))
  win.on('close', (e) => {
    if (!near || windows.size === 1) remember({ ...win.getNormalBounds(), maximized: win.isMaximized() })
    if (state.closing || !state.unsaved) return
    // OpenVSP's model isn't kept anywhere else: a change not saved is lost with the window
    e.preventDefault()
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Close Without Saving', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'Close without saving?',
      detail: 'The model has changes that aren’t saved. Cancel, then File > Save, to keep them.',
    })
    if (choice !== 0) return
    state.closing = true
    win.close()
  })
  win.on('closed', () => {
    windows.delete(win)
    if (current === win) current = [...windows.keys()].at(-1) ?? null
  })

  const wc = win.webContents
  wc.on('did-start-loading', () => {
    state.ready = false
    state.unsaved = false
  })
  // The site shown last is the one the next window opens
  wc.on('did-navigate', (_e, url) => {
    const site = SITES.findLast((s) => new URL(url).pathname.startsWith(s)) ?? '/'
    if (site !== remembered().site) remember({ site })
  })
  // Links leave the app; the app itself only moves between its sites
  const outside = (url) => /^(https?|mailto):/i.test(url) && shell.openExternal(url)
  wc.setWindowOpenHandler(({ url }) => (outside(url), { action: 'deny' }))
  wc.on('will-navigate', (e, url) => {
    if (url.startsWith(ORIGIN + '/')) return
    e.preventDefault()
    outside(url)
  })
  // Text fields get the usual menu
  wc.on('context-menu', (_e, p) => {
    if (p.isEditable) Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]).popup({ window: win })
  })
  // OpenVSP stopped with the page: it starts again, without the model
  let crashed = 0
  wc.on('render-process-gone', (_e, { reason }) => {
    if (reason === 'clean-exit' || state.closing || Date.now() - crashed < 10_000) return
    crashed = Date.now()
    wc.reload()
  })
  const site = SITES.includes(last.site) ? last.site : '/'
  void win.loadURL(ORIGIN + site)
  return win
}

// ------------------------------------------------------------------ what the page can ask for (preload.cjs)
const sender = (e) => (e.senderFrame?.url.startsWith(ORIGIN + '/') ? BrowserWindow.fromWebContents(e.sender) : null)
const on = (name, fn) =>
  ipcMain.on(`desktop:${name}`, (e, ...a) => {
    const win = sender(e)
    if (win) fn(win, ...a)
  })
/** Failures are sent back as data, so the page can tell "not found" from "no permission". */
const handle = (name, fn) =>
  ipcMain.handle(`desktop:${name}`, async (e, ...a) => {
    const win = sender(e)
    if (!win) return { error: 'EPERM', message: 'Not allowed' }
    try {
      return { ok: (await fn(win, ...a)) ?? null }
    } catch (err) {
      return { error: err.code ?? 'UNKNOWN', message: err.message }
    }
  })

ipcMain.handle('desktop:ready', (e) => {
  const state = windows.get(sender(e))
  if (!state) return { paths: [], version: app.getVersion() }
  state.ready = true
  return { paths: state.paths.splice(0), version: app.getVersion() }
})
on('state', (win, { blank, unsaved }) => {
  const state = windows.get(win)
  if (!state) return
  state.blank = !!blank
  state.unsaved = !!unsaved
  if (!blank) state.claimed = false
})

/** File choosers, starting in the folder used last. `near`: a file name to suggest (or a path to start at). */
handle('pick', async (win, what, { near = '', exts = [] } = {}) => {
  const filters = exts.length ? [{ name: `${exts.map((e) => e.toUpperCase()).join(', ')} files`, extensions: exts }, { name: 'All files', extensions: ['*'] }] : []
  const folder = remembered().folder ?? app.getPath('documents')
  if (what === 'save') {
    const defaultPath = path.isAbsolute(near) ? near : path.join(folder, near)
    const { filePath, canceled } = await dialog.showSaveDialog(win, { defaultPath, filters })
    if (canceled || !filePath) return []
    remember({ folder: path.dirname(filePath) })
    return [filePath]
  }
  const { filePaths } = await dialog.showOpenDialog(win, { defaultPath: path.isAbsolute(near) ? near : folder, filters, properties: ['openFile', 'multiSelections'] })
  if (filePaths.length) remember({ folder: path.dirname(filePaths[0]) })
  return filePaths
})
handle('read', (_win, p) => fs.promises.readFile(p))
handle('write', (_win, p, data) => write(p, data))
/** A file beside another (VSPAERO's results, beside the model). */
handle('write-beside', (_win, p, name, data) => write(path.join(path.dirname(p), path.basename(name)), data))

async function write(p, data) {
  // An existing file is written over rather than replaced, which keeps its permissions, attributes and links
  const file = await fs.promises.open(p, 'r+').catch((err) => {
    if (err.code === 'ENOENT') return fs.promises.open(p, 'w')
    throw err
  })
  try {
    await file.writeFile(data)
    await file.truncate(data.byteLength)
    await file.sync()
  } finally {
    await file.close()
  }
}

// ------------------------------------------------------------------ updates
let news = null // the last thing there was to say, for windows that open later
let updater = null
/**
 * Looks for a new release and downloads it in the background. The page then asks whether to restart and update now;
 * an update that's put off installs when the app is closed.
 */
async function checkForUpdates() {
  // Only an AppImage can replace itself on Linux
  if (!app.isPackaged || (process.platform === 'linux' && !process.env.APPIMAGE)) return 'latest'
  if (!updater) {
    updater = require('electron-updater').autoUpdater
    const canInstall = !mac || MAC_SIGNED
    updater.autoDownload = canInstall
    updater.autoInstallOnAppQuit = canInstall
    const tell = (n) => {
      news = n
      for (const w of windows.keys()) w.webContents.send('desktop:update', n)
    }
    updater.on('update-available', ({ version }) => canInstall || tell({ state: 'available', version, url: `${RELEASES}/tag/v${version}` }))
    updater.on('update-downloaded', ({ version }) => tell({ state: 'ready', version }))
    updater.on('error', (err) => console.warn('update check failed:', err?.message ?? err))
    setInterval(() => void checkForUpdates(), 6 * 3_600_000).unref() // a model can stay open for days
  }
  try {
    return (await updater.checkForUpdates())?.isUpdateAvailable ? 'found' : 'latest'
  } catch {
    return 'failed'
  }
}
handle('check-for-updates', async (win) => {
  const found = await checkForUpdates()
  if (found === 'found' && news) win.webContents.send('desktop:update', news)
  return found
})
on('want-updates', (win) => news && win.webContents.send('desktop:update', news))
on('restart-to-update', (win) => {
  if (!updater) return
  // Models not saved are lost with their windows: asked once here, for all of them
  const unsaved = [...windows.values()].filter((s) => s.unsaved).length
  if (unsaved) {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Restart Without Saving', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'Restart without saving?',
      detail: `${unsaved === 1 ? 'A model has' : `${unsaved} models have`} changes that aren’t saved. Cancel, then File > Save, to keep them; the update installs when WebVSP closes.`,
    })
    if (choice !== 0) return
  }
  for (const s of windows.values()) s.closing = true
  // Not silent, so the installer's progress shows while the window is gone; it opens the app again when it's done
  updater.quitAndInstall(false, true)
})

if (smoke) require('./smoke.cjs')({ app, windows, out: path.resolve(smoke) })
