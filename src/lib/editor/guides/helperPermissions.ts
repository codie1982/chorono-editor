import type { ChronoScene } from '../../types'
import type { ViewportHelper } from '../../geometry/guides/ViewportMeasurement'
import { upstream } from '../../geometry/guides/helperLinks'
import { lineMeasures } from '../../geometry/guides/measurementGeometry'

/** Read authored helper references, including disabled particle bindings and
 * saved bake/fragment recipes. Only scene source records carry ownership.
 * Never treat arbitrary strings, labels or unrelated layer IDs as references. */
export function usedHelpers(scene: ChronoScene): Set<string> {
  const used = new Set<string>()
  const seen = new WeakSet<object>()
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object' || seen.has(node) || ArrayBuffer.isView(node)) return
    seen.add(node)
    if (Array.isArray(node)) { node.forEach(visit); return }
    const data = node as Record<string, unknown>
    if (data.sourceKind === 'helper' && typeof data.objectId === 'string') used.add(data.objectId)
    for (const [field, value] of Object.entries(data)) {
      if (/helperId$/i.test(field) && typeof value === 'string') used.add(value)
      else if (/helperIds$/i.test(field) && Array.isArray(value)) value.forEach(id => { if (typeof id === 'string') used.add(id) })
      else visit(value)
    }
  }
  visit(scene.physics)
  for (const row of scene.editorGuides?.helpers ?? []) if (row.link) upstream(row.link).forEach(id => used.add(id))
  for (const layer of scene.layers) visit(layer.particleEmitter?.simulation)
  return used
}

/** Enforce the same immutable lock and ownership checks for UI, MCP and
 * grouped source commands. A locked row may only toggle hide or lock.
 * Checking at construction and execution rejects newly created references. */
export function guardHelperChanges(scene: ChronoScene, next: readonly ViewportHelper[]) {
  const byId = new Map(next.map(row => [row.id, row]))
  let used: Set<string> | undefined
  for (const row of scene.editorGuides?.helpers ?? []) {
    const after = byId.get(row.id)
    if (row.lengthLocked && after &&
        Math.abs(lineMeasures(row.points[0],row.points[1]).length - lineMeasures(after.points[0],after.points[1]).length) > 1e-7)
      throw new Error('Release the length lock before changing this measurement.')
    if (row.locked) {
      const { locked: _locked, hidden: _hidden, ...before } = row
      const { locked: _wasLocked, hidden: _wasHidden, ...value } = after ?? {}
      if (!after || JSON.stringify(before) !== JSON.stringify(value)) throw new Error('Unlock this viewport helper before editing or deleting it.')
    }
    if (!after && (used ??= usedHelpers(scene)).has(row.id))
      throw new Error('This helper is referenced by physics, a saved bake or particles. Remove its bindings first.')
  }
}
