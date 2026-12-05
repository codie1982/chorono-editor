import type { Model3DResource } from '../../model3d/types'
import type { MediaFrameBridge } from '../../render/media/types'
import type { FontBindings } from '../fonts'
import type { MeshDeformationBindings } from '../meshDeformation'
import type { ParticleFrameBindings } from '../../particles/simulation/ParticleFrameBindings'
import type { FluidPlaybackClip } from '../../simulation/fluid/FluidPlaybackClip'
import type { GasPlaybackClip } from '../../simulation/gas/GasPlaybackClip'

/** Compatibility Map surface. Managed consumers additionally resolve video by
 * clip identity; absence of the optional method means legacy per-asset lookup.
 * Native elements are borrowed, not ownership. Async jobs acquire their own pins. */
export interface AssetElementMap extends Map<string, HTMLImageElement | HTMLVideoElement> {
  /** Borrowed 3D source; never keep after the media session releases its pin. */
  readonly finalOutput?: boolean
  modelForAsset?(assetId: string): Model3DResource | undefined
  fluidPlaybackForAsset?(assetId: string): FluidPlaybackClip | undefined
  gasPlaybackForAsset?(assetId: string): GasPlaybackClip | undefined
  videoForLayer?(layerId: string, assetId: string): HTMLVideoElement | undefined
  readonly media?: MediaFrameBridge
  readonly fonts?: FontBindings
  readonly meshDeformations?: MeshDeformationBindings
  readonly particleFrames?: ParticleFrameBindings
}
/** Read a clip-specific element without accidentally falling back to a different
 * clip of the same URL in a managed map. Legacy Map callers remain supported. */
export function videoForLayer(assets: AssetElementMap, layerId: string, assetId: string): HTMLVideoElement | undefined {
  return assets.videoForLayer ? assets.videoForLayer(layerId, assetId) : assets.get(assetId) as HTMLVideoElement | undefined
}
