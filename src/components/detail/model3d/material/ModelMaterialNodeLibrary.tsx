'use client'

import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { MAX_MATERIAL_GRAPH_NODES } from '@/lib/model3d/material/materialGraph'
import { ModelTextureInput, type ModelTextureInputSpec } from '../texture/ModelTextureInput'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import { defaultMaterialImage, MATERIAL_NODE_CATALOG, MATERIAL_NODE_TRANSFER, type AddMaterialNode, type MaterialNodeRequest } from './materialNodeCreation'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

/** Open the searchable node catalog inside the graph toolbar, preserving click and drag insertion. */
export function MaterialNodePicker({ target, disabled, onAdd }: {
  target: ModelMaterialTarget; disabled?: boolean; onAdd: AddMaterialNode
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [slot, setSlot] = useState<ModelTextureInputSpec[0]>('map')
  const [image, setImage] = useState(-1)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const panelId = useId()
  const textures = target.textures
  const inputs = MODEL_TEXTURE_INPUTS.filter(([, , space]) => textures?.colorSpaces.includes(space))
  const input = inputs.find(([field]) => field === slot) ?? inputs[0]
  const full = (target.surface.graph?.nodes.length ?? 0) >= MAX_MATERIAL_GRAPH_NODES
  const dragImage = input && (image >= 0 ? image : defaultMaterialImage(target, input))
  const words = query.trim().toLowerCase()
  const matches = MATERIAL_NODE_CATALOG.filter(([, title, description]) => `${title} ${description}`.toLowerCase().includes(words))
  const showImages = 'image texture embedded image'.includes(words)
  /** Dismiss when focus or the pointer leaves the disclosure, including detached dock windows. */
  useEffect(() => {
    if (!open) return
    const host = root.current
    if (!host) return
    search.current?.focus({ preventScroll: true })
    const closeOutside = (event: Event) => { if (!event.composedPath().includes(host)) setOpen(false) }
    const document = host.ownerDocument
    document.addEventListener('pointerdown', closeOutside, true)
    document.addEventListener('focusin', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true)
      document.removeEventListener('focusin', closeOutside)
    }
  }, [open])
  /** Close the chooser before selecting the new card and restore focus to the opener. */
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }) }
  const add = (request: MaterialNodeRequest) => { close(); onAdd(request) }
  /** Transfer only a library request. The same data type never represents a cable drag. */
  const beginDrag = (event: DragEvent<HTMLElement>, request: MaterialNodeRequest) => {
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(MATERIAL_NODE_TRANSFER, JSON.stringify(request))
  }
  return <div className={styles.picker} ref={root} onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault(); event.stopPropagation(); close()
  }}>
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined} disabled={disabled}
      onClick={() => { setQuery(''); setOpen(value => !value) }}>Add Node</button>
    {open && <section id={panelId} aria-label="Material node library" className={styles.library} onDragEnd={close}>
      <input ref={search} type="search" className={styles.inputSelect} aria-label="Search material nodes" placeholder="Search nodes" value={query}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => {
          if (event.key !== 'Enter' || full || disabled) return
          const first = matches.find(([kind]) => kind !== 'bitmap' || textures?.names.some(Boolean))
          if (first) { event.preventDefault(); add({ kind: first[0] }) }
        }} />
      <fieldset disabled={disabled || full} className={styles.libraryLayers}>
        {matches.map(([kind, title, description]) => <button key={kind} type="button" aria-label={`Add ${title}`}
          disabled={kind === 'bitmap' && !textures?.names.some(Boolean)} draggable={!disabled && !full && (kind !== 'bitmap' || !!textures?.names.some(Boolean))}
          onDragStart={event => beginDrag(event, { kind })} onClick={() => add({ kind })}>
          <span><strong>{title}</strong><small>{description}</small></span><span aria-hidden="true">+</span>
        </button>)}
      </fieldset>
      {full && <p>Node limit reached. Remove a node to add another.</p>}
      {!matches.length && !showImages && <p>No matching nodes.</p>}
      {showImages && <details className={styles.libraryImage}>
        <summary draggable={!disabled && dragImage !== undefined && dragImage >= 0}
          onDragStart={event => {
            if (input && dragImage !== undefined && dragImage >= 0) beginDrag(event, { kind: 'image', slot: input[0], image: dragImage })
          }}><span><strong>Image Texture</strong><small>Connect an embedded image</small></span></summary>
        {input && textures ? <fieldset disabled={disabled}>
          <label className="block space-y-1">
            <span>Texture input</span>
            <select className={styles.inputSelect} value={input[0]} onChange={event => {
              const next = inputs.find(([field]) => field === event.target.value)
              if (next) { setSlot(next[0]); setImage(-1) }
            }}>{inputs.map(([field, label]) => <option key={field} value={field}>{label}</option>)}</select>
          </label>
          <ModelTextureInput input={input} textures={textures} value={image} onChange={setImage} />
          <button type="button" disabled={image < 0} draggable={!disabled && image >= 0}
            onDragStart={event => beginDrag(event, { kind: 'image', slot: input[0], image })}
            onClick={() => add({ kind: 'image', slot: input[0], image })}>Connect image</button>
        </fieldset> : <p>This material has no embedded textures.</p>}
      </details>}
    </section>}
  </div>
}
