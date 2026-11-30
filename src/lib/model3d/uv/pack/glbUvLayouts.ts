import { resolvePrimitiveReference } from '../../modeling/poly/primitiveReference'
import { evaluatePolyObject } from '../../modeling/poly/evaluatePolyObject'
import type { Model3DData } from '../../types'
import type { ModelUvChannel, UvPoint } from '../modelUvChannels'
import { BASE_UV_TILE } from '../uvTiles'

export interface GlbUvLayout {
  readonly object: string
  readonly channel: string
  readonly texCoord: number
  readonly tiles: readonly { readonly tile: number; readonly resolution: UvPoint }[]
}

/** Report source UDIM definitions separately from exported TEXCOORD values.
 * The standard GLB sampler continues to sample one image per material input.
 * https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#wrapping */
export function inspectGlbUvLayouts(data: Model3DData): GlbUvLayout[] {
  const layouts: GlbUvLayout[] = []
  const collect = (object: string, channels: readonly ModelUvChannel[]) => {
    for (const channel of channels) {
      const tiles = Object.entries(channel.packing?.tiles ?? {}).map(([tile, resolution]) => ({ tile: Number(tile), resolution }))
      if (tiles.some(tile => tile.tile !== BASE_UV_TILE)) layouts.push({ object, channel: channel.name, texCoord: channel.set, tiles })
    }
  }
  const objects = data.modeling?.objects ?? []
  for (const object of objects) {
    if (object.visible === false) continue
    const effective = resolvePrimitiveReference(object, objects)
    if (effective.uv || effective.editPoly || effective.modifierStack) collect(object.name, evaluatePolyObject(effective).uv.channels)
  }
  for (const part of Object.values(data.content?.instances ?? {})) {
    if (part.visible === false) continue
    for (const [node, meshes] of Object.entries(part.meshUvs ?? {})) {
      if (part.nodes[node]?.visible === false) continue
      for (const [mesh, source] of Object.entries(meshes)) collect(`${part.nodes[node]?.name ?? part.name} · ${mesh}`, source.channels)
    }
  }
  return layouts
}
