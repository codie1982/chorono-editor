import { useCallback, useState } from 'react'
import ChoronoIcon from '../ui/ChoronoIcon'
import type { ImageDocumentLayer, ImageEdit, LayeredImageDocument } from '@/lib/asset/imageDocument'
import type { ImageSelectionControls, ImageViewportSample } from './ImageCanvas'
import { ImageBlendPicker } from './ImageBlendPicker'
import { ImageEffectPanel } from './ImageEffectPanel'
import { ImagePropertyField } from './ImagePropertyField'
import { ImageLayerThumbnail } from './ImageLayerThumbnail'
import { imageViewChannels, type ImageViewChannel } from './ImageChannelPreview'
import styles from './imageEditor.module.css'

export type ImageInspectorPanel = 'properties' | 'mask' | 'effects'
type LayerDockTab = 'layers' | 'channels' | 'paths'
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
  panel: ImageInspectorPanel
  onPanel(panel: ImageInspectorPanel): void
  onAddLayer(group: boolean): void
  channel: ImageViewChannel
  onChannel(channel: ImageViewChannel): void
}

const transformFields = { x: 'X', y: 'Y', scaleX: 'Ölçek X', scaleY: 'Ölçek Y', rotationDeg: 'Açı' } as const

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
export function ImageLayerPanel({ document, selected, frame, images, target, selection, disabled, onSelect, run, onPreview, readEffectInput, requestSample,
  panel, onPanel, onAddLayer, channel, onChannel }: ImageLayerPanelProps) {
  const [dockTab, setDockTab] = useState<LayerDockTab>('layers')
  const [scopeChange, setScopeChange] = useState<'all' | 'frame'>()
  const [maskCombination, setMaskCombination] = useState<'replace' | 'add' | 'intersect'>('replace')
  const layer = document.layers.find(item => item.id === selected)
  const f1 = document.schemaVersion === 5
  const { locked } = layerHierarchy(document, layer)
  const patch = (value: LayerPatch) => run({ kind: 'patchLayer', id: selected, patch: value })
  const preview = (value?: LayerPatch) => onPreview(value ? { kind: 'patchLayer', id: selected, patch: value } : undefined)
  const histogram = useCallback(<T,>(effectId: string, signal: AbortSignal, consume: (pixels: Uint8ClampedArray) => T) =>
    readEffectInput!(selected, effectId, signal, consume), [readEffectInput, selected])

  function openInspector(next: ImageInspectorPanel) {
    onPreview()
    setScopeChange(undefined)
    onPanel(next)
  }

  function removeLayer() {
    const next = run({ kind: 'removeLayer', id: selected })
    if (next) onSelect(next.layers.at(-1)?.id ?? '', 'paint')
  }

  return <aside className={styles.side} aria-label="Image layers and properties">
    {layer && <section className={styles.propertiesSection}>
      <div className={styles.panelTabs} role="group" aria-label="Layer inspector views">
        <button type="button" aria-pressed={panel === 'properties'} onClick={() => openInspector('properties')}>Özellikler</button>
        <button type="button" aria-pressed={panel === 'mask'} onClick={() => openInspector('mask')}>Maske</button>
        {f1 && <button type="button" aria-pressed={panel === 'effects'} onClick={() => openInspector('effects')}>Efektler</button>}
      </div>
      <fieldset className={styles.inspector} disabled={disabled || locked} key={`${layer.id}:${panel}`}>
        {(panel === 'properties' || panel === 'effects' && !f1) && <>
          <input className={styles.propertiesName} aria-label="Layer name" type="text" key={layer.name} defaultValue={layer.name} maxLength={200}
            onBlur={event => { if (event.target.value !== layer.name) patch({ name: event.target.value }) }}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
          <div className={styles.propertyGrid}>
          {Object.entries(transformFields).map(([key, label]) => {
            const field = key as keyof typeof transformFields
            return <ImagePropertyField key={key} label={label} value={layer.transform[field]} step={key.startsWith('scale') ? 0.1 : 1}
              unit={field === 'rotationDeg' ? '°' : undefined}
              onCommit={value => patch({ transform: { ...layer.transform, [field]: value } })} />
          })}
          </div>
          <details className={styles.moreProperties}>
            <summary>Katman ayarları</summary>
            <label>Üst grup<select aria-label="Layer parent" value={layer.parentId ?? ''} onChange={event => patch({ parentId: event.target.value || undefined })}>
              <option value="">Tuval</option>{document.layers.filter(item => item.kind === 'group' && item.id !== selected &&
                !layerHierarchy(document, item).ancestors.has(selected)).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select></label>
            {f1 && <label>Blend space<select aria-label="Layer blend space" value={layer.blendSpace ?? ''}
              onChange={event => patch({ blendSpace: (event.target.value || undefined) as ImageDocumentLayer['blendSpace'] })}>
              <option value="">Document default</option><option value="display-srgb-v1">Display sRGB</option><option value="linear-srgb-v1">Linear sRGB</option>
            </select></label>}
            {layer.blend === 'dissolve' && <ImagePropertyField label="Dissolve seed" value={layer.dissolveSeed ?? 0} min={0} max={0xffffffff}
              onCommit={dissolveSeed => { if (Number.isInteger(dissolveSeed)) patch({ dissolveSeed }) }} />}
          </details>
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
    </section>}
    <section className={styles.layersSection} aria-label="Katman ve kanal yığını">
      <div className={styles.panelTabs} role="group" aria-label="Katman paneli görünümleri">
        {([['layers', 'Katmanlar'], ['channels', 'Kanallar'], ['paths', 'Yollar']] as const).map(([id, label]) =>
          <button key={id} type="button" aria-pressed={dockTab === id} onClick={() => setDockTab(id)}>{label}</button>)}
      </div>
      {dockTab === 'layers' && <>
        {layer && <fieldset className={styles.layerBlendControls} disabled={disabled || locked}>
          {f1 ? <ImageBlendPicker blend={layer.blend} onChange={blend => patch({ blend })}
            onPreview={blend => preview(blend ? { blend } : undefined)} />
            : <label>Blend<select aria-label="Layer blend" value={layer.blend} onChange={event => patch({ blend: event.target.value as ImageDocumentLayer['blend'] })}>
              <option value="source-over">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option>
            </select></label>}
          <ImagePropertyField label="Opaklık" value={layer.opacity * 100} min={0} max={100} step={1}
            onCommit={value => patch({ opacity: value / 100 })} onPreview={value => preview(value === undefined ? undefined : { opacity: value / 100 })} />
          {f1 && <ImagePropertyField label="Dolgu" value={(layer.fill ?? 1) * 100} min={0} max={100} step={1}
            onCommit={value => patch({ fill: value / 100 })} onPreview={value => preview(value === undefined ? undefined : { fill: value / 100 })} />}
        </fieldset>}
        <fieldset className={styles.layerList} disabled={disabled}>
          {[...document.layers].reverse().map(item => {
            const isSelected = item.id === selected
            const depth = Math.min(layerHierarchy(document, item).depth, 4)
            return <div key={item.id} className={styles.layer} data-selected={isSelected}
              style={{ paddingInlineStart: 4 + depth * 8 }}>
              <button type="button" aria-label={`Show ${item.name}`} title={item.visible ? 'Gizle' : 'Göster'}
                className={styles.layerVisibility} aria-pressed={item.visible}
                onClick={() => run({ kind: 'patchLayer', id: item.id, patch: { visible: !item.visible } })}>
                <span aria-hidden="true">{item.visible ? '◉' : '○'}</span>
              </button>
              <button type="button" className={styles.layerImage} aria-label={item.name} aria-pressed={isSelected && target === 'paint'} onClick={() => {
                if (panel === 'mask') openInspector('properties')
                onSelect(item.id, 'paint')
              }}>
                <span aria-hidden="true">{item.kind === 'group' && !f1 ? <ChoronoIcon name="group" size={17} />
                  : <ImageLayerThumbnail document={document} frame={frame} images={images} layerId={item.id} />}</span>
                <span className={styles.layerName}><strong>{item.name}</strong><small>{item.kind === 'group' ? 'Grup'
                  : document.frames.length > 1 ? `Piksel · ${Object.keys(item.cels).length} cel` : 'Piksel katmanı'}</small></span>
              </button>
              {item.mask && <button type="button" className={styles.layerIcon} aria-label={`Paint mask ${item.name}`}
                title="Maskeyi düzenle" aria-pressed={isSelected && target === 'mask'} onClick={() => { onSelect(item.id, 'mask'); openInspector('mask') }}>
                <span aria-hidden="true"><ImageLayerThumbnail document={document} frame={frame} images={images} layerId={item.id} mask /></span>
              </button>}
              {f1 && !!item.effects?.length && <button type="button" className={styles.layerIcon} aria-label={`Effects on ${item.name}`}
                title="Efektler" onClick={() => { onSelect(item.id); openInspector('effects') }}>fx</button>}
              <button type="button" className={styles.layerLock} aria-label={`Lock ${item.name}`} aria-pressed={item.locked}
                title={item.locked ? 'Kilidi aç' : 'Kilitle'} onClick={() => run({ kind: 'patchLayer', id: item.id, patch: { locked: !item.locked } })}>
                <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <rect x="4" y="7" width="8" height="6" rx="1" /><path d="M6 7V5a2 2 0 0 1 4 0v2" />
                </svg>
              </button>
            </div>
          })}
        </fieldset>
        <fieldset className={styles.layerActions} disabled={disabled} aria-label="Katman komutları">
          <button type="button" aria-label="Yeni katman" title="Yeni katman" onClick={() => onAddLayer(false)}>＋</button>
          <button type="button" aria-label="Katman maskesi" title="Katman maskesi" disabled={!layer || locked} onClick={() => {
            if (layer?.mask || run({ kind: 'mask', id: selected, action: 'add' })) { onSelect(selected, 'mask'); openInspector('mask') }
          }}>◧</button>
          <button type="button" aria-label="Efekt paneli" title="Efekt paneli" disabled={!layer || !f1} onClick={() => openInspector('effects')}>fx</button>
          <button type="button" aria-label="Yeni grup" title="Yeni grup" onClick={() => onAddLayer(true)}>▣</button>
          <button type="button" aria-label="Move layer up" title="Yukarı taşı" disabled={!layer || locked} onClick={() => run({ kind: 'moveLayer', id: selected, direction: 1 })}>↑</button>
          <button type="button" aria-label="Move layer down" title="Aşağı taşı" disabled={!layer || locked} onClick={() => run({ kind: 'moveLayer', id: selected, direction: -1 })}>↓</button>
          <button type="button" aria-label="Delete layer" title="Katmanı sil" disabled={!layer || locked} onClick={removeLayer}>⌫</button>
        </fieldset>
      </>}
      {dockTab === 'channels' && <div className={styles.channelList}>
        {imageViewChannels.map(([id, label]) => <button key={id} type="button" aria-pressed={channel === id} onClick={() => onChannel(id)}>
          <span className={styles.channelSwatch} data-channel={id} aria-hidden="true" />{label}
        </button>)}
      </div>}
      {dockTab === 'paths' && <div className={styles.pathList}>
        {selection?.hasSelection ? <><p>Etkin seçim</p><button type="button" disabled={disabled} onClick={selection.deselect}>Seçimi kaldır</button></>
          : <p>Bu karede etkin yol veya seçim yok.</p>}
      </div>}
    </section>
  </aside>
}
