import { assertFaceBoard, type FaceBoardRow } from './faceBoard'
import { assertHelpers, helperIds, inputIds, type FaceControl, type FaceHelper, type FaceKey, type HelperId, type InputId } from './helpers/source'
import type { ModelContentInstance, ModelInventory, ModelVector } from '../content/types'
import type { Model3DData } from '../types'

export const FACE_MORPH_CHANNELS = ['eyeBlink.L', 'eyeBlink.R', 'mouthSmile.L', 'mouthSmile.R','viseme.AA','viseme.O','viseme.MBP',
  'browRaise.L','browRaise.R','cheekPuff.L','cheekPuff.R'] as const
export const FACE_CHANNELS = ['jawOpen', 'eyeLookX', 'eyeLookY', 'eyeFocus', ...FACE_MORPH_CHANNELS] as const
export type FaceMorphChannel = typeof FACE_MORPH_CHANNELS[number]
export type FaceChannel = typeof FACE_CHANNELS[number]
export type FaceAxis = keyof ModelVector

export interface FaceRotation { readonly axis: FaceAxis; readonly degrees: number }
export interface FaceMorphTarget { readonly nodeId: string; readonly index: number }

/** Static normalized controls plus explicit asset-local targets. Jaw/blink/
 * smile use [0,1], look uses [-1,1]. The two eyes share a local axis profile. */
export interface ModelFaceSettings {
  readonly jaw?: FaceRotation & { readonly nodeId: string }
  readonly eyes?: { readonly leftId?: string; readonly rightId?: string; readonly horizontal: FaceRotation; readonly vertical: FaceRotation
    readonly focus?: { readonly nodeId: string; readonly offset: ModelVector; readonly forward: 1 | -1 } }
  readonly morphs: Readonly<Partial<Record<FaceMorphChannel, FaceMorphTarget>>>
  readonly helpers?: Readonly<Partial<Record<HelperId,FaceHelper>>>
  readonly board?: readonly FaceBoardRow[]
  readonly inputs?: Readonly<Partial<Record<InputId,FaceControl>>>
  readonly values: Readonly<Record<FaceKey, number>>
}

/** Per-instance portable facial rig bound to one exact glTF revision. */
export interface ModelFaceSource extends ModelFaceSettings { readonly version: 1; readonly assetRevision: string }

/** Normalized range of a semantic face role across source and Timeline. */
export function faceChannelRange(channel: FaceKey): readonly [number, number] {
  return [channel === 'eyeLookX' || channel === 'eyeLookY' ? -1 : 0, 1]
}

/** Fresh neutral source values for all controls including optional visemes. */
export function neutralFaceValues(face?:ModelFaceSettings): Record<FaceKey, number> {
  const zeros = Object.fromEntries([...helperIds(face), ...inputIds(face)].map(key=>[key,0]))
  return { ...zeros, jawOpen: 0, eyeLookX: 0, eyeLookY: 0, eyeFocus: 0, 'eyeBlink.L': 0, 'eyeBlink.R': 0, 'mouthSmile.L': 0, 'mouthSmile.R': 0, 'viseme.AA':0,'viseme.O':0,'viseme.MBP':0,
    'browRaise.L':0,'browRaise.R':0,'cheekPuff.L':0,'cheekPuff.R':0 }
}

/** Optional additions to v1 need a value only when bound. */
export function optionalFaceRole(channel: FaceChannel) {
  return channel === 'eyeFocus' || /^(viseme|browRaise|cheekPuff)\./.test(channel)
}

/** Return the IDs on which the facial adapter will write local joint deltas. */
export function modelFaceJointIds(face?: ModelFaceSettings): readonly string[] {
  return [face?.jaw?.nodeId, face?.eyes?.leftId, face?.eyes?.rightId].filter((id): id is string => id !== undefined)
}

/** A partial profile may map any subset, including one eye or one morph. */
export function hasFaceBinding(face: ModelFaceSettings): boolean {
  return !!helperIds(face).length || !!inputIds(face).length || modelFaceJointIds(face).length > 0 || Object.values(face.morphs).some(Boolean)
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const only = (value: object, fields: readonly string[]) => Object.keys(value).every(key => fields.includes(key))
const nodeId = (value: unknown): value is string => typeof value === 'string' && /^n[0-9]+$/.test(value)
const scalar = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

/** Validate signed local rotation limits in degrees. Signed limits permit
 * flipped imported axes. Zero has no visible effect and remains legal. */
function validRotation(rotation: FaceRotation, max: number): boolean {
  return record(rotation) && ['x', 'y', 'z'].some(axis => rotation.axis === axis) && scalar(rotation.degrees, -max, max)
}

/** Bound the source and prove unique target ownership from scene JSON before
 * asset decode. Active native clips own their declared channels. Saved IK
 * owns the upper and lower joint rotations. Absent face data is legacy pose. */
export function assertModelFaceSource(instance: ModelContentInstance): void {
  const face = instance.face
  if (face === undefined) return
  if (!record(face) || !only(face, ['version', 'assetRevision', 'jaw', 'eyes', 'morphs', 'values', 'inputs', 'helpers', 'board'])
    || face.version !== 1 || face.assetRevision !== instance.revision
    || !record(face.morphs) || !only(face.morphs, FACE_MORPH_CHANNELS)
    || !record(face.values) || !only(face.values, [...FACE_CHANNELS,...helperIds(face),...inputIds(face)])) throw new Error('Invalid or stale face rig binding.')
  assertHelpers(face)
  assertFaceBoard(face)
  for (const channel of FACE_CHANNELS) {
    // Older profiles can omit newly added roles until they bind them.
    if(optionalFaceRole(channel) && !Object.hasOwn(face.values,channel) && !(channel === 'eyeFocus' ? face.eyes?.focus : Object.hasOwn(face.morphs,channel)))continue
    if (!scalar(face.values[channel], ...faceChannelRange(channel))) throw new Error('Face control lies outside its normalized range.')
  }
  if (face.jaw !== undefined && (!validRotation(face.jaw, 90) || !only(face.jaw, ['nodeId', 'axis', 'degrees']) || !nodeId(face.jaw.nodeId)))
    throw new Error('Choose a valid jaw bone and local rotation.')
  if (face.eyes !== undefined && (!record(face.eyes) || !only(face.eyes, ['leftId', 'rightId', 'horizontal', 'vertical', 'focus'])
    || face.eyes.leftId !== undefined && !nodeId(face.eyes.leftId) || face.eyes.rightId !== undefined && !nodeId(face.eyes.rightId)
    || !validRotation(face.eyes.horizontal, 60) || !validRotation(face.eyes.vertical, 60)
    || !only(face.eyes.horizontal, ['axis', 'degrees']) || !only(face.eyes.vertical, ['axis', 'degrees'])
    || face.eyes.horizontal.axis === face.eyes.vertical.axis))
    throw new Error('Choose distinct local axes for horizontal and vertical look.')
  const focus = face.eyes?.focus
  if (focus !== undefined && (!record(focus) || !only(focus, ['nodeId','offset','forward']) ||
    !face.eyes?.leftId || !face.eyes.rightId || !nodeId(focus.nodeId) || !Object.hasOwn(instance.nodes,focus.nodeId) ||
    [face.eyes.leftId,face.eyes.rightId].includes(focus.nodeId) || ![1,-1].includes(focus.forward) ||
    !record(focus.offset) || !only(focus.offset,['x','y','z']) ||
    ![focus.offset.x,focus.offset.y,focus.offset.z].every(n=>scalar(n,-1e6,1e6))))
    throw Error('Bind both eyes, a separate focus node and a finite local offset.')
  const joints = modelFaceJointIds(face)
  if (new Set(joints).size !== joints.length || joints.some(id => !Object.hasOwn(instance.nodes, id)))
    throw new Error('Choose distinct imported bones for the jaw and eyes.')
  const targets = new Set<string>()
  for (const target of Object.values(face.morphs)) {
    if (!record(target) || !only(target, ['nodeId', 'index']) || !nodeId(target.nodeId) || !Object.hasOwn(instance.nodes, target.nodeId)
      || !Number.isInteger(target.index) || !scalar(target.index, 0, 4095)) throw new Error('Choose a valid imported morph target.')
    const key = `${target.nodeId}:${target.index}`
    if (targets.has(key)) throw new Error('Each face control needs a distinct morph target.')
    targets.add(key)
  }
  if (!hasFaceBinding(face)) throw new Error('Map at least one face control before saving.')
  const ik = instance.rig?.ik
  if (ik && joints.some(id => id === ik.rootId || id === ik.middleId)) throw new Error('That facial joint rotation is owned by the saved IK chain.')
  assertNativeFaceOwnership(face, instance.native?.channels)
}

/** Native weight tracks own every morph on their mesh. Native rotation
 * tracks own the entire local quaternion. Other native tracks may coexist. */
function assertNativeFaceOwnership(face: ModelFaceSettings, channels: NonNullable<ModelContentInstance['native']>['channels'] | undefined): void {
  const joints = modelFaceJointIds(face)
  if (channels?.some(channel =>
    channel.field === 'rotation' && joints.includes(channel.nodeId) ||
    channel.field === 'weights' && Object.values(face.morphs).some(target => target?.nodeId === channel.nodeId)))
    throw new Error('The native clip owns a mapped face channel. Disable that clip before binding the control.')
}

/** Resolve saved IDs to decoded bones and mesh-local morph indices. Display
 * names are only labels. Failed references never fall back to another node. */
export function assertModelFaceInventory(instance: ModelContentInstance, inventory: ModelInventory): void {
  const face = instance.face
  if (!face) return
  for (const id of helperIds(face)) {
    const h = face.helpers![id]!
    const mesh = inventory.uvMeshes?.[h.nodeId]?.find(m=>m.id===h.meshId)
    if (!mesh || mesh.vertexCount !== h.vertexCount || h.triangle >= mesh.triangleCount)
      throw Error('Face helper topology does not match the selected mesh.')
  }
  if (face.eyes?.focus && !inventory.nodes.some(n=>n.id===face.eyes?.focus?.nodeId))
    throw Error('The eye focus target is missing from the decoded model.')
  if (face.assetRevision !== inventory.revision || modelFaceJointIds(face).some(id =>
    !inventory.nodes.some(node => node.id === id && node.kind === 'Bone')) ||
    Object.values(face.morphs).some(target => !target || !inventory.nodes.some(node =>
      node.id === target.nodeId && node.morphTargets?.some(morph => morph.index === target.index))))
    throw new Error('Face bindings do not match the decoded glTF bones or morph targets.')
  assertNativeFaceOwnership(face, inventory.clips.find(clip => clip.id === instance.native?.clipId)?.channels)
}

/** Replace or remove one instance's portable face controls. Does not save
 * sampled transforms, test sliders, native clips, or editor keys. */
export function withModelFace(data: Model3DData, instanceId: string, inventory: ModelInventory,
  settings: ModelFaceSettings | null): Model3DData {
  const content = data.content, instance = content?.instances[instanceId]
  if (!content || !instance || instance.revision !== inventory.revision) throw new Error('Wait for the bound face asset before editing.')
  if (instance.frozen) throw new Error('Unfreeze the model before editing its face rig.')
  if (!settings && !instance.face) return data
  const { face: _previous, ...base } = instance
  const next: ModelContentInstance = settings
    ? { ...base, face: { ...structuredClone(settings), version: 1, assetRevision: inventory.revision } }
    : base
  assertModelFaceSource(next)
  for (const id of helperIds(next.face)) {
    const h = next.face!.helpers![id]!
    if (instance.nodes[h.nodeId]?.frozen && JSON.stringify(h)!==JSON.stringify(instance.face?.helpers?.[id]))
      throw Error('Unlock the selected mesh to change its face helper.')
    if (instance.meshSkins?.[h.nodeId]?.[h.meshId] || instance.meshUvs?.[h.nodeId]?.[h.meshId]?.channels?.some(channel=>Object.keys(channel.corners ?? {}).length))
      throw Error('Select a surface without an imported Skin override or split UV corners.')
  }
  assertModelFaceInventory(next, inventory)
  return { ...data, content: { ...content, instances: { ...content.instances, [instanceId]: next } } }
}
