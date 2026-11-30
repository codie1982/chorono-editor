import type { Layer } from '../types'
import { getLayerValue, type OverrideMap } from '../evaluator'
import type { LayerLookup } from '../scene/LayerIndex'
import { DEPTH25D_LIMIT } from './validation'

/** Finite runtime depth sampling. Procedural overshoot clamps to the same
 * portable pixel range as literal controls; source/keys are never rewritten. */
export function sampleDepth25DZ(layer: Layer, overrides: OverrideMap): number {
  return sampleSpatialScalar(layer,overrides,'depth25d.z',layer.depth25d?.z??0)
}

/** Add inherited Z with a borrowed frame-local memo. XY scale does not scale Z.
 * Missing parents truncate; cycles throw. Caller owns memo/index/override lifetime. */
export function accumulatedDepth25D(layer: Layer, index: LayerLookup, overrides: OverrideMap, memo = new Map<string, number>()): number {
  const chain: Layer[] = [], visited = new Set<string>()
  let item: Layer | undefined = layer
  while (item && !memo.has(item.id)) {
    if (visited.has(item.id)) throw new Error('Cyclic hierarchy cannot be projected in 2.5D.')
    visited.add(item.id); chain.push(item)
    item = item.parentId ? index.get(item.parentId) : undefined
  }
  let z = item ? memo.get(item.id)! : 0
  for (let i = chain.length - 1; i >= 0; i--) {
    z += sampleDepth25DZ(chain[i], overrides); memo.set(chain[i].id, z)
  }
  return memo.get(layer.id)!
}

/** Sample one admitted spatial scalar in px/degrees. Runtime overshoot clamps
 * to the portable bound; nonfinite overrides use the finite source fallback.
 * No value is persisted and no animation/key ownership changes. */
export function sampleSpatialScalar(layer:Layer,overrides:OverrideMap,path:string,fallback:number):number {
  return Math.max(-DEPTH25D_LIMIT,Math.min(DEPTH25D_LIMIT,getLayerValue(overrides,layer.id,path,fallback)))
}
