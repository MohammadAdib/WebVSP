/**
 * The desktop app (web/desktop): the page runs in it as it does in a browser, and `window.desktop`
 * (web/desktop/preload.cjs) adds what a browser doesn't give it:
 *
 *   - files by their paths: the computer's own file choosers (`pick`), reading and writing (`read`,
 *     `write`, `writeBeside`). A file picked, or opened from the computer, is a `DiskFile`, which
 *     stands in for a browser's file handle (FileSystemFileHandle) wherever the page keeps one, so
 *     File > Save, File > Open Recent and VSPAERO's results work as they do in Chrome, without the
 *     browser's permission prompts;
 *   - models the computer opens WebVSP with (`ready`, `onOpen`), one per window (launchFiles.ts);
 *   - what its window should know about the model (`state`): a window with nothing in it takes the
 *     next model opened from the computer, and closing one with unsaved changes asks first;
 *   - updates (`onUpdate`, `checkForUpdates`, `restartToUpdate`): downloaded in the background,
 *     then the page asks to restart (DesktopApp.tsx).
 */

type Result<T> = { ok: T } | { error: string; message: string }

/** An update: downloaded and ready to install, or (unsigned macOS builds) out, to download. */
export interface UpdateNews {
  state: 'ready' | 'available'
  version: string
  url?: string
}

interface DesktopBridge {
  platform: string
  ready(): Promise<{ paths: string[]; version: string }>
  state(s: { blank: boolean; unsaved: boolean }): void
  pick(what: 'open' | 'save', o: { near?: string; exts?: string[] }): Promise<Result<string[]>>
  read(path: string): Promise<Result<Uint8Array>>
  write(path: string, data: Uint8Array): Promise<Result<null>>
  writeBeside(path: string, name: string, data: Uint8Array): Promise<Result<null>>
  onOpen(cb: (paths: string[]) => void): void
  onUpdate(cb: (news: UpdateNews) => void): void
  checkForUpdates(): Promise<'found' | 'latest' | 'failed'>
  restartToUpdate(): void
}

/** The desktop app's bridge; null in a browser. */
export const desktop = (window as unknown as { desktop?: DesktopBridge }).desktop ?? null

/** A failure as the DOMException a browser's file handle would throw. */
function unwrap<T>(r: Result<T>): T {
  if ('ok' in r) return r.ok
  const name = r.error === 'ENOENT' ? 'NotFoundError' : r.error === 'EACCES' || r.error === 'EPERM' ? 'NotAllowedError' : 'UnknownError'
  throw new DOMException(r.message, name)
}

const caseless = desktop?.platform === 'win32' || desktop?.platform === 'darwin'
const samePath = (a: string, b: string) => (caseless ? a.toLowerCase() === b.toLowerCase() : a === b)
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p

/** A path's folder, as a path. */
export const folderOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '')
/** Another file's path, in p's folder. */
export const beside = (p: string, name: string) => p.replace(/[^\\/]*$/, name)

/** A file on the computer, by its path: the parts of a browser's file handle the page uses. */
export class DiskFile {
  readonly kind = 'file'
  readonly name: string
  readonly path: string
  constructor(path: string) {
    this.path = path
    this.name = baseName(path)
  }
  async getFile() {
    return new File([new Uint8Array(unwrap(await desktop!.read(this.path)))], this.name)
  }
  async createWritable() {
    const parts: BlobPart[] = []
    return {
      write: async (data: BlobPart) => void parts.push(data),
      close: async () => void unwrap(await desktop!.write(this.path, new Uint8Array(await new Blob(parts).arrayBuffer()))),
    }
  }
  async queryPermission(): Promise<PermissionState> {
    return 'granted'
  }
  async requestPermission(): Promise<PermissionState> {
    return 'granted'
  }
  async isSameEntry(other: unknown) {
    return other instanceof DiskFile && samePath(other.path, this.path)
  }
}

/** A file on the computer, as the file handle the page keeps for a file. */
export const diskFile = (path: string) => new DiskFile(path) as unknown as FileSystemFileHandle

/** The path of a handle that's a DiskFile; null for a browser's own handle (or none). */
export const diskPath = (h: unknown) => (h instanceof DiskFile ? h.path : null)

/** A DiskFile kept in IndexedDB comes back as a plain object: made a DiskFile again. */
export function revive<T>(h: T): T {
  const o = h as { kind?: unknown; path?: unknown } | null
  if (!desktop || !o || typeof o !== 'object' || o instanceof DiskFile || o.kind !== 'file' || typeof o.path !== 'string') return h
  return new DiskFile(o.path) as unknown as T
}

/** The computer's file chooser: the paths chosen (none if cancelled). `near`: a file name, or a
 *  path to start at. */
export async function pickPaths(what: 'open' | 'save', o: { near?: string; exts?: string[] }) {
  return unwrap(await desktop!.pick(what, o))
}

/** Writes a file beside another (VSPAERO's results beside the model). */
export async function writeBeside(path: string, name: string, data: Uint8Array) {
  unwrap(await desktop!.writeBeside(path, name, data))
}

// Models the computer opens the app with: kept until something takes them (launchFiles.ts).
const opened: string[] = []
let openWith: ((path: string) => void) | null = null
const deliver = (p: string) => (openWith ? openWith(p) : opened.push(p))

/** Hands models opened from the computer to `fn`, those that came before it first. */
export function onDesktopOpen(fn: (path: string) => void) {
  openWith = fn
  opened.splice(0).forEach(fn)
}

/** The app's version, once the window is listening. */
export const appVersion: Promise<string> | null = desktop
  ? (() => {
      desktop.onOpen((paths) => paths.forEach(deliver))
      return desktop.ready().then(({ paths, version }) => {
        paths.forEach(deliver)
        return version
      })
    })()
  : null
