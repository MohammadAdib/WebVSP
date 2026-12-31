import { useEffect } from 'react'
import { create } from 'zustand'
import { appVersion, desktop, type UpdateNews } from './api/desktop'
import { useStore } from './store'

/**
 * The desktop app's part of the page (api/desktop.ts): it tells the window about its model, and
 * shows updates. The app downloads a new version in the background, then asks here whether to
 * restart for it; one that's put off installs when WebVSP closes. Help > Check for Updates looks
 * now (checkForUpdates).
 */
const useUpdates = create<{ news: UpdateNews | null; later: boolean; note: string | null; failed: boolean }>(() => ({
  news: null,
  later: false,
  note: null,
  failed: false,
}))

desktop?.onUpdate((news) => useUpdates.setState({ news, later: false }))

let noteTimer = 0
function note(text: string, failed = false) {
  window.clearTimeout(noteTimer)
  useUpdates.setState({ note: text, failed })
  noteTimer = window.setTimeout(() => useUpdates.setState({ note: null }), failed ? 9000 : 5000)
}

/** Help > Check for Updates. */
export async function checkForUpdates() {
  if (!desktop) return
  useUpdates.setState({ later: false })
  note('Looking for a new version of WebVSP…')
  const found = await desktop.checkForUpdates()
  if (found === 'latest') note(`WebVSP ${await appVersion} is the latest version.`)
  else if (found === 'failed') note('Couldn’t look for updates. Check the connection and try again.', true)
  else if (!useUpdates.getState().news) note('Getting the new version…')
  else useUpdates.setState({ note: null })
}

export function DesktopApp() {
  const unsaved = useStore((s) => s.unsaved)
  const fileName = useStore((s) => s.tree?.fileName)
  const { news, later, note: text, failed } = useUpdates()

  // A window with nothing in it takes the next model opened from the computer; one with unsaved
  // changes asks before it closes.
  useEffect(() => {
    desktop?.state({ blank: !fileName && !unsaved, unsaved })
  }, [fileName, unsaved])

  if (news && !later) {
    const ready = news.state === 'ready'
    return (
      <div className="results-toast update-toast" role="dialog" aria-label="Update WebVSP">
        <div className="results-toast-text">
          {ready ? (
            <>
              <span>
                WebVSP <b>{news.version}</b> is ready. Restart to update?
              </span>
              <span className="results-toast-hint">
                {unsaved ? 'Save the model first: changes not saved are lost when WebVSP restarts. ' : ''}
                Later, it updates when WebVSP closes.
              </span>
            </>
          ) : (
            <span>
              WebVSP <b>{news.version}</b> is out.
            </span>
          )}
        </div>
        <div className="results-toast-buttons">
          <button onClick={() => useUpdates.setState({ later: true })}>Later</button>
          <button className="primary" onClick={() => (ready ? desktop?.restartToUpdate() : window.open(news.url))}>
            {ready ? 'Restart and Update' : 'Download'}
          </button>
        </div>
      </div>
    )
  }
  if (text) {
    return (
      <div className={'results-toast update-toast note' + (failed ? ' failed' : '')} role="status">
        {text}
      </div>
    )
  }
  return null
}
