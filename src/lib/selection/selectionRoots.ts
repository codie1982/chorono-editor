import type { Layer } from '../types'

interface SelectionNode {
  readonly id: string
  readonly parentId?: string
}

export type SelectionRootResult<Node extends SelectionNode = Layer> = { ok: false; reason: string; layerId?: string } | {
  ok: true
  readonly roots: readonly Node[]
  /** Nearest parent first; borrowed records from this same source snapshot. */
  readonly ancestors: ReadonlyMap<string, readonly Node[]>
}

/** Resolve independent selected roots in authored scene order. A selected
 * descendant inherits its selected ancestor's edit and is never moved twice.
 * Missing selected IDs/parents, cycles and chains beyond 64 ancestors return a
 * diagnostic rather than repairing topology. Locks, visibility and transform
 * editability are deliberately separate consumers' policies: a locked object
 * can still be measured. Use a snapshot lookup when one already exists.
 * No inputs mutate; returned records borrow the scene. The default lookup
 * retains the first authored record for malformed duplicate IDs.
 */
export function resolveSelectionRoots<Node extends SelectionNode>(nodes: readonly Node[], ids: Iterable<string>,
  index?: { get(id: string): Node | undefined }, nodeLabel = 'layer'): SelectionRootResult<Node> {
  if (!index) {
    const byId = new Map<string, Node>()
    for (const node of nodes) if (!byId.has(node.id)) byId.set(node.id, node)
    index = byId
  }
  const selected = new Set(ids), ancestors = new Map<string, readonly Node[]>()
  for (const id of Array.from(selected)) {
    const node = index.get(id)
    if (!node) return { ok: false, reason: `Selected ${nodeLabel} no longer exists.`, layerId: id }
    const chain: Node[] = [], visited = new Set([id])
    let parentId = node.parentId
    while (parentId) {
      if (visited.has(parentId) || chain.length >= 64) return { ok: false, reason: 'Cyclic or excessively deep parent hierarchy.', layerId: id }
      visited.add(parentId)
      const parent = index.get(parentId)
      if (!parent) return { ok: false, reason: `Selected ${nodeLabel} references a missing parent.`, layerId: id }
      chain.push(parent); parentId = parent.parentId
    }
    ancestors.set(id, chain)
  }
  return { ok: true, ancestors, roots: nodes.filter(node => selected.has(node.id)
    && !ancestors.get(node.id)!.some(parent => selected.has(parent.id))) }
}
