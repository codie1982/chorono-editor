import { useId, useState } from 'react'
import { imageId } from '@/lib/asset/imageDocument'
import { createImageEffect, editImageChannelParams, imageChannelParams, imageEffectDefinition, imageMotionSamples,
  IMAGE_EFFECTS, type ImageCorrectionChannel, type ImageEffect } from '@/lib/asset/imageDocument/f1/effects'
import { IMAGE_BOUNDARIES, type ImageBoundary } from '@/lib/asset/imageDocument/f1/sampling'
import { ImagePropertyField } from './ImagePropertyField'
import { ImageLevelsControls, type ReadImageEffectInput } from './ImageLevelsControls'
import type { ImageViewportSample } from './ImageCanvas'
import styles from './imageEditor.module.css'

interface ImageEffectPanelProps {
  effects: readonly ImageEffect[]
  onChange(effects: readonly ImageEffect[]): void
  onPreview(effects?: readonly ImageEffect[]): void
  width: number
  readEffectInput?: ReadImageEffectInput
  requestSample(sample?: ImageViewportSample): void
}

/** Edits the validated F1 registry entries in evaluation order. Effect changes
 * are immutable replacements and previews are discarded before publishing. */
export function ImageEffectPanel({ effects, onChange, onPreview, width, readEffectInput, requestSample }: ImageEffectPanelProps) {
  const [operator, setOperator] = useState<ImageEffect['operator']>('levels')
  const [selected, setSelected] = useState<string | null>(effects[0]?.id ?? null)
  const [showBefore, setShowBefore] = useState(false)
  const [channelDraft, setChannelDraft] = useState<{ id: string; channel: ImageCorrectionChannel }>()
  const listId = useId()
  const effect = effects.find(entry => entry.id === selected)
  const definition = effect ? imageEffectDefinition(effect.operator) : undefined
  const index = effect ? effects.indexOf(effect) : -1
  const channel = channelDraft && channelDraft.id === effect?.id ? channelDraft.channel
    : (effect?.params.channel ?? 0) as ImageCorrectionChannel
  const supportsChannels = !!definition?.fields.channel
  const params = effect && (supportsChannels ? imageChannelParams(effect, channel) : effect.params)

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

  function updateParams(values: Record<string, number>, preview: boolean) {
    if (!effect) return
    alter(supportsChannels ? editImageChannelParams(effect, channel, values)
      : { ...effect, params: { ...effect.params, ...values } }, preview)
  }

  function inputOrderError(key: string, value: number) {
    if (effect?.operator !== 'levels' || !params) return
    if ((key === 'inBlack' && value >= params.inWhite) || (key === 'inWhite' && value <= params.inBlack))
      return 'Input black must be below input white.'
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
    {effect && definition && params && <div className={styles.effectControls} key={effect.id}>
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
      {supportsChannels && <label>Channel<select value={channel} onChange={event => {
        setChannelDraft({ id: effect.id, channel: Number(event.target.value) as ImageCorrectionChannel })
        onPreview()
      }}>
        {definition.fields.channel.options?.map((name, value) => <option value={value} key={name}>{name}</option>)}
      </select></label>}
      {effect.operator === 'levels' && readEffectInput &&
        <ImageLevelsControls effectId={effect.id} channel={channel} params={params} width={width}
          readInput={readEffectInput} requestSample={requestSample} onCommit={values => updateParams(values, false)} />}
      <ImagePropertyField label="Effect amount" value={effect.amount} min={0} max={1} step={0.01} slider
        onCommit={amount => alter({ ...effect, amount }, false)}
        onPreview={amount => { if (amount === undefined) onPreview(); else alter({ ...effect, amount }, true) }} />
      {Object.entries(definition.fields).filter(([key]) => key !== 'channel')
        .map(([key, field]) => <ImagePropertyField key={`${channel}:${key}`} label={field.label}
          value={key === 'samples' ? imageMotionSamples(params) : params[key] ?? field.default}
          min={field.min} max={field.max} step={field.step} unit={field.unit} slider
          validateValue={value => inputOrderError(key, value)}
          onCommit={value => updateParams({ [key]: value }, false)}
          onPreview={value => { if (value === undefined) onPreview(); else updateParams({ [key]: value }, true) }} />)}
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
