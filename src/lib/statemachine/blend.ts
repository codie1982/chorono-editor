// ── SM Override Blending (BL-09) ────────────────────────────────────────────
// Cross-fade between two timelines' evaluated outputs during a state
// transition. Both OverrideMaps contain typed values; we interpolate each
// property the two states share so e.g. a layer's colour/position glides from
// the "summer" value to the "winter" value with no opacity ghosting.
//
// alpha = 0 → fully `from`,  alpha = 1 → fully `to`.

import type { OverrideMap } from '../evaluator'
import type { AnimatableValue } from '../types'
import { interpolateAnimatableValues } from '../animation/typedValues'

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)

/**
 * Weighted blend of two override maps.
 *  • key in BOTH  → linear interpolate (property interpolation, no ghost)
 *  • key only in `to`   → starts at its own value
 *  • key only in `from` → kept as-is; there is no target to fade toward, so it
 *    lingers until the blend completes and the runtime drops the `from`
 *    timeline entirely.
 * A caller that supplies a resting value uses it for missing channels on
 * either side. This lets an authored clip fade to/from the pose beneath it.
 */
export function blendOverrides(from: OverrideMap, to: OverrideMap, alpha: number,
  restingValue?: (key: string) => AnimatableValue | undefined): OverrideMap {
  const a = clamp01(alpha)
  // Fast paths at the extremes avoid allocating/looping mid-transition.
  if (a <= 0) return from
  if (a >= 1) return to

  const out: OverrideMap = new Map(from)
  if (restingValue) from.forEach((fromVal, key) => {
    if (to.has(key)) return
    const rest = restingValue(key)
    if (rest !== undefined) out.set(key, interpolateAnimatableValues(fromVal, rest, a, key))
  })
  to.forEach((toVal, key) => {
    const fromVal = from.get(key) ?? restingValue?.(key)
    out.set(key, fromVal === undefined ? toVal : interpolateAnimatableValues(fromVal, toVal, a, key))
  })
  return out
}
