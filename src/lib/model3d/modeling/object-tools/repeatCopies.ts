import type { Timeline } from '../../../types'
import { parseTrackTarget } from '../../../timeline/TrackTargetParser'
import { modelLimits } from '../../../resources/modelLimits'
import { reserveCloneId } from '../../../clone/reserveCloneId'
import { duplicateInstanceGroup, duplicateInstanceTracks } from '../../character/characterSource'
import { MODEL_CONTENT_ROOT } from '../../animation/ModelContentAnimation'
import type { Model3DData } from '../../types'
import type { ModelVector } from '../../content/types'
import { MAX_PRIMITIVE_OBJECTS } from '../poly/primitiveSource'
import { copyModelObjects, type ModelObjectCloneMode } from './copyModelObjects'
import { copyModelTracks } from './copyModelTracks'

export interface CopySteps {
  /** Additional occurrences per selected object, excluding originals. */
  count: number
  offset: ModelVector
  rotation: ModelVector
  scaleFactor: number
  cloneMode: ModelObjectCloneMode
}
export type CopyKind = 'native' | 'instance'
export const defaultCopySteps: CopySteps = {
  count: 1,
  offset: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scaleFactor: 1,
  cloneMode: 'copy',
}

/** Additional complete selection groups admitted by the source's active profile. */
export function copyCapacity(data: Model3DData, kind: CopyKind, width: number) {
  const slots =
    kind === 'instance'
      ? modelLimits.instances - Object.keys(data.content?.instances ?? { primary: true }).length
      : MAX_PRIMITIVE_OBJECTS - (data.modeling?.objects.length ?? 0) - (data.shapes?.objects.length ?? 0)
  return width > 0 ? Math.max(0, Math.floor(slots / width)) : 0
}

/** Local metres and authored XYZ degrees accumulate per occurrence, scale
 * compounds about each object's own origin. Never rotate the group offset. */
export function copyDelta(steps: CopySteps, n: number) {
  const vector = (v: ModelVector) => ({ x: n * v.x, y: n * v.y, z: n * v.z })
  return { position: vector(steps.offset), rotation: vector(steps.rotation), scale: steps.scaleFactor ** n }
}

/** Keep repeated groups readable even after manual changes to selection.
 * The suffix is display-only. Identity remains the immutable occurrence ID. */
function reserveName(proposed:string,used:Set<string>,limit:number) {
  const base=proposed.replace(/ (Copy|Reference)(?: \d+)? (Copy|Reference)$/,' $2')
  let name=base
  for(let i=2;used.has(name);i++){
    const suffix=' '+i
    name=base.slice(0,limit-suffix.length)+suffix
  }
  used.add(name)
  return name
}

/** Transform a copied source or absolute placement curve, leaving bone,
 * face and nested node channels untouched. Native position already moved. */
function placement<T extends { position: ModelVector; rotation: ModelVector; scale: number; name: string }>(
  o: T,
  d: ReturnType<typeof copyDelta>,
  native: boolean,
  names?: Set<string>,
): T {
  const add = (a: ModelVector, b: ModelVector) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
  return {
    ...o,
    name: names ? reserveName(o.name,names,native?80:120) : o.name,
    position: native ? o.position : add(o.position, d.position),
    rotation: add(o.rotation, d.rotation),
    scale: o.scale * d.scale,
  }
}

/** Only newly appended placement keys follow a step. Native position
 * curves were translated by copyModelTracks before this pass. */
function moveCopiedKeys<T extends Timeline>(
  input: T[],
  result: T[],
  delta: ReturnType<typeof copyDelta>,
  native: boolean,
): T[] {
  return result.map((clip, i) => ({
    ...clip,
    tracks: clip.tracks.map((track, j) => {
      if (j < input[i].tracks.length) return track
      const parsed = parseTrackTarget(track.target)
      const m =
        parsed?.entityType === 'layer' &&
        /^model3d\.(?:content\.instances|modeling\.objectsById)\.[^.]+\.(?:(position|rotation)\.([xyz])|scale)$/.exec(
          parsed.propertyPath,
        )
      if (!m || (native && m[1] === 'position')) return track
      const shift = m[1] ? delta[m[1] as 'position' | 'rotation'][m[2] as keyof ModelVector] : 0
      return {
        ...track,
        keyframes: track.keyframes.map((key) => ({
          ...key,
          value:
            typeof key.value === 'number' ? (m[1] ? key.value + shift : key.value * delta.scale) : key.value,
        })),
      }
    }),
  }))
}

/** Prepare the imported Shift-drag at zero offset once. Pointer samples
 * only change placement and absolute keys. No new UUIDs during a drag. */
export function prepareInstanceDrag(source: Model3DData, clips: Timeline[], owner: string, id: string) {
  const copy = repeatCopies(source, clips, owner, 'instance', [id], defaultCopySteps)
  const target = copy.last[0],
    original = copy.data,
    content = original.content!
  return {
    result: { createdObjectIds: copy.createdObjectIds },
    place(offset: ModelVector) {
      const delta = copyDelta({ ...defaultCopySteps, offset }, 1)
      const data = {
        ...original,
        content: {
          ...content,
          instances: {
            ...content.instances,
            [target]: placement(content.instances[target], delta, false),
          },
        },
      }
      if (source.animation && original.animation)
        data.animation = {
          ...original.animation,
          clips: moveCopiedKeys(source.animation.clips, original.animation.clips, delta, false),
        }
      return { data, timelines: moveCopiedKeys(clips, copy.timelines, delta, false) }
    },
  }
}

/** Prepare all copies against immutable sources. Validation and allocation are
 * bounded before committing a single change. The returned last group becomes
 * the continuation selection. Asset buffers stay shared, per-instance edits
 * and clip keys are independent, and selection order stays deterministic. */
export function repeatCopies(
  source: Model3DData,
  clips: Timeline[],
  owner: string,
  kind: CopyKind,
  ids: readonly string[],
  steps: CopySteps,
) {
  const native = kind === 'native'
  const valid = (v: ModelVector) =>
    v &&
    Object.keys(v).sort().join(',') === 'x,y,z' &&
    Object.values(v).every((x) => Number.isFinite(x) && Math.abs(x) <= 1e5)
  if (
    !['native', 'instance'].includes(kind) ||
    !Array.isArray(ids) ||
    !ids.length ||
    ids.some((id) => typeof id !== 'string' || !id) ||
    new Set(ids).size !== ids.length ||
    !Number.isInteger(steps.count) ||
    steps.count < 1 ||
    steps.count > copyCapacity(source, kind, ids.length)
  )
    throw Error('Select distinct objects and reduce the copy count to fit available slots.')
  if (
    !valid(steps.rotation) ||
    !valid(steps.offset) ||
    !Number.isFinite(steps.scaleFactor) ||
    steps.scaleFactor <= 0 ||
    (steps.cloneMode !== 'copy' && (!native || steps.cloneMode !== 'reference'))
  )
    throw Error('Invalid copy mode, rotation, offset or scale.')
  if (!native)
    for (const id of ids) {
      const item = source.content?.instances[id]
      if (!item || !Object.hasOwn(source.content!.instances, id) || item.frozen || item.visible === false)
        throw Error('Show and unfreeze the selected model.')
    }
  let data = source,
    timelines = clips
  const objects = source.modeling?.objects ?? [],
    shapes = source.shapes?.objects ?? []
  const used = new Set(
    [...objects, ...shapes].map((o) => o.id).concat(Object.keys(source.content?.instances ?? {})),
  )
  const names=new Set([...objects,...shapes,...Object.values(source.content?.instances??{})].map(o=>o.name))
  const createdObjectIds: string[] = []
  for (let n = 1; n <= steps.count; n++) {
    const delta = copyDelta(steps, n)
    const pairs = ids.map((sourceId) => ({
      sourceId,
      id: reserveCloneId(used, () => (native ? 'copy_' : 'part_') + crypto.randomUUID().replaceAll('-', '')),
    }))
    const fresh = new Set(pairs.map((p) => p.id))
    const mapping = Object.fromEntries(pairs.map((p) => [p.sourceId, p.id]))
    createdObjectIds.push(...Array.from(fresh))
    if (native) {
      data = copyModelObjects(data, pairs, delta.position, steps.cloneMode)
      if (data.modeling)
        data = {
          ...data,
          modeling: {
            ...data.modeling,
            objects: data.modeling.objects.map((o) => (fresh.has(o.id) ? placement(o, delta, true, names) : o)),
          },
        }
      if (data.shapes)
        data = {
          ...data,
          shapes: {
            ...data.shapes,
            objects: data.shapes.objects.map((o) => (fresh.has(o.id) ? placement(o, delta, true, names) : o)),
          },
        }
    } else {
      data = duplicateInstanceGroup(data, mapping)
      const instances = { ...data.content!.instances }
      for (const { id } of pairs) instances[id] = placement(instances[id], delta, false, names)
      data = { ...data, content: { ...data.content!, instances } }
    }
    const copyClips = <T extends Timeline>(input: T[], layer: string): T[] => {
      if (steps.cloneMode === 'reference') return input
      const result = native
        ? copyModelTracks(input, layer, mapping, delta.position)
        : pairs.reduce((c, p) => duplicateInstanceTracks(c, layer, p.sourceId, p.id), input)
      return moveCopiedKeys(input, result, delta, native)
    }
    if (data.animation)
      data = {
        ...data,
        animation: { ...data.animation, clips: copyClips(data.animation.clips, MODEL_CONTENT_ROOT) },
      }
    timelines = copyClips(timelines, owner)
  }
  return { data, timelines, createdObjectIds, last: createdObjectIds.slice(-ids.length) }
}
