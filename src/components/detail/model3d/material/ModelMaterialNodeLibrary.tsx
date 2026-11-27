'use client'

import { useState } from 'react'
import type { ModelMaterial } from '@/lib/model3d/content/types'
import { evaluateMaterialStack, MAX_MATERIAL_NODES, type MaterialNode } from '@/lib/model3d/material/materialStack'
import { ModelTextureInput, type ModelTextureInputSpec } from '../texture/ModelTextureInput'
import { MODEL_TEXTURE_INPUTS } from '../texture/ModelTextureWorkspace'
import type { MaterialNodeSelection } from './ModelMaterialNodes'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

const layers = [
  ['surface', 'Material Layer', 'Color, roughness and metallic'],
  ['color', 'Color Layer', 'Surface tint'],
  ['roughness', 'Roughness Layer', 'Surface finish'],
  ['metalness', 'Metallic Layer', 'Metallic response'],
] as const

/** Add a layer or bind an imported image through the selected material's draft command. */
export function ModelMaterialNodeLibrary({ target, disabled, onChange, onSelect }: {
  target?: ModelMaterialTarget; disabled: boolean; onChange(patch: Partial<ModelMaterial>): void; onSelect(node: MaterialNodeSelection): void
}) {
  const [slot, setSlot] = useState<ModelTextureInputSpec[0]>('map')
  const [image, setImage] = useState(-1)
  const textures = target?.textures
  const inputs = MODEL_TEXTURE_INPUTS.filter(([, , space]) => textures?.colorSpaces.includes(space))
  const input = inputs.find(([field]) => field === slot) ?? inputs[0]
  const stack = target?.surface.stack ?? []
  const full = stack.length >= MAX_MATERIAL_NODES
  /** Seed a new layer from the current material output, so insertion preserves its appearance. */
  const addLayer = (kind: MaterialNode['kind']) => {
    if (!target || full) return
    const { color, roughness, metalness } = evaluateMaterialStack(target.surface)
    const common = { id: `node_${crypto.randomUUID().replaceAll('-', '')}`, enabled: true, mix: .5 }
    const node: MaterialNode = kind === 'surface' ? { ...common, kind, color, roughness, metalness }
      : kind === 'color' ? { ...common, kind, color } : kind === 'roughness' ? { ...common, kind, roughness } : { ...common, kind, metalness }
    onChange({ stack: [...stack, node] })
    onSelect({ kind: 'layer', id: node.id })
  }
  return <section aria-label="Material node library" className={styles.library}>
    {target ? <>
      <fieldset disabled={disabled || full} className={styles.libraryLayers}>
        {layers.map(([kind, title, description]) => <button key={kind} type="button" aria-label={`Add ${title}`} onClick={() => addLayer(kind)}>
          <span><strong>{title}</strong><small>{description}</small></span><span aria-hidden="true">+</span>
        </button>)}
      </fieldset>
      {full && <p>Layer limit reached. Remove a layer to add another.</p>}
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
