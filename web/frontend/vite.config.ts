import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// Cross-origin isolation, for OpenVSP's threads (SharedArrayBuffer). Hosted copies get it
// from public/coi-sw.js instead, since static hosts can't send these headers.
const ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// The OpenVSP this build is of (src/cmake/VSP_Version.cmake), for the Help menu's version items
// (src/sites.ts), which also read the other site's from its openvsp.json.
const versionFile = readFileSync(new URL('../../src/cmake/VSP_Version.cmake', import.meta.url), 'utf8')
const part = (name: string) => versionFile.match(new RegExp(`SET\\(\\s*VSPVER_${name}\\s+(\\d+)\\s*\\)`))?.[1] ?? '?'
const OPENVSP_VERSION = `${part('MAJOR')}.${part('MINOR')}.${part('PATCH')}`

const openvspJson = (): Plugin => ({
  name: 'openvsp-json',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'openvsp.json', source: JSON.stringify({ version: OPENVSP_VERSION }) + '\n' })
  },
})

export default defineConfig({
  // Relative asset paths: the same build works at / and under a sub-path
  // (e.g. https://<user>.github.io/WebVSP/).
  base: './',
  plugins: [react(), openvspJson()],
  define: { __OPENVSP_VERSION__: JSON.stringify(OPENVSP_VERSION) },
  preview: { headers: ISOLATION },
  server: { headers: ISOLATION },
})
