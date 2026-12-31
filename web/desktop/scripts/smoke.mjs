// Starts the packaged app (release/<platform>-unpacked) with a model and checks that OpenVSP opens it in an isolated
// page, that the top bar is the window's title bar, that Help offers both OpenVSPs, that Ctrl+S saves the model to its
// file, and that switching OpenVSP works both ways (smoke.cjs drives the app); on Windows, also that the packaged app
// draws File Explorer's preview of the model.
// Used by CI; run locally after `npm run pack`, or with --dev to run main.cjs with site/ as it is.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))) // web/desktop
const out = path.join(root, 'release', 'smoke')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
const file = path.join(out, 'smoke test.vsp3')
fs.copyFileSync(path.join(root, '..', '..', 'src', 'vsp_aero', 'TestCases', 'Wing', 'hershey.vsp3'), file)

const dev = process.argv.includes('--dev')
const exe = dev
  ? process.execPath
  : {
      win32: path.join(root, 'release', 'win-unpacked', 'WebVSP.exe'),
      darwin: path.join(root, 'release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'WebVSP.app', 'Contents', 'MacOS', 'WebVSP'),
      linux: path.join(root, 'release', 'linux-unpacked', 'webvsp'),
    }[process.platform]
if (!dev && !fs.existsSync(exe)) {
  console.error(`packaged app not found: ${exe}`)
  process.exit(1)
}
// Build machines have no GPU: Chromium's software renderer draws the 3D view there
const softwareGL = process.platform === 'linux' || process.env.SMOKE_SOFTWARE_GL === '1'
const args = [
  ...(dev ? [path.join(root, 'node_modules', 'electron', 'cli.js'), root] : []),
  file,
  ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
  ...(softwareGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : []),
]
const run = spawnSync(exe, args, { env: { ...process.env, WEBVSP_SMOKE: out, WEBVSP_DATA: path.join(out, 'data') }, timeout: 300_000, stdio: 'inherit' })

let report = null
try {
  report = JSON.parse(fs.readFileSync(path.join(out, 'smoke.json'), 'utf8'))
} catch {}

// Windows: File Explorer's previews (thumbnails/), drawn as the thumbnail handler has them drawn: the app's own Node
// running vspthumb, the model piped in and the PNG out
let preview = null
if (process.platform === 'win32' && !dev) {
  const script = path.join(path.dirname(exe), 'resources', 'thumbnails', 'vspthumb.cjs')
  const t = Date.now()
  const r = spawnSync(exe, [script, '-', '-', '256'], { input: fs.readFileSync(file), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 120_000 })
  preview = { exit: r.status, ms: Date.now() - t, bytes: r.stdout?.length ?? 0, png: !!r.stdout && r.stdout.subarray(1, 4).toString() === 'PNG' }
  if (preview.png) fs.writeFileSync(path.join(out, 'smoke-preview.png'), r.stdout)
  console.log(`preview: ${JSON.stringify(preview)}`)
}
const versions = (report?.help ?? []).filter((t) => /OpenVSP 3\./.test(t))
const checks = {
  'no errors': run.status === 0 && report?.errors.length === 0,
  'the page is cross-origin isolated (OpenVSP has its threads)': report?.steps?.find((s) => s.name === 'ready')?.isolated === true,
  'OpenVSP opened the model': report?.opened?.file === 'smoke test.vsp3' && report.opened.geoms > 0,
  'the top bar is the title bar, clear of the window buttons': report?.bar?.fits === true && report.bar.drags,
  'Help offers both OpenVSPs, this one checked': versions.length === 2 && versions.filter((t) => t.startsWith('✓')).length === 1,
  'Ctrl+S saved the model to its file': report?.saved?.changed === true && report.saved.xml,
  'the other OpenVSP opens': !!report?.other && report.other.version !== report.opened.version && /\/legacy\/$/.test(report.other.url),
  'and back': !!report?.back && report.back.version === report.opened.version && !/legacy/.test(report.back.url),
  ...(preview && { 'File Explorer can have a preview of the model drawn': preview.exit === 0 && preview.png && preview.bytes > 2000 }),
}
console.log(JSON.stringify(report ?? { error: 'no report', exit: run.status, signal: run.signal }, null, 2))
for (const [what, ok] of Object.entries(checks)) console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
process.exit(Object.values(checks).every(Boolean) ? 0 : 1)
