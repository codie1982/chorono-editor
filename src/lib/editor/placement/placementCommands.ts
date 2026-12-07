import type { ChronoScene } from '../../types'
import type { CloneForestOptions } from '../../clone/CloneForestTypes'
import { buildArraySettings, type FlatArrayParams } from '../../array/buildArraySettings'
import { defaultLinearArraySettings } from '../../array/ArrayTypes'
import type { MirrorAxis } from '../../array/ArrayForestTypes'
import { prepareCloneForest } from '../commands-clone-forest'
import { countArrayInstances } from '../../array/ArrayTransformResolver'
import { assertCloneBudget } from '../../clone/CloneWorkload'
import { makeArrayCmd } from '../commands-clone'
import { prepareArrayForest } from '../commands-array-forest'

export interface PlacementTiming { timeMs?: number; timelineIds?: readonly string[]; duplicateAnimation?: boolean }
export type MirrorOrigin = Omit<MirrorAxis, 'movement'>

/** Clone each normalized root using the same per-copy offsets as the desktop
 * Clone tool. Offsets are parent-local pixels; nested selections clone once. */
export function clonePlacedLayers(scene: ChronoScene,
  options: CloneForestOptions & { offsetX?: number; offsetY?: number }) {
  const prepared = prepareCloneForest(scene, options)
  const { offsetX: x = 20, offsetY: y = 20 } = options
  return prepared.atOffsets(Object.fromEntries(prepared.sourceRootIds.map(id => [id, { x, y }])))
}

/** Prepare an editable array at composition time. An array containing only
 * its original is a valid no-op for API callers. New copies retain their
 * authored parent-space tracks and use the editor's normal workload limits. */
export function arrayPlacedLayers(scene: ChronoScene, sourceIds: readonly string[], layout: FlatArrayParams, timing: PlacementTiming & { legacySingle?: boolean }) {
  if (!['linear', 'grid', 'radial', 'path'].includes(layout.pattern)) throw new Error('Unknown array pattern.')
  if (layout.pattern === 'path' && !layout.pathLayerId) throw new Error('Path array requires pathLayerId.')
  const settings = buildArraySettings(layout)
  if (timing.duplicateAnimation !== undefined) settings.duplicateAnimation = timing.duplicateAnimation
  // Single-source APIs historically copy keys unshifted. Keep that behavior
  // for original layouts; Path needs the native composition-space solver.
  if (timing.legacySingle && layout.pattern !== 'path' && timing.timeMs === undefined &&
      timing.duplicateAnimation === undefined && layout.duplicateAnimation === undefined && layout.space === undefined &&
      layout.transformMode === undefined && layout.sourcePolicy === undefined && layout.timeOffsetMs === undefined &&
      layout.rotationOffsetDeg === undefined && layout.stagger === undefined) {
    const source = scene.layers.find(layer => layer.id === sourceIds[0])
    if (!source) throw new Error('Array source layer not found.')
    const timeline = scene.timelines.find(item => item.id === timing.timelineIds?.[0]) ?? null
    assertCloneBudget(scene, source.id, countArrayInstances(settings))
    return makeArrayCmd({ source, settings, timeline, allLayers: scene.layers })
  }
  const plan = prepareArrayForest(scene, { sourceIds, settings, timeMs: timing.timeMs ?? 0, timelineIds: timing.timelineIds })
  return plan.summary.newOccurrences ? plan.buildCommand() : null
}

/** Copy a selected forest once for each independent world-space origin.
 * The reflected coordinate is determined by the axis. Translation, negative
 * scale and parent transforms are preserved by native Placement groups. */
export function mirrorPlacedLayers(scene: ChronoScene, sourceIds: readonly string[], axes: readonly MirrorOrigin[], timing: PlacementTiming) {
  const settings = defaultLinearArraySettings()
  settings.duplicateAnimation = timing.duplicateAnimation ?? true
  return prepareArrayForest(scene, { sourceIds, timeMs: timing.timeMs ?? 0, timelineIds: timing.timelineIds, settings,
    mirrorAxes: axes.map(({ x, y, axis }) => ({ x, y, axis, movement: 'both' })) }).buildCommand()
}
