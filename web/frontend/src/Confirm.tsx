import { useEffect } from 'react'
import { create } from 'zustand'

interface Ask {
  title: string
  message: string
  /** The yes button's label */
  ok: string
  /** The yes button in red: it loses something */
  danger?: boolean
  resolve: (yes: boolean) => void
}

const useAsk = create<{ ask: Ask | null }>(() => ({ ask: null }))

/** Asks a yes-or-no question in the page's own prompt; true if the answer is yes. */
export function askConfirm(o: Omit<Ask, 'resolve'>): Promise<boolean> {
  useAsk.getState().ask?.resolve(false)
  return new Promise((resolve) => useAsk.setState({ ask: { ...o, resolve } }))
}

function answer(yes: boolean) {
  useAsk.getState().ask?.resolve(yes)
  useAsk.setState({ ask: null })
}

/** The prompt: Enter answers with the focused button (yes at first), Esc or Cancel says no. No
 *  other key gets through. */
export function ConfirmHost() {
  const ask = useAsk((s) => s.ask)
  useEffect(() => {
    if (!ask) return
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        answer(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [ask])
  if (!ask) return null
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div className="modal prompt" role="alertdialog" aria-label={ask.title}>
        <div className="modal-head">{ask.title}</div>
        <div className="prompt-msg">{ask.message}</div>
        <div className="modal-foot">
          <span style={{ flex: 1 }} />
          <button onClick={() => answer(false)}>Cancel</button>
          <button className={ask.danger ? 'danger' : 'primary'} autoFocus onClick={() => answer(true)}>
            {ask.ok}
          </button>
        </div>
      </div>
    </div>
  )
}
