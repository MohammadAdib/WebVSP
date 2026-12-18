/**
 * Files the computer opens WebVSP with. Installed as an app, WebVSP handles .vsp3 files (the
 * manifest's `file_handlers`; Chrome and Edge): opening one starts a window with the file in its
 * launch queue. It's opened as File > Open would, once OpenVSP's menu is there to do it
 * (`setLaunchOpener`, from the menu bar); until then it waits.
 */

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

const launchQueue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue
launchQueue?.setConsumer((params) => {
  // One model per window: the manifest opens each file in a window of its own.
  const file = params.files.find((f): f is FileSystemFileHandle => f.kind === 'file')
  if (!file) return
  if (opener) opener(file)
  else pending = file
})
