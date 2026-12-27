import {
  prepareInstanceDrag,
  repeatCopies,
  defaultCopySteps,
  type CopySteps,
  type CopyKind,
} from '../../model3d/modeling/object-tools/repeatCopies'
import { withModelContent } from '../../model3d/content/modelContent'
import type { ModelInventory } from '../../model3d/content/types'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import type { ModelVector } from '../../model3d/content/types'
import {
  copyModelObjects,
  type ModelObjectCloneMode,
} from '../../model3d/modeling/object-tools/copyModelObjects'
import { copyModelTracks } from '../../model3d/modeling/object-tools/copyModelTracks'
import { MODEL_CONTENT_ROOT } from '../../model3d/animation/ModelContentAnimation'
import { editableModelOwner, makeModel3DContentCommand } from './Model3DContentCommand'
import { reserveCloneId } from '../../clone/reserveCloneId'

/** Prepare native Copy once for both UI and MCP. The generic 2D copy payload,
 * target parser and key allocator are shared; no synthetic Layer or Vec2 cast
 * wraps a native object. Static mesh/Shape source, authored mesh private tracks and texture
 * assignments commit together. Whole-source/time edits invalidate preparation;
 * unrelated current layers remain untouched. Reference mode creates a linked
 * occurrence with independent placement and no duplicate authored tracks. */
export function makeModelObjectCopyCommand(
  scene: ChronoScene,
  layerId: string,
  objectIds: readonly string[],
  offset: ModelVector = { x: 0, y: 0, z: 0 },
  mode: ModelObjectCloneMode = 'copy',
) {
  return prepareModelObjectCopy(scene, layerId, objectIds, mode).command(offset)
}

/** Reserve occurrence IDs once against this committed snapshot. Each command
 * can preview or commit a different scene-local metre offset using the same
 * IDs and whole-source conflict checks. No IDs enter the scene on cancel. */
export function prepareModelObjectCopy(
  scene: ChronoScene,
  layerId: string,
  objectIds: readonly string[],
  mode: ModelObjectCloneMode = 'copy',
) {
  if (mode !== 'copy' && mode !== 'reference') throw new Error('Unknown 3D clone mode.')
  if (
    !Array.isArray(objectIds) ||
    !objectIds.length ||
    objectIds.length > 15 ||
    objectIds.some((id) => typeof id !== 'string') ||
    new Set(objectIds).size !== objectIds.length
  )
    throw new Error('Select 1–15 different native objects to copy.')
  const { model: source, project } = editableModelOwner(scene, layerId)
  const reserved = new Set(
    [...(source?.modeling?.objects ?? []), ...(source?.shapes?.objects ?? [])].map((object) => object.id),
  )
  const copies = objectIds.map((sourceId) => ({
    sourceId,
    id: reserveCloneId(reserved, () => `copy_${crypto.randomUUID().replaceAll('-', '')}`),
  }))
  const ids = Object.fromEntries(copies.map((copy) => [copy.sourceId, copy.id]))
  const result = { createdObjectIds: copies.map((copy) => copy.id) }
  const command = (offset: ModelVector) => {
    const base = makeModel3DContentCommand(
      scene,
      layerId,
      mode === 'reference' ? 'Reference Clone 3D objects' : 'Duplicate 3D objects',
      (data) => {
        const result = copyModelObjects(data, copies, offset, mode)
        return mode === 'copy' && data.animation
          ? {
              ...result,
              animation: {
                ...data.animation,
                clips: copyModelTracks(data.animation.clips, MODEL_CONTENT_ROOT, ids, offset),
              },
            }
          : result
      },
    )!
    if (mode === 'reference' || project) return { ...base, result }
    const timelines = copyModelTracks(scene.timelines, layerId, ids, offset)
    return {
      ...base,
      result,
      execute(current: ChronoScene) {
        if (current.timelines !== scene.timelines)
          throw new Error('The model clip source changed. Prepare Copy again.')
        const next = base.execute(current)
        return { ...next, timelines }
      },
      undo(current: ChronoScene) {
        return { ...base.undo(current), timelines: scene.timelines }
      },
    }
  }
  return { command, result }
}

/** Prepare the entire sequence before publishing. The draft can promote a
 * legacy primary GLB using its loader inventory. Remote clients address
 * only revision-bound content. Replaying a command reuses every ID. */
export function makeRepeatCopiesCommand(
  scene: ChronoScene,
  layerId: string,
  kind: CopyKind,
  ids: readonly string[],
  steps: CopySteps,
  inventory?: ModelInventory,
) {
  const { model, project } = editableModelOwner(scene, layerId)
  const data = kind === 'instance' && inventory ? withModelContent(model, inventory) : model
  const {
    data: next,
    timelines,
    createdObjectIds,
    last,
  } = repeatCopies(data, project ? [] : scene.timelines, layerId, kind, ids, steps)
  return commitCopies(scene, layerId, next, timelines, { createdObjectIds, last })
}

/** Drag one complete imported model on a stable command snapshot. */
export function prepareInstanceCopy(
  scene: ChronoScene,
  layerId: string,
  id: string,
  inventory?: ModelInventory,
) {
  const { model, project } = editableModelOwner(scene, layerId)
  const copy = prepareInstanceDrag(
    inventory ? withModelContent(model, inventory) : model,
    project ? [] : scene.timelines,
    layerId,
    id,
  )
  return {
    result: copy.result,
    command(offset: ModelVector) {
      const { data, timelines } = copy.place(offset)
      return commitCopies(scene, layerId, data, timelines, copy.result)
    },
  }
}

/** Keep placement and private timeline ownership in one Undo entry. */
function commitCopies<T>(
  scene: ChronoScene,
  layerId: string,
  next: ReturnType<typeof repeatCopies>['data'],
  timelines: ChronoScene['timelines'],
  result: T,
) {
  const { project } = editableModelOwner(scene, layerId)
  const base = makeModel3DContentCommand(scene, layerId, 'Clone 3D selection', () => next)!
  if (project) return { ...base, result }
  return {
    ...base,
    result,
    execute(current: ChronoScene) {
      if (current.timelines !== scene.timelines)
        throw Error('The copy source changed. Read the selection again.')
      return { ...base.execute(current), timelines }
    },
    undo(current: ChronoScene) {
      return { ...base.undo(current), timelines: scene.timelines }
    },
  }
}

/** Repeated local placements share the same transaction for MCP and the editor. */
export function registerModel3DObjectCopyActions(registry: ActionRegistry): void {
  registry.register({
    id: 'model3d.copyObjects',
    toolName: 'duplicate_model3d_objects',
    description:
      'Repeat selected native objects or whole imported models in one undoable command. Each group steps in metres, Euler degrees and uniform scale. Independent copies retain rig, materials and private keys. Reference mode links native mesh geometry only.',
    parameters: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Unlocked source Model3D layer ID or project 3D scene ID.' },
        sourceKind: {
          type: 'string',
          enum: ['native', 'instance'],
          description: 'Native object IDs by default. Instance IDs duplicate the entire imported model.',
        },
        count: {
          type: 'integer',
          minimum: 1,
          maximum: 47,
          description: 'Additional groups, excluding originals. Subject to active profile.',
        },
        scaleFactor: {
          type: 'number',
          exclusiveMinimum: 0,
          description: 'Positive uniform scale multiplier per copy.',
        },
        rotation: {
          type: 'object',
          additionalProperties: false,
          properties: Object.fromEntries(
            ['x', 'y', 'z'].map((axis) => [axis, { type: 'number' as const, minimum: -1e5, maximum: 1e5, description: 'Local '+axis.toUpperCase()+' rotation step in degrees.' }]),
          ),
          required: ['x', 'y', 'z'],
          description: 'Local Euler step in degrees.',
        },
        objectIds: {
          type: 'array',
          minItems: 1,
          maxItems: 47,
          uniqueItems: true,
          items: { type: 'string' },
          description: 'Distinct native IDs or content instance IDs from the latest source read.',
        },
        cloneMode: {
          type: 'string',
          enum: ['copy', 'reference'],
          description:
            'Independent copy by default. Reference keeps a native mesh link and independent placement.',
        },
        offset: {
          type: 'object',
          additionalProperties: false,
          properties: Object.fromEntries(
            ['x', 'y', 'z'].map((axis) => [
              axis,
              {
                type: 'number' as const,
                minimum: -1e5,
                maximum: 1e5,
                description: 'Scene-local metre offset.',
              },
            ]),
          ),
          required: ['x', 'y', 'z'],
          description: 'Default zero: duplicate in place, then move the selected copies.',
        },
      },
      required: ['layerId', 'objectIds'],
    },
    toCommand: (
      args: { layerId: string; objectIds: string[]; sourceKind?: CopyKind } & Partial<CopySteps>,
      scene,
    ) =>
      makeRepeatCopiesCommand(scene, args.layerId, args.sourceKind ?? 'native', args.objectIds, {
        ...defaultCopySteps,
        ...args,
      }),
  })
}
