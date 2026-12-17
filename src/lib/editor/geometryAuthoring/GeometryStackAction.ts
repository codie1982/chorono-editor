import type { ActionRegistry } from '../../ai/ActionRegistry'
import { geometryModifierRegistry, modifierStackService } from '../../modifiers'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import type { SplineEditMode } from '../../spline/selection'
import { makeBakeModifierStackCmd, makeExecuteModifierStackCmd, makeMoveModifierCmd, makeRemoveModifierCmd,
  makeRebuildModifierSourceCmd, makeRenameModifierCmd, makeSetModifierSettingsCmd, makeToggleModifierCmd,
  prepareAddModifier, prepareDuplicateModifier } from '../modifiers/commands'
import type { MeshModifierSelection } from '../modifiers/meshSelectionScope'

type Row = { modifierId: string }
type StackScope = { kind: 'spline'; mode: SplineEditMode; ids: string[] } | MeshModifierSelection
type StackEdit = { kind: 'add'; type: string; selection?: StackScope } | { kind: 'settings'; values: Record<string, unknown> } & Row
  | { kind: 'toggle'; enabled: boolean } & Row | { kind: 'move'; direction: 'up' | 'down' } & Row
  | { kind: 'move'; beforeModifierId: string } & Row
  | { kind: 'rename'; name: string } & Row | { kind: 'remove' | 'duplicate' } & Row | { kind: 'execute' | 'bake' | 'rebuild' }
  | { kind: 'collapse'; timeMs?: number; timelineIds?: string[] }

const row = { type: 'string', description: 'Stable modifier instance ID in layer.modifierStack.modifiers.' }
const ids = { type: 'array', minItems: 1, maxItems: 2048, uniqueItems: true,
  items: { type: 'string', minLength: 1, maxLength: 128 }, description: 'Stable component IDs from the current output stage.' }

/** Translate explicit IDs to the native Point/Edge/Object or Mesh selection.
 * The modifier command validates the actual prefix output before adding. */
function modifierSelection(scope: StackScope | undefined) {
  if (!scope || scope.kind === 'meshComponents') return scope
  const { mode, ids } = scope
  return { mode, ...(mode === 'point' ? { pointIds: ids } : mode === 'edge' ? { segmentIds: ids } : { objectIds: ids }) }
}

/** Project the native, ordered, layer-local stack onto explicit source operations.
 * Fields and addable types come from the installed geometry strategies. Settings
 * cannot write private solver state or retarget another row. Each call returns
 * one editor command with the same validation, evaluation and Undo as the panel. */
export function registerGeometryStackAction(registry: ActionRegistry) {
  const kind = (value: string) => ({ type: 'string', enum: [value], description: 'Stack operation.' })
  const selection = { description: 'Explicit current-stage Spline or Mesh component selection. Omit for whole layer scope.', oneOf: [
    { type: 'object', additionalProperties: false, properties: { kind: kind('spline'), ids,
      mode: { enum: ['point', 'edge', 'object'], description: 'Spline component family of every supplied ID.' } }, required: ['kind', 'mode', 'ids'] },
    { type: 'object', additionalProperties: false, properties: { kind: kind('meshComponents'), ids,
      mode: { enum: ['point', 'edge', 'border', 'face'], description: 'Mesh component family; point means Vertex.' },
      topologyHash: { type: 'string', minLength: 1, description: 'Topology hash of the current Mesh modifier input.' } }, required: ['kind', 'mode', 'ids', 'topologyHash'] },
  ] }
  const optional: Record<string, readonly string[]> = { add: ['selection'], collapse: ['timeMs', 'timelineIds'] }
  const variants = [
    { kind: kind('add'), type: { type: 'string', enum: geometryModifierRegistry.list().filter(d => d.addable).map(d => d.type), description: 'Registered modifier type for the previous row’s output. Read the new row ID from the layer after adding.' }, selection },
    { kind: kind('settings'), modifierId: row, values: { type: 'object', additionalProperties: true, description: 'Changed editable fields from the descriptor in get_capabilities. Sibling settings are preserved.' } },
    { kind: kind('toggle'), modifierId: row, enabled: { type: 'boolean', description: 'Whether this row contributes to the evaluated result.' } },
    { kind: kind('move'), modifierId: row, direction: { type: 'string', enum: ['up', 'down'], description: 'Move one row towards source or result.' } },
    { kind: kind('move'), modifierId: row, beforeModifierId: { type: 'string', description: 'Move directly before this stable row ID.' } },
    { kind: kind('rename'), modifierId: row, name: { type: 'string', maxLength: 120, description: 'Display name. An empty name restores the modifier type label.' } },
    { kind: kind('duplicate'), modifierId: row }, { kind: kind('remove'), modifierId: row }, { kind: kind('execute') }, { kind: kind('bake') }, { kind: kind('rebuild') },
    { kind: kind('collapse'), timeMs: { type: 'number', minimum: 0, description: 'Composition time in ms. Supply a time to collapse animated modifier values to that frame.' },
      timelineIds: { ...ids, description: 'Optional existing Timelines to evaluate, required for explicit animation sampling in state-machine scenes.' } },
  ]
  registry.register({
    id: 'geometry.editStack', toolName: 'edit_2d_modifier_stack',
    description: 'Add, configure, rename, enable, reorder, remove, rebuild the converted source, or collapse geometry modifiers on a Basic Shape, Spline or Mesh2D. Scoped Add accepts stable Spline/Mesh component IDs; changes evaluate immediately. Collapse can freeze an explicitly sampled animated frame in one Undo. Legacy execute and bake remain available.',
    parameters: { type: 'object', properties: { layerId: { type: 'string', description: 'Geometry layer ID.' },
      operation: { description: 'One stack edit. Example: {kind:"add",type:"meshSmooth"}.', anyOf: variants.map(fields => ({
        type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries(fields)),
        required: Object.keys(fields).filter(key => !optional[fields.kind.enum[0]]?.includes(key)),
      })) } }, required: ['layerId', 'operation'] },
    toCommand: ({ layerId, operation }: { layerId: string; operation: StackEdit }, scene) => {
      const layer = scene.layers.find(item => item.id === layerId)
      if (!layer || !['shape', 'spline', 'mesh2d'].includes(layer.type)) throw new Error('Choose an editable Basic Shape, Spline or Mesh2D layer.')
      switch (operation.kind) {
        case 'add': return prepareAddModifier(scene, layerId, operation.type, modifierSelection(operation.selection)).command
        case 'settings': {
          const record = modifierStackService.stackFor(layer).modifiers.find(item => item.id === operation.modifierId)
          if (!record) throw new Error('Modifier no longer exists.')
          const fields = geometryModifierRegistry.get(record.type).descriptor.fields
          if (Object.keys(operation.values).some(key => !fields.some(field => field.key === key))) throw new Error('Unknown or private modifier setting.')
          return makeSetModifierSettingsCmd(scene, layerId, record.id, operation.values)
        }
        case 'duplicate': return prepareDuplicateModifier(scene,layerId,operation.modifierId).command
        case 'toggle': return makeToggleModifierCmd(scene, layerId, operation.modifierId, operation.enabled)
        case 'move': {
          if ('direction' in operation) return makeMoveModifierCmd(scene, layerId, operation.modifierId, operation.direction === 'up' ? -1 : 1)
          const rows = modifierStackService.stackFor(layer).modifiers
          const from = rows.findIndex(row => row.id === operation.modifierId)
          const before = rows.findIndex(row => row.id === operation.beforeModifierId)
          if (from < 0 || before < 0) throw new Error('Modifier no longer exists.')
          const distance = before - from - (from < before ? 1 : 0)
          return distance ? makeMoveModifierCmd(scene, layerId, operation.modifierId, distance) : { label: 'Modifier already in place', execute: current => current, undo: current => current }
        }
        case 'remove': return makeRemoveModifierCmd(scene, layerId, operation.modifierId)
        case 'rename': return makeRenameModifierCmd(scene, layerId, operation.modifierId, operation.name)
        case 'rebuild': return makeRebuildModifierSourceCmd(scene, layerId)
        case 'execute': return makeExecuteModifierStackCmd(scene, layerId)
        case 'bake': return makeBakeModifierStackCmd(scene, layerId)
        case 'collapse': {
          const { timeMs, timelineIds } = operation
          if (timelineIds && (timeMs === undefined || timelineIds.some(id => !scene.timelines.some(timeline => timeline.id === id))))
            throw new Error('Choose existing timelineIds and a composition time for modifier collapse.')
          if (timeMs === undefined) return makeBakeModifierStackCmd(scene, layerId)
          if (scene.stateMachines?.length && !timelineIds)
            throw new Error('Specify timelineIds for deterministic modifier collapse in a state-machine scene.')
          const frameScene = timelineIds ? { ...scene, timelines: scene.timelines.filter(timeline => timelineIds.includes(timeline.id)), stateMachines: [] } : scene
          return makeBakeModifierStackCmd(scene, layerId, evaluateSceneFrame(frameScene, timeMs))
        }
      }
    },
  })
}
