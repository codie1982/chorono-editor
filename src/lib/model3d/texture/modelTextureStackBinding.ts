import type { TextureFaceIdSource } from './textureFaceIds'
import { textureLayersHaveContent } from './textureLayerTree'
import type { MaterialTexturePortId } from '../material/materialGraph'
import type { ModelUvChannel, UvPoint } from '../uv/modelUvChannels'
import { modelTextureTileSizes, textureAssignmentKey, type ModelTextureAssignment, type ModelTextureSet } from './modelTextureSets'

export type ModelTextureImageLookup = (id: string) => HTMLImageElement | undefined

/** Borrowed inputs for one material assignment during a synchronous sample.
 * The media session pins image elements while the renderer reads pixels. */
export interface ModelTextureStackBinding {
  readonly set: ModelTextureSet
  readonly uvSet: number
  readonly faces?: TextureFaceIdSource
  readonly tiles: Readonly<Record<number, UvPoint>>
  readonly image: ModelTextureImageLookup
  readonly requireImage?: boolean
}

export interface ModelTextureStackContext {
  setFor(target: ModelTextureAssignment): ModelTextureSet | undefined
  readonly image: ModelTextureImageLookup
  readonly requireImage?: boolean
}

/** Index assignment identities once for all native and imported materials. */
export function modelTextureStackContext(sets: readonly ModelTextureSet[] | undefined, image?: ModelTextureImageLookup, requireImage?: boolean): ModelTextureStackContext | undefined {
  if (!sets?.length) return undefined
  const byAssignment = new Map(sets.map(set => [textureAssignmentKey(set.assignment), set]))
  return { setFor: target => byAssignment.get(textureAssignmentKey(target)), image: image ?? (() => undefined), requireImage }
}

/** Join portable assignment data to its own UV channel before graph
 * evaluation. A missing UV reports stale source instead of sampling UV0. */
export function bindModelTextureStack(set: ModelTextureSet, channels: readonly ModelUvChannel[],
  image: ModelTextureImageLookup, requireImage?: boolean): ModelTextureStackBinding {
  const channel = channels.find(value => value.id === set.uvChannelId)
  if (!channel) throw new Error('The Texture Set UV channel is unavailable for this material assignment.')
  return { set, uvSet: channel.set, tiles: modelTextureTileSizes(set, channel), image, requireImage }
}

/** An absent or empty slot leaves its existing material input active.
 * Repainting over a linked image waits for the image lease before publishing. */
export function modelTextureStackHasOutput(binding: ModelTextureStackBinding | undefined, port: MaterialTexturePortId): boolean {
  if (!binding) return false
  const assetId = binding.set.images[port]
  if (assetId) {
    const image = binding.image(assetId)
    const ready = !!image?.naturalWidth && !!image.naturalHeight
    if (!ready && binding.requireImage) throw new Error(`Layer Stack Output is waiting for Texture Set image '${assetId}'.`)
    return ready
  }
  return textureLayersHaveContent(binding.set.layers ?? [], port)
}
