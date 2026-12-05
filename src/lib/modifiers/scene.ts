import type { AnimatableValue, ChronoScene, Layer } from '../types'
import type { ModifierGeometry, GeometryModifierStackData } from './geometryTypes'
import { geometryModifierRegistry } from './builtins'
import { canonicalJson } from '../hash/CanonicalRecordHash'
import { ModifierStackService } from './ModifierStackService'
import { assertModifierParameterTracks, hasModifierParameterAnimation, modifierParameterChannel, modifierParameterTarget, sampleModifierParameter } from './parameterAnimation'
import type { ModifierRecord } from './types'
import { modifierGeometryDriverReason } from './sourcePolicy'
import { sourceEditingIndex } from './sourceEditing'

export const modifierStackService = new ModifierStackService(geometryModifierRegistry)
interface CacheEntry { source: WeakRef<GeometryModifierStackData>; geometry: ModifierGeometry; bytes: number }
const cache: CacheEntry[] = []
const MAX_BYTES = 16 * 1024 ** 2
let lastProjection: { source: WeakRef<ChronoScene>; result: WeakRef<ChronoScene> } | undefined
/** Explicit bounded cache disposal for document/resource lifecycle checks. */
export function clearModifierGeometryCache(): void { cache.length = 0; lastProjection = undefined }
/** Accounting is an estimated derived-payload budget, not a heap measurement. */
export function modifierGeometryCacheStatistics() { return { entries: cache.length, bytes: cache.reduce((n, entry) => n + entry.bytes, 0), maxBytes: MAX_BYTES } }

/** Static stack geometry depends on source/settings, not layer transform/time.
 * Eight weak-source entries / 16 MiB bound retained derived results; no second
 * dense history grows with Undo or playback. Layer/scene objects are not cached. */
function geometryFor(stack: GeometryModifierStackData, layerId: string): ModifierGeometry {
  const known = cache.findIndex(entry => entry.source.deref() === stack)
  if (known >= 0) { const entry = cache.splice(known, 1)[0]; cache.push(entry); return entry.geometry }
  const geometry = modifierStackService.evaluator.execute(stack, { layerId })
  const bytes = geometry.kind === 'spline' ? (Object.keys(geometry.spline.points).length + Object.keys(geometry.spline.handles).length) * 512
    : geometry.kind === 'mesh2d' ? (geometry.mesh.geometry.positions.length + geometry.mesh.geometry.uvs.length + geometry.mesh.geometry.topology.triangleIndices.length + (geometry.mesh.geometry.topology.quadIndices?.length ?? 0)) * 8 : 1024
  while (cache.length && (cache.length >= 8 || cache.reduce((n, entry) => n + entry.bytes, 0) + bytes > MAX_BYTES)) cache.shift()
  if (bytes <= MAX_BYTES) cache.push({ source: new WeakRef(stack), geometry, bytes })
  return geometry
}

/** Read-only projection for render/bounds/picking. Output is ordinary geometry
 * with the source recipe removed, so repeated frame materialization is safe.
 * Invalid external recipes hide only that layer in viewport; strict IO/output
 * admission throws instead of exporting a stale result or fallback source. */
export function projectModifierLayer(layer: Layer, strict = false, cacheGeometry = true): Layer {
  if (!layer.modifierStack || layer.instanceOf) return layer
  try {
    const stack = layer.modifierStack
    const geometry = cacheGeometry ? geometryFor(stack, layer.id) : modifierStackService.evaluator.execute(stack, { layerId: layer.id })
    const result = modifierStackService.withGeometry(layer, stack, geometry)
    return { ...result, modifierStack: undefined }
  } catch (error) { if (strict) throw error; return { ...layer, modifierStack: undefined, hidden: true } }
}

/** Evaluate one sample against its declared setting before staging a record.
 * Disabled rows keep authored settings. Runtime and explicit playhead Collapse
 * use the same rounding, clamping, validation and stage identity. */
function sampledModifierRecord(layer: Layer, path: string, sample: AnimatableValue,
  records: ReadonlyMap<string, ModifierRecord> | undefined, strict: boolean): ModifierRecord | undefined {
  const channel = modifierParameterChannel(layer, path)
  if (!channel?.record.enabled) return undefined
  const value = sampleModifierParameter(channel, sample)
  if (value === undefined) {
    if (strict) throw new Error(`Invalid evaluated value for ${layer.name} · ${channel.label}.`)
    return undefined
  }
  if (value === channel.value) return undefined
  const record = records?.get(channel.record.id) ?? channel.record
  return { ...record, settings: { ...record.settings, [channel.field.key]: value } }
}

/** Apply the scene frame's sparse modifier overrides to one borrowed recipe.
 * Other layers and nonmodifier channels are ignored. Input settings are never
 * mutated, the derived recipe is uncached, and an invalid sample rejects. */
export function sampleModifierStackForFrame(layer: Layer, stack: GeometryModifierStackData,
  overrides: ReadonlyMap<string, AnimatableValue>): GeometryModifierStackData {
  const records = new Map<string, ModifierRecord>()
  overrides.forEach((sample, target) => {
    const address = modifierParameterTarget(target)
    if (address?.layerId !== layer.id) return
    const record = sampledModifierRecord(layer, address.path, sample, records, true)
    if (record) records.set(record.id, record)
  })
  return records.size ? { ...stack, modifiers: stack.modifiers.map(record => records.get(record.id) ?? record) } : stack
}

/**
 * Project only the animated owners over an ordinary static projection.
 * Overrides are sparse full targets in the shared scene frame. Each changed
 * recipe borrows its authored source and untouched stages, and is evaluated
 * once. Sampled recipes and derived geometry are never retained by the cache.
 */
export function projectAnimatedModifierStacks(source: ChronoScene, projected: ChronoScene,
  overrides: ReadonlyMap<string, AnimatableValue>, strict = false): ChronoScene {
  if (source === projected || !overrides.size) return projected
  const edits = new Map<string, { layer: Layer; records: Map<string, ModifierRecord> }>()
  let sources: Map<string, Layer> | undefined
  overrides.forEach((sample, target) => {
    const address = modifierParameterTarget(target)
    if (!address) return
    sources ??= new Map(source.layers.filter(layer => layer.modifierStack).map(layer => [layer.id, layer]))
    const layer = sources.get(address.layerId)
    if (!layer) return
    let edit = edits.get(layer.id)
    const record = sampledModifierRecord(layer, address.path, sample, edit?.records, strict)
    if (!record) return
    if (!edit) {
      edit = { layer, records: new Map() }
      edits.set(layer.id, edit)
    }
    edit.records.set(record.id, record)
  })
  if (!edits.size) return projected
  return { ...projected, layers: projected.layers.map(layer => {
    const edit = edits.get(layer.id), stack = edit?.layer.modifierStack
    if (!edit || !stack) return layer
    const modifiers = stack.modifiers.map(record => edit.records.get(record.id) ?? record)
    return projectModifierLayer({ ...edit.layer, modifierStack: { ...stack, modifiers } }, strict, false)
  }) }
}

/** Project stack owners before Boolean operands; instances resolve from those
 * ordinary visual sources in the existing instance adapter. Original JSON stays
 * untouched. Legacy scenes without stacks preserve exact object identity. */
export function projectModifierStacks(scene: ChronoScene, strict = false): ChronoScene {
  if (!scene.layers.some(layer => layer.modifierStack && !layer.instanceOf)) return scene
  const known = !strict && lastProjection?.source.deref() === scene ? lastProjection.result.deref() : undefined
  if (known) return known
  const result = { ...scene, layers: scene.layers.map(layer => projectModifierLayer(layer, strict)) }
  if (!strict) lastProjection = { source: new WeakRef(scene), result: new WeakRef(result) }
  return result
}
/** Source admission re-evaluates every stack, including disabled-record schema.
 * The derived snapshots need not be trusted or persisted as authority. */
export function assertSceneModifierStacks(scene: ChronoScene): void {
  assertModifierParameterTracks(scene)
  for (const layer of scene.layers) if (layer.modifierStack) {
    if (layer.geometryConversion) throw new Error('A layer cannot have both a legacy conversion recipe and a modifier stack.')
    const reason = modifierGeometryDriverReason(scene, layer)
    if (reason) throw new Error(reason)
    modifierStackService.evaluator.validate(layer.modifierStack)
    if (!layer.instanceOf) {
      const canonical = modifierStackService.execute(layer, layer.modifierStack)
      if (sourceEditingIndex(layer.modifierStack, geometryModifierRegistry) !== undefined &&
          canonicalJson(layer.spline) !== canonicalJson(canonical.spline)) throw new Error('Live Outline authoring geometry differs from its editable input source.')
    }
  }
}

/** Editor-only migration from v1 files that retained the output snapshot in
 * layer.spline. The portable recipe already owns the original geometry. Only
 * affected Spline layers are replaced, retaining unrelated references and IDs. */
export function normalizeSceneSplineModifierSources(scene: ChronoScene): ChronoScene {
  let changed = false
  const layers = scene.layers.map(layer => {
    if (layer.type !== 'spline' || layer.instanceOf || !layer.modifierStack) return layer
    const spline = modifierStackService.splineInput(layer, layer.modifierStack)
    if (!spline || layer.spline === spline || layer.spline && canonicalJson(layer.spline) === canonicalJson(spline)) return layer
    changed = true
    return { ...layer, spline }
  })
  return changed ? { ...scene, layers } : scene
}
/** Strict portable runtime geometry. Source recipes belong only in editable
 * project JSON; disabled operations are reflected in the flattened output. */
export function flattenModifierStacksForOutput(scene: ChronoScene): ChronoScene {
  assertSceneModifierStacks(scene)
  if (scene.parameterWires?.some(wire => wire.enabled && [wire.source, wire.target].some(ref =>
    ref.layerId && (ref.modifierId || ref.propertyPath.startsWith('modifierStack.'))))) {
    throw new Error('Runtime JSON cannot evaluate wired modifier geometry. Use editable Scene JSON or render an image sequence.')
  }
  if (hasModifierParameterAnimation(scene)) throw new Error('Runtime JSON cannot evaluate animated modifier geometry. Use editable Scene JSON or render an image sequence.')
  const projected = projectModifierStacks(scene, true)
  let changed = false
  const timelines = projected.timelines.map(timeline => {
    if (!timeline.tracks.some(track => modifierParameterTarget(track.target))) return timeline
    changed = true
    return { ...timeline, tracks: timeline.tracks.filter(track => !modifierParameterTarget(track.target)) }
  })
  return changed ? { ...projected, timelines } : projected
}
