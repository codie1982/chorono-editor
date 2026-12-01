import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import styles from './imageEditor.module.css'

export type ImageColorTab = 'color' | 'palette' | 'navigator'
const palette = [
  '#1c3944', '#2e5664', '#4d7680', '#7fa2a5', '#a7c4c6', '#c1dbdd', '#deebeb', '#f0f5f4',
  '#77523c', '#ac6e49', '#d97347', '#e9a159', '#f6c47e', '#f8e2bb', '#9da46d', '#d6dfad',
  '#633d51', '#9e6a80', '#cc93a7', '#e7afbd', '#496275', '#7091a3', '#a0b9c5', '#c8dce4',
]

/** Convert a six-digit sRGB picker value into hue in degrees and unit S/V. */
function readHsv(hex: string) {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
  const v = Math.max(r, g, b), chroma = v - Math.min(r, g, b)
  const sector = !chroma ? 0 : v === r ? (g - b) / chroma : v === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma
  return { h: ((sector + 6) % 6) * 60, s: v ? chroma / v : 0, v }
}

/** Encode HSV as the six-digit SDR color accepted by the native brush. */
function hsvHex(h: number, s: number, v: number) {
  return '#' + [5, 3, 1].map(n => {
    const k = (n + h / 60) % 6
    const byte = Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
    return byte.toString(16).padStart(2, '0')
  }).join('')
}

const unit = (value: number) => Math.max(0, Math.min(1, value))

/** Color controls edit the current brush color. Navigator borrows a clean
 * composite and draws a bounded presentation miniature. */
export function ImageColorDock({ color, onColor, tab, onTab, frame, width, height, onFit, disabled }: {
  color: string
  onColor(color: string): void
  tab: ImageColorTab
  onTab(tab: ImageColorTab): void
  frame: { canvas: HTMLCanvasElement } | null
  width: number
  height: number
  onFit(): void
  disabled: boolean
}) {
  const id = useId()
  const preview = useRef<HTMLCanvasElement>(null)
  const hsv = readHsv(color)
  const [selectedHue, setSelectedHue] = useState<{ color: string; hue: number }>()
  const [textDraft, setTextDraft] = useState<{ base: string; text: string }>()
  const hue = selectedHue?.color === color ? selectedHue.hue : hsv.h
  useEffect(() => {
    const canvas = preview.current
    if (!canvas || !frame) return
    const context = canvas.getContext('2d')!
    context.clearRect(0, 0, canvas.width, canvas.height)
    const scale = Math.min(canvas.width / width, canvas.height / height)
    context.imageSmoothingEnabled = false
    context.drawImage(frame.canvas, (canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2, width * scale, height * scale)
  }, [tab, frame, width, height])

  function change(h: number, s: number, v: number) {
    const next = hsvHex(h, s, v)
    setSelectedHue({ color: next, hue: h })
    onColor(next)
  }
  function pick(event: PointerEvent<HTMLButtonElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    change(hue, unit((event.clientX - bounds.left) / bounds.width), 1 - unit((event.clientY - bounds.top) / bounds.height))
  }
  function key(event: KeyboardEvent<HTMLButtonElement>) {
    const delta = event.shiftKey ? .1 : .02
    const vector = { ArrowLeft: [-delta, 0], ArrowRight: [delta, 0], ArrowUp: [0, delta], ArrowDown: [0, -delta] }[event.key]
    if (!vector) return
    event.preventDefault()
    event.stopPropagation()
    change(hue, unit(hsv.s + vector[0]), unit(hsv.v + vector[1]))
  }
  function commitText() {
    if (textDraft?.base !== color) return
    const text = textDraft.text.trim().replace(/^#/, '')
    if (/^[0-9a-f]{6}$/i.test(text)) onColor(`#${text.toLowerCase()}`)
    setTextDraft(undefined)
  }
  return <fieldset className={styles.colorDock} disabled={disabled} aria-label="Renk ve tuval gezgini">
    <div className={styles.panelTabs} role="group" aria-label="Renk paneli görünümleri">
      {([['color', 'Renk'], ['palette', 'Palet'], ['navigator', 'Gezgin']] as const).map(([value, label]) =>
        <button type="button" key={value} aria-pressed={tab === value} onClick={() => onTab(value)}>{label}</button>)}
    </div>
    {tab === 'color' && <div className={styles.colorBody}>
      <div className={styles.colorArea}>
        <button type="button" className={styles.saturation} aria-label={`Doygunluk ${Math.round(hsv.s * 100)}%, parlaklık ${Math.round(hsv.v * 100)}%`}
          style={{ '--paint-hue': `hsl(${hue} 100% 50%)` } as CSSProperties}
          onPointerDown={event => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); pick(event) } }}
          onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event) }} onKeyDown={key}>
          <span aria-hidden="true" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
        </button>
        <input aria-label="Renk tonu" className={styles.hue} type="range" min={0} max={359} value={Math.round(hue) % 360}
          onChange={event => change(event.target.valueAsNumber, hsv.s, hsv.v)} />
      </div>
      <div className={styles.colorValues}>
        <label htmlFor={id} style={{ backgroundColor: color }} aria-hidden="true" />
        <input id={id} type="text" aria-label="Fırça renk kodu" maxLength={7}
          value={textDraft?.base === color ? textDraft.text : color.toUpperCase()}
          onChange={event => setTextDraft({ base: color, text: event.target.value })} onBlur={commitText}
          onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); commitText() }
            if (event.key === 'Escape') { event.stopPropagation(); setTextDraft(undefined) }
          }} />
        <span>RGBA</span>
      </div>
    </div>}
    {tab === 'palette' && <div className={styles.palette}>
      {palette.map(hex => <button type="button" key={hex} title={hex.toUpperCase()}
        aria-label={`Renk ${hex.toUpperCase()}`} aria-pressed={hex === color} style={{ '--swatch': hex } as CSSProperties}
        onClick={() => onColor(hex)} />)}
    </div>}
    {tab === 'navigator' && <div className={styles.navigator}>
      <canvas ref={preview} width={84} height={70} role="img" aria-label="Birleşik kare önizlemesi" />
      <div><strong>{width} × {height} px</strong><button type="button" onClick={onFit}>Tuvali sığdır</button></div>
    </div>}
  </fieldset>
}
