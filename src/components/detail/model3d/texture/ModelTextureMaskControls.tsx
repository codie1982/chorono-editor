'use client'

import { useState } from 'react'
import { MAX_TEXTURE_MASK_EFFECTS, type TextureLayer, type TextureLayerMask, type TextureMaskEffect } from '@/lib/model3d/texture/textureLayerSource'
import type { TextureFaceIdDomain } from '@/lib/model3d/texture/textureFaceIds'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Edit a layer's separate coverage source and ordered filters. Anchor
 * selection uses stable layer IDs. The preview mode is view-local. */
export function ModelTextureMaskControls({ layer, anchors, faceIds, disabled, editing, onEditing, onMask }: {
  layer: TextureLayer
  anchors: readonly TextureLayer[]
  faceIds?: TextureFaceIdDomain
  disabled: boolean
  editing: boolean
  onEditing(value: boolean): void
  onMask(mask?: TextureLayerMask): void
}) {
  const [effectKind, setEffectKind] = useState<TextureMaskEffect['kind']>('invert')
  const mask = layer.mask
  if (!mask) return <button type="button" className={styles.listButton} disabled={disabled}
    onClick={() => onMask({ source: { kind: 'paint', value: 1, strokes: [] }, effects: [] })}>Add Layer Mask</button>
  const source = mask.source
  const idOptions = Array.from(new Set(faceIds?.triangles.map(face => face.id)))
  const sameTopology = source.kind === 'faceIds' && faceIds?.topology === source.topology
  const replaceEffect = (index: number, effect: TextureMaskEffect) => onMask({
    ...mask, effects: mask.effects.map((item, i) => i === index ? effect : item),
  })
  return <section className={styles.textureMask} aria-label="Layer Mask">
    <h4>Layer Mask</h4>
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} aria-pressed={editing} onClick={() => onEditing(!editing)}>Edit mask</button>
      <button type="button" className={styles.listButton} disabled={disabled} onClick={() => {
        onEditing(false)
        onMask()
      }}>Remove mask</button>
    </div>
    <label className={styles.field}>Mask source
      <select value={source.kind} disabled={disabled} onChange={event => {
        const next = event.target.value === 'anchor' && anchors[0]
          ? { kind: 'anchor' as const, layerId: anchors[0].id, stage: 'result' as const }
          : event.target.value === 'faceIds' && faceIds
            ? { kind: 'faceIds' as const, ids: [], topology: faceIds.topology }
            : { kind: 'paint' as const, value: 1, strokes: [] }
        onMask({ ...mask, source: next })
      }}>
        <option value="paint">Paint / Fill</option>
        <option value="anchor" disabled={!anchors.length}>Layer coverage anchor</option>
        <option value="faceIds" disabled={!idOptions.length}>Face IDs</option>
      </select>
    </label>
    {source.kind === 'paint' ? <ModelNumber label="Mask fill value" value={source.value} min={0} max={1} step={.01}
      disabled={disabled} onChange={value => onMask({ ...mask, source: { ...source, value } })} /> : source.kind === 'faceIds' ? <>
        <label className={styles.field}>Mask face IDs
          <select multiple size={Math.max(2, Math.min(idOptions.length, 6))} value={sameTopology ? source.ids : []}
            disabled={disabled || !faceIds || !idOptions.length} onChange={event => {
              if (faceIds) onMask({ ...mask, source: { kind: 'faceIds', topology: faceIds.topology,
                ids: Array.from(event.target.selectedOptions, option => option.value) } })
            }}>
            {idOptions.map(id => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        {!faceIds && <p role="status">Face IDs are unavailable for this mesh.</p>}
        {!!faceIds && !sameTopology && <p role="status">The topology changed. Select the mask faces again.</p>}
        {editing && sameTopology && <p>Click a face in the viewport. Shift adds faces.</p>}
      </> : <>
        <label className={styles.field}>Mask anchor
          <select value={source.layerId} disabled={disabled} onChange={event => onMask({ ...mask, source: { ...source, layerId: event.target.value } })}>
            {anchors.map(anchor => <option key={anchor.id} value={anchor.id}>{anchor.name}</option>)}
          </select>
        </label>
        <label className={styles.field}>Anchor stage
          <select value={source.stage} disabled={disabled} onChange={event => onMask({
            ...mask, source: { ...source, stage: event.target.value === 'source' ? 'source' : 'result' },
          })}>
            <option value="source">Before mask and opacity</option>
            <option value="result">After mask and opacity</option>
          </select>
        </label>
      </>}
    <div className={styles.uvActions}>
      <select value={effectKind} aria-label="Mask effect type" disabled={disabled}
        onChange={event => setEffectKind(event.target.value as TextureMaskEffect['kind'])}>
        <option value="invert">Invert</option><option value="blur">Blur</option><option value="levels">Levels</option>
      </select>
      <button type="button" className={styles.listButton} disabled={disabled || mask.effects.length >= MAX_TEXTURE_MASK_EFFECTS}
        onClick={() => onMask({ ...mask, effects: [...mask.effects,
          effectKind === 'levels' ? { kind: 'levels', black: 0, white: 1, gamma: 1 }
            : effectKind === 'blur' ? { kind: 'blur', radius: 16 } : { kind: 'invert' }] })}>Add mask effect</button>
    </div>
    {mask.effects.length > 0 && <ol className={styles.list} aria-label="Mask effect order">
      {mask.effects.map((effect, index) => <li key={index}><MaskEffect effect={effect} index={index} total={mask.effects.length}
        disabled={disabled} onChange={next => replaceEffect(index, next)}
        onRemove={() => onMask({ ...mask, effects: mask.effects.filter((_, i) => i !== index) })}
        onMove={offset => onMask({ ...mask, effects: mask.effects.map((item, i) =>
          i === index ? mask.effects[index + offset] : i === index + offset ? effect : item) })} /></li>)}
    </ol>}
  </section>
}

/** One ordered effect, with numeric limits matching portable validation. */
function MaskEffect({ effect, index, total, disabled, onChange, onRemove, onMove }: {
  effect: TextureMaskEffect; index: number; total: number; disabled: boolean
  onChange(effect: TextureMaskEffect): void; onRemove(): void; onMove(offset: number): void
}) {
  const name = `${effect.kind[0].toUpperCase()}${effect.kind.slice(1)}`
  const label = `${index + 1}. ${name}`
  return <div className={styles.textureMaskEffect}>
    <strong>{label}</strong>
    {effect.kind === 'blur' && <ModelNumber label="Mask blur radius" value={effect.radius} min={0} max={512} step={1}
      disabled={disabled} onChange={radius => onChange({ ...effect, radius })} />}
    {effect.kind === 'levels' && <>
      <ModelNumber label="Mask black point" value={effect.black} min={0} max={Math.max(0, effect.white - .001)} step={.01}
        disabled={disabled} onChange={black => onChange({ ...effect, black })} />
      <ModelNumber label="Mask white point" value={effect.white} min={Math.min(1, effect.black + .001)} max={1} step={.01}
        disabled={disabled} onChange={white => onChange({ ...effect, white })} />
      <ModelNumber label="Mask gamma" value={effect.gamma} min={.1} max={4} step={.05} disabled={disabled}
        onChange={gamma => onChange({ ...effect, gamma })} />
    </>}
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} aria-label={`Move effect ${label} earlier`}
        disabled={disabled || index === 0} onClick={() => onMove(-1)}>Earlier</button>
      <button type="button" className={styles.listButton} aria-label={`Move effect ${label} later`}
        disabled={disabled || index === total - 1} onClick={() => onMove(1)}>Later</button>
      <button type="button" className={styles.listButton} aria-label={`Remove effect ${label}`} disabled={disabled} onClick={onRemove}>Remove</button>
    </div>
  </div>
}
