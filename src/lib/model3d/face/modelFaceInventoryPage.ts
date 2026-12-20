import type { ModelContentInstance, ModelInventory, ModelNodeInfo } from '../content/types'

/** Serialized cursor is scoped to the exact decoded bytes. Count a node, a
 * primitive and a morph separately so a single dense face cannot bypass the
 * response budget. Node identity repeats when its children span pages. */
export interface FacePageOptions {
  offset?: number
  limit?: number
  assetRevision?: string
}

/** Return the matching rotation or weight owner without treating a translation
 * on a bone as a conflict. Include decoded tracks even for incomplete drafts. */
export function faceTargetOwners(instance: ModelContentInstance | undefined, inventory: ModelInventory) {
  const rotations = new Map<string, string>()
  const weights = new Map<string, string>()
  const native = instance?.native
  if (native) {
    const clip = inventory.clips.find(item => item.id === native.clipId)
    for (const channel of [...native.channels, ...(clip?.channels ?? [])]) {
      if (channel.field === 'rotation') rotations.set(channel.nodeId, 'nativeClip')
      if (channel.field === 'weights') weights.set(channel.nodeId, 'nativeClip')
    }
  }
  const ik = instance?.rig?.ik
  if (ik) {
    rotations.set(ik.rootId, 'ik')
    rotations.set(ik.middleId, 'ik')
  }
  for (const id of Object.keys(instance?.jointRotations ?? {})) rotations.set(id, 'jointRotation')
  for (const sample of instance?.poseDriver?.samples ?? []) {
    for (const id of Object.keys(sample.joints)) rotations.set(id, 'poseDriver')
  }
  return { rotations, weights }
}

/** Build bounded, detached summaries in decoded node order. A mesh ID is local
 * to its owning node. The topology address uses revision, node and mesh ID,
 * never a display name or vertex count. No source buffers leave the lease. */
export function faceInventoryPage(inventory: ModelInventory, instance: ModelContentInstance | undefined,
  owners: ReturnType<typeof faceTargetOwners>, options: FacePageOptions) {
  const { offset = 0, limit = 40, assetRevision } = options
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error('Face inventory requires a nonnegative row offset and a limit from 1 to 100.')
  if ((offset > 0 || assetRevision !== undefined) && assetRevision !== inventory.revision)
    throw new Error('Face inventory asset revision changed or missing. Restart at offset zero.')
  let cursor = 0, boneCount = 0, morphCount = 0, primitiveCount = 0
  const end = offset + limit
  const nodes = inventory.nodes.flatMap((node: ModelNodeInfo) => {
    const morphs = node.morphTargets ?? []
    const meshes = inventory.uvMeshes?.[node.id] ?? []
    const start = cursor
    cursor += 1 + morphs.length + meshes.length
    if (node.kind === 'Bone') boneCount++
    morphCount += morphs.length
    primitiveCount += meshes.length
    if (start >= end || cursor <= offset) return []
    const pose = instance?.nodes[node.id]
    const morphStart = start + 1
    const meshStart = morphStart + morphs.length
    const slots = inventory.materialSlots?.[node.id] ?? []
    return [{
      nodeId: node.id, parentId: node.parentId, kind: node.kind,
      name: (pose?.name ?? node.name).slice(0, 120), sourceName: node.name.slice(0, 120),
      hasSavedPose: !!pose, frozen: !!pose?.frozen, continued: start < offset,
      rotationOwner: owners.rotations.get(node.id) ?? null,
      weightsOwner: owners.weights.get(node.id) ?? null,
      morphTargets: morphs.slice(Math.max(0, offset - morphStart), Math.max(0, end - morphStart))
        .map(target => ({ index: target.index, name: target.name.slice(0, 120), restWeight: target.weight })),
      primitives: meshes.slice(Math.max(0, offset - meshStart), Math.max(0, end - meshStart))
        .map(mesh => ({
          meshId: mesh.id, primitiveId: slots.find(slot => slot.meshId === mesh.id)?.id ?? null,
          vertexCount: mesh.vertexCount, triangleCount: mesh.triangleCount,
        })),
    }]
  })
  if (offset > 0 && offset >= cursor) throw new Error('Face inventory offset is outside the decoded asset.')
  return { nodes, totalNodes: inventory.nodes.length, boneCount, morphCount, primitiveCount,
    totalRows: cursor, offset, nextOffset: end < cursor ? end : null }
}
