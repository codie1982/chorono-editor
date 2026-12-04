import type { ChronoScene, Layer } from '../types'
import { isVec2, type Vec2 } from '../geometry/CoordinateSystem'
import { resolvePlanarLayerWorldMatrix } from '../geometry/resolveLayerWorldMatrix'
import type { OverrideMap } from '../evaluator'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { assertLayerAncestors } from '../scene/hierarchy/assertLayerAncestors'
import { makeAddLayerCmd } from '../editor/commands-layer'
import { makeBatchCmd } from '../editor/commands-batch'
import type { EditorCommand } from '../editor/commands-keyframe'
import { makeBindMeshSkinCommand } from '../editor/geometryAuthoring/MeshSkinActions'
import { newGroupLayer } from '../registry/definitions/scene/GroupDefinition'
import { makePivotCommand } from './commands'
import type { BoneGuide2D } from './types'
import { projectModifierLayer } from '../modifiers'

export interface BoneChainOptions {
  /** Viewport composition coordinates at timeMs. */
  readonly joints: readonly Vec2[]
  readonly parentId?: string
  readonly bindMeshId?: string
  /** Index of the upper segment. Provide no IK field for a plain FK chain. */
  readonly ik?: { readonly upperIndex: number; readonly targetId?: string }
  readonly timeMs?: number
  readonly frame?: OverrideMap
}

/** Convert one sketched 2D chain into ordinary sibling controls. Store local
 * segment lengths and link bind poses. Optional Skin keeps the drawn pose as
 * bind rest even when an existing IK target starts away from the drawn tip.
 * Prepare the complete native command before publishing any source change. */
export function prepareBoneChain(scene: ChronoScene, options: BoneChainOptions) {
  const { joints, parentId, bindMeshId, ik, timeMs = 0 } = options
  if (joints.length < 2 || joints.length > 257 || joints.some(point => !isVec2(point)))
    throw new Error('Draw between 1 and 256 bone segments with finite joint positions.')
  const parent = scene.layers.find(layer => layer.id === parentId)
  if (parentId && (!parent || parent.type !== 'group' || parent.camera25d || parent.bone2d))
    throw new Error('Choose an ordinary group for these bone controls.')
  if (parent) assertLayerAncestors(scene, parent, { editable: true })
  const frame = options.frame ?? evaluateSceneFrame(scene, timeMs).overrides
  const inverse = parent ? resolvePlanarLayerWorldMatrix(parent, scene, timeMs, frame).invert() : undefined
  const local = inverse ? joints.map(point => inverse.applyToPoint(point)) : joints
  const taken = new Set(scene.layers.map(layer => layer.id))
  const control = (name: string, bone2d: BoneGuide2D, point: Vec2, rotationDeg = 0): Layer => {
    let layer = newGroupLayer()
    while (taken.has(layer.id)) layer = newGroupLayer()
    taken.add(layer.id)
    return { ...layer, name, parentId, bone2d, transform: { ...layer.transform, x: point.x, y: point.y, rotationDeg } }
  }
  const bones = local.slice(0, -1).map((a, i) => {
    const b = local[i + 1], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
    if (!Number.isFinite(length) || length <= 1e-8) throw new Error('Place each bone joint at a distinct point.')
    return control(`Bone ${i + 1}`, { schemaVersion: 1, kind: 'segment', length }, a, Math.atan2(dy, dx) * 180 / Math.PI)
  })
  if (ik && (!Number.isInteger(ik.upperIndex) || ik.upperIndex < 0 || ik.upperIndex + 1 >= bones.length))
    throw new Error('Choose two adjacent segments for IK.')
  if (bindMeshId) {
    const mesh = scene.layers.find(layer => layer.id === bindMeshId)
    if (!mesh || mesh.parentId !== parentId) throw new Error('Choose a Mesh2D in the same group.')
    if (mesh.mesh2d?.skin) throw new Error('The mesh already has a Skin binding. Choose its bones explicitly to rebind.')
  }
  const target = ik && !ik.targetId ? control('IK Target', { schemaVersion: 1, kind: 'target' }, local[ik.upperIndex + 2]) : undefined
  const targetId = ik?.targetId ?? target?.id
  const commands: EditorCommand[] = []
  let staged = scene
  const append = (command: EditorCommand) => { staged = command.execute(staged); commands.push(command) }
  for (const layer of target ? [...bones, target] : bones) append(makeAddLayerCmd(layer))
  bones.slice(1).forEach((bone, i) => append(makePivotCommand(staged, bone.id, { kind: 'link', driverId: bones[i].id }, timeMs, frame)))
  if (bindMeshId) append(makeBindMeshSkinCommand(staged, { layerId: bindMeshId, boneIds: bones.map(layer => layer.id), timeMs, autoWeight: true }, frame))
  if (ik && targetId) {
    const upper = bones[ik.upperIndex], lower = bones[ik.upperIndex + 1]
    const length = lower.bone2d?.kind === 'segment' ? lower.bone2d.length : 0
    append(makePivotCommand(staged, upper.id, { kind: 'ik', lowerId: lower.id, targetId, tip: { x: length, y: 0 } }, timeMs, frame))
  }
  const batch = makeBatchCmd(bindMeshId ? 'Create and bind bones' : 'Create bone chain', commands)
  const command: EditorCommand = { ...batch, execute(current) {
    if (current !== scene) throw new Error('The scene changed. Draw the bone chain again.')
    return staged
  }, undo: () => scene }
  return { command, boneIds: bones.map(layer => layer.id), targetId, upperId: bones[ik?.upperIndex ?? 0].id }
}

/** Prepare the very same binding without dispatching it. Return the first
 * bone's normalized weights at the displayed mesh's rest vertices. */
export function previewBoneChainWeights(scene: ChronoScene, options: BoneChainOptions) {
  const frame = options.frame ?? evaluateSceneFrame(scene, options.timeMs ?? 0).overrides
  const plan = prepareBoneChain(scene, { ...options, frame })
  const bound = plan.command.execute(scene).layers.find(layer => layer.id === options.bindMeshId)
  if (!bound?.mesh2d?.skin) throw new Error('Choose a mesh to preview starting weights.')
  const mesh = projectModifierLayer(bound, true).mesh2d!
  const matrix = resolvePlanarLayerWorldMatrix(bound, scene, options.timeMs, frame)
  return mesh.skin!.vertices.map((vertex, i) => ({
    ...matrix.applyToPoint({ x: mesh.geometry.positions[i * 2], y: mesh.geometry.positions[i * 2 + 1] }),
    weight: vertex.influences.find(influence => influence.boneId === plan.boneIds[0])?.weight ?? 0,
  }))
}
