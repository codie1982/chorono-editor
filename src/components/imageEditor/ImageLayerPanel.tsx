import { useCallback, useEffect, useRef, useState } from 'react'
import ChoronoIcon from '../ui/ChoronoIcon'
import ContextMenu, { type MenuItem } from '../ui/ContextMenu'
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

const transformFields = { x: 'X', y: 'Y', scaleX: 'Scale X', scaleY: 'Scale Y', rotationDeg: 'Angle' } as const
const stackIcons = {
  duplicate: 'M6 6h9v9H6z M3 11H2V2h9v1',
  add: 'M8 3v10M3 8h10', mask: 'M2 4h12v8H2zM10 8a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z',
  effects: 'm8 2 1.5 4.5L14 8l-4.5 1.5L8 14l-1.5-4.5L2 8l4.5-1.5Z', group: 'M2 5h5l2 2h5v6H2z',
  front: 'M8 3v10m-4-4 4 4 4-4', back: 'M8 3v10m-4-6 4-4 4 4', remove: 'M3 4h10M6 4V2h4v2m2 0-1 10H5L4 4m3 3v4m2-4v4',
} as const

/** Reports whether a layer has a sibling in the requested composite direction. */
function canMoveLayer(document: LayeredImageDocument, layer: ImageDocumentLayer, direction: -1 | 1) {
  const siblings = document.layers.filter(item => item.parentId === layer.parentId)
  const index = siblings.indexOf(layer) + direction
  return index >= 0 && index < siblings.length
}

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
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; anchor: HTMLButtonElement }>()
  const nameField = useRef<HTMLInputElement>(null)
  const layerList = useRef<HTMLFieldSetElement>(null)
  const layer = document.layers.find(item => item.id === selected)
  const menuLayer = document.layers.find(item => item.id === menu?.id)
  const f1 = document.schemaVersion === 5
  const { locked } = layerHierarchy(document, layer)
  const patch = (value: LayerPatch) => run({ kind: 'patchLayer', id: selected, patch: value })
  const preview = (value?: LayerPatch) => onPreview(value ? { kind: 'patchLayer', id: selected, patch: value } : undefined)
  const histogram = useCallback(<T,>(effectId: string, signal: AbortSignal, consume: (pixels: Uint8ClampedArray) => T) =>
    readEffectInput!(selected, effectId, signal, consume), [readEffectInput, selected])

  useEffect(() => {
    const list = layerList.current
    const row = list?.querySelector('[data-selected=true]')
    if (!list || !row) return
    // Scroll only the stack when the inspector above it grows or selection moves.
    const reveal = () => {
      const visible = list.getBoundingClientRect(), bounds = row.getBoundingClientRect()
      if (bounds.top < visible.top) list.scrollTop += bounds.top - visible.top - 3
      else if (bounds.bottom > visible.bottom) list.scrollTop += bounds.bottom - visible.bottom + 3
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [selected, dockTab, document.layers])

  function openInspector(next: ImageInspectorPanel) {
    onPreview()
    setScopeChange(undefined)
    onPanel(next)
  }

  /** Remove through the store, then point the inspector to an available layer. */
  function removeLayer(id: string) {
    const next = run({ kind: 'removeLayer', id })
    if (next) onSelect(next.layers.at(-1)?.id ?? '', 'paint')
  }

  /** Select the existing mask, or add a source mask through the store first. */
  function openMask(item: ImageDocumentLayer) {
    if (item.mask || run({ kind: 'mask', id: item.id, action: 'add' })) {
      onSelect(item.id, 'mask')
      openInspector('mask')
    }
  }

  /** Capture the row and focus anchor for pointer and keyboard menus. */
  function openLayerMenu(item: ImageDocumentLayer, x: number, y: number, anchor: HTMLButtonElement) {
    if (item.id !== selected) onSelect(item.id, 'paint')
    setMenu({ id: item.id, x, y, anchor })
  }

  /** Both the footer and the context menu invoke the same store operations. */
  function layerCommands(item?: ImageDocumentLayer) {
    const blocked = !item || layerHierarchy(document, item).locked
    return {
      mask: { label: item?.mask ? 'Edit mask' : 'Add mask', disabled: !item || !item.mask && blocked,
        onSelect: () => { if (item) openMask(item) } },
      effects: { label: 'Edit effects', disabled: !item || !f1,
        onSelect: () => { if (item) { onSelect(item.id, 'paint'); openInspector('effects') } } },
      front: { label: 'Bring forward', disabled: blocked || !canMoveLayer(document, item, 1),
        onSelect: () => { if (item) run({ kind: 'moveLayer', id: item.id, direction: 1 }) } },
      back: { label: 'Send backward', disabled: blocked || !canMoveLayer(document, item, -1),
        onSelect: () => { if (item) run({ kind: 'moveLayer', id: item.id, direction: -1 }) } },
      duplicate: { label: 'Duplicate layer', disabled: blocked, onSelect: () => {
        if (!item) return
        const next = run({ kind: 'duplicateLayer', id: item.id })
        const copy = next?.layers.find(candidate => candidate.parentId === item.parentId &&
          !document.layers.some(old => old.id === candidate.id))
        if (copy) onSelect(copy.id, 'paint')
      } },
      remove: { label: 'Delete layer', disabled: blocked, onSelect: () => { if (item) removeLayer(item.id) } },
    }
  }

  const stackActions = [
    { icon: 'add', label: 'New layer', title: 'Add layer', onSelect: () => onAddLayer(false) },
    { icon: 'group', label: 'New group', title: 'Add group', onSelect: () => onAddLayer(true) },
    ...Object.entries(layerCommands(layer)).map(([icon, action]) => ({ ...action, icon: icon as keyof typeof stackIcons,
      title: { mask: 'Mask', effects: 'Effects', front: 'Bring forward', back: 'Send backward', duplicate: 'Duplicate', remove: 'Delete' }[icon] })),
  ] as const

  const menuItems: MenuItem[] = menuLayer ? [
    { kind: 'action', label: 'Rename', disabled: layerHierarchy(document, menuLayer).locked, onSelect: () => {
      openInspector('properties')
      requestAnimationFrame(() => { nameField.current?.focus(); nameField.current?.select() })
    } },
    { kind: 'action', label: menuLayer.visible ? 'Hide layer' : 'Show layer', onSelect: () =>
      run({ kind: 'patchLayer', id: menuLayer.id, patch: { visible: !menuLayer.visible } }) },
    { kind: 'action', label: menuLayer.locked ? 'Unlock' : 'Lock layer', onSelect: () =>
      run({ kind: 'patchLayer', id: menuLayer.id, patch: { locked: !menuLayer.locked } }) },
    { kind: 'separator' },
    ...Object.values(layerCommands(menuLayer)).map(action => ({ kind: 'action' as const, ...action })),
  ] : []

  return <aside className={styles.side} aria-label="Image layers and properties">
    {layer && <section className={styles.propertiesSection}>
      <div className={styles.panelTabs} role="group" aria-label="Layer inspector views">
        <button type="button" aria-pressed={panel === 'properties'} onClick={() => openInspector('properties')}>Properties</button>
        <button type="button" aria-pressed={panel === 'mask'} onClick={() => {
          if (layer.mask) onSelect(layer.id, 'mask')
          openInspector('mask')
        }}>Mask</button>
        {f1 && <button type="button" aria-pressed={panel === 'effects'} onClick={() => openInspector('effects')}>Effects</button>}
      </div>
      <fieldset className={styles.inspector} disabled={disabled || locked} key={`${layer.id}:${panel}`}>
        {(panel === 'properties' || panel === 'effects' && !f1) && <>
          <input ref={nameField} className={styles.propertiesName} aria-label="Layer name" type="text" key={layer.name} defaultValue={layer.name} maxLength={200}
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
            <summary>Layer settings</summary>
            <label>Parent group<select aria-label="Layer parent" value={layer.parentId ?? ''} onChange={event => patch({ parentId: event.target.value || undefined })}>
              <option value="">Canvas</option>{document.layers.filter(item => item.kind === 'group' && item.id !== selected &&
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
    <section className={styles.layersSection} aria-label="Layers and channels">
      <div className={styles.panelTabs} role="group" aria-label="Layer tabs">
        {([['layers', 'Layers'], ['channels', 'Channels'], ['paths', 'Paths']] as const).map(([id, label]) =>
          <button key={id} type="button" aria-pressed={dockTab === id} onClick={() => setDockTab(id)}>{label}</button>)}
      </div>
      {dockTab === 'layers' && <>
        {layer && <fieldset className={styles.layerBlendControls} disabled={disabled || locked}>
          {f1 ? <ImageBlendPicker blend={layer.blend} onChange={blend => patch({ blend })}
            onPreview={blend => preview(blend ? { blend } : undefined)} />
            : <label>Blend<select aria-label="Layer blend" value={layer.blend} onChange={event => patch({ blend: event.target.value as ImageDocumentLayer['blend'] })}>
              <option value="source-over">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option>
            </select></label>}
          <ImagePropertyField label="Opacity" value={layer.opacity * 100} min={0} max={100} step={1} slider unit="%"
            onCommit={value => patch({ opacity: value / 100 })} onPreview={value => preview(value === undefined ? undefined : { opacity: value / 100 })} />
          {f1 && <ImagePropertyField label="Fill" value={(layer.fill ?? 1) * 100} min={0} max={100} step={1}
            onCommit={value => patch({ fill: value / 100 })} onPreview={value => preview(value === undefined ? undefined : { fill: value / 100 })} />}
        </fieldset>}
        <div className={styles.layerOrder}>Compositing order <span>Bottom → Top</span></div>
        <fieldset ref={layerList} className={styles.layerList} disabled={disabled} aria-label="Layer stack, bottom to top">
          {document.layers.map(item => {
            const isSelected = item.id === selected
            const depth = Math.min(layerHierarchy(document, item).depth, 4)
            return <div key={item.id} className={styles.layer} data-layer-row data-selected={isSelected} data-target={isSelected ? target : undefined}
              style={{ paddingInlineStart: 4 + depth * 8 }} onContextMenu={event => {
                event.preventDefault()
                const anchor = event.currentTarget.querySelector<HTMLButtonElement>('[data-layer-image]')
                if (!disabled && anchor) openLayerMenu(item, event.clientX, event.clientY, anchor)
              }} onKeyDown={event => {
                if (disabled || !(event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) return
                const anchor = event.target instanceof HTMLButtonElement ? event.target : null
                if (!anchor) return
                event.preventDefault()
                const bounds = anchor.getBoundingClientRect()
                openLayerMenu(item, bounds.left, bounds.bottom, anchor)
              }}>
              <button type="button" aria-label={`Show ${item.name}`} title={item.visible ? 'Hide' : 'Show'}
                className={styles.layerVisibility} aria-pressed={item.visible}
                onClick={() => run({ kind: 'patchLayer', id: item.id, patch: { visible: !item.visible } })}>
                <span aria-hidden="true">{item.visible ? '◉' : '○'}</span>
              </button>
              <button type="button" data-layer-image className={styles.layerImage} aria-label={item.name} aria-haspopup="menu" aria-pressed={isSelected && target === 'paint'} onClick={() => {
                if (panel === 'mask') openInspector('properties')
                onSelect(item.id, 'paint')
              }}>
                <span aria-hidden="true">{item.kind === 'group' && !f1 ? <ChoronoIcon name="group" size={17} />
                  : <ImageLayerThumbnail document={document} frame={frame} images={images} layerId={item.id} />}</span>
                <span className={styles.layerName}><strong>{item.name}</strong><small>{isSelected && target === 'mask' ? 'Editing mask' : item.kind === 'group' ? 'Group'
                  : document.frames.length > 1 ? `Pixels · ${Object.keys(item.cels).length} cels` : 'Pixel layer'}</small></span>
              </button>
              {item.mask && <button type="button" className={styles.layerIcon} aria-label={`Paint mask ${item.name}`}
                title="Edit mask" aria-pressed={isSelected && target === 'mask'} onClick={() => openMask(item)}>
                <span aria-hidden="true"><ImageLayerThumbnail document={document} frame={frame} images={images} layerId={item.id} mask /></span>
              </button>}
              {f1 && !!item.effects?.length && <button type="button" className={styles.layerIcon} aria-label={`Effects on ${item.name}`}
                title="Effects" onClick={() => { onSelect(item.id); openInspector('effects') }}>fx</button>}
              <button type="button" className={styles.layerLock} aria-label={`Lock ${item.name}`} aria-pressed={item.locked}
                title={item.locked ? 'Unlock' : 'Lock'} onClick={() => run({ kind: 'patchLayer', id: item.id, patch: { locked: !item.locked } })}>
                <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <rect x="4" y="7" width="8" height="6" rx="1" /><path d="M6 7V5a2 2 0 0 1 4 0v2" />
                </svg>
              </button>
            </div>
          })}
        </fieldset>
        <fieldset className={styles.layerActions} disabled={disabled} aria-label="Layer commands">
          {stackActions.map(action => <button type="button" key={action.icon} aria-label={action.label} title={action.label}
            disabled={'disabled' in action && action.disabled} onClick={action.onSelect}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d={stackIcons[action.icon]} /></svg>
            <span>{action.title}</span>
          </button>)}
        </fieldset>
        {menu && menuLayer && !disabled && <ContextMenu x={menu.x} y={menu.y} items={menuItems} autoFocus label={`Layer actions · ${menuLayer.name}`}
          onClose={() => {
            if (menu.anchor.ownerDocument.activeElement?.closest('[role=menu]')) menu.anchor.focus({ preventScroll: true })
            setMenu(undefined)
          }} />}
      </>}
      {dockTab === 'channels' && <div className={styles.channelList}>
        {imageViewChannels.map(([id, label]) => <button key={id} type="button" aria-pressed={channel === id} onClick={() => onChannel(id)}>
          <span className={styles.channelSwatch} data-channel={id} aria-hidden="true" />{label}
        </button>)}
      </div>}
      {dockTab === 'paths' && <div className={styles.pathList}>
        {selection?.hasSelection ? <><p>Active selection</p><button type="button" disabled={disabled} onClick={selection.deselect}>Deselect</button></>
          : <p>No active path or selection in this frame.</p>}
      </div>}
    </section>
  </aside>
}
