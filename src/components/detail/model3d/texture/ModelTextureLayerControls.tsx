'use client'

import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import { defaultTextureLayerValue, MAX_TEXTURE_LAYERS, type TextureBrush, type TextureLayer,
  type TextureLayerValue } from '@/lib/model3d/texture/textureLayerSource'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Edit source layer properties and order for the displayed channel.
 * Brush settings are view-local until a stroke is committed. */
export function ModelTextureLayerControls({ layers, port, active, brush, disabled, surface, onSurface, onSelect, onEdit, onBrush }: {
  layers: readonly TextureLayer[]
  port: MaterialTexturePortId
  active?: TextureLayer
  brush: TextureBrush
  disabled: boolean
  surface: { enabled: boolean; diameter: number }
  onSurface(surface: { enabled: boolean; diameter: number }): void
  onSelect(id?: string): void
  onEdit(layers: readonly TextureLayer[], label: string): void
  onBrush(brush: TextureBrush): void
}) {
  const ordered = layers.filter(layer => layer.port === port).reverse()
  const index = active ? ordered.indexOf(active) : -1
  const add = (kind: TextureLayer['kind']) => {
    const prefix = kind === 'paint' ? 'Paint' : 'Fill'
    let n = 1
    while (ordered.some(layer => layer.name === `${prefix} ${n}`)) n++
    const common = { id: `tl_${crypto.randomUUID().replaceAll('-', '')}`, name: `${prefix} ${n}`, port, enabled: true, opacity: 1 }
    const layer: TextureLayer = kind === 'paint' ? { ...common, kind, strokes: [] } : { ...common, kind, value: defaultTextureLayerValue(port) }
    onEdit([...layers, layer], `Add ${prefix} Layer`)
    onSelect(layer.id)
  }
  const replace = (next: TextureLayer, label: string) => onEdit(layers.map(layer => layer.id === next.id ? next : layer), label)
  const move = (offset: number) => {
    const other = ordered[index + offset]
    if (!other || !active) return
    onEdit(layers.map(layer => layer === active ? other : layer === other ? active : layer), 'Move Texture Layer')
  }
  return <section aria-label="Texture layers" className={styles.section}>
    <h3>Layers</h3>
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} disabled={disabled || layers.length >= MAX_TEXTURE_LAYERS}
        onClick={() => add('paint')}>Add Paint Layer</button>
      <button type="button" className={styles.listButton} disabled={disabled || layers.length >= MAX_TEXTURE_LAYERS}
        onClick={() => add('fill')}>Add Fill Layer</button>
    </div>
    {ordered.length > 0 && <ul aria-label="Texture layer order" className={styles.list}>
      {ordered.map(layer => <li key={layer.id} className={styles.textureLayerRow}>
        <input type="checkbox" aria-label={`Show ${layer.name}`} checked={layer.enabled} disabled={disabled}
          onChange={event => replace({ ...layer, enabled: event.target.checked }, 'Show Texture Layer')} />
        <button type="button" aria-pressed={active?.id === layer.id} className={styles.listButton} onClick={() => onSelect(layer.id)}>{layer.name}</button>
      </li>)}
    </ul>}
    {active && <>
      <div className={styles.uvActions}>
        <button type="button" className={styles.listButton} disabled={disabled || index <= 0} onClick={() => move(-1)}>Move layer up</button>
        <button type="button" className={styles.listButton} disabled={disabled || index === ordered.length - 1} onClick={() => move(1)}>Move layer down</button>
        <button type="button" className={styles.listButton} disabled={disabled} onClick={() => {
          onEdit(layers.filter(layer => layer !== active), 'Remove Texture Layer')
          onSelect()
        }}>Remove layer</button>
      </div>
      <ModelNumber label="Layer opacity" value={active.opacity} min={0} max={1} disabled={disabled}
        onChange={opacity => replace({ ...active, opacity }, 'Set Texture Layer Opacity')} />
      {active.kind === 'fill' ? <TextureValue label="Fill value" value={active.value} disabled={disabled}
        onChange={value => replace({ ...active, value }, 'Set Texture Fill')} /> : <>
          <label className={styles.field}>Brush tool
            <select value={brush.operation} disabled={disabled} onChange={event =>
              onBrush({ ...brush, operation: event.target.value === 'erase' ? 'erase' : 'paint' })}>
              <option value="paint">Paint</option><option value="erase">Erase</option>
            </select>
          </label>
          {brush.operation === 'paint' && <TextureValue label="Brush value" value={brush.value} disabled={disabled}
            onChange={value => onBrush({ ...brush, value })} />}
          <label className={styles.textureLayerRow}>
            <input type="checkbox" checked={surface.enabled} disabled={disabled} onChange={event => onSurface({ ...surface, enabled: event.target.checked })} />
            Paint in viewport
          </label>
          {surface.enabled && <ModelNumber label="Viewport brush diameter (px)" value={surface.diameter} min={1} max={1024} step={1}
            disabled={disabled} onChange={diameter => onSurface({ ...surface, diameter })} />}
          <ModelNumber label="Brush diameter" value={brush.diameter} min={1} max={1024} step={1} disabled={disabled}
            onChange={diameter => onBrush({ ...brush, diameter })} />
          <ModelNumber label="Brush spacing" value={brush.spacing} min={.05} max={1} step={.05} disabled={disabled}
            onChange={spacing => onBrush({ ...brush, spacing })} />
          <ModelNumber label="Brush flow" value={brush.flow} min={0} max={1} step={.05} disabled={disabled}
            onChange={flow => onBrush({ ...brush, flow })} />
          <ModelNumber label="Stroke opacity" value={brush.opacity} min={0} max={1} step={.05} disabled={disabled}
            onChange={opacity => onBrush({ ...brush, opacity })} />
          <ModelNumber label="Brush hardness" value={brush.hardness} min={0} max={1} step={.05} disabled={disabled}
            onChange={hardness => onBrush({ ...brush, hardness })} />
        </>}
    </>}
  </section>
}

/** Scalar PBR inputs use a raw unit interval. Color and normal use swatches.
 * The native picker commits only on change, keeping intermediate colors out
 * of the source history. */
function TextureValue({ label, value, disabled, onChange }: {
  label: string; value: TextureLayerValue; disabled: boolean; onChange(value: TextureLayerValue): void
}) {
  if (typeof value === 'number') return <ModelNumber label={label} value={value} min={0} max={1} step={.01} disabled={disabled} onChange={onChange} />
  return <label className={styles.textureColor}>{label}
    <input type="color" defaultValue={value} key={value} disabled={disabled}
      ref={input => { if (input) input.onchange = () => onChange(input.value) }} />
  </label>
}
