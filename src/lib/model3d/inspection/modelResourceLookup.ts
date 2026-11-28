import type { AssetElementMap } from '../../asset/visual/AssetElementMap'
import type { ModelResourceLookup } from './types'

/** Adapt an editor or output media snapshot without retaining an independent
 * lease. Replacing the snapshot replaces both model and image lookups. */
export function modelResourceLookup(assets: AssetElementMap): ModelResourceLookup {
  return Object.assign((id: string) => assets.modelForAsset?.(id), {
    requireTextureImages: assets.finalOutput === true,
    imageForAsset(id: string) {
      const value = assets.get(id)
      return value && 'naturalWidth' in value ? value : undefined
    },
  })
}
