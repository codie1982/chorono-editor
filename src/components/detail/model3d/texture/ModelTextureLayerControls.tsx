'use client'

import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import { defaultTextureLayerValue, MAX_TEXTURE_LAYERS, type TextureBrush, type TextureLayer,
  type TextureLayerValue } from '@/lib/model3d/texture/textureLayerSource'
import { removeTextureLayer, reparentTextureLayer, textureLayerChildren, textureLayerEvaluationOrder } from '@/lib/model3d/texture/textureLayerTree'
import type { TexturePolygonFillMode } from '@/lib/model3d/texture/texturePolygonFill'
import type { TextureFaceIdDomain } from '@/lib/model3d/texture/textureFaceIds'
import type { TextureBrushPreset } from '@/lib/model3d/texture/textureBrushPresets'
import { ModelTextureBrushPresets } from './ModelTextureBrushPresets'
import { ModelTextureMaskControls } from './ModelTextureMaskControls'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Edit source layer properties and order for the displayed channel.
 * Brush settings are view-local until a stroke is committed. */
export function ModelTextureLayerControls({ layers, port, active, brush, disabled, surface, onSurface, faceIds, polygonFill, onPolygonFill, canPickFaces, presets, onPresets, onLoadPreset, editingMask, onEditingMask, onSelect, onEdit, onBrush }: {
  layers: readonly TextureLayer[]
  port: MaterialTexturePortId
  active?: TextureLayer
  brush: TextureBrush
  disabled: boolean
  surface: { enabled: boolean; diameter: number }
  onSurface(surface: { enabled: boolean; diameter: number }): void
  faceIds?: TextureFaceIdDomain
  polygonFill?: TexturePolygonFillMode
  onPolygonFill(mode?: TexturePolygonFillMode): void
  canPickFaces: boolean
  presets: readonly TextureBrushPreset[]
  onPresets(presets: readonly TextureBrushPreset[], label: string): void
  onLoadPreset(preset: TextureBrushPreset): void
  editingMask: boolean
  onEditingMask(editing: boolean): void
  onSelect(id?: string): void
  onEdit(layers: readonly TextureLayer[], label: string): void
  onBrush(brush: TextureBrush): void
}) {
  const channel = layers.filter(layer => layer.port === port)
  const children = textureLayerChildren(channel)
  const ordered = [...(children.get(active?.parentId) ?? [])].reverse()
  const index = active ? ordered.indexOf(active) : -1
  const hierarchy = (parentId?: string, depth = 0): { layer: TextureLayer; depth: number }[] =>
    [...(children.get(parentId) ?? [])].reverse().flatMap(layer =>
      [{ layer, depth }, ...(layer.kind === 'group' ? hierarchy(layer.id, depth + 1) : [])])
  const rows = hierarchy()
  const parents = new Map(channel.map(layer => [layer.id, layer.parentId]))
  const groupChoices = channel.filter(group => {
    if (group.kind !== 'group') return false
    for (let id: string | undefined = group.id; id; id = parents.get(id))
      if (id === active?.id) return false
    return true
  })
  const order = textureLayerEvaluationOrder(channel)
  const anchors = active ? order.slice(0, order.indexOf(active)).reverse() : []
  const brushActive = active && (editingMask ? active.mask?.source.kind === 'paint' : active.kind === 'paint')
  const add = (kind: TextureLayer['kind']) => {
    const prefix = kind === 'paint' ? 'Paint' : kind === 'fill' ? 'Fill' : 'Group'
    let n = 1
    while (channel.some(layer => layer.name === `${prefix} ${n}`)) n++
    const common = { id: `tl_${crypto.randomUUID().replaceAll('-', '')}`, name: `${prefix} ${n}`, port, enabled: true, opacity: 1, parentId: active?.kind === 'group' ? active.id : active?.parentId }
    const layer: TextureLayer = kind === 'paint' ? { ...common, kind, strokes: [] }
      : kind === 'group' ? { ...common, kind, mode: 'isolated' } : { ...common, kind, value: defaultTextureLayerValue(port) }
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
      <button type="button" className={styles.listButton} disabled={disabled || layers.length >= MAX_TEXTURE_LAYERS}
        onClick={() => add('group')}>Add Group</button>
    </div>
    {rows.length > 0 && <ul aria-label="Texture layer order" className={styles.list}>
      {rows.map(({ layer, depth }) => <li key={layer.id} className={styles.textureLayerRow} style={{ paddingInlineStart: 12 * depth }}>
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
          onEdit(removeTextureLayer(layers, active), 'Remove Texture Layer')
          onSelect()
        }}>Remove layer</button>
      </div>
      <ModelNumber label="Layer opacity" value={active.opacity} min={0} max={1} disabled={disabled}
        onChange={opacity => replace({ ...active, opacity }, 'Set Texture Layer Opacity')} />
      {groupChoices.length > 0 && <label className={styles.field}>Parent group
        <select value={active.parentId ?? ''} disabled={disabled} onChange={event =>
          onEdit(reparentTextureLayer(layers, active, event.target.value || undefined), 'Move Texture Layer to Group')}>
          <option value="">Texture Set</option>
          {groupChoices.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select>
      </label>}
      {active.kind === 'group' && <label className={styles.field}>Group mode
        <select value={active.mode} disabled={disabled} onChange={event => replace(event.target.value === 'isolated'
          ? { ...active, mode: 'isolated' } : { ...active, mode: 'pass-through', blend: undefined }, 'Set Texture Group Mode')}>
          <option value="isolated">Isolated</option><option value="pass-through">Pass through</option>
        </select>
      </label>}
      {port !== 'normalMap' && (active.kind !== 'group' || active.mode === 'isolated') && <label className={styles.field}>Layer blend
        <select value={active.blend ?? 'normal'} disabled={disabled} onChange={event =>
          replace({ ...active, blend: event.target.value === 'multiply' ? 'multiply' : undefined }, 'Set Texture Layer Blend')}>
          <option value="normal">Source over</option><option value="multiply">Multiply</option>
        </select>
      </label>}
      {active.kind === 'fill' && <TextureValue label="Fill value" value={active.value} disabled={disabled}
        onChange={value => replace({ ...active, value }, 'Set Texture Fill')} />}
      <ModelTextureMaskControls key={active.id} layer={active} anchors={anchors} faceIds={faceIds} editing={editingMask} disabled={disabled}
        onEditing={onEditingMask} onMask={mask => replace({ ...active, mask }, mask ? 'Edit Texture Layer Mask' : 'Remove Texture Layer Mask')} />
      {brushActive && <>
          <label className={styles.field}>Brush tool
            <select value={polygonFill ? 'polygon-fill' : brush.operation} disabled={disabled} onChange={event => {
              if (event.target.value === 'polygon-fill') onPolygonFill('polygon')
              else {
                onPolygonFill()
                onBrush({ ...brush, operation: event.target.value === 'erase' ? 'erase' : 'paint' })
              }
            }}>
              <option value="paint">Paint</option><option value="erase">Erase</option>
              <option value="polygon-fill" disabled={!canPickFaces}>Polygon Fill</option>
            </select>
          </label>
          {(polygonFill || brush.operation === 'paint') && <TextureValue label={editingMask ? "Mask brush value" : "Brush value"} value={brush.value} disabled={disabled}
            onChange={value => onBrush({ ...brush, value })} />}
          {polygonFill ? <>
            <label className={styles.field}>Polygon fill scope
              <select value={polygonFill} disabled={disabled} onChange={event => onPolygonFill(event.target.value as TexturePolygonFillMode)}>
                <option value="triangle">Triangle</option><option value="polygon">Polygon</option>
                <option value="island">UV island</option><option value="mesh">Linked mesh</option>
              </select>
            </label>
            <ModelNumber label="Fill opacity" value={brush.opacity} min={0} max={1} step={.05} disabled={disabled}
              onChange={opacity => onBrush({ ...brush, opacity })} />
            {faceIds?.triangles.length ? <p>Click a face with the viewport Select tool.</p>
              : <p role="status">Polygon Fill is unavailable for this mesh.</p>}
          </> : <>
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
          <ModelNumber label="Pressure gamma" value={brush.pressureGamma ?? 1} min={.25} max={4} step={.05} disabled={disabled}
            onChange={pressureGamma => onBrush({ ...brush, pressureGamma })} />
          <ModelTextureBrushPresets presets={presets} port={port} mask={editingMask} brush={brush} viewport={surface}
            disabled={disabled} onEdit={onPresets} onLoad={onLoadPreset} />
          </>}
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
