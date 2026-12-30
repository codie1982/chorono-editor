import { emptyScene } from '../../defaults'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import type { ChronoScene } from '../../types'
import { modelFaceValuePath } from '../animation/modelCharacterPath'
import { MODEL_CONTENT_ROOT } from '../animation/ModelContentAnimation'
import type { ModelFaceSettings, FaceChannel } from './modelFaceSource'
import { FACE_CHANNELS, faceChannelRange, optionalFaceRole } from './modelFaceSource'
import { faceInventoryPage, faceTargetOwners, type FacePageOptions } from './modelFaceInventoryPage'
import { newModelLayer } from '../source/modelDefaults'
import type { ModelInventory } from '../content/types'
import type { Model3DData } from '../types'

interface InspectionOptions extends FacePageOptions {
  timeMs?: number
  startMs?: number
  layerLocked?: boolean
  frame?: { scene: ChronoScene; ownerId: string }
}

interface Binding {
  nodeId: string
  side: 'left' | 'right' | 'center'
  index?: number
}

/** Preserve partial eye mappings and mesh-local indices. No anatomy is inferred
 * from names, skeleton size or morph order. */
function bindings(face: ModelFaceSettings | undefined, role: FaceChannel): Binding[] {
  if (!face) return []
  if (role === 'jawOpen') return face.jaw ? [{ nodeId: face.jaw.nodeId, side: 'center' }] : []
  if (role === 'eyeFocus' && !face.eyes?.focus) return []
  if (role === 'eyeFocus' || role === 'eyeLookX' || role === 'eyeLookY') {
    const result: Binding[] = []
    if (face.eyes?.leftId) result.push({ nodeId: face.eyes.leftId, side: 'left' })
    if (face.eyes?.rightId) result.push({ nodeId: face.eyes.rightId, side: 'right' })
    return result
  }
  const morph = face.morphs[role]
  return morph ? [{ nodeId: morph.nodeId, index: morph.index,
    side: role.endsWith('.L') ? 'left' : role.endsWith('.R') ? 'right' : 'center' }] : []
}

const advice = {
  stale: 'Reinspect the asset and rebind the missing target by ID.',
  locked: 'Check the lock or channel owner before editing the binding.',
  partial: 'Only one eye is bound. Assign the other eye for paired gaze.',
  missing: 'Prepare the missing bones or morph targets on an editable copy.',
  unbound: 'Check the decoded targets and assign the correct IDs in Face bindings.',
  ready: null,
}

/** Inspect one imported instance at scene milliseconds without seeking the
 * editor, promoting legacy data or retaining decoded resources. A source layer
 * uses its own frame context. Project scenes and private drafts sample a single
 * isolated model using the same clip, parameter and wire evaluation pipeline.
 * Values describe normalized face controls, never guessed native-mixer weights.
 * Stale role targets are diagnostic. A changed asset or page is rejected. */
export function inspectModelFace(data: Model3DData, inventory: ModelInventory, instanceId: string,
  options: InspectionOptions = {}) {
  const { timeMs = 0, startMs = 0, layerLocked = false } = options
  if (!Number.isFinite(timeMs) || timeMs < 0 || timeMs > 86400000)
    throw new Error('Choose a finite scene time in milliseconds within one day.')
  const instances = data.content?.instances
  const instance = instances && Object.hasOwn(instances, instanceId) ? instances[instanceId] : undefined
  if (!instance && (instances || instanceId !== 'primary')) throw new Error('3D content instance not found.')
  if (instance && instance.revision !== inventory.revision) throw new Error('3D asset revision differs from the scene binding.')
  const owners = faceTargetOwners(instance, inventory)
  const page = faceInventoryPage(inventory, instance, owners, options)
  const nodes = new Map(inventory.nodes.map(node => [node.id, node]))
  const face = instance?.face
  const ownerId = options.frame?.ownerId ?? MODEL_CONTENT_ROOT
  const scene = options.frame?.scene ?? { ...emptyScene(), layers: [{ ...newModelLayer(ownerId), startMs, model3d: data }] }
  const frame = instance ? prepareRenderFrame(scene, timeMs) : undefined
  const sampled = frame?.index.get(ownerId)?.model3d?.content
  const pose = sampled?.instances[instanceId]
  const animation = data.version >= 2 ? data.animation : undefined
  const clip = animation?.clips.find(item => item.id === animation.activeClipId)
  const frozen = layerLocked || !!instance?.frozen
  const roles = FACE_CHANNELS.map(role => {
    const path = modelFaceValuePath(instanceId, role)
    const look = role === 'eyeFocus' || role === 'eyeLookX' || role === 'eyeLookY'
    const joint = look || role === 'jawOpen'
    const targets = bindings(face, role).map(binding => {
      const node = nodes.get(binding.nodeId)
      const morph = node?.morphTargets?.find(item => item.index === binding.index)
      const valid = !!instance?.nodes[binding.nodeId] && (joint ? node?.kind === 'Bone' : !!morph)
      return {
        ...binding, valid, name: (morph?.name ?? node?.name ?? '').slice(0, 120),
        locked: frozen || !!instance?.nodes[binding.nodeId]?.frozen,
        owner: (joint ? owners.rotations : owners.weights).get(binding.nodeId) ?? null,
      }
    })
    const stale = !!face && (face.assetRevision !== inventory.revision || targets.some(item => !item.valid))
    const conflict = targets.some(target => target.owner !== null)
    const locked = frozen || targets.some(target => target.locked) || conflict
    const hasCandidates = joint ? page.boneCount > 0 : page.morphCount > 0
    const unassigned = hasCandidates ? 'unbound' : 'missing'
    const status = stale ? 'stale' : !targets.length ? unassigned : locked ? 'locked'
      : look && targets.length === 1 ? 'partial' : 'ready'
    const clipIds = animation?.clips.filter(item => item.tracks.some(track =>
      track.target === `layers.${MODEL_CONTENT_ROOT}.${path}`)).map(item => item.id) ?? []
    const keyed = clip && clipIds.includes(clip.id) && frame?.overrides.has(`layers.${ownerId}.${path}`)
    const available = targets.length > 0 && !stale && !conflict
    const wire = data.wires?.connections.find(w=>w.enabled && w.target===path)
    const writer = !available ? null : wire ? 'wire' : keyed ? 'clip' : 'base'
    return {
      role, path, range: faceChannelRange(role), optional: optionalFaceRole(role),
      targets, status, locked, nextStep: advice[status], clipIds, writer,
      writerId: available && wire ? wire.id : available && keyed ? clip.id : null,
      value: available ? pose?.face?.values[role] ?? null : null,
    } as const
  })
  return {
    instanceId, assetId: instance?.assetId ?? data.assetId, assetRevision: inventory.revision,
    source: instance ? 'importedContent' : 'legacyPrimary', frozen, timeMs,
    localTimeMs: sampled?.timeMs ?? Math.max(0, timeMs - startMs),
    clipId: clip?.id ?? null, nativeClipId: pose?.native?.clipId ?? null, nativeTimeMs: pose?.native?.timeMs ?? null,
    savedNodeCount: Object.keys(instance?.nodes ?? {}).length,
    roles, ...page,
  }
}
