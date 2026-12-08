import type { Level, SceneEntity } from '@/lib/game/types'
import { createLayerSelection, retainLayerSelection, type LayerSelection } from '@/lib/selection/layerSelection'
import { selectOrderedItem } from '@/lib/selection/orderedSelection'

/** Scene selection belongs to one saved level, independently of the resource
 * shown in the Inspector. Camera, spawn and authored Actor selections are exclusive. */
export type GameSceneSelection =
  | { readonly levelId: string; readonly kind: 'camera'; readonly id: string }
  | { readonly levelId: string; readonly kind: 'spawn'; readonly id: string }
  | { readonly levelId: string; readonly kind: 'entity'; readonly actors: LayerSelection; readonly anchorId: string | null }

export interface GameActorSelectionModifiers {
  readonly range: boolean
  readonly additive: boolean
  /** Focused Actor when a keyboard range starts with no current selection. */
  readonly keyboardAnchor?: string
}

export const emptyGameActorSelection = createLayerSelection([])

/** Read the platform modifier intent used by Explorer and viewport surfaces. */
export function gameActorSelectionModifiers(event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): GameActorSelectionModifiers {
  return { range: event.shiftKey, additive: event.metaKey || event.ctrlKey }
}

/** Keep only the active level's live selection. Drop deleted IDs and stale
 * anchors before storing editor memory, so Undo does not revive old picks. */
export function retainGameSceneSelection(selection: GameSceneSelection | undefined, level: Level | undefined): GameSceneSelection | undefined {
  if (!selection || !level || selection.levelId !== level.id) return
  if (selection.kind === 'camera') return level.camera2d?.id === selection.id ? selection : undefined
  if (selection.kind === 'spawn') return level.spawns.some(spawn => spawn.id === selection.id) ? selection : undefined
  const ids = new Set(level.entities.map(entity => entity.id))
  const actors = retainLayerSelection(selection.actors, ids)
  if (!actors.primaryId) return
  const anchorId = selection.anchorId && ids.has(selection.anchorId) ? selection.anchorId : actors.primaryId
  return actors === selection.actors && anchorId === selection.anchorId ? selection : { ...selection, actors, anchorId }
}

/** Select Actors from a shared Explorer order. Direct selection also accepts
 * a just-created Actor whose owning source command has yet to render. */
export function selectGameSceneActor(levelId: string, previous: GameSceneSelection | undefined, order: readonly string[],
  id: string | undefined, modifiers?: GameActorSelectionModifiers): GameSceneSelection | undefined {
  if (!id) return
  if (!modifiers?.range && !modifiers?.additive) {
    if (previous?.levelId === levelId && previous.kind === 'entity' && previous.actors.primaryId === id
      && previous.actors.selectedIds.size === 1 && previous.anchorId === id) return previous
    return { kind: 'entity', levelId, actors: createLayerSelection([id], id), anchorId: id }
  }
  const current = previous?.kind === 'entity' && previous.levelId === levelId ? previous : undefined
  const { selection: actors, anchorId } = selectOrderedItem(current?.actors ?? emptyGameActorSelection,
    order, id, modifiers, current?.anchorId ?? modifiers.keyboardAnchor ?? null)
  return actors.primaryId ? { kind: 'entity', levelId, actors, anchorId } : undefined
}

/** Flatten the attachment forest in displayed order for both surfaces.
 * Missing parents are repairable root rows. Revisited IDs stop cyclic walks. */
export function gameActorRows(entities: readonly SceneEntity[]) {
  const ids = new Set(entities.map(entity => entity.id))
  const byParent = new Map<string | undefined, SceneEntity[]>()
  for (const entity of entities) {
    const parent = entity.parentId && ids.has(entity.parentId) ? entity.parentId : undefined
    const siblings = byParent.get(parent) ?? []
    siblings.push(entity)
    byParent.set(parent, siblings)
  }
  const rows: Array<{ entity: SceneEntity; depth: number }> = []
  const visited = new Set<string>()
  const append = (entity: SceneEntity, depth: number) => {
    if (visited.has(entity.id)) return
    visited.add(entity.id)
    rows.push({ entity, depth })
    for (const child of byParent.get(entity.id) ?? []) append(child, depth + 1)
  }
  for (const root of byParent.get(undefined) ?? []) append(root, 0)
  for (const entity of entities) append(entity, 0)
  return rows
}

/** One Library or Actor navigation into shared component defaults. */
export interface GameDefinitionInspection {
  readonly id: string
  readonly componentId?: string
  readonly returnToLibrary?: boolean
}

/** Keep the Inspector context during short visits to other editor modes. The
 * document ID prevents a reused level or component ID crossing projects. */
export interface GameInspectionMemory {
  readonly documentId: string
  readonly viewportView?: 'scene' | 'spatial' | 'preview'
  readonly selection?: GameSceneSelection
  readonly definition?: GameDefinitionInspection
  readonly component?: { levelId: string; entityId: string; id: string; role: string }
}
