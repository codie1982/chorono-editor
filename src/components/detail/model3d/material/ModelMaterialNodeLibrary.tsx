'use client'

import { useState } from 'react'
import type { ModelMaterial } from '@/lib/model3d/content/types'
import { evaluateMaterialGraph } from '@/lib/model3d/material/evaluateMaterialGraph'
import { DEFAULT_MATERIAL_GRAPH, MAX_MATERIAL_GRAPH_NODES, type MaterialGraphNode } from '@/lib/model3d/material/materialGraph'
import { ModelTextureInput, type ModelTextureInputSpec } from '../texture/ModelTextureInput'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import type { MaterialNodeSelection } from './ModelMaterialNodes'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

const layers = [
  ['material', 'Material', 'Base Color, Specular, Roughness, Metallic'],
  ['color', 'Color', 'One color output'],
  ['mix', 'Mix Color', 'Blend two color inputs'],
  ['roughness', 'Roughness', 'Surface finish'],
  ['metalness', 'Metallic', 'Metallic response'],
  ['specular', 'Specular', 'Reflection intensity'],
] as const

/** Add an unconnected typed node or bind an imported image through the material draft. */
export function ModelMaterialNodeLibrary({ target, disabled, onChange, onSelect }: {
  target?: ModelMaterialTarget; disabled: boolean; onChange(patch: Partial<ModelMaterial>): void; onSelect(node: MaterialNodeSelection): void
}) {
  const [slot, setSlot] = useState<ModelTextureInputSpec[0]>('map')
  const [image, setImage] = useState(-1)
  const textures = target?.textures
  const inputs = MODEL_TEXTURE_INPUTS.filter(([, , space]) => textures?.colorSpaces.includes(space))
  const input = inputs.find(([field]) => field === slot) ?? inputs[0]
  const graph = target?.surface.graph ?? DEFAULT_MATERIAL_GRAPH
  const full = graph.nodes.length >= MAX_MATERIAL_GRAPH_NODES
  /** Seed source nodes from the current material, leaving all existing links intact. */
  const addNode = (kind: (typeof layers)[number][0]) => {
    if (!target || full) return
    const output = evaluateMaterialGraph(target.surface).output
    const id = `node_${crypto.randomUUID().replaceAll('-', '')}`
    const node: MaterialGraphNode = kind === 'material' ? { id, kind, ...output }
      : kind === 'color' ? { id, kind, color: output.color } : kind === 'mix' ? { id, kind, factor: .5 }
        : { id, kind: 'number', channel: kind, value: output[kind] }
    onChange({ graph: { ...graph, nodes: [...graph.nodes, node] } })
    onSelect({ kind: 'node', id })
  }
  return <section aria-label="Material node library" className={styles.library}>
    {target ? <>
      <fieldset disabled={disabled || full} className={styles.libraryLayers}>
        {layers.map(([kind, title, description]) => <button key={kind} type="button" aria-label={`Add ${title}`} onClick={() => addNode(kind)}>
          <span><strong>{title}</strong><small>{description}</small></span><span aria-hidden="true">+</span>
        </button>)}
      </fieldset>
      {full && <p>Node limit reached. Remove a node to add another.</p>}
      <details className={styles.libraryImage}>
        <summary><span><strong>Image Texture</strong><small>Connect an embedded image</small></span></summary>
        {input && textures ? <fieldset disabled={disabled}>
          <label className="block space-y-1">
            <span>Texture input</span>
            <select className={styles.inputSelect} value={input[0]} onChange={event => {
              const next = inputs.find(([field]) => field === event.target.value)
              if (next) { setSlot(next[0]); setImage(-1) }
            }}>{inputs.map(([field, label]) => <option key={field} value={field}>{label}</option>)}</select>
          </label>
          <ModelTextureInput input={input} textures={textures} value={image} onChange={setImage} />
          <button type="button" disabled={image < 0} onClick={() => {
            onChange({ [input[0]]: image })
            onSelect({ kind: 'image', slot: input[0] })
          }}>Connect image</button>
        </fieldset> : <p>This material has no embedded textures.</p>}
      </details>
    </> : <p>Select an editable material in Material Slots.</p>}
  </section>
}
