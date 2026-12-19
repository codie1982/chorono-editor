export interface OptimizeTarget {
  mode: 'percent' | 'count'
  target: number
  error: number
}

/** M14 keeps a percentage of triangles. Round up to avoid eliminating
 * the last face. Count targets are integral and never implicitly clamped. */
export function targetTriangles({ mode, target, error }: OptimizeTarget, total: number) {
  if (!Number.isFinite(error) || error < 0 || !Number.isFinite(target) || target <= 0 ||
      (mode === 'count' ? !Number.isSafeInteger(target) || target > total : mode !== 'percent' || target > 100))
    throw new Error('Mesh Optimize requires 1…N triangles or (0,100] percent remaining and a nonnegative relative error.')
  return mode === 'count' ? target : Math.ceil(total * target / 100)
}

export const defaultOptimize: OptimizeTarget = { mode: 'percent', target: 50, error: .04 }

/** Report real counts. Relative errors are backend metrics, not distances. */
export function optimizeReport(before: number, after: number, target: number, error: number, bytes: number) {
  return { before, after, target, error, bytes, stop: before === target ? 'identity' : after > target ? 'constraints or error limit' : 'target' }
}
