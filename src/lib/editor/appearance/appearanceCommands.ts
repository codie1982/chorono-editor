import type { ChronoScene, Layer } from '../../types'
import { filmChoices } from '../../effects/film/fields'
import { EFFECT_PARAMETER_PATH_PREFIX, effectParameterLimits } from '../../effects/EffectParameterChannels'
import type { PluginEffect } from '../../types/effects'
import type { MaskDefinition } from '../../types/mask'
import { validateExpressionResult } from '../../core/expression/ExpressionValue'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { propertyPathsOverlap } from '../../scene/properties/propertyPathsOverlap'
import { assertRenderDependencyGraph } from '../../render/visibility/assertRenderDependencyGraph'
import { defaultEffectFor, PLUGIN_EFFECT_TYPES, type PluginEffectType } from '../defaultPluginEffect'
import { makeUpdateLayerCmd } from '../commands-layer'
import type { EditorCommand } from '../commands-keyframe'

type RowEdit = { kind: 'remove'; id: string } | { kind: 'move'; id: string; index: number }
export type EffectEdit = RowEdit | { kind: 'add'; id: string; type: PluginEffectType; params?: PluginEffect['params']; enabled?: boolean }
  | { kind: 'update'; id: string; params?: PluginEffect['params']; enabled?: boolean }
type MaskFields = Partial<Omit<MaskDefinition, 'id'>>
export type MaskEdit = RowEdit | ({ kind: 'add'; id: string; maskLayerId: string } & MaskFields)
  | ({ kind: 'update'; id: string } & MaskFields)

export { effectParameterLimits } from '../../effects/EffectParameterChannels'

/** Screen-space appearance is supported on flat, editable visual layers. */
export function canEditLayerEffects(layer: Layer): boolean {
  return layer.type !== 'audio' && !layer.mesh2d?.spatial && !layer.mesh2d?.spatialOperations?.length &&
    !layer.locked && !layer.hidden && !layer.frozen && !layer.instanceOf
}

/** Retain a changed legacy effect's other fields. Validate only supplied
 * built-in parameters, using local pixels, ratios or CSS colors. */
function effectPatch(scene: ChronoScene, type: string, params: Record<string, unknown> | undefined) {
  if (params === undefined) return {}
  if (!params || typeof params !== 'object' || Array.isArray(params) || !PLUGIN_EFFECT_TYPES.some(value => value === type))
    throw new Error('Use parameters of an installed 2D effect.')
  const defaults = defaultEffectFor(type as PluginEffectType).params
  for (const [key, value] of Object.entries(params)) {
    if (!Object.hasOwn(defaults, key)) throw new Error('Unknown effect parameter: ' + key)
    if (key === 'color') validateExpressionResult('color', value)
    else if (key==='sourceId') {
      if(typeof value!=='string'|| (value && !scene.layers.some(item=>item.id===value && item.type!=='audio' && !item.mesh2d?.spatial)))
        throw Error('Choose a flat visual layer for the light source.')
    } else if (filmChoices[key]) {
      if(typeof value!=='string' || !filmChoices[key].includes(value)) throw Error('Invalid film effect option: '+key)
    } else if (key === 'blend') {
      if (!['multiply', 'screen', 'overlay', 'color'].some(mode => mode === value)) throw new Error('Invalid Tint blend mode.')
    } else {
      const [min, max] = effectParameterLimits[key]
      const limit = type === 'innerGlow' && key === 'radius' ? 80 : max
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > limit)
        throw new Error(`Effect parameter '${key}' must be in [${min}, ${limit}].`)
    }
  }
  return { ...params }
}

/** Shape the masks to the native compositor contract. The caller validates
 * source existence and render dependency cycles before dispatch. */
function maskPatch(edit: MaskFields): MaskFields {
  const { maskLayerId, mode, opacity, feather, inverted } = edit
  if (mode !== undefined && !['add', 'subtract', 'intersect'].includes(mode)) throw new Error('Invalid mask mode.')
  if (opacity !== undefined && (!Number.isFinite(opacity) || opacity < 0 || opacity > 1)) throw new Error('Mask opacity must be in [0, 1].')
  if (feather !== undefined && (!Number.isFinite(feather) || feather < 0)) throw new Error('Mask feather must be non-negative pixels.')
  if (inverted !== undefined && typeof inverted !== 'boolean') throw new Error('Mask inversion must be boolean.')
  return { ...(maskLayerId === undefined ? {} : { maskLayerId }), ...(mode === undefined ? {} : { mode }),
    ...(opacity === undefined ? {} : { opacity }), ...(feather === undefined ? {} : { feather }),
    ...(inverted === undefined ? {} : { inverted }) }
}

/** Change or remove a single row by its stable ID. For existing index-based
 * keys and expression references, refuse when a row would change identity. */
function editRows<Row extends { id: string }>(before: readonly Row[], edit: RowEdit): Row[] {
  const from = before.findIndex(row => row.id === edit.id)
  if (from < 0) throw new Error('Appearance row no longer exists.')
  const next = [...before]
  const [moved] = next.splice(from, 1)
  if (edit.kind === 'move') {
    if (!Number.isInteger(edit.index) || edit.index < 0 || edit.index >= before.length)
      throw new Error('Appearance index is outside the stack.')
    next.splice(edit.index, 0, moved)
  }
  return next
}

function readsOrDrives(scene: ChronoScene, layer: Layer, paths: readonly string[]): boolean {
  const match = (path?: string) => paths.some(candidate => propertyPathsOverlap(candidate, path))
  const target = (path?: string) => !!path?.startsWith(`layers.${layer.id}.`) && match(path.slice(layer.id.length + 8))
  return scene.timelines.some(timeline => timeline.tracks.some(track => target(track.target))) ||
    [layer.inputExpressions?.fields, layer.propertyExpressions?.fields, layer.paramBindings].some(fields => Object.keys(fields ?? {}).some(match)) ||
    scene.bindings.some(binding => [binding.source, binding.target].some(ref => 'layerId' in ref && ref.layerId === layer.id && match(ref.property))) ||
    (scene.parameterWires ?? []).some(wire => [wire.source, wire.target].some(ref => ref.layerId === layer.id && match(ref.propertyPath))) ||
    scene.layers.some(owner => Object.values(owner.propertyExpressions?.fields ?? {}).some(expression =>
      Object.values(expression.sources).some(ref => ref.layerId === layer.id && match(ref.propertyPath))))
}

/** Resolve and lock one current owner before mutating scene appearance. */
function targetLayer(scene: ChronoScene, layerId: string): Layer {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer || !canEditLayerEffects(layer)) throw new Error('Choose an editable flat visual layer.')
  assertLayerAncestors(scene, layer, { editable: true })
  return layer
}

/** Edits use source list indices only to guard legacy references. The caller
 * addresses rows by ID; append preserves every earlier row's identity. */
function validateChange<Row extends { id: string }>(scene: ChronoScene, layer: Layer, field: 'masks' | 'effectsChain',
  rows: readonly Row[], next: readonly Row[], paths: readonly string[]) {
  const changed = rows.flatMap((row, index) => row.id !== next[index]?.id ? [field + '.' + index] : [])
  if (readsOrDrives(scene, layer, [...changed, ...paths]))
    throw new Error('An animated or linked appearance field would change. Edit its keys or remove its dependency first.')
  const ids = new Set<string>()
  for (const row of next) {
    if (typeof row.id !== 'string' || !/^[\w-]{1,128}$/.test(row.id) || ids.has(row.id))
      throw new Error('Appearance row IDs must be unique.')
    ids.add(row.id)
  }
}

/** Add or edit one installed effect while preserving unrelated stack rows and
 * layer fields. IDs and index-dependent data survive Undo exactly. */
export function makeEditLayerEffectCmd(scene: ChronoScene, layerId: string, edit: EffectEdit): EditorCommand {
  const layer = targetLayer(scene, layerId), rows = layer.effectsChain ?? []
  const at = rows.findIndex(row => row.id === edit.id)
  const touched: string[] = []
  let next: PluginEffect[]
  if ('enabled' in edit && edit.enabled !== undefined && typeof edit.enabled !== 'boolean') throw new Error('Effect enabled must be boolean.')
  if (edit.kind === 'add') {
    if (!PLUGIN_EFFECT_TYPES.some(type => type === edit.type)) throw new Error('Unknown 2D effect.')
    const initial = defaultEffectFor(edit.type, edit.id)
    next = [...rows, { ...initial, id: edit.id, enabled: edit.enabled ?? true,
      params: { ...initial.params, ...effectPatch(scene, edit.type, edit.params) } }]
  } else if (edit.kind === 'update') {
    const row = rows[at]
    if (!row) throw new Error('Effect row no longer exists.')
    const patch = effectPatch(scene, row.type, edit.params)
    const prefix = 'effectsChain.' + at
    for (const [key, value] of Object.entries(patch)) if (row.params[key] !== value) touched.push(prefix + '.params.' + key)
    if (edit.enabled !== undefined && edit.enabled !== row.enabled) touched.push(prefix + '.enabled')
    next = rows.map(item => item.id === edit.id ? { ...row, enabled: edit.enabled ?? row.enabled, params: { ...row.params, ...patch } } : item)
  } else {
    if (edit.kind === 'remove') touched.push(EFFECT_PARAMETER_PATH_PREFIX + edit.id)
    next = editRows(rows, edit)
  }
  validateChange(scene, layer, 'effectsChain', rows, next, touched)
  return makeUpdateLayerCmd(layerId, { effectsChain: next }, layer)
}

/** Edit a silhouette mask and validate a new source against the same bounded
 * render graph used by MCP. Existing inactive or unrelated fields are retained. */
export function makeEditLayerMaskCmd(scene: ChronoScene, layerId: string, edit: MaskEdit): EditorCommand {
  const layer = targetLayer(scene, layerId), rows = layer.masks ?? []
  const at = rows.findIndex(row => row.id === edit.id)
  const touched: string[] = []
  let next: MaskDefinition[]
  if (edit.kind === 'add' || edit.kind === 'update') {
    const patch = maskPatch(edit)
    if (patch.maskLayerId !== undefined &&
      !scene.layers.some(item => item.id === patch.maskLayerId && item.id !== layer.id && item.type !== 'audio'))
      throw new Error('Choose an existing visual layer as the mask source.')
    if (edit.kind === 'add') next = [...rows, { ...patch, id: edit.id, maskLayerId: edit.maskLayerId,
      mode: edit.mode ?? 'add', opacity: edit.opacity ?? 1 }]
    else {
      const row = rows[at]
      if (!row) throw new Error('Mask row no longer exists.')
      for (const key of Object.keys(patch) as (keyof MaskFields)[]) if (patch[key] !== row[key]) touched.push('masks.' + at + '.' + key)
      next = rows.map(item => item.id === edit.id ? { ...row, ...patch } : item)
    }
    if (edit.kind === 'add' || patch.maskLayerId !== undefined) {
      assertRenderDependencyGraph(scene.layers.map(item => item.id === layerId ? { ...layer, masks: next } : item))
    }
  } else next = editRows(rows, edit)
  validateChange(scene, layer, 'masks', rows, next, touched)
  return makeUpdateLayerCmd(layerId, { masks: next }, layer)
}
