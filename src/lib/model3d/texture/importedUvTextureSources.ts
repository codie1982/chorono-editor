import type { ModelMaterial } from '../content/types'
import { evaluateMaterialTextureGraph, materialUvAffine } from '../material/evaluateMaterialTextureGraph'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { MODEL_TEXTURE_INPUTS } from '../material/materialTextureInputs'
import type { Model3DResource } from '../types'
import { modelTextureInputImage, type ModelTextureSet } from './modelTextureSets'
import { textureLayersHaveContent } from './textureLayerTree'
import type { ModelUvChannel } from '../uv/modelUvChannels'

export interface ImportedUvTextureSource {
  readonly index: number
  readonly name: string
  readonly width: number
  readonly height: number
  readonly transformed?: boolean
}

/** Identify the original decoded images sampled by one imported material slot
 * in the visible UV set. The surface comes from the exact, revision-bound
 * material binding. Graphs with procedural or composite output have no single
 * image to open. A vacant assignment sampler may still use its original map. */
export function importedUvTextureSources(resource: Pick<Model3DResource, 'inventory' | 'textureSource'>, surface: ModelMaterial,
  channel: Pick<ModelUvChannel, 'id' | 'set'>, bindings?: Partial<Record<MaterialTexturePortId, string>>, textureSet?: ModelTextureSet):
  Partial<Record<MaterialTexturePortId, ImportedUvTextureSource>> {
  const base = textureSet && modelTextureInputImage(textureSet, 'map')
  const graph = evaluateMaterialTextureGraph(surface.graph, undefined, port => !!textureSet
    && (!!modelTextureInputImage(textureSet, port) || textureLayersHaveContent(textureSet.layers ?? [], port)),
    () => !!base && !!textureSet?.baseColorFromGraph).output
  const images: Partial<Record<MaterialTexturePortId, ImportedUvTextureSource>> = {}
  for (const [port] of MODEL_TEXTURE_INPUTS) {
    if (port === 'map' && base && !textureSet?.baseColorFromGraph) continue
    const recipe = graph[port]
    if (recipe && (!('image' in recipe) || recipe.channel || recipe.normal)) continue
    const index = recipe?.image ?? surface[port] ?? -1
    if (index < 0) continue
    const source = resource.textureSource?.(index)
    const bound = bindings?.[port]
    if (!source || (bound ? bound !== channel.id : (recipe?.uv?.set ?? source.uvSet) !== channel.set)) continue
    const transformed = recipe?.uv
      ? materialUvAffine(recipe.uv).some((value, index) => value !== (index % 4 === 0 ? 1 : 0))
      : source.transformed
    images[port] = { index, name: resource.inventory?.textures[index] || `Texture ${index + 1}`,
      width: source.width, height: source.height, ...(transformed && { transformed }) }
  }
  return images
}
