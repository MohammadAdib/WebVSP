// Puts the site the desktop app serves together in site/, as GitHub Pages has it: the web app (web/frontend/dist) at
// its root and the legacy site (the legacy branch's web/frontend/dist) in legacy/.
//   node scripts/site.mjs [main dist] [legacy dist]
// The legacy site is looked for in a checkout of the legacy branch beside this one (../WebVSP-legacy) if not given.
// CI downloads the deployed site into site/ instead.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))) // web/desktop
const repo = path.resolve(root, '..', '..')
const main = path.resolve(process.argv[2] ?? path.join(repo, 'web', 'frontend', 'dist'))
const legacy = path.resolve(process.argv[3] ?? path.join(repo, '..', 'WebVSP-legacy', 'web', 'frontend', 'dist'))
const out = path.join(root, 'site')

if (!fs.existsSync(path.join(main, 'index.html'))) {
  console.error(`No web app in ${main}: build it first (web/frontend: npm run build)`)
  process.exit(1)
}
fs.rmSync(out, { recursive: true, force: true })
fs.cpSync(main, out, { recursive: true })
console.log(`site/         ← ${main}`)
if (fs.existsSync(path.join(legacy, 'index.html'))) {
  fs.cpSync(legacy, path.join(out, 'legacy'), { recursive: true })
  console.log(`site/legacy/  ← ${legacy}`)
} else console.warn(`No legacy site in ${legacy}: the app will have only the web app's OpenVSP`)
