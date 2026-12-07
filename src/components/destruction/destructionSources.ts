import { isFractureGeometrySourceCandidate } from '@/lib/fracture/FractureGeometryAuthoring'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { ChronoScene, Layer } from '@/lib/types'

type SourceAppearance = {
  readonly generationIndex: number
  readonly sourceName: string
}

/** Index applied regions for editor source selection. Manifest IDs identify
 * fragments, while the actual layer tree identifies their current groups.
 * Geometry, Timeline state and preview candidates are never read here. */
export function indexDestructionSources(scene: Pick<ChronoScene, 'layers' | 'physics'>) {
  const layers = new LayerIndex(scene.layers)
  const origins = new Map<string, SourceAppearance>()
  const scopedGroups = new Map<string, Layer[]>()
  const fragmentIds = new Set<string>()
  const consumedHiddenSourceIds = new Set<string>()
  for (const generation of scene.physics?.fractureGenerations ?? []) {
    if (generation.schemaVersion !== 2 || !generation.geometryAuthoring) continue
    const source = layers.get(generation.source.ownerId)
    if (source?.hidden) consumedHiddenSourceIds.add(source.id)
    const parent = generation.geometryAuthoring.lineage?.parentFragmentId
    const original = layers.get(parent ?? generation.source.ownerId)
    for (const fragment of generation.fragments) {
      const layer = layers.get(fragment.id)
      if (layer?.type !== 'mesh2d') continue
      origins.set(layer.id, {
        generationIndex: generation.generationIndex,
        sourceName: original?.name || original?.id || 'Source fragment',
      })
      const ancestors = Array.from(layers.ancestorIds([layer.id], false), id => layers.get(id))
      const eligible = isSelectableFragment(layer)
        && ancestors.every(ancestor => !!ancestor && isSelectableFragment(ancestor))
      if (eligible) fragmentIds.add(layer.id)
      for (const ancestor of ancestors) {
        if (ancestor?.type !== 'group') continue
        const group = scopedGroups.get(ancestor.id)
        if (!group) scopedGroups.set(ancestor.id, eligible ? [layer] : [])
        else if (eligible) group.push(layer)
      }
    }
  }
  const sources = scene.layers.filter(layer => isFractureGeometrySourceCandidate(layer)
    && !consumedHiddenSourceIds.has(layer.id))
  return { layers, sources, origins, scopedGroups, fragmentIds, consumedHiddenSourceIds }
}

/** Exclude unavailable layers and ancestors from direct and group picks. */
function isSelectableFragment(layer: Layer): boolean {
  return !layer.hidden && !layer.locked && !layer.frozen && !layer.instanceOf
}

/** Resolve the editor's selection into the current picker scope. A group
 * requires an explicit choice even when it has only one eligible fragment. */
export function destructionSourceScope(index: ReturnType<typeof indexDestructionSources>, selectedLayerId: string | null) {
  const groupSources = selectedLayerId ? index.scopedGroups.get(selectedLayerId) : undefined
  if (selectedLayerId && groupSources) {
    const group = index.layers.get(selectedLayerId)
    return { scopeId: selectedLayerId, groupName: group?.name || selectedLayerId, sources: groupSources, selectedSourceId: null,
      consumedHiddenSourceIds: index.consumedHiddenSourceIds }
  }
  const fragmentSelected = !!selectedLayerId && index.origins.has(selectedLayerId)
  return {
    scopeId: fragmentSelected ? selectedLayerId : null,
    groupName: undefined,
    sources: index.sources,
    selectedSourceId: selectedLayerId && index.sources.some(layer => layer.id === selectedLayerId) ? selectedLayerId : null,
    consumedHiddenSourceIds: index.consumedHiddenSourceIds,
  }
}
