import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'

/**
 * Life size: a pane of the 3D view drawn at the model's real size on this screen. The screen is
 * calibrated once, by measuring a disc of known pixel size with calipers; with what one unit of
 * the model is (OpenVSP models have no units), that gives the orthographic zoom, in CSS pixels
 * per model unit, that CameraRig holds the pane at (its `lifeScale`).
 */

/** Millimetres in one of each unit. */
const MODEL_UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 } as const
export type ModelUnit = keyof typeof MODEL_UNITS
const MODEL_UNIT_NAMES: Record<ModelUnit, string> = {
  mm: 'Millimetres (mm)',
  cm: 'Centimetres (cm)',
  m: 'Metres (m)',
  in: 'Inches (in)',
  ft: 'Feet (ft)',
}
const CALIPER_UNITS = { mm: 1, in: 25.4 } as const
type CaliperUnit = keyof typeof CALIPER_UNITS

/** The calibration disc's diameter in CSS pixels: a multiple of 4, so it's a whole number of
 *  device pixels at the usual page zooms and display scales (125%, 150%, 175%). */
const discSize = () => (window.innerWidth >= 680 && window.innerHeight >= 600 ? 300 : 200)
/** Screens outside this many pixels per inch are unusual: the measurement or its unit is
 *  probably off. */
const PLAUSIBLE_PPI: [number, number] = [50, 700]

const KEY_SCREEN = 'webvsp-screen-px-per-mm'
const KEY_UNIT = 'webvsp-model-unit'
const KEY_CALIPER = 'webvsp-caliper-unit'

function load(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

interface LifeSizeState {
  /** This screen's device pixels per millimetre, as calibrated (remembered; null: not yet).
   *  Device pixels, so it holds however the page is zoomed: CSS pixels per mm = this / dpr. */
  screenPxPerMm: number | null
  /** What one unit of the model is (remembered; mm at first). */
  unit: ModelUnit
  /** The unit the calipers read (remembered; mm at first). */
  caliperUnit: CaliperUnit
  /** window.devicePixelRatio, kept up to date (it changes with the page's zoom). */
  dpr: number
  /** The dialog is open; it calls this once answered. */
  onAnswer: (() => void) | null
}

export const useLifeSize = create<LifeSizeState>(() => {
  const px = Number(load(KEY_SCREEN))
  const unit = load(KEY_UNIT)
  return {
    screenPxPerMm: px > 0 && Number.isFinite(px) ? px : null,
    unit: unit && unit in MODEL_UNITS ? (unit as ModelUnit) : 'mm',
    caliperUnit: load(KEY_CALIPER) === 'in' ? 'in' : 'mm',
    dpr: window.devicePixelRatio || 1,
    onAnswer: null,
  }
})

// Follow devicePixelRatio: it changes as the page is zoomed (Ctrl + / -) or moved to a screen
// with another display scale, and with it the CSS pixels in a millimetre. The query is kept
// here: a MediaQueryList nothing refers to can be collected, listener and all.
let dprQuery: MediaQueryList | null = null
function followDpr() {
  const dpr = window.devicePixelRatio || 1
  if (dprQuery && dpr === useLifeSize.getState().dpr) return
  useLifeSize.setState({ dpr })
  dprQuery?.removeEventListener('change', followDpr)
  dprQuery = window.matchMedia(`(resolution: ${dpr}dppx)`)
  dprQuery.addEventListener('change', followDpr)
}
followDpr()
window.addEventListener('resize', followDpr)

/** CSS pixels per model unit at life size, or null before the screen is calibrated. */
export function useLifeScale() {
  return useLifeSize((s) => (s.screenPxPerMm ? (s.screenPxPerMm / s.dpr) * MODEL_UNITS[s.unit] : null))
}

const close = () => useLifeSize.setState({ onAnswer: null })

/** A ruler. */
function RulerIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
      <rect x="1.5" y="5.5" width="15" height="7" rx="1" />
      <path d="M4.5 5.5v3M7.5 5.5v2M10.5 5.5v3M13.5 5.5v2" strokeLinecap="round" />
    </svg>
  )
}

/**
 * The life size button beside the view toolbar, for the active pane: turning it on asks (the
 * dialog: the screen's calibration the first time, and the model's unit), then calls onTurnOn.
 */
export function LifeSizeButton({ on, onTurnOn, onTurnOff }: { on: boolean; onTurnOn: () => void; onTurnOff: () => void }) {
  const asking = useLifeSize((s) => !!s.onAnswer)
  return (
    <span className="life-size">
      <button
        className={on ? 'on' : undefined}
        onClick={() => (on ? onTurnOff() : useLifeSize.setState({ onAnswer: onTurnOn }))}
        title={on ? 'Life size — click to leave it' : 'Life size: the model at its real size on this screen'}
        aria-label="Life size"
        aria-pressed={on}
      >
        <RulerIcon />
      </button>
      {asking && createPortal(<LifeSizeDialog />, document.body)}
    </span>
  )
}

/** The dialog: calibrating the screen with calipers (first time, or again), and the model's unit. */
function LifeSizeDialog() {
  const { screenPxPerMm, unit, caliperUnit, dpr, onAnswer } = useLifeSize()
  const [calibrating, setCalibrating] = useState(!screenPxPerMm)
  const [measured, setMeasured] = useState('')
  const [cUnit, setCUnit] = useState<CaliperUnit>(caliperUnit)
  const [mUnit, setMUnit] = useState<ModelUnit>(unit)
  const [disc] = useState(discSize)
  const box = useRef<HTMLDivElement>(null)

  const value = parseFloat(measured.replace(',', '.'))
  const mm = value > 0 && Number.isFinite(value) ? value * CALIPER_UNITS[cUnit] : null
  // Device pixels per mm from the measurement.
  const measuredPxPerMm = mm ? (disc * dpr) / mm : null
  const pxPerMm = calibrating ? measuredPxPerMm : screenPxPerMm
  const ppi = pxPerMm ? pxPerMm * 25.4 : null
  const odd = calibrating && ppi !== null && (ppi < PLAUSIBLE_PPI[0] || ppi > PLAUSIBLE_PPI[1])
  const ready = !!pxPerMm

  const answer = () => {
    if (!pxPerMm) return
    if (calibrating) {
      save(KEY_SCREEN, String(pxPerMm))
      save(KEY_CALIPER, cUnit)
    }
    save(KEY_UNIT, mUnit)
    useLifeSize.setState({ screenPxPerMm: pxPerMm, unit: mUnit, caliperUnit: cUnit, onAnswer: null })
    onAnswer?.()
  }
  const answerRef = useRef(answer)
  answerRef.current = answer

  // Esc cancels, Enter shows it; other keys stay in the dialog (no shortcuts behind it), its
  // fields still getting theirs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      } else if (e.key === 'Enter' && !(t instanceof HTMLButtonElement)) {
        e.preventDefault()
        e.stopPropagation()
        answerRef.current()
      } else if (!(t && box.current?.contains(t) && (t.tagName === 'INPUT' || t.tagName === 'SELECT'))) {
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal prompt life-size-dialog" role="dialog" aria-label="Life size" ref={box}>
        <div className="modal-head">Life size</div>
        <div className="life-size-body">
          <section>
            <h4>This screen</h4>
            {calibrating ? (
              <div className="life-size-cal">
                {/* Exactly `disc` CSS pixels across; the cross marks its middle for the jaws. */}
                <div className="life-size-disc" style={{ width: disc, height: disc }} aria-hidden="true" />
                <div className="life-size-fields">
                  <p>
                    Measure the disc across its middle with calipers, the jaws just touching its edges, and
                    enter what they read.
                  </p>
                  <label className="life-size-row">
                    <span>Diameter</span>
                    <input
                      autoFocus
                      inputMode="decimal"
                      value={measured}
                      onChange={(e) => setMeasured(e.target.value)}
                      aria-label="Measured diameter"
                    />
                    <select value={cUnit} onChange={(e) => setCUnit(e.target.value as CaliperUnit)} aria-label="Caliper unit">
                      <option value="mm">mm</option>
                      <option value="in">in</option>
                    </select>
                  </label>
                  {ppi !== null && (
                    <p className={'life-size-note' + (odd ? ' warn' : '')}>
                      {odd
                        ? `That's ${Math.round(ppi)} pixels per inch, which is unusual for a screen: check the measurement and its unit.`
                        : `A screen of ${Math.round(ppi)} pixels per inch.`}
                    </p>
                  )}
                  {screenPxPerMm && (
                    <button className="link" onClick={() => setCalibrating(false)}>
                      Keep the last calibration
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="life-size-row">
                <span className="life-size-note">Calibrated: a screen of {Math.round(screenPxPerMm! * 25.4)} pixels per inch.</span>
                <button onClick={() => setCalibrating(true)}>Calibrate again</button>
              </div>
            )}
          </section>
          <section>
            <h4>The model</h4>
            <label className="life-size-row">
              <span>One unit of the model is</span>
              <select value={mUnit} onChange={(e) => setMUnit(e.target.value as ModelUnit)} aria-label="Model unit" autoFocus={!calibrating}>
                {(Object.keys(MODEL_UNITS) as ModelUnit[]).map((u) => (
                  <option key={u} value={u}>
                    {MODEL_UNIT_NAMES[u]}
                  </option>
                ))}
              </select>
            </label>
            <p className="life-size-note">
              OpenVSP models have no units. On another screen, or after moving the window to one, calibrate again.
            </p>
          </section>
        </div>
        <div className="modal-foot">
          <span style={{ flex: 1 }} />
          <button onClick={close}>Cancel</button>
          <button className="primary" disabled={!ready} onClick={answer}>
            Show life size
          </button>
        </div>
      </div>
    </div>
  )
}

/** On a pane at life size: says so, and in what unit. */
export function LifeSizeBadge() {
  const unit = useLifeSize((s) => s.unit)
  return (
    <div className="life-size-badge" role="status">
      Life size · 1 unit = 1 {unit}
    </div>
  )
}
