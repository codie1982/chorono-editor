import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import type { OverrideMap } from '../../evaluator'
import { makeUpdateLayerCmd } from '../commands-layer'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { prepareBoneChain, type BoneChainOptions } from '@/lib/rig2d/boneChain'
import { bindMeshSkin } from '../../mesh2d/skin2d'
import { inspectMeshSkin } from '../../mesh2d/skin2d'
import { autoWeightSkin, paintSkinWeights, replaceSkinVertices, requireCurrentSkin, withMeshSkin, type SkinPaintOptions } from '../../mesh2d/skin2d'
import type { MeshSkinVertex2D } from '../../mesh2d/skin2d'
import { projectModifierLayer } from '../../modifiers'
import { materializeLayerOverrides } from '../../render/materializeOverrides'
import { hasNativeExpressionOwner } from '../inputExpressions/ExpressionAuthoringGuard'
import { drivenChannelReason } from '../../timeline/authoring/keyableChannels'
import { propertyPathsOverlap } from '../../scene/properties/propertyPathsOverlap'

const layerId = { type: 'string' as const, description: 'Existing Mesh2D layer ID from get_scene.' }
const strings = { type: 'array' as const, description: 'Unique stable source IDs; display names are not IDs.', items: { type: 'string' as const }, uniqueItems: true }
const unit = { type: 'number' as const, minimum: 0, maximum: 1, description: 'Dimensionless influence in 0..1.' }
interface SkinEdit {
  layerId: string
  operation: 'clear' | 'autoWeight' | 'replaceVertices' | 'paint' | 'configure'
  vertices?: MeshSkinVertex2D[]
  boneId?: string
  vertexIds?: string[]
  mode?: SkinPaintOptions['mode']
  value?: number
  falloffs?: number[]
  envelope?: number
  lockedBoneIds?: string[]
}

export interface MeshSkinBindOptions { layerId: string; boneIds: string[]; timeMs?: number; autoWeight?: boolean }

/** Shared bind command. Interactive hosts supply their displayed evaluated
 * overrides (including isolation/runtime parameters); offline/MCP callers
 * sample all authored timelines at composition time and authored defaults.
 * Source geometry/lock checks and inverse-bind capture are identical. */
export function makeBindMeshSkinCommand(scene: ChronoScene, options: MeshSkinBindOptions, displayedOverrides?: OverrideMap) {
  const layer = mesh(scene, options.layerId)
  for (const path of ['mesh2d.geometry', 'mesh2d.source']) {
    if (hasNativeExpressionOwner(scene, layer.id, path) || drivenChannelReason(scene, layer, path)) {
      throw new Error('Skin requires static rest geometry. Bake or remove its geometry drivers before binding.')
    }
  }
  const displayed = projectModifierLayer(layer, true)
  const overrides = displayedOverrides ?? evaluateSceneFrame(scene, options.timeMs ?? 0).overrides
  let next = bindMeshSkin(displayed, scene.layers, options.boneIds, overrides)
  if (options.autoWeight) next = autoWeightSkin(next)
  return makeUpdateLayerCmd(layer.id, { ...layer, mesh2d: { ...layer.mesh2d!, skin: next.mesh2d!.skin } }, layer)
}

/** Existing independent source mesh, with lock/ancestor checks before any edit. */
function mesh(scene: ChronoScene, id: string) {
  const layer = scene.layers.find(l => l.id === id)
  if (!layer || layer.type !== 'mesh2d' || !layer.mesh2d || layer.instanceOf) throw new Error('Select an independent Mesh2D source.')
  assertLayerAncestors(scene, layer, { editable: true })
  return layer
}

/** Native authoring and inspection share portable skin data with UI and script.
 * Writes are atomic editor commands; source authorization is supplied by the
 * normal MCP boundary. Bind time is composition ms, explicit and deterministic. */
export function registerMeshSkinActions(registry: ActionRegistry): void {
  if (registry.get('bind_mesh2d_skin')) return
  registry.register({
    id: 'meshSkin.createBoneChain', toolName: 'create_mesh2d_bone_chain',
    description: 'Create native Bone controls from composition-pixel joints, optionally create or link a two-bone IK target, and auto-bind the receiving Mesh2D in one Undo. Read the created layer IDs from the scene afterward.',
    parameters: { type: 'object', properties: { layerId,
      joints: { type: 'array', minItems: 2, maxItems: 257, description: 'Joint positions in composition pixels, ordered from the root to the tip.',
        items: { type: 'object', additionalProperties: false, required: ['x', 'y'],
        properties: { x: { type: 'number' }, y: { type: 'number' } } } },
      timeMs: { type: 'number', minimum: 0, description: 'Composition time for the bind pose. Defaults to zero.' },
      ik: { type: 'object', additionalProperties: false, required: ['upperIndex'], description: 'Optional two-bone IK constraint on one pair of adjacent segments.', properties: {
        upperIndex: { type: 'integer', minimum: 0, description: 'Index of the first of two adjacent segments.' },
        targetId: { type: 'string', description: 'Existing sibling target. Omit to create a target at the second segment’s tip.' },
      } },
    }, required: ['layerId', 'joints'] },
    toCommand: (p: { layerId: string; joints: BoneChainOptions['joints']; timeMs?: number; ik?: BoneChainOptions['ik'] }, scene) => {
      const layer = mesh(scene, p.layerId)
      return prepareBoneChain(scene, { joints: p.joints, timeMs: p.timeMs, ik: p.ik, bindMeshId: layer.id, parentId: layer.parentId }).command
    },
  })
  registry.register({
    id: 'meshSkin.bind', toolName: 'bind_mesh2d_skin',
    description: 'Bind a Mesh2D to ordinary sibling rig layers at a composition time. Captures inverse binds, preserves rest geometry/UV, and optionally initializes normalized weights. Existing live skin is replaced explicitly; clear an absolute deformation clip first.',
    parameters: { type: 'object', properties: { layerId, boneIds: { ...strings, minItems: 1, maxItems: 256 },
      timeMs: { type: 'number', minimum: 0, description: 'Composition time in ms; defaults to 0.' },
      autoWeight: { type: 'boolean', description: 'Initialize from segment distance; default false leaves vertices unbound.' } }, required: ['layerId', 'boneIds'] },
    toCommand: (p: MeshSkinBindOptions, scene) => makeBindMeshSkinCommand(scene, p),
  })
  registry.register({
    id: 'meshSkin.edit', toolName: 'edit_mesh2d_skin',
    description: 'Edit weighted skin without changing geometry, UV or IK. clear removes the binding; autoWeight requires all bones unlocked and resets weights; replaceVertices supplies normalized explicit vertex records; paint edits relative influence with lock preservation; configure changes envelope/locks. One Undo.',
    parameters: { type: 'object', properties: {
      layerId, operation: { type: 'string', enum: ['clear', 'autoWeight', 'replaceVertices', 'paint', 'configure'] },
      vertices: { type: 'array', description: 'Complete replacements for explicit stable vertices; other vertices are preserved.', maxItems: 100000, items: { type: 'object', additionalProperties: false, required: ['vertexId', 'influences', 'envelope'], properties: {
        vertexId: { type: 'string', description: 'Stable vertex ID from the bound topology.' }, envelope: unit, influences: { type: 'array', description: 'Up to four relative bone weights totaling 1, or empty to leave unbound.', maxItems: 4, items: { type: 'object', additionalProperties: false,
          properties: { boneId: { type: 'string', description: 'Existing bone layer ID in this binding.' }, weight: unit }, required: ['boneId', 'weight'] } },
      } } },
      boneId: { type: 'string', description: 'Selected bound bone layer ID for painting.' }, vertexIds: strings, mode: { type: 'string', description: 'Replace target weight, add/subtract strength, or smooth from one-ring neighbors.', enum: ['replace', 'add', 'subtract', 'smooth'] }, value: unit,
      falloffs: { type: 'array', description: 'Optional brush multipliers in vertexIds order; defaults to 1.', items: unit }, envelope: unit, lockedBoneIds: strings,
    }, required: ['layerId', 'operation'] },
    toCommand(p: SkinEdit, scene) {
      const layer = mesh(scene, p.layerId), displayed = projectModifierLayer(layer, true)
      const channel = p.operation === 'clear' ? 'mesh2d.skin' : p.operation === 'configure' && p.envelope !== undefined ? 'mesh2d.skin.envelope' : null
      if (channel && (hasNativeExpressionOwner(scene, layer.id, channel) || drivenChannelReason(scene, layer, channel)
        || Object.keys(layer.inputExpressions?.fields ?? {}).some(path => propertyPathsOverlap(path, channel)))) {
        throw new Error('Skin influence is animated or driven. Edit its Properties/Timeline channel before replacing or removing it.')
      }
      let next = displayed
      switch (p.operation) {
        case 'clear': next = withMeshSkin(displayed, undefined); break
        case 'autoWeight': next = autoWeightSkin(displayed); break
        case 'replaceVertices':
          if (!p.vertices) throw new Error('Supply normalized vertex records.')
          next = replaceSkinVertices(displayed, p.vertices); break
        case 'paint':
          if (!p.boneId || !p.vertexIds || !p.mode || p.value === undefined) throw new Error('Supply boneId, vertexIds, mode and value.')
          next = paintSkinWeights(displayed, { boneId: p.boneId, vertexIds: p.vertexIds, mode: p.mode, value: p.value, falloffs: p.falloffs }); break
        case 'configure': {
          const skin = requireCurrentSkin(displayed)
          next = withMeshSkin(displayed, { ...skin, envelope: p.envelope ?? skin.envelope, lockedBoneIds: p.lockedBoneIds ?? skin.lockedBoneIds }); break
        }
      }
      return { ...makeUpdateLayerCmd(layer.id, { ...layer, mesh2d: { ...layer.mesh2d!, skin: next.mesh2d!.skin } }, layer), label: 'Edit Mesh2D skin: ' + p.operation }
    },
  })
  registry.register({
    id: 'meshSkin.inspect', toolName: 'get_mesh2d_skin',
    description: 'Read skin binding, normalized weights and stale/missing-bone diagnostics without mutation. timeMs is composition milliseconds.',
    parameters: { type: 'object', properties: { layerId, timeMs: { type: 'number', minimum: 0 } }, required: ['layerId'] },
    read(p: { layerId: string; timeMs?: number }, scene) {
      const layer = scene.layers.find(l => l.id === p.layerId)
      if (!layer) throw new Error('Layer not found.')
      const frame = evaluateSceneFrame(scene, p.timeMs ?? 0)
      const layers = scene.layers.map(l => materializeLayerOverrides(l, frame.overrides))
      return JSON.stringify({ binding: layer.mesh2d?.skin ?? null,
        diagnostic: inspectMeshSkin(projectModifierLayer(layers.find(l => l.id === p.layerId)!), layers) })
    },
  })
}
