'use client'

import type { ModelMaterial } from '@/lib/model3d/content/types'
import { evaluateMaterialGraph } from '@/lib/model3d/material/evaluateMaterialGraph'
import { evaluateMaterialTextureGraph } from '@/lib/model3d/material/evaluateMaterialTextureGraph'
import { materialGraphForEditing, MATERIAL_TEXTURE_PORTS, SURFACE_PORTS, type MaterialGraphNode, type MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import type { Model3DResource } from '@/lib/model3d/types'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import { ModelTextureInput, type ModelTextureInputSpec } from '../texture/ModelTextureInput'
import type { FaceUvSource } from '@/lib/model3d/material/faceUvProtection'
import { ModelMaterialPanel, type MaterialParameterSources } from '../ModelMaterialPanel'
import { ModelNumber } from '../ModelNumber'
import { MaterialGraphCanvas, materialNodeTitle } from './MaterialGraphCanvas'
import { ModelLegacyMaterialLayers } from './ModelLegacyMaterialLayers'
import { modelExplicitBaseColorReady, modelTextureStackHasOutput, type ModelTextureStackBinding } from '@/lib/model3d/texture/modelTextureStackBinding'
import { ModelTextureNodeSettings } from './ModelTextureNodeSettings'
import { defaultMaterialImage, type AddMaterialNode } from './materialNodeCreation'
import type { MaterialGraphCamera } from './useMaterialGraphNavigation'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

export type MaterialNodeSelection = { kind: 'base' | 'output' } | { kind: 'image'; slot: ModelTextureInputSpec[0] } | { kind: 'node'; id: string }

/** Own the material editor's selected controls and publish one patch per graph or PBR edit. */
export function ModelMaterialNodes({ target, active, onSelect, disabled, onChange, onAdd, drawTexture, stack, cameraMemory, baseColorImageName, onEditTexture, area = 'graph', focusPort, uvSource }: {
  uvSource?: FaceUvSource
  target?: ModelMaterialTarget; active?: MaterialNodeSelection; onSelect(node?: MaterialNodeSelection): void
  disabled?: boolean; onChange(patch: Partial<ModelMaterial>): void; drawTexture?: Model3DResource['drawTexturePreview']
  cameraMemory: Map<string, MaterialGraphCamera>; onAdd: AddMaterialNode; stack?: ModelTextureStackBinding
  baseColorImageName?: string; onEditTexture?(): void
  area?: 'graph' | 'properties'; focusPort?: MaterialTexturePortId
}) {
  if (!target) return <section aria-label={area === 'graph' ? 'Material graph' : 'Material node settings'} className={area === 'graph' ? styles.panel : styles.settings}>
    <p className={styles.empty}>Select an editable PBR material in Material Slots.</p></section>
  const graph = materialGraphForEditing(target.surface.graph)
  const sample = evaluateMaterialGraph({ ...target.surface, graph })
  const textures = evaluateMaterialTextureGraph(graph, sample.input, port => modelTextureStackHasOutput(stack, port),
    () => modelExplicitBaseColorReady(stack, true))
  const images = MODEL_TEXTURE_INPUTS.flatMap(input => {
    if (textures.output[input[0]] || input[0] === 'map' && baseColorImageName && !stack?.set.baseColorFromGraph) return []
    const index = target.surface[input[0]] ?? -1, name = target.textures?.names[index]
    return name ? [{ input, index, name }] : []
  })
  const imageOptions = MODEL_TEXTURE_INPUTS.flatMap(input => {
    const index = defaultMaterialImage(target, input), name = target.textures?.names[index]
    return name ? [{ input, index, name }] : []
  })
  const selected = active?.kind === 'node' ? graph.nodes.find(node => node.id === active.id) : undefined
  const image = active?.kind === 'image' ? images.find(({ input }) => input[0] === active.slot) : undefined
  /** Resolve a clicked card to an authored node, built-in or imported texture binding. */
  const select = (id: string) => {
    if (id === 'base' || id === 'output') onSelect({ kind: id })
    else if (id.startsWith('image:')) {
      const entry = images.find(({ input }) => `image:${input[0]}` === id)
      if (entry) onSelect({ kind: 'image', slot: entry.input[0] })
    } else onSelect({ kind: 'node', id })
  }
  const showBase = active?.kind === 'base' && graph.links.some(link => link.from.node === 'base')
  const showOutput = !showBase && !image && !selected

  /** Update values without touching identity, type or the connected ports. */
  const updateNode = (id: string, changes: Partial<MaterialGraphNode>) => onChange({ graph: {
    ...graph, nodes: graph.nodes.map(node => node.id === id ? { ...node, ...changes } as MaterialGraphNode : node),
  } })
  const update = (changes: Partial<MaterialGraphNode>) => { if (selected) updateNode(selected.id, changes) }
  /** Remove one authored node or legacy image binding and its saved placement. */
  const remove = (id: string) => {
    const positions = { ...graph.positions }
    delete positions[id]
    const binding = images.find(({ input }) => id === `image:${input[0]}`)
    onChange({ ...(binding ? { [binding.input[0]]: -1 } : {}), graph: { ...graph, nodes: graph.nodes.filter(node => node.id !== id),
      links: graph.links.filter(link => link.from.node !== id && link.to.node !== id), ...(graph.positions ? { positions } : {}) } })
    if (selected?.id === id || binding && image?.input[0] === binding.input[0]) onSelect(undefined)
  }
  if (area === 'graph') return <section aria-label="Material graph" className={styles.panel}>
    <header className={styles.bar} title={target.title}>{target.title}</header>
    <MaterialGraphCanvas key={target.keyRoot} materialKey={target.keyRoot} cameraMemory={cameraMemory} graph={graph} sample={sample} textures={textures}
      target={target} images={images} drawTexture={drawTexture} stack={stack} surface={target.surface}
      selected={selected?.id ?? (image ? `image:${image.input[0]}` : showBase ? 'base' : 'output')} disabled={disabled} focusPort={focusPort}
      onSelect={select} onChange={next => onChange({ graph: next })} onSurfaceChange={onChange} onNodeChange={updateNode} imageOptions={imageOptions} onAdd={onAdd} onRemove={remove} />
  </section>
  const sources: MaterialParameterSources = {}
  for (const { from, to } of graph.links) {
    if (to.node !== 'output') continue
    const field = [...SURFACE_PORTS, ...MATERIAL_TEXTURE_PORTS].find(port => port.id === to.port)?.id
    if (!field) continue
    const node = graph.nodes.find(candidate => candidate.id === from.node)
    if (node?.kind === 'projectImage' && !baseColorImageName && !textures.output.map) continue
    const uv = stack ? ` · UV${stack.uvSet}` : ''
    sources[field] = {
      name: node?.kind === 'projectImage' && baseColorImageName ? `${baseColorImageName}${uv}`
        : node ? materialNodeTitle(node, graph.nodes) : 'Base Material',
      detail: field === 'map' ? 'Image multiplied by Base color' : undefined,
      open: () => select(from.node),
    }
  }
  if (baseColorImageName && !stack?.set.baseColorFromGraph)
    sources.map = { name: `${baseColorImageName}${stack ? ` · UV${stack.uvSet}` : ''}`, detail: 'Assignment image', open: onEditTexture }
  return <aside aria-label="Material node settings" className={styles.settings}>
      <fieldset disabled={disabled}>
        {(showOutput || showBase) && <>
          <ModelMaterialPanel key={target.keyRoot} uvSource={uvSource} title={showBase ? 'Base Material' : 'Material Output'} surface={target.surface}
            textures={target.textures} sources={showOutput ? sources : undefined} keyRoot={target.keyRoot} onChange={onChange} />
          {!!target.surface.stack?.length && <ModelLegacyMaterialLayers stack={target.surface.stack} onChange={stack => onChange({ stack })} />}
        </>}
        {image && target.textures && <>
          <ModelTextureInput input={image.input} textures={target.textures} value={image.index}
            onChange={texture => onChange({ [image.input[0]]: texture })} />
          <div className={styles.actions}><button type="button" onClick={() => remove(`image:${image.input[0]}`)}>Disconnect image</button></div>
        </>}
        {selected && <>
          <legend>{materialNodeTitle(selected, graph.nodes)}</legend>
          {selected.kind === 'layerStack' && <p>{stack ? `Texture Set · UV${stack.uvSet}` : 'Create a Texture Set on this material assignment.'}</p>}
          {selected.kind === 'projectImage' && <>
            <p>{baseColorImageName ? `${baseColorImageName}${stack ? ` · UV${stack.uvSet}` : ''}` : 'Choose a Base Color image on this material assignment.'}</p>
            {baseColorImageName && onEditTexture && <div className={styles.actions}>
              <button type="button" onClick={onEditTexture}>Edit linked texture</button>
            </div>}
          </>}
          <ModelTextureNodeSettings node={selected} names={target.textures?.names} onChange={update} />
          {'color' in selected && <label className={styles.color}>Color value<input type="color" value={selected.color} onChange={event => update({ color: event.target.value })} /></label>}
          {selected.kind === 'mix' && <ModelNumber label="Factor" min={0} max={1} step={.01} value={selected.factor} onChange={factor => update({ factor })} />}
          {selected.kind === 'compositeColor' && <ModelNumber label="Foreground opacity" min={0} max={1} step={.01}
            value={selected.opacity} onChange={opacity => update({ opacity })} />}
          {selected.kind === 'number' && <ModelNumber label="Value" min={0} max={1} step={.01} value={selected.value} onChange={value => update({ value })} />}
          {selected.kind === 'material' && <>
            <ModelNumber label="Specular" min={0} max={1} step={.01} value={selected.specular} onChange={specular => update({ specular })} />
            <ModelNumber label="Roughness" min={0} max={1} step={.01} value={selected.roughness} onChange={roughness => update({ roughness })} />
            <ModelNumber label="Metallic" min={0} max={1} step={.01} value={selected.metalness} onChange={metalness => update({ metalness })} />
          </>}
          <div className={styles.actions}><button type="button" onClick={() => remove(selected.id)}>Remove node</button></div>
        </>}
      </fieldset>
  </aside>
}
