import { MESH_BAKE_FIELDS, MESH_BAKE_PORTS, type MeshBakePort, type MeshBakeRecord } from './bake/meshBakeRecords'
import type { TextureFaceIdSource } from './textureFaceIds'
import { textureLayersHaveContent } from './textureLayerTree'
import type { MaterialTexturePortId } from '../material/materialGraph'
import type { ModelUvChannel, UvPoint } from '../uv/modelUvChannels'
import { explicitModelBaseColorImage, modelTextureInputImage, modelTextureTileSizes, textureAssignmentKey, type ModelTextureAssignment, type ModelTextureSet } from './modelTextureSets'

/** Source elements are immutable except for the borrowed Texture Mode canvas,
 * whose host increments its revision after each clean composited frame. */
export type ModelTextureImageLookup = ((id: string) => HTMLImageElement | HTMLCanvasElement | OffscreenCanvas | undefined) & {
  revision?(id: string): number | undefined
}

/** HTML images report decoded dimensions; draft canvases are ready once sized. */
function readyImage(image: ReturnType<ModelTextureImageLookup>): boolean {
  if (!image) return false
  return 'naturalWidth' in image ? image.naturalWidth > 0 && image.naturalHeight > 0 : image.width > 0 && image.height > 0
}

/** Sampling capability supplied by the material consumer, outside project data. */
export type ModelTextureSampling = 'atlas' | 'sparse-pages'

/** Borrowed inputs for one material assignment during a synchronous sample.
 * The media session pins image elements while the renderer reads pixels. */
export interface ModelTextureStackBinding {
  readonly set: ModelTextureSet
  readonly uvSet: number
  readonly activeBakes?: Readonly<Partial<Record<MeshBakePort, readonly MeshBakeRecord[]>>>
  readonly faces?: TextureFaceIdSource
  readonly tiles: Readonly<Record<number, UvPoint>>
  readonly image: ModelTextureImageLookup
  readonly requireImage?: boolean
  readonly sampling?: ModelTextureSampling
}

export interface ModelTextureStackContext {
  setFor(target: ModelTextureAssignment): ModelTextureSet | undefined
  readonly image: ModelTextureImageLookup
  readonly requireImage?: boolean
  readonly sampling?: ModelTextureSampling
}

/** Index assignment identities once for all native and imported materials. */
export function modelTextureStackContext(sets: readonly ModelTextureSet[] | undefined, image?: ModelTextureImageLookup,
  requireImage?: boolean, sampling?: ModelTextureSampling): ModelTextureStackContext | undefined {
  if (!sets?.length) return undefined
  const byAssignment = new Map(sets.map(set => [textureAssignmentKey(set.assignment), set]))
  return { setFor: target => byAssignment.get(textureAssignmentKey(target)), image: image ?? (() => undefined), requireImage, sampling }
}

/** Join portable assignment data to its own UV channel before graph
 * evaluation. A missing UV reports stale source instead of sampling UV0. */
export function bindModelTextureStack(set: ModelTextureSet, channels: readonly ModelUvChannel[],
  image: ModelTextureImageLookup, requireImage?: boolean, sampling?: ModelTextureSampling): ModelTextureStackBinding {
  const channel = channels.find(value => value.id === set.uvChannelId)
  if (!channel) throw new Error('The Texture Set UV channel is unavailable for this material assignment.')
  return { set, uvSet: channel.set, tiles: modelTextureTileSizes(set, channel), image, requireImage, sampling }
}

/** An absent or empty slot leaves its existing material input active.
 * Repainting over a linked image waits for the image lease before publishing. */
export function modelTextureStackHasOutput(binding: ModelTextureStackBinding | undefined, port: MaterialTexturePortId): boolean {
  if (!binding) return false
  if (activeMeshBakeRecords(binding, port)?.length) return true
  const assetId = modelTextureInputImage(binding.set, port)
  if (assetId) {
    const image = binding.image(assetId)
    const ready = readyImage(image)
    if (!ready && binding.requireImage) throw new Error(`Layer Stack Output is waiting for Texture Set image '${assetId}'.`)
    return ready
  }
  return textureLayersHaveContent(binding.set.layers ?? [], port)
}

/** Read active baked tiles for a layer stack port. */
export function activeMeshBakeRecords(binding: ModelTextureStackBinding | undefined, port: MaterialTexturePortId) {
  return port === 'normalMap' || port === 'aoMap' ? binding?.activeBakes?.[port] : undefined
}

/** Only sample maps whose low UV/geometry signature still matches. Preview
 * waits for image leases while GLB reports a missing required image. */
export function bindActiveMeshBakes(stack: ModelTextureStackBinding, targetKey: string): ModelTextureStackBinding {
  const activeBakes: Partial<Record<MeshBakePort, readonly MeshBakeRecord[]>> = {}
  for (const port of MESH_BAKE_PORTS) {
    const records = stack.set[MESH_BAKE_FIELDS[port]]?.filter(bake => bake.targetKey === targetKey
      && bake.uvChannelId === stack.set.uvChannelId && Object.hasOwn(stack.tiles, bake.tile)).filter(bake => {
        const ready = readyImage(stack.image(bake.assetId))
        if (!ready && stack.requireImage) throw new Error(`Wait for the baked ${port === 'aoMap' ? 'AO' : 'normal'} image before exporting.`)
        return ready
      })
    if (records?.length) activeBakes[port] = records
  }
  return { ...stack, activeBakes }
}

/** Check the exact assignment image before its owner samples it. Older sets
 * use a legacy override. Graph-owned sets are only evaluated at an Image Texture node. */
export function modelExplicitBaseColorReady(binding?: ModelTextureStackBinding, viaGraph = false): boolean {
  if (!!binding?.set.baseColorFromGraph !== viaGraph) return false
  const id = explicitModelBaseColorImage(binding?.set)
  if (!binding || !id) return false
  const ready = readyImage(binding.image(id))
  if (!ready && binding.requireImage) throw new Error('Wait for the Base Color image before exporting.')
  return ready
}
