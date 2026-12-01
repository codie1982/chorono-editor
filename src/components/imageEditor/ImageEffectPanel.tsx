import { useEffect, useId, useRef, useState } from 'react'
import { imageId } from '@/lib/asset/imageDocument'
import { createImageEffect, imageEffectDefinition, IMAGE_EFFECTS, type ImageEffect } from '@/lib/asset/imageDocument/f1/effects'
import { IMAGE_BOUNDARIES, type ImageBoundary } from '@/lib/asset/imageDocument/f1/sampling'
import { ImagePropertyField } from './ImagePropertyField'
import styles from './imageEditor.module.css'

interface ImageEffectPanelProps {
  effects: readonly ImageEffect[]
  onChange(effects: readonly ImageEffect[]): void
  onPreview(effects?: readonly ImageEffect[]): void
  readEffectInput?(effectId: string, signal: AbortSignal): Promise<Uint8ClampedArray>
}

/** Shows visible-alpha-weighted input counts in 64 bins. The frame evaluator
 * supplies the image directly before the selected effect, without overlays. */
function LevelsHistogram({ effectId, channel, readEffectInput }: {
  effectId: string
  channel: number
  readEffectInput: NonNullable<ImageEffectPanelProps['readEffectInput']>
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState('Loading histogram…')
  useEffect(() => {
    const abort = new AbortController()
    const canvas = ref.current!
    const context = canvas.getContext('2d')!
    context.clearRect(0, 0, canvas.width, canvas.height)
    setStatus('Loading histogram…')
    readEffectInput(effectId, abort.signal).then(pixels => {
      if (abort.signal.aborted) return
      const n = 64
      const bins = new Float64Array(n)
      for (let offset = 0; offset < pixels.length; offset += 4) {
        const weight = pixels[offset + 3] / 255
        if (channel >= 1 && channel <= 3) bins[pixels[offset + channel - 1] >> 2] += weight
        else for (let component = 0; component < 3; component++) bins[pixels[offset + component] >> 2] += weight / 3
      }
      const highest = Math.max(...Array.from(bins))
      context.fillStyle = channel === 1 ? '#ef737d' : channel === 2 ? '#7fd89b' : channel === 3 ? '#84c1ff' : '#b5cced'
      if (highest) bins.forEach((weight, index) => {
        const height = weight / highest * canvas.height
        context.fillRect(index * 3, canvas.height - height, 2, height)
      })
      setStatus(highest ? '' : 'No visible pixels in this effect input')
    }).catch((error: unknown) => {
      if (!abort.signal.aborted) setStatus(error instanceof Error ? error.message : 'Histogram unavailable')
    })
    return () => abort.abort()
  }, [effectId, channel, readEffectInput])
  return <div className={styles.histogram}>
    <canvas ref={ref} width={192} height={43} role="img" aria-label="Levels input histogram, visible alpha weighted" />
    {status && <p role="status" className={styles.note}>{status}</p>}
  </div>
}

/** Edits the validated F1 registry entries in evaluation order. Effect changes
 * are immutable replacements and previews are discarded before publishing. */
export function ImageEffectPanel({ effects, onChange, onPreview, readEffectInput }: ImageEffectPanelProps) {
  const [operator, setOperator] = useState<ImageEffect['operator']>('levels')
  const [selected, setSelected] = useState<string | null>(effects[0]?.id ?? null)
  const [showBefore, setShowBefore] = useState(false)
  const listId = useId()
  const effect = effects.find(entry => entry.id === selected)
  const definition = effect ? imageEffectDefinition(effect.operator) : undefined
  const index = effect ? effects.indexOf(effect) : -1

  function alter(next: ImageEffect, preview: boolean) {
    setShowBefore(false)
    const nextEffects = effects.map(entry => entry.id === next.id ? next : entry)
    if (preview) onPreview(nextEffects)
    else onChange(nextEffects)
  }

  function move(direction: number) {
    if (index < 0 || !effects[index + direction]) return
    const next = effects.slice()
    const [item] = next.splice(index, 1)
    next.splice(index + direction, 0, item)
    onChange(next)
  }

  function updateParameter(key: string, value: number | undefined, preview: boolean) {
    if (!effect) return
    if (value === undefined) { onPreview(); return }
    alter({ ...effect, params: { ...effect.params, [key]: value } }, preview)
  }

  return <section aria-label="Layer effects">
    <div className={styles.effectAdd}>
      <label htmlFor={listId}>Filter</label>
      <select id={listId} value={operator} onChange={event => setOperator(event.target.value as ImageEffect['operator'])}>
        {(['color', 'blur'] as const).map(family => <optgroup key={family} label={family === 'color' ? 'Color & Tone' : 'Blur'}>
          {(Object.entries(IMAGE_EFFECTS) as [ImageEffect['operator'], (typeof IMAGE_EFFECTS)[ImageEffect['operator']]][])
            .filter(([, candidate]) => candidate.family === family)
            .map(([type, candidate]) => <option key={type} value={type}>{candidate.label}</option>)}
        </optgroup>)}
      </select>
      <button type="button" onClick={() => {
        const next = createImageEffect(operator, imageId())
        onChange([...effects, next])
        setSelected(next.id)
      }}>Add effect</button>
    </div>
    {effects.length > 0 && <ol className={styles.effectList} aria-label="Effect evaluation order">
      {effects.map(item => <li key={item.id}>
        <input type="checkbox" aria-label={`Enable ${IMAGE_EFFECTS[item.operator].label}`} checked={item.enabled}
          onChange={event => alter({ ...item, enabled: event.target.checked }, false)} />
        <button type="button" aria-pressed={selected === item.id} onClick={() => {
          setSelected(item.id)
          setShowBefore(false)
          onPreview()
        }}>{IMAGE_EFFECTS[item.operator].label}</button>
      </li>)}
    </ol>}
    {effect && definition && <div className={styles.effectControls} key={effect.id}>
      <div className={styles.row}>
        <button type="button" aria-label="Move effect earlier" disabled={index <= 0} onClick={() => move(-1)}>Earlier</button>
        <button type="button" aria-label="Move effect later" disabled={index >= effects.length - 1} onClick={() => move(1)}>Later</button>
        <button type="button" onClick={() => { onChange(effects.filter(item => item !== effect)); setSelected(null) }}>Remove effect</button>
        <button type="button" onClick={() => alter({ ...createImageEffect(effect.operator, effect.id), enabled: effect.enabled }, false)}>Reset effect</button>
        <button type="button" aria-pressed={showBefore} onClick={() => {
          setShowBefore(!showBefore)
          onPreview(showBefore ? undefined : effects.map(item => item === effect ? { ...item, enabled: false } : item))
        }}>{showBefore ? 'Show after' : 'Show before'}</button>
      </div>
      {effect.operator === 'levels' && readEffectInput &&
        <LevelsHistogram effectId={effect.id} channel={effect.params.channel ?? 0} readEffectInput={readEffectInput} />}
      <ImagePropertyField label="Effect amount" value={effect.amount} min={0} max={1} step={0.01} slider
        onCommit={amount => alter({ ...effect, amount }, false)}
        onPreview={amount => { if (amount === undefined) onPreview(); else alter({ ...effect, amount }, true) }} />
      {Object.entries(definition.fields).map(([key, field]) => field.options
        ? <label key={key}>{field.label}<select value={effect.params[key] ?? field.default}
          onChange={event => updateParameter(key, Number(event.target.value), false)}>
          {field.options.map((label, value) => <option key={label} value={value}>{label}</option>)}
        </select></label>
        : <ImagePropertyField key={key} label={field.label} value={effect.params[key] ?? field.default}
          min={field.min} max={field.max} step={field.step} unit={field.unit} slider
          onCommit={value => updateParameter(key, value, false)} onPreview={value => updateParameter(key, value, true)} />)}
      {definition.boundary && <label>Edges<select value={effect.boundary ?? definition.boundary}
        onChange={event => alter({ ...effect, boundary: event.target.value as ImageBoundary }, false)}>
        {IMAGE_BOUNDARIES.map(mode => <option key={mode}>{mode}</option>)}
      </select></label>}
      {effect.operator === 'gaussianBlur' && <p className={styles.note}>Kernel radius {Math.ceil(3 * (effect.params.sigma ?? 0))} px</p>}
      {effect.operator === 'motionBlur' && <p className={styles.motionDirection}>
        <span aria-hidden="true" style={{ transform: `rotate(${effect.params.angle ?? 0}deg)` }}>↔</span>
        Direction {effect.params.angle ?? 0}° · {effect.params.length ?? 0} px
      </p>}
    </div>}
  </section>
}
