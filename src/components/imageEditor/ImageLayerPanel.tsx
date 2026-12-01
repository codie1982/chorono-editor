import { useCallback, useState } from 'react'
import ChoronoIcon from '../ui/ChoronoIcon'
import type { ImageDocumentLayer, ImageEdit, LayeredImageDocument } from '@/lib/asset/imageDocument'
import type { ImageSelectionControls, ImageViewportSample } from './ImageCanvas'
import { ImageBlendPicker } from './ImageBlendPicker'
import { ImageEffectPanel } from './ImageEffectPanel'
import { ImagePropertyField } from './ImagePropertyField'
import { ImageLayerThumbnail } from './ImageLayerThumbnail'
import styles from './imageEditor.module.css'

type Panel = 'properties' | 'mask' | 'effects'
type PaintTarget = 'paint' | 'mask'
type LayerPatch = Partial<Omit<ImageDocumentLayer, 'id' | 'cels' | 'kind'>>
export type ImageCommand = (edit: ImageEdit) => LayeredImageDocument | undefined

interface ImageLayerPanelProps {
  document: LayeredImageDocument
  selected: string
  frame: string
  images: ReadonlyMap<string, CanvasImageSource>
  target: PaintTarget
  selection: ImageSelectionControls | null
  disabled: boolean
  onSelect(id: string, target?: PaintTarget): void
  run: ImageCommand
  onPreview(edit?: ImageEdit): void
  readEffectInput?<T>(layerId: string, effectId: string, signal: AbortSignal, consume: (pixels: Uint8ClampedArray) => T): Promise<T>
  requestSample(sample?: ImageViewportSample): void
}

const transformFields = { x: 'Layer X', y: 'Layer Y', rotationDeg: 'Rotation', scaleX: 'Scale X', scaleY: 'Scale Y' } as const

/** Resolves display depth and inherited locking within the validated image tree. */
function layerHierarchy(document: LayeredImageDocument, layer?: ImageDocumentLayer) {
  let depth = 0
  let locked = layer?.locked ?? false
  let parent = layer?.parentId
  const ancestors = new Set<string>()
  while (parent) {
    const group = document.layers.find(item => item.id === parent)
    if (!group) break
    ancestors.add(group.id)
    depth++
    locked ||= group.locked
    parent = group.parentId
  }
  return { depth, locked, ancestors }
}

/** Shows source layer operations and one inspector surface at a time. Layer,
 * mask, and effect selections address stable IDs and share the native store. */
export function ImageLayerPanel({ document, selected, frame, images, target, selection, disabled, onSelect, run, onPreview, readEffectInput, requestSample }: ImageLayerPanelProps) {
  const [panel, setPanel] = useState<Panel>('properties')
  const [scopeChange, setScopeChange] = useState<'all' | 'frame'>()
  const [maskCombination, setMaskCombination] = useState<'replace' | 'add' | 'intersect'>('replace')
  const layer = document.layers.find(item => item.id === selected)
  const f1 = document.schemaVersion === 5
  const { locked } = layerHierarchy(document, layer)
  const patch = (value: LayerPatch) => run({ kind: 'patchLayer', id: selected, patch: value })
  const preview = (value?: LayerPatch) => onPreview(value ? { kind: 'patchLayer', id: selected, patch: value } : undefined)
  const histogram = useCallback(<T,>(effectId: string, signal: AbortSignal, consume: (pixels: Uint8ClampedArray) => T) =>
    readEffectInput!(selected, effectId, signal, consume), [readEffectInput, selected])

  function openInspector(next: Panel) {
    onPreview()
    setScopeChange(undefined)
    setPanel(next)
  }

  function addLayer(group = false) {
    const next = run({ kind: 'addLayer', name: group ? 'Group' : 'Paint layer', group })
    if (next) onSelect(next.layers.at(-1)!.id, 'paint')
  }

  return <aside className={styles.side} aria-label="Image layers and properties">
    <fieldset className={styles.layerList} disabled={disabled}>
      <div className={styles.panelHeading}>
        <h2>Layers</h2>
        <button type="button" onClick={() => addLayer()}>+ Layer</button>
        <button type="button" onClick={() => addLayer(true)}>+ Group</button>
      </div>
      {[...document.layers].reverse().map(item => <div key={item.id} className={styles.layer}
        style={{ paddingInlineStart: Math.min(layerHierarchy(document, item).depth, 4) * 8 }}>
        <input type="checkbox" aria-label={`Show ${item.name}`} checked={item.visible}
          onChange={event => run({ kind: 'patchLayer', id: item.id, patch: { visible: event.target.checked } })} />
        <button type="button" aria-label={item.name} aria-pressed={selected === item.id && target === 'paint'} onClick={() => {
          if (panel === 'mask') openInspector('properties')
          onSelect(item.id, 'paint')
        }}>
          <span aria-hidden="true">{item.kind==='group'&&!f1?<ChoronoIcon name="group" size={17}/>
            :<ImageLayerThumbnail document={document} frame={frame} images={images} layerId={item.id}/>}</span>
          <span>{item.name}</span>
        </button>
        {item.mask && <button type="button" className={styles.layerIcon} aria-label={`Paint mask ${item.name}`}
          title="Mask target" aria-pressed={selected === item.id && target === 'mask'} onClick={() => {
            onSelect(item.id, 'mask')
            openInspector('mask')
          }}><span aria-hidden="true"><ImageLayerThumbnail document={document} frame={frame} images={images} layerId={item.id} mask/></span></button>}
        {f1 && !!item.effects?.length && <button type="button" className={styles.layerIcon} aria-label={`Effects on ${item.name}`}
          title="Effects" onClick={() => { onSelect(item.id); openInspector('effects') }}>
          <span aria-hidden="true"><ChoronoIcon name="adjustment" size={16} /></span>
        </button>}
        <input type="checkbox" aria-label={`Lock ${item.name}`} checked={item.locked}
          onChange={event => run({ kind: 'patchLayer', id: item.id, patch: { locked: event.target.checked } })} />
      </div>)}
      {layer && <div className={styles.row}>
        <button type="button" aria-label="Move layer up" disabled={locked} onClick={() => run({ kind: 'moveLayer', id: selected, direction: 1 })}>Up</button>
        <button type="button" aria-label="Move layer down" disabled={locked} onClick={() => run({ kind: 'moveLayer', id: selected, direction: -1 })}>Down</button>
        <button type="button" disabled={locked} onClick={() => {
          const next = run({ kind: 'removeLayer', id: selected })
          if (next) onSelect(next.layers.at(-1)?.id ?? '', 'paint')
        }}>Delete layer</button>
      </div>}
    </fieldset>
    {layer && <>
      <div className={styles.panelTabs} role="group" aria-label="Layer inspector views">
        <button type="button" aria-pressed={panel === 'properties'} onClick={() => openInspector('properties')}>Properties</button>
        <button type="button" aria-pressed={panel === 'mask'} onClick={() => openInspector('mask')}>Mask</button>
        {f1 && <button type="button" aria-pressed={panel === 'effects'} onClick={() => openInspector('effects')}>Effects</button>}
      </div>
      <fieldset className={styles.inspector} disabled={disabled || locked} key={`${layer.id}:${panel}`}>
        {(panel === 'properties' || panel === 'effects' && !f1) && <>
          <label>Name<input aria-label="Layer name" type="text" key={layer.name} defaultValue={layer.name} maxLength={200}
            onBlur={event => { if (event.target.value !== layer.name) patch({ name: event.target.value }) }} /></label>
          <label>Parent<select aria-label="Layer parent" value={layer.parentId ?? ''} onChange={event => patch({ parentId: event.target.value || undefined })}>
            <option value="">Canvas</option>{document.layers.filter(item => item.kind === 'group' && item.id !== selected &&
              !layerHierarchy(document, item).ancestors.has(selected)).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select></label>
          {f1 ? <ImageBlendPicker blend={layer.blend} onChange={blend => patch({ blend })}
            onPreview={blend => preview(blend ? { blend } : undefined)} />
            : <label>Blend<select aria-label="Layer blend" value={layer.blend} onChange={event => patch({ blend: event.target.value as ImageDocumentLayer['blend'] })}>
              <option value="source-over">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option>
            </select></label>}
          <ImagePropertyField label="Layer opacity" value={layer.opacity} min={0} max={1} step={0.01} slider
            onCommit={opacity => patch({ opacity })} onPreview={opacity => preview(opacity === undefined ? undefined : { opacity })} />
          {f1 && <label>Blend space<select aria-label="Layer blend space" value={layer.blendSpace ?? ''}
            onChange={event => patch({ blendSpace: (event.target.value || undefined) as ImageDocumentLayer['blendSpace'] })}>
            <option value="">Document default</option><option value="display-srgb-v1">Display sRGB</option><option value="linear-srgb-v1">Linear sRGB</option>
          </select></label>}
          {f1 && <ImagePropertyField label="Layer fill" value={layer.fill ?? 1} min={0} max={1} step={0.01} slider
            onCommit={fill => patch({ fill })} onPreview={fill => preview(fill === undefined ? undefined : { fill })} />}
          {f1 && layer.blend === 'dissolve' && <ImagePropertyField label="Dissolve seed" value={layer.dissolveSeed ?? 0} min={0} max={0xffffffff}
            onCommit={dissolveSeed => { if (Number.isInteger(dissolveSeed)) patch({ dissolveSeed }) }} />}
          {Object.entries(transformFields).map(([key, label]) => {
            const field = key as keyof typeof transformFields
            return <ImagePropertyField key={key} label={label} value={layer.transform[field]} step={key.startsWith('scale') ? 0.1 : 1}
              onCommit={value => patch({ transform: { ...layer.transform, [field]: value } })} />
          })}
        </>}
        {panel === 'mask' && <>
          <div className={styles.row}>
            <button type="button" aria-pressed={target === 'paint'} onClick={() => onSelect(selected, 'paint')}>Paint image</button>
            <button type="button" aria-pressed={target === 'mask'} onClick={() => {
              if (layer.mask || run({ kind: 'mask', id: selected, action: 'add' })) onSelect(selected, 'mask')
            }}>{layer.mask ? 'Paint mask' : 'Add mask'}</button>
            {f1 && <button type="button" disabled={!selection?.hasSelection} onClick={() => selection?.fromSelection(layer.mask ? maskCombination : 'replace')}>From selection</button>}
            {f1 && <button type="button" disabled={!selection?.canLoadMask} onClick={() => selection?.loadMask()}>Load selection</button>}
          </div>
          {layer.mask && <>
            {f1 && selection?.hasSelection && <label>From selection mode<select value={maskCombination}
              onChange={event => setMaskCombination(event.target.value as typeof maskCombination)}>
              <option value="replace">Replace mask</option><option value="add">Add coverage</option><option value="intersect">Intersect coverage</option>
            </select></label>}
            <label>Enabled<input type="checkbox" aria-label="Enable layer mask" checked={layer.mask.enabled}
              onChange={() => run({ kind: 'mask', id: selected, action: 'toggle' })} /></label>
            <label>Invert<input type="checkbox" aria-label="Invert layer mask" checked={layer.mask.inverted}
              onChange={() => run({ kind: 'mask', id: selected, action: 'invert' })} /></label>
            <label>Linked to layer<input type="checkbox" aria-label="Link layer mask" checked={layer.mask.linked}
              onChange={() => run({ kind: 'mask', id: selected, action: 'link' })} /></label>
            {f1 && <label>Scope<select aria-label="Mask scope" value={scopeChange ?? layer.mask.scope ?? 'frame'}
              onChange={event => {
                const scope = event.target.value as 'all' | 'frame'
                if (scope === 'all' && document.frames.length > 1) setScopeChange(scope)
                else run({ kind: 'maskScope', id: selected, scope, frame })
              }}><option value="all">All frames</option><option value="frame">Per frame</option></select></label>}
            {scopeChange && <div className={styles.scopeConfirm}>
              <p>Use the current frame’s mask on every frame?</p>
              <button type="button" onClick={() => {
                run({ kind: 'maskScope', id: selected, scope: scopeChange, frame })
                setScopeChange(undefined)
              }}>Use current mask</button>
              <button type="button" onClick={() => setScopeChange(undefined)}>Cancel</button>
            </div>}
            <ImagePropertyField label="Mask feather" value={layer.mask.feather} min={0} max={100} step={0.5} unit="px"
              onCommit={feather => patch({ mask: { ...layer.mask!, feather } })} />
            {f1 && <ImagePropertyField label="Mask density" value={layer.mask.density ?? 1} min={0} max={1} step={0.01} slider
              onCommit={density => patch({ mask: { ...layer.mask!, density } })}
              onPreview={density => preview(density === undefined ? undefined : { mask: { ...layer.mask!, density } })} />}
            <button type="button" onClick={() => {
              if (run({ kind: 'mask', id: selected, action: 'remove' })) onSelect(selected, 'paint')
            }}>Remove mask</button>
          </>}
        </>}
        {panel === 'effects' && f1 && <ImageEffectPanel effects={layer.effects ?? []}
          onChange={effects => patch({ effects })} onPreview={effects => preview(effects ? { effects } : undefined)}
          width={document.width} readEffectInput={readEffectInput ? histogram : undefined} requestSample={requestSample} />}
      </fieldset>
    </>}
  </aside>
}
