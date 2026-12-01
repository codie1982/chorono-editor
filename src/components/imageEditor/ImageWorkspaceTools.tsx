import { useEffect, useRef, useState } from 'react'
import type { ImageBrushSettings, ImageSelectionControls, ImageTool } from './ImageCanvas'
import styles from './imageEditor.module.css'

const tools: readonly { id: ImageTool; label: string; icon: string; shortcut?: string }[] = [
  { id: 'brush', label: 'Brush', icon: 'M8 15 18 4a2 2 0 1 1 3 3L11 18M8 15c-3 0-5 2-5 6 3-1 7 0 8-3Z', shortcut: 'B' },
  { id: 'erase', label: 'Eraser', icon: 'm3 15 10-11 8 7-8 9H8Zm5-5 9 7M13 20h8', shortcut: 'E' },
  { id: 'flood', label: 'Flood Fill', icon: 'm8 3 3 3m0-2 8 8-8 8-8-8Zm-8 8h16m2 1c-2 3-2 5 0 5s2-2 0-5Z', shortcut: 'G' },
  { id: 'select', label: 'Select', icon: 'M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4m7-12h2m7 7v2m-7 7h-2m-7-7v-2', shortcut: 'R' },
  { id: 'ellipse', label: 'Ellipse selection', icon: 'M3 12a9 7 0 1 0 18 0 9 7 0 1 0-18 0Z' },
  { id: 'lasso', label: 'Lasso', icon: 'M8 16c-5-2-5-8 0-11s13 0 13 5-6 7-11 6c-5-1-5 4-2 5 2 0 3-2 2-4', shortcut: 'L' },
  { id: 'polygon', label: 'Polygon selection', icon: 'm12 3 8 5-2 10-9 3-6-7 3-8Z' },
  { id: 'wand', label: 'Magic Wand', icon: 'm4 19 11-11 4 4L8 23Zm8-8 4 4m3-12v5m-2-3h5M7 2v6M4 5h6', shortcut: 'W' },
  { id: 'pixels', label: 'Move pixels', icon: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m5-8 8 3-4 1-1 4Z', shortcut: 'M' },
  { id: 'transform', label: 'Dönüştür', icon: 'M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4M9 15l6-6m-4 0h4v4', shortcut: 'T' },
  { id: 'move', label: 'Move layer', icon: 'M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3', shortcut: 'V' },
  { id: 'pan', label: 'Pan', icon: 'M7 13V7a1.5 1.5 0 0 1 3 0v3-5a1.5 1.5 0 0 1 3 0v5-4a1.5 1.5 0 0 1 3 0v5-3a1.5 1.5 0 0 1 3 0v7a6 6 0 0 1-6 6h-1l-7-7a1.5 1.5 0 0 1 2-1Z', shortcut: 'H' },
  { id: 'inspect', label: 'Damlalık', icon: 'm12 7 5 5m-3-7 2-2a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3l-2 2M12 7l-8 9-1 5 5-1 9-8', shortcut: 'I' },
  { id: 'zoom', label: 'Yakınlaştırma', icon: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm4.5 10.5L21 21M7 10h6m-3-3v6', shortcut: 'Z' },
]

const groups = [
  ['move', 'pixels'], ['select', 'ellipse'], ['lasso', 'polygon'], ['wand'], ['transform'], ['brush'], ['erase'],
  ['flood'], ['inspect'], ['pan'], ['zoom'],
] as const satisfies readonly (readonly ImageTool[])[]

const toolbarNames: Partial<Record<ImageTool, string>> = {
  move: 'Katmanı taşı', pixels: 'Pikselleri taşı', select: 'Dikdörtgen seçim', ellipse: 'Elips seçim',
  lasso: 'Kement', polygon: 'Çokgen kement', wand: 'Sihirli değnek', brush: 'Fırça', erase: 'Silgi',
  flood: 'Dolgu', pan: 'Kaydır',
}

export const imageToolShortcuts = Object.fromEntries(tools.flatMap(({ id, shortcut }) =>
  shortcut ? [[shortcut.toLowerCase(), id]] : [])) as Partial<Record<string, ImageTool>>

/** The raster workspace shares shortcuts and semantic icons across its tool
 * rail and contextual settings. Selection modifiers never mutate source. */
export function ImageToolRail({ tool, onTool, disabled, mask, advanced, color, onColor }: {
  tool: ImageTool
  onTool(tool: ImageTool): void
  disabled: boolean
  mask: boolean
  advanced: boolean
  color: string
  onColor(color: string): void
}) {
  const [variants, setVariants] = useState<Partial<Record<ImageTool, ImageTool>>>({})
  const [open, setOpen] = useState<{ group: readonly ImageTool[]; anchor: HTMLButtonElement; x: number; y: number }>()
  const popup = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    popup.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const dismiss = (event: PointerEvent) => {
      if (!popup.current?.contains(event.target as Node) && event.target !== open.anchor) setOpen(undefined)
    }
    const resize = () => setOpen(undefined)
    document.addEventListener('pointerdown', dismiss)
    window.addEventListener('resize', resize)
    return () => { document.removeEventListener('pointerdown', dismiss); window.removeEventListener('resize', resize) }
  }, [open])

  function pick(group: readonly ImageTool[], id: ImageTool) {
    setVariants(current => ({ ...current, [group[0]]: id }))
    onTool(id)
  }
  function openGroup(group: readonly ImageTool[], anchor: HTMLButtonElement) {
    const rect = anchor.getBoundingClientRect()
    setOpen({ group, anchor, x: rect.right + 5, y: Math.min(rect.top, window.innerHeight - group.length * 32 - 8) })
  }
  const blocked = (id: ImageTool) => mask && ['pixels', 'transform', 'wand', 'flood'].includes(id)
  return <fieldset className={styles.rail} aria-label="Image tools" disabled={disabled}>
    {groups.map(group => {
      const available = (group as readonly ImageTool[]).filter(id => advanced || (id !== 'ellipse' && id !== 'polygon'))
      const remembered = variants[group[0]] ?? group[0]
      const id = available.includes(tool) ? tool : available.includes(remembered) ? remembered : group[0]
      const item = tools.find(value => value.id === id) ?? tools.find(value => value.id === group[0])!
      const name = mask && item.id === 'brush' ? 'Reveal mask' : mask && item.id === 'erase' ? 'Hide mask' : item.label
      const multiple = available.length > 1
      return <button type="button" key={group[0]} aria-label={name} title={`${toolbarNames[item.id] ?? name}${item.shortcut ? ` (${item.shortcut})` : ''}${multiple ? ' · Sağ tık: araç grubu' : ''}`}
        aria-keyshortcuts={item.shortcut} aria-pressed={tool === item.id} aria-expanded={multiple ? open?.group[0] === group[0] : undefined}
        data-tool-group={multiple || undefined}
        disabled={blocked(item.id) && !multiple} onClick={event => {
          if (open?.group[0] === group[0]) setOpen(undefined)
          else if (blocked(item.id)) openGroup(available, event.currentTarget)
          else pick(available, item.id)
        }}
        onContextMenu={event => { if (multiple) { event.preventDefault(); openGroup(available, event.currentTarget) } }}
        onKeyDown={event => {
          if (multiple && ['ArrowDown', 'ContextMenu'].includes(event.key)) {
            event.preventDefault(); event.stopPropagation(); openGroup(available, event.currentTarget)
          }
        }}>
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={item.icon}/></svg>
      </button>
    })}
    <span className={styles.railDivider} aria-hidden="true" />
    <input className={styles.railColor} type="color" aria-label="Ön plan rengi" title="Ön plan rengi" value={color}
      onChange={event => onColor(event.target.value)} />
    {open && !disabled && <div className={styles.toolPopup} ref={popup} role="group" aria-label="Alt araçlar"
      style={{ left: open.x, top: open.y }} onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); open.anchor.focus(); setOpen(undefined) }
      }}>
      {open.group.map(id => <button type="button" key={id} aria-pressed={id === tool} disabled={blocked(id)}
        onClick={() => { pick(open.group, id); open.anchor.focus(); setOpen(undefined) }}>
        {toolbarNames[id] ?? tools.find(item => item.id === id)?.label}
      </button>)}
    </div>}
  </fieldset>
}

interface ImageToolSettingsProps {
  tool: ImageTool
  brush: ImageBrushSettings
  onBrush(value: ImageBrushSettings): void
  tolerance: number
  onTolerance(value: number): void
  wandSoftness: number
  onWandSoftness(value: number): void
  wandConnectivity: 4 | 8
  onWandConnectivity(value: 4 | 8): void
  onToggleQuickMask(): void
  mask: boolean
  advanced: boolean
  selection: ImageSelectionControls | null
}

/** Renders controls only for the active tool, with the selected image/mask
 * information separate from its numeric brush settings. */
export function ImageToolSettings({ tool, brush, onBrush, tolerance, onTolerance, wandSoftness, onWandSoftness,
  wandConnectivity, onWandConnectivity, onToggleQuickMask, mask, advanced, selection }: ImageToolSettingsProps) {
  const [sigma, setSigma] = useState(2)
  const active = tools.find(item => item.id === tool)
  const brushActive = tool === 'brush' || tool === 'erase' || tool === 'flood'
  const tip = brush.size === 1 && brush.hardness === 1 ? 'pixel' : brush.hardness === 1 ? 'hard' : 'soft'
  const selectActive = tool === 'select' || tool === 'ellipse' || tool === 'lasso' || tool === 'polygon' || tool === 'wand' || tool === 'pixels'

  return <div className={styles.toolSettings}>
    <strong>{toolbarNames[tool] ?? active?.label}</strong>
    {tool === 'transform' && <span>{selection?.hasSelection ? 'Ölçek veya açı için seçime tıkla.' : 'Dönüştürmek için önce piksel alanı seç.'}</span>}
    {(tool === 'brush' || tool === 'erase') && <select aria-label="Fırça ucu" value={tip} onChange={event => {
      const value = event.target.value
      onBrush({ ...brush, size: value === 'pixel' ? 1 : brush.size === 1 ? 12 : brush.size, hardness: value === 'soft' ? .65 : 1 })
    }}><option value="soft">Yumuşak yuvarlak</option><option value="hard">Sert yuvarlak</option><option value="pixel">Piksel kalemi</option></select>}
    {brushActive && !mask && <label>Renk<input aria-label="Brush color" type="color" value={brush.color}
      onChange={event => onBrush({ ...brush, color: event.target.value })} /></label>}
    {brushActive && tool !== 'flood' && <label>Boyut<input aria-label="Brush size" type="number" min={1} max={1024} value={brush.size}
      onChange={event => { const size = Number(event.target.value); if (size >= 1 && size <= 1024) onBrush({ ...brush, size }) }} /> px</label>}
    {brushActive && (tool === 'flood' ? (['opacity'] as const) : (['opacity', 'flow', 'hardness'] as const)).map(key =>
      <label key={key}>{{ opacity: 'Opaklık', flow: 'Akış', hardness: 'Sertlik' }[key]}<input aria-label={`Brush ${key}`} type="range" min={key === 'flow' ? .01 : 0}
        max={1} step={.01} value={brush[key]} onChange={event => onBrush({ ...brush, [key]: Number(event.target.value) })} />
        <output>{Math.round(brush[key] * 100)}%</output></label>)}
    {(tool === 'wand' || tool === 'flood') && <label>Tolerance<input aria-label="Color tolerance" type="range" min={0} max={255}
      value={tolerance} onChange={event => onTolerance(Number(event.target.value))} /><output>{tolerance}</output></label>}
    {advanced && tool === 'wand' && <>
      <label>Softness<input aria-label="Wand softness" type="range" min={0} max={255} value={wandSoftness}
        onChange={event => onWandSoftness(Number(event.target.value))} /><output>{wandSoftness}</output></label>
      <label>Neighbors<select aria-label="Wand connectivity" value={wandConnectivity}
        onChange={event => onWandConnectivity(event.target.value === '8' ? 8 : 4)}>
        <option value="4">4-connected</option><option value="8">8-connected</option>
      </select></label>
    </>}
    {advanced && selectActive && selection && <>
      <label>Combine<select aria-label="Selection mode" value={selection.mode}
        onChange={event => selection.setMode(event.target.value as ImageSelectionControls['mode'])}>
        <option value="replace">New</option><option value="add">Add</option><option value="subtract">Subtract</option><option value="intersect">Intersect</option>
      </select></label>
      <button type="button" onClick={selection.selectAll}>Select all</button>
      <button type="button" disabled={!selection.hasSelection} onClick={selection.deselect}>Deselect</button>
      <button type="button" onClick={selection.invert}>Invert selection</button>
      <label>Feather<input aria-label="Selection feather" type="number" min={0} max={100} step={0.5} value={sigma}
        onChange={event => setSigma(event.target.valueAsNumber || 0)} /> px</label>
      <button type="button" disabled={!selection.hasSelection || sigma < 0 || sigma > 100}
        onClick={() => selection.feather(sigma)}>Feather selection</button>
    </>}
    {advanced && selection && (selectActive || selection.quickMask) &&
      <button type="button" aria-pressed={selection.quickMask} onClick={onToggleQuickMask}>Quick Mask</button>}
  </div>
}
