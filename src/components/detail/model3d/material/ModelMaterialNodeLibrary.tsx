'use client'

import { useState, type DragEvent } from 'react'
import { MAX_MATERIAL_GRAPH_NODES } from '@/lib/model3d/material/materialGraph'
import { ModelTextureInput, type ModelTextureInputSpec } from '../texture/ModelTextureInput'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import { defaultMaterialImage, MATERIAL_NODE_CATALOG, MATERIAL_NODE_TRANSFER, type AddMaterialNode, type MaterialNodeRequest } from './materialNodeCreation'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

/** List node types as click or drag sources. The graph owns the drop coordinates. */
export function ModelMaterialNodeLibrary({ target, disabled, onAdd }: {
  target?: ModelMaterialTarget; disabled: boolean; onAdd: AddMaterialNode
}) {
  const [slot, setSlot] = useState<ModelTextureInputSpec[0]>('map')
  const [image, setImage] = useState(-1)
  const textures = target?.textures
  const inputs = MODEL_TEXTURE_INPUTS.filter(([, , space]) => textures?.colorSpaces.includes(space))
  const input = inputs.find(([field]) => field === slot) ?? inputs[0]
  const full = (target?.surface.graph?.nodes.length ?? 0) >= MAX_MATERIAL_GRAPH_NODES
  const dragImage = target && input && (image >= 0 ? image : defaultMaterialImage(target, input))
  /** Transfer only a library request. The same data type never represents a cable drag. */
  const beginDrag = (event: DragEvent<HTMLElement>, request: MaterialNodeRequest) => {
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(MATERIAL_NODE_TRANSFER, JSON.stringify(request))
  }
  return <section aria-label="Material node library" className={styles.library}>
    {target ? <>
      <fieldset disabled={disabled || full} className={styles.libraryLayers}>
        {MATERIAL_NODE_CATALOG.map(([kind, title, description]) => <button key={kind} type="button" aria-label={`Add ${title}`}
          disabled={kind === 'bitmap' && !textures?.names.some(Boolean)} draggable={!disabled && !full && (kind !== 'bitmap' || !!textures?.names.some(Boolean))}
          onDragStart={event => beginDrag(event, { kind })} onClick={() => onAdd({ kind })}>
          <span><strong>{title}</strong><small>{description}</small></span><span aria-hidden="true">+</span>
        </button>)}
      </fieldset>
      {full && <p>Node limit reached. Remove a node to add another.</p>}
      <details className={styles.libraryImage}>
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
            onClick={() => onAdd({ kind: 'image', slot: input[0], image })}>Connect image</button>
        </fieldset> : <p>This material has no embedded textures.</p>}
      </details>
    </> : <p>Select an editable material in Material Slots.</p>}
  </section>
}
