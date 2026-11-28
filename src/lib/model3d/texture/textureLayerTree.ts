import type { MaterialTexturePortId } from '../material/materialGraph'
import type { TextureLayer } from './textureLayerSource'

export const MAX_TEXTURE_GROUP_DEPTH = 4

/** Index siblings in bottom-to-top source order. The empty parent denotes the
 * Texture Set root. The caller supplies an admitted tree or validates before
 * recursive traversal. No layer or sibling array in the source is mutated. */
export function textureLayerChildren(layers: readonly TextureLayer[]): ReadonlyMap<string | undefined, readonly TextureLayer[]> {
  const children = new Map<string | undefined, TextureLayer[]>()
  for (const layer of layers) {
    const siblings = children.get(layer.parentId) ?? []
    if (!children.has(layer.parentId)) children.set(layer.parentId, siblings)
    siblings.push(layer)
  }
  return children
}

/** Flatten evaluated output order. Group outputs become available after their
 * children; top-level and sibling order match the source stack. */
export function textureLayerEvaluationOrder(layers: readonly TextureLayer[]): readonly TextureLayer[] {
  const children = textureLayerChildren(layers)
  const ordered: TextureLayer[] = []
  const visit = (parentId?: string) => {
    for (const layer of children.get(parentId) ?? []) {
      if (layer.kind === 'group') visit(layer.id)
      ordered.push(layer)
    }
  }
  visit()
  return ordered
}

/** Reject invalid parents, excessive nesting and unordered mask dependencies
 * before either the compositor or the editor traverses a portable layer tree. */
export function assertTextureLayerTree(layers: readonly TextureLayer[]): void {
  const byId = new Map(layers.map(layer => [layer.id, layer]))
  for (const layer of layers) {
    let parentId = layer.parentId, depth = 0
    while (parentId !== undefined) {
      const parent = byId.get(parentId)
      if (parent?.kind !== 'group' || parent.port !== layer.port) throw new Error('Texture layer parent must be a group in the same channel.')
      if (++depth > MAX_TEXTURE_GROUP_DEPTH || parent.id === layer.id) throw new Error('Texture layer groups cannot cycle or exceed four levels.')
      parentId = parent.parentId
    }
  }
  const evaluated = new Set<string>()
  for (const layer of textureLayerEvaluationOrder(layers)) {
    const source = layer.mask?.source
    if (source?.kind === 'anchor' && (!evaluated.has(source.layerId) || byId.get(source.layerId)?.port !== layer.port))
      throw new Error(`Mask on "${layer.name}" requires an earlier anchor output in the same channel.`)
    evaluated.add(layer.id)
  }
}

/** Find an effective leaf source. Hidden groups suppress their complete
 * subtree, while an empty group does not replace an existing material map. */
export function textureLayersHaveContent(layers: readonly TextureLayer[], port: MaterialTexturePortId): boolean {
  const children = textureLayerChildren(layers.filter(layer => layer.port === port))
  const enabled = (parentId?: string): boolean => (children.get(parentId) ?? []).some(layer =>
    layer.enabled && layer.opacity > 0 && (layer.kind === 'group' ? enabled(layer.id) : layer.kind === 'fill' || layer.strokes.length > 0))
  return enabled()
}

/** Move a layer to the top of its new sibling list. Its subtree retains the
 * original IDs. Validation at commit rejects cycles or anchor order changes. */
export function reparentTextureLayer(layers: readonly TextureLayer[], active: TextureLayer, parentId?: string): readonly TextureLayer[] {
  if (active.parentId === parentId) return layers
  return [...layers.filter(layer => layer.id !== active.id), { ...active, parentId }]
}

/** Remove one layer. A group's children occupy the former group position.
 * Dependent masks keep their effects and replace the removed source with zero. */
export function removeTextureLayer(layers: readonly TextureLayer[], active: TextureLayer): readonly TextureLayer[] {
  const children = layers.filter(layer => layer.parentId === active.id)
  return layers.flatMap(layer => {
    if (layer.id === active.id) return children.map(child => ({ ...child, parentId: active.parentId,
      mask: clearedTextureAnchor(child, active.id) }))
    if (layer.parentId === active.id) return []
    const mask = clearedTextureAnchor(layer, active.id)
    return [mask === layer.mask ? layer : { ...layer, mask }]
  })
}

/** Keep ordered mask effects when a source becomes unavailable through deletion. */
function clearedTextureAnchor(layer: TextureLayer, removedId: string): TextureLayer['mask'] {
  const mask = layer.mask
  return mask?.source.kind === 'anchor' && mask.source.layerId === removedId
    ? { ...mask, source: { kind: 'paint', value: 0, strokes: [] } } : mask
}
