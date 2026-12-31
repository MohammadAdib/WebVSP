import { create } from 'zustand'
import { askConfirm } from './Confirm'
import { useStore } from './store'

/** This build's OpenVSP version (vite.config.ts, from src/cmake/VSP_Version.cmake). */
declare const __OPENVSP_VERSION__: string

/**
 * WebVSP's two sites, one per OpenVSP: the web app at the site's root (the main branch) and the
 * legacy one (OpenVSP 3.43, the legacy branch) in legacy/, on GitHub Pages and in the desktop app
 * alike. The Help menu's last items switch between them (mirror/Window.tsx). Each build knows its
 * own OpenVSP and writes it to openvsp.json, where the other site reads it.
 */
export interface Site {
  dir: '' | 'legacy/'
  label: string
  current: boolean
}

const base = new URL(import.meta.env.BASE_URL, window.location.href)
const here: Site['dir'] = base.pathname.endsWith('/legacy/') ? 'legacy/' : ''
const root = here ? new URL('../', base) : base
/** The other site's OpenVSP, until its openvsp.json says. */
const LAST_KNOWN: Record<Site['dir'], string> = { '': '3.57.1', 'legacy/': '3.43.3' }
const label = (version: string) => `OpenVSP ${version}`

export const useSites = create<{ list: Site[] }>(() => ({
  list: (['', 'legacy/'] as const).map((dir) => ({ dir, current: dir === here, label: label(dir === here ? __OPENVSP_VERSION__ : LAST_KNOWN[dir]) })),
}))

for (const s of useSites.getState().list) {
  if (s.current) continue
  void fetch(new URL(`${s.dir}openvsp.json`, root))
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { version?: unknown } | null) => {
      const v = j?.version
      if (typeof v === 'string') useSites.setState(({ list }) => ({ list: list.map((x) => (x.dir === s.dir ? { ...x, label: label(v) } : x)) }))
    })
    .catch(() => {})
}

/** Opens the other site, in this window. It starts with a new model, so unsaved changes are asked about. */
export async function switchSite(s: Site) {
  if (s.current) return
  if (
    useStore.getState().unsaved &&
    !(await askConfirm({
      title: `Switch to ${s.label}`,
      message: `The model has changes that aren’t saved. ${s.label} starts with a new model, so they’d be lost.`,
      ok: 'Switch Without Saving',
      danger: true,
    }))
  )
    return
  window.location.href = new URL(s.dir, root).href
}
