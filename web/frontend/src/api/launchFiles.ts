/**
 * Files the computer opens WebVSP with. Installed as an app, WebVSP handles .vsp3 files (the
 * manifest's `file_handlers`; Chrome and Edge): opening one starts a window with the file in its
 * launch queue. The desktop app (desktop.ts) hands over the models it was started with, or that
 * are opened while it runs, by their paths. Either is opened as File > Open would, once OpenVSP's
 * menu is there to do it (`setLaunchOpener`, from the menu bar); until then it waits.
 */
import { diskFile, onDesktopOpen } from './desktop'

interface LaunchParams {
  files: readonly FileSystemHandle[]
}
interface LaunchQueue {
  setConsumer: (consumer: (params: LaunchParams) => void) => void
}

let pending: FileSystemFileHandle | null = null
let opener: ((file: FileSystemFileHandle) => void) | null = null

/** What opens a launched file (null: nothing yet); one that came before it is opened now. */
export function setLaunchOpener(open: ((file: FileSystemFileHandle) => void) | null) {
  opener = open
  if (open && pending) {
    const file = pending
    pending = null
    open(file)
  }
}

function launched(file: FileSystemFileHandle) {
  if (opener) opener(file)
  else pending = file
}

const launchQueue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue
launchQueue?.setConsumer((params) => {
  // One model per window: the manifest opens each file in a window of its own.
  const file = params.files.find((f): f is FileSystemFileHandle => f.kind === 'file')
  if (file) launched(file)
})

// The desktop app sends a window only one model, too.
onDesktopOpen((path) => launched(diskFile(path)))
