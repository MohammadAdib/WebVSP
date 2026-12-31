import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { desktop } from '../api/desktop'
import { fileNote } from '../api/fileNote'
import { setLaunchOpener } from '../api/launchFiles'
import { clearRecent, readRecent, useRecent, type RecentFile } from '../api/recentFiles'
import { setSolverRunning, useSolverRun } from '../api/solverRun'
import { queueOpen } from '../api/wasmEngine'
import { checkForUpdates } from '../DesktopApp'
import { switchSite, useSites, type Site } from '../sites'
import { useStore, type ViewName } from '../store'
import { KEY, MENU, labelText, shortcutOf, shortcutText } from './fltk'
import { sendMirror, useMirror } from './store'
import type { MenuItem, MWidget, MWindow } from './types'
import { Children, WindowContext } from './Widgets'

/** One mirrored FLTK window drawn at its native layout, scaled by `scale`. */
export function MirrorWindow({ win, scale = 1 }: { win: MWindow; scale?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const ctx = useMemo(
    () => ({
      win: win.id,
      toWin: (cx: number, cy: number): [number, number] => {
        const r = ref.current!.getBoundingClientRect()
        return [Math.round((cx - r.left) / scale), Math.round((cy - r.top) / scale)]
      },
    }),
    [win.id, scale],
  )
  return (
    <div className="m-window-outer" style={{ width: win.w * scale, height: win.h * scale }}>
      <div ref={ref} className="m-window" style={{ width: win.w, height: win.h, transform: `scale(${scale})` }}>
        <WindowContext.Provider value={ctx}>
          <Children win={win.id} parent={0} px={0} py={0} />
        </WindowContext.Provider>
      </div>
    </div>
  )
}

let topZ = 20

/** The next stacking level for a window brought to the front (shared by all floating windows). */
export function nextZ() {
  return ++topZ
}

/** Whether z is the frontmost window's level. */
export const isTopZ = (z: number) => z === topZ

/** Where each open floating window is, so a new one doesn't open exactly on top of another. */
const openAt = new Map<number, { x: number; y: number }>()
const CASCADE_STEP = 28

/** A floating, draggable frame around a mirrored window (screens and popups). */
export function FloatingWindow({ win }: { win: MWindow }) {
  // Opens centered in the page (measured before it's first drawn, title bar included), a step
  // down and right of any window already there.
  const frame = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  useLayoutEffect(() => {
    const el = frame.current
    const area = el?.offsetParent as HTMLElement | null
    if (!el || !area) return
    const maxX = Math.max(0, area.clientWidth - el.offsetWidth)
    const maxY = Math.max(0, area.clientHeight - el.offsetHeight)
    let x = Math.round(maxX / 2)
    let y = Math.round(maxY / 2)
    const taken = (px: number, py: number) =>
      [...openAt].some(([id, p]) => id !== win.id && Math.abs(p.x - px) < 8 && Math.abs(p.y - py) < 8)
    for (let n = 0; n < 10 && taken(x, y) && x + CASCADE_STEP <= maxX && y + CASCADE_STEP <= maxY; n++) {
      x += CASCADE_STEP
      y += CASCADE_STEP
    }
    setPos({ x, y })
    // Only when it opens; afterwards it stays where it is (or is dragged).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    openAt.set(win.id, pos)
  }, [win.id, pos])
  useEffect(() => () => void openAt.delete(win.id), [win.id])
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const [z, setZ] = useState(() => ++topZ)
  const avail = Math.max(200, window.innerHeight - 120)
  const scale = Math.min(1, avail / win.h)

  // Resizing (windows FLTK lets resize): the real window is resized and re-lays itself out, never
  // below the size it was designed at. Sent at most every 50 ms while dragging.
  const sizing = useRef<{ edge: string; x: number; y: number; w: number; h: number; px: number; py: number; sent: number } | null>(null)
  const beginResize = (edge: string) => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    sizing.current = { edge, x: e.clientX, y: e.clientY, w: win.w, h: win.h, px: pos.x, py: pos.y, sent: 0 }
  }
  const resizeTo = (e: React.PointerEvent, final: boolean) => {
    const r = sizing.current
    if (!r) return
    const minW = win.dw ?? r.w
    const minH = win.dh ?? r.h
    const maxW = Math.max(minW, Math.floor((window.innerWidth - 8) / scale))
    const maxH = Math.max(minH, Math.floor(avail / scale))
    const dx = (e.clientX - r.x) / scale
    const dy = (e.clientY - r.y) / scale
    let w = r.w
    let h = r.h
    if (r.edge.includes('e')) w = r.w + dx
    if (r.edge.includes('w')) w = r.w - dx
    if (r.edge.includes('s')) h = r.h + dy
    if (r.edge.includes('n')) h = r.h - dy
    w = Math.round(Math.min(maxW, Math.max(minW, w)))
    h = Math.round(Math.min(maxH, Math.max(minH, h)))
    // Dragging the left or top edge keeps the opposite edge where it is.
    if (r.edge.includes('w') || r.edge.includes('n')) {
      setPos({
        x: r.edge.includes('w') ? Math.max(0, r.px + (r.w - w) * scale) : r.px,
        y: r.edge.includes('n') ? Math.max(0, r.py + (r.h - h) * scale) : r.py,
      })
    }
    const now = performance.now()
    if (final || now - r.sent > 50) {
      r.sent = now
      if (w !== win.w || h !== win.h) sendMirror({ op: 'resize', win: win.id, w, h })
    }
    if (final) sizing.current = null
  }
  return (
    <div
      ref={frame}
      className={'m-float' + (win.closing ? ' closing' : '')}
      style={{ left: pos.x, top: pos.y, zIndex: win.modal ? 1000 + z : z }}
      onPointerDownCapture={() => z !== topZ && setZ(++topZ)}
    >
      {win.rs &&
        !win.closing &&
        ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((edge) => (
          <div
            key={edge}
            className={`results-resize ${edge}`}
            onPointerDown={beginResize(edge)}
            onPointerMove={(e) => resizeTo(e, false)}
            onPointerUp={(e) => resizeTo(e, true)}
          />
        ))}
      <div
        className="m-float-title"
        onPointerDown={(e) => {
          // Capturing the pointer would steal the click from the close button.
          if ((e.target as HTMLElement).closest('button')) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }
        }}
        onPointerMove={(e) => {
          if (drag.current) setPos({ x: Math.max(0, e.clientX - drag.current.dx), y: Math.max(0, e.clientY - drag.current.dy) })
        }}
        onPointerUp={() => (drag.current = null)}
      >
        <span>{win.title || win.screen}</span>
        {win.screen === 'VSPAERO' && <SolverTimer />}
        <button className="ghost" title="Close" onClick={() => sendMirror({ op: 'close', win: win.id })}>
          ✕
        </button>
      </div>
      <MirrorWindow win={win} scale={scale} />
    </div>
  )
}

// A VSPAERO run lasts while its window's Kill Solver button is active (OpenVSP's own idea of it).
useMirror.subscribe((s, prev) => {
  if (s.widgets === prev.widgets) return
  let running = false
  for (const w of Object.values(s.widgets)) {
    if (w.k === 'button' && w.act && w.vis && labelText(w.label ?? '') === 'Kill Solver') {
      running = true
      break
    }
  }
  setSolverRunning(running)
})

/** The last VSPAERO run's time, in the VSPAERO window's title bar: counting while it runs, then
 *  how long it took and how it ended. */
function SolverTimer() {
  const { start, end, code } = useSolverRun()
  const [, tick] = useState(0)
  useEffect(() => {
    if (start === null || end !== null) return
    const t = window.setInterval(() => tick((n) => n + 1), 1000)
    return () => window.clearInterval(t)
  }, [start, end])
  if (start === null) return null
  const time = formatDuration((end ?? Date.now()) - start)
  if (end === null) return <span className="solver-timer running" title="VSPAERO is running">Running {time}</span>
  const how = code === 0 ? 'Done in' : code === 143 ? 'Stopped after' : 'Failed after'
  return <span className={'solver-timer' + (code === 0 ? '' : ' failed')} title="The last VSPAERO run">{how} {time}</span>
}

/** m:ss, or h:mm:ss from an hour. */
function formatDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

// ------------------------------------------------------------------ menus

interface MenuNode {
  item: MenuItem
  children: MenuNode[]
  /** What choosing it does, for the page's own items (File > Open Recent's) */
  action?: () => void
}

function buildMenu(bar: MWidget | undefined, recent: RecentFile[], blenderMouse: boolean, sites: Site[]): MenuNode[] {
  const items = (bar?.items ?? []) as MenuItem[]
  const root: MenuNode[] = []
  const stack: MenuNode[][] = [root]
  for (const item of items) {
    const node = { item, children: [] }
    const level = stack[Math.min(item.d, stack.length - 1)]
    if (!(item.flags & MENU.INVISIBLE)) level.push(node)
    stack.length = item.d + 1
    if (item.flags & MENU.SUBMENU) stack.push(node.children)
  }
  // Left out: menu items for things the page decides itself.
  for (const [menu, label] of HIDDEN_ITEMS) {
    const parent = root.find((n) => labelText(n.item.label) === menu)
    if (parent) parent.children = parent.children.filter((n) => labelText(n.item.label) !== label)
  }
  // File > Open gets Ctrl+O (OpenVSP has no shortcut for it), and Open Recent after it.
  const file = root.find((n) => labelText(n.item.label) === 'File')
  const open = file?.children.find((n) => labelText(n.item.label) === 'Open...')
  if (bar && file && open) {
    if (!open.item.sc) open.item = { ...open.item, sc: CTRL_O }
    file.children.splice(file.children.indexOf(open) + 1, 0, recentMenu(recent, () => activate(bar, open, ['File'])))
  }
  // View > Blender mouse controls, the page's own (the 3D view is ours), after a divider.
  const view = root.find((n) => labelText(n.item.label) === 'View')
  if (view) {
    const last = view.children[view.children.length - 1]
    if (last) last.item = { ...last.item, flags: last.item.flags | MENU.DIVIDER }
    view.children.push({
      item: { i: -3, d: 0, label: 'Blender mouse controls', flags: MENU.TOGGLE | (blenderMouse ? MENU.VALUE : 0), sc: 0 },
      children: [],
      action: () => useStore.getState().toggleBlenderMouse(),
    })
  }
  // Help: which OpenVSP, always (sites.ts: the other one is WebVSP's other site), and in the
  // desktop app, Check for Updates.
  const help = root.find((n) => labelText(n.item.label) === 'Help')
  if (help) {
    const last = help.children[help.children.length - 1]
    if (last) last.item = { ...last.item, flags: last.item.flags | MENU.DIVIDER }
    sites.forEach((s, k) =>
      help.children.push({
        item: { i: -20 - k, d: 0, label: s.label, flags: MENU.RADIO | (s.current ? MENU.VALUE : 0) | (desktop && k === sites.length - 1 ? MENU.DIVIDER : 0), sc: 0 },
        children: [],
        action: () => void switchSite(s),
      }),
    )
    if (desktop) help.children.push({ item: { i: -30, d: 0, label: 'Check for Updates...', flags: 0, sc: 0 }, children: [], action: () => void checkForUpdates() })
  }
  return root
}

/** OpenVSP menu items the page leaves out: File > Preferences only chooses between FLTK's and
 *  OpenVSP's file chooser, and the page always uses the browser's. */
const HIDDEN_ITEMS: [string, string][] = [['File', 'Preferences...']]

const CTRL_O = KEY.CTRL | 'o'.charCodeAt(0)

/**
 * File > Open Recent (api/recentFiles.ts), the page's own submenu: its items have negative
 * indices, which no FLTK item has. A file is opened by OpenVSP's own File > Open, its file
 * chooser answered with that file (queueOpen) instead of the browser's picker.
 */
function recentMenu(recent: RecentFile[], pickOpen: () => void): MenuNode {
  const item = (i: number, label: string, flags = 0): MenuItem => ({ i, d: 0, label, flags, sc: 0 })
  // As FLTK labels: '&' marks a shortcut letter and '@' starts a symbol.
  const escape = (s: string) => s.replace(/&/g, '&&').replace(/@/g, '@@')
  const children: MenuNode[] = recent.map((r, k) => ({
    item: item(-10 - k, escape(r.name), k === recent.length - 1 ? MENU.DIVIDER : 0),
    children: [],
    action: () => void openRecent(r, pickOpen),
  }))
  children.push({ item: item(-2, 'Clear Recent'), children: [], action: () => void clearRecent() })
  return { item: item(-1, 'Open Recent', MENU.SUBMENU | (recent.length ? 0 : MENU.INACTIVE)), children }
}

async function openRecent(r: RecentFile, pickOpen: () => void) {
  const file = await readRecent(r)
  if (!file) return
  await queueOpen(file)
  pickOpen()
}

/** A .vsp3 the computer opened WebVSP with (api/launchFiles.ts), opened as a recent file is:
 *  linked to the file on disk, so File > Save writes it back. */
async function openLaunched(handle: FileSystemFileHandle, pickOpen: () => void) {
  try {
    const file = await handle.getFile()
    await queueOpen({ name: file.name, handle, data: new Uint8Array(await file.arrayBuffer()) })
    pickOpen()
  } catch (err) {
    console.warn(`WebVSP: couldn't open ${handle.name}`, err)
    fileNote(`Couldn't open ${handle.name}`, { failed: true })
  }
}

// The 3D view is ours, so camera items in the View menu drive our viewport.
const VIEW_ITEMS: Record<string, ViewName> = {
  Top: 'top', Front: 'front', Left: 'left', 'Left Iso': 'leftiso', Bottom: 'bottom', Rear: 'rear', Right: 'right',
  'Right Iso': 'rightiso', 'Fit On Screen': 'fit', 'Fit All On Screen': 'fit', Center: 'center', 'Center All': 'center',
  'Reset All': 'leftiso',
}

function activate(bar: MWidget, node: MenuNode, path: string[]) {
  if (node.action) return node.action()
  const label = labelText(node.item.label)
  if (path[0] === 'View' && VIEW_ITEMS[label]) {
    useStore.getState().requestView(VIEW_ITEMS[label])
    return
  }
  sendMirror({ op: 'pick', id: bar.id, i: node.item.i })
}

function MenuList({ bar, nodes, path, close }: { bar: MWidget; nodes: MenuNode[]; path: string[]; close: () => void }) {
  const [sub, setSub] = useState<number | null>(null)
  return (
    <div className="menu-list">
      {nodes.map((n) => {
        const label = labelText(n.item.label)
        const inactive = (n.item.flags & MENU.INACTIVE) !== 0
        const isSub = (n.item.flags & MENU.SUBMENU) !== 0
        const toggle = (n.item.flags & (MENU.TOGGLE | MENU.RADIO)) !== 0
        return (
          <div key={n.item.i} className="menu-entry" onMouseEnter={() => setSub(isSub && !inactive ? n.item.i : null)}>
            <button
              disabled={inactive}
              onClick={() => {
                if (isSub) return setSub(n.item.i)
                close()
                activate(bar, n, path)
              }}
            >
              <span>
                {toggle && <span className="menu-check">{n.item.flags & MENU.VALUE ? '✓' : ''}</span>}
                {label}
              </span>
              <span className="kbd">{isSub ? '▸' : shortcutText(n.item.sc)}</span>
            </button>
            {isSub && sub === n.item.i && (
              <div className="menu-sub">
                <MenuList bar={bar} nodes={n.children} path={[...path, label]} close={close} />
              </div>
            )}
            {n.item.flags & MENU.DIVIDER ? <hr /> : null}
          </div>
        )
      })}
    </div>
  )
}

/** The main window's menu bar (File/Edit/Window/View/Model/Analysis/Help). */
export function MirrorMenuBar() {
  const bar = useMirror((s) => {
    const main = Object.values(s.windows).find((w) => w.role === 'main')
    return main ? Object.values(s.widgets).find((w) => w.win === main.id && w.k === 'menubar') : undefined
  })
  const [open, setOpen] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const recent = useRecent((s) => s.list)
  const blenderMouse = useStore((s) => s.blenderMouse)
  const sites = useSites((s) => s.list)
  const tree = useMemo(() => buildMenu(bar, recent, blenderMouse, sites), [bar, recent, blenderMouse, sites])

  // A .vsp3 the computer opened WebVSP with: through File > Open, now that the menu is here.
  useEffect(() => {
    const open = tree.find((n) => labelText(n.item.label) === 'File')?.children.find((n) => labelText(n.item.label) === 'Open...')
    if (!bar || !open) return
    setLaunchOpener((handle) => void openLaunched(handle, () => activate(bar, open, ['File'])))
    return () => setLaunchOpener(null)
  }, [bar, tree])

  useEffect(() => {
    if (open === null) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])

  // Menu shortcuts (Ctrl+S, F5, 'f', ...) go through the same items.
  useEffect(() => {
    if (!bar) return
    const flat: { node: MenuNode; path: string[] }[] = []
    const walk = (nodes: MenuNode[], path: string[]) =>
      nodes.forEach((n) => {
        flat.push({ node: n, path })
        walk(n.children, [...path, labelText(n.item.label)])
      })
    walk(tree, [])
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
      if (useMirror.getState().dialogs.length) return
      const sc = shortcutOf(e)
      if (!sc) return
      const hit = flat.find((f) => f.node.item.sc === sc && !(f.node.item.flags & (MENU.INACTIVE | MENU.SUBMENU)))
      if (hit) {
        e.preventDefault()
        activate(bar, hit.node, hit.path)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bar, tree])

  if (!bar) return null
  return (
    <div className="m-menubar" ref={ref}>
      {tree.map((n) => {
        const label = labelText(n.item.label)
        return (
          <div key={n.item.i} className="menu" onMouseEnter={() => open !== null && setOpen(n.item.i)}>
            <button className={'ghost' + (open === n.item.i ? ' on' : '')} onClick={() => setOpen(open === n.item.i ? null : n.item.i)}>
              {label}
            </button>
            {open === n.item.i && <MenuList bar={bar} nodes={n.children} path={[label]} close={() => setOpen(null)} />}
          </div>
        )
      })}
    </div>
  )
}
