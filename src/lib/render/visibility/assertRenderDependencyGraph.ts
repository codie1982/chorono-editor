import type { Layer } from '../../types'

/** Reject missing/cyclic render dependencies and bound duplicated render work
 * before the renderer acquires any surfaces. The graph covers structural
 * children, linked instances, repeaters and silhouette masks. */
export function assertRenderDependencyGraph(layers: readonly Layer[]): void {
  const byId = new Map(layers.map(layer => [layer.id, layer]))
  const children = new Map<string, string[]>()
  for (const layer of layers) if (layer.parentId) children.set(layer.parentId, [...(children.get(layer.parentId) ?? []), layer.id])
  const costs = new Map<string, number>()
  function renderCost(id: string, path = new Set<string>()): number {
    if (path.has(id) || path.size > 64) throw new Error('Cyclic or excessively deep render dependency')
    if (costs.has(id)) return costs.get(id)!
    const layer = byId.get(id)
    if (!layer) throw new Error(`Missing render source '${id}'`)
    const nextPath = new Set(path); nextPath.add(id)
    let cost = 1
    for (const child of children.get(id) ?? []) cost += renderCost(child, nextPath)
    if (layer.instanceOf) cost += renderCost(layer.instanceOf, nextPath)
    if (layer.repeater?.sourceLayerId) cost += Math.max(0, layer.repeater.count) * renderCost(layer.repeater.sourceLayerId, nextPath)
    for (const mask of layer.masks ?? []) cost += renderCost(mask.maskLayerId, nextPath)
    if (cost > 100000) throw new Error('Render workload limit exceeded')
    costs.set(id, cost)
    return cost
  }
  for (const layer of layers) renderCost(layer.id)
}
