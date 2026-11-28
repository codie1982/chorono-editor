/** Relative scalar influence. Geometry and bone transforms belong to each mode. */
export interface SkinInfluence { readonly boneId: string; readonly weight: number }

export type SkinBrushMode = 'add' | 'subtract' | 'replace' | 'smooth'

/** Scale unlocked influences into a supplied unit budget while retaining locked
 * entries exactly. Callers choose eligible influences and enforce their caps. */
export function scaleSkinInfluences(free: readonly SkinInfluence[], budget: number): SkinInfluence[] {
  const total = free.reduce((sum, item) => sum + item.weight, 0)
  return budget > 0 && total > 0 ? free.filter(item => item.weight > 0)
    .map(item => ({ boneId: item.boneId, weight: item.weight / total * budget })) : []
}

/** Blend neighbor influence vectors from a single immutable snapshot, as in
 * the Mesh2D brush. The adapter supplies neighbor IDs and a falloff-scaled
 * strength in [0,1]. Locked weights are copied without normalization. */
export function smoothSkinInfluences(weights: readonly SkinInfluence[], neighbors: readonly (readonly SkinInfluence[])[],
  strength: number, locked: ReadonlySet<string>): readonly SkinInfluence[] {
  if (!neighbors.length || !strength) return weights
  const values = new Map<string, number>()
  const fixed = weights.filter(item => locked.has(item.boneId))
  for (const item of weights) if (!locked.has(item.boneId)) values.set(item.boneId, item.weight * (1 - strength))
  for (const neighbor of neighbors) for (const item of neighbor) if (!locked.has(item.boneId)) {
    values.set(item.boneId, (values.get(item.boneId) ?? 0) + item.weight * strength / neighbors.length)
  }
  const budget = Math.max(0, 1 - fixed.reduce((sum, item) => sum + item.weight, 0))
  const free = scaleSkinInfluences(Array.from(values, ([boneId, weight]) => ({ boneId, weight })), budget)
  if (!free.length && fixed.length && budget > 1e-9) return weights
  return [...fixed, ...free]
}

/** Mesh2D brush arithmetic. Replace blends toward the specified value with
 * falloff, while Add/Subtract use the value as a falloff-scaled increment. */
export function skinBrushValue(mode: Exclude<SkinBrushMode, 'smooth'>, before: number, value: number, falloff: number): number {
  const delta = mode === 'replace' ? value - before : mode === 'add' ? value : -value
  return Math.max(0, Math.min(1, before + delta * falloff))
}
