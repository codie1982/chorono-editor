import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene, Timeline } from '../../types'
import { prepareModelObjectArray } from '../../model3d/modeling/object-tools/modelObjectArray'
import { copyModelObjects } from '../../model3d/modeling/object-tools/copyModelObjects'
import { copyModelTracks } from '../../model3d/modeling/object-tools/copyModelTracks'
import { MODEL_CONTENT_ROOT } from '../../model3d/animation/ModelContentAnimation'
import { remapPrimitiveChannel } from '../../model3d/animation/modelPrimitiveChannels'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import { editableModelOwner, makeModel3DContentCommand } from './Model3DContentCommand'
import { reserveCloneId } from '../../clone/reserveCloneId'
import { modelArrayFields } from '../../model3d/modeling/object-tools/modelArrayPattern'

/** Prepare a native Object Array for UI/MCP. The UI also supports grid and references. Reuses Copy's
 * payload/material/texture/key ownership, budgets and track remapping. IDs and
 * clips are allocated once and cached by this command across Redo. Linear
 * arrays preserve authored clips with one exact absolute-position offset.
 * Radial transform tracks require explicit baking (Euler/key mixing cannot
 * preserve arbitrary independent channel easing); other channels still copy.
 * Whole model/timeline CAS rejects stale plans, preserving unrelated layers. */
export function makeModelObjectArrayCommand(scene: ChronoScene, layerId: string, objectIds: readonly string[], settings: Readonly<Record<string, unknown>> = {}) {
  const { model: data, project } = editableModelOwner(scene, layerId)
  const plan = prepareModelObjectArray(data, objectIds, settings)
  if (!plan.newObjects) return null
  const map = Object.fromEntries(objectIds.map(id => [id, 'array_preview']))
  const assertTracks = (clips: readonly Timeline[], owner: string) => {
    if (plan.pattern.pattern !== 'radial' || plan.cloneMode === 'reference') return
    for (const clip of clips) for (const track of clip.tracks) {
      const path = parseTrackTarget(track.target)
      if (path?.entityType === 'layer' && path.entityId === owner && remapPrimitiveChannel(path.propertyPath, map) !== path.propertyPath
        && /\.(position|rotation)\.[xyz]$|\.scale$/.test(path.propertyPath) && track.keyframes.length) throw new Error('Bake the selected radial Array transform channels before copying. Linear Array preserves their authored keys.')
    }
  }
  if (!project) assertTracks(scene.timelines, layerId)
  assertTracks(data.animation?.clips ?? [], MODEL_CONTENT_ROOT)
  const reserved = new Set([...(data.modeling?.objects ?? []), ...(data.shapes?.objects ?? [])].map(object => object.id))
  const copies = plan.placements.map(placement => {
    const id = reserveCloneId(reserved, () => `array_${crypto.randomUUID().replaceAll('-', '')}`)
    const source = data.modeling!.objects.find(object => object.id === placement.sourceId)!, p = placement.position
    return { placement, id, ids: { [source.id]: id }, offset: { x: p.x - source.position.x, y: p.y - source.position.y, z: p.z - source.position.z } }
  })
  const base = makeModel3DContentCommand(scene, layerId, 'Array 3D objects', initial => {
    let result = initial
    for (const copy of copies) {
      result = copyModelObjects(result, [{ sourceId: copy.placement.sourceId, id: copy.id }], copy.offset, plan.cloneMode)
      result = { ...result, modeling: { ...result.modeling!, objects: result.modeling!.objects.map(object => object.id !== copy.id ? object : { ...object,
        name: `${data.modeling!.objects.find(source => source.id === copy.placement.sourceId)!.name.slice(0, 69)} Array ${copy.placement.index + 1}`, position: copy.placement.position, rotation: copy.placement.rotation, scale: copy.placement.scale }) },
        ...(plan.cloneMode === 'copy' && result.animation && { animation: { ...result.animation, clips: copyModelTracks(result.animation.clips, MODEL_CONTENT_ROOT, copy.ids, copy.offset) } }) }
    }
    return result
  })!
  const result = { createdObjectIds: copies.map(copy => copy.id) }
  if (project) return { ...base, result }
  let timelines = scene.timelines
  if (plan.cloneMode === 'copy') for (const copy of copies) timelines = copyModelTracks(timelines, layerId, copy.ids, copy.offset)
  return { ...base, result, execute(current: ChronoScene) {
    if (current.timelines !== scene.timelines) throw new Error('The array clip source changed. Prepare Array again.')
    return { ...base.execute(current), timelines }
  }, undo: (current: ChronoScene) => ({ ...base.undo(current), timelines: scene.timelines }) }
}

/** Native source-read-gated Array action; partial settings use documented
 * defaults, with exact validation shared by UI and M02 occurrence math. */
export function registerModel3DObjectArrayActions(registry: ActionRegistry): void {
  const fields = Object.fromEntries(modelArrayFields.map(field => [field.key, { type: field.kind === 'select' ? 'string' : field.kind, description: `${field.label}${'unit' in field ? ` in ${field.unit}` : ''}`,
    ...('options' in field ? { enum: field.options.map(option => option.value) } : {}) }]))
  registry.register({ id: 'model3d.arrayObjects', toolName: 'array_model3d_objects',
    description: 'Create independent native 3D objects in a linear/radial selection-group Array. Count includes source. Reuses Copy mesh/UV/material/texture/clip ownership. XYZ metres, world/local axes; radial axis/center, total arc and closed endpoint policy. One Undo, prepared stable IDs and atomic 16-object/source/key budgets. Radial transform keys require explicit baking; linear keys copy with offset. Fresh source read required.',
    parameters: { type: 'object', properties: { layerId: { type: 'string', description: 'Unlocked source Model3D layer ID or project 3D scene ID.' },
      objectIds: { type: 'array', minItems: 1, maxItems: 16, uniqueItems: true, items: { type: 'string' }, description: 'Selected native object IDs; the first supplies the local reference frame.' },
      settings: { type: 'object', additionalProperties: false, description: 'Partial Array parameters; omitted values retain the documented linear count3/stepX2m/world defaults. Count includes the source.',
        properties: { ...fields, space: { type: 'string', enum: ['world', 'local'], description: 'World frame at authored scene time, or first selected object local uniform TRS frame.' } } } }, required: ['layerId', 'objectIds'] },
    toCommand: (args: { layerId: string; objectIds: string[]; settings?: Readonly<Record<string, unknown>> }, scene) => makeModelObjectArrayCommand(scene, args.layerId, args.objectIds, args.settings),
  })
}
