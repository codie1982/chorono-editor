import { pointParents } from '../../model3d/links/modelLookAt'
import { checkLookAtHierarchy } from '../../model3d/links/applyModelLookAt'
import { contactCues } from '../../model3d/rig/footContacts'
import { withModelContent } from '../../model3d/content/modelContent'
import type { ModelInventory } from '../../model3d/content/types'
import { modelIkChain, withModelIk, type ModelIkSettings } from '../../model3d/rig/modelRigSource'
import { modelAssetService } from '../../model3d/resources/ModelAssetService'
import type { ChronoScene } from '../../types'

interface ModelRigAddress {
  ownerId: string
  instanceId: string
}

export interface ModelIkEdit extends ModelRigAddress {
  assetRevision: string
  ik: Omit<ModelIkSettings, 'chainLength'> | null
}

/** Resolve the source owner named by the caller and hold its asset lease only
 * during inspection or preparation. The editor owns authorization and commit. */
export async function withModelInventory<T>(scene: ChronoScene, address: ModelRigAddress, signal: AbortSignal,
  read: (target: NonNullable<ReturnType<typeof resolveTarget>>, inventory: ModelInventory) => T): Promise<T> {
  const target = resolveTarget(scene, address)
  if (!target) throw new Error('Choose an existing 3D source layer or project 3D scene.')
  const { data } = target
  const instances = data.content?.instances
  const instance = instances && Object.hasOwn(instances, address.instanceId) ? instances[address.instanceId] : undefined
  if (!instance && (instances || address.instanceId !== 'primary')) throw new Error('3D content instance not found.')
  const asset = scene.assets.find(item => item.id === (instance?.assetId ?? data.assetId) && item.type === 'model3d')
  if (!asset) throw new Error('3D model asset is missing.')
  const lease = await modelAssetService.acquire(asset, { signal })
  try {
    signal.throwIfAborted()
    const inventory = lease.value.inventory
    if (!inventory || instance && instance.revision !== inventory.revision) throw new Error('3D asset revision differs from the scene binding.')
    return read(target, inventory)
  } finally {
    lease.release()
  }
}

/** Select the explicit project scene or source layer by stable owner id. A
 * thin layer shares its source owner's rig settings and cannot write them. */
function resolveTarget(scene: ChronoScene, { ownerId }: ModelRigAddress) {
  const project = scene.projectModelScenes?.find(item => item.id === ownerId)
  if (project) return { data: project.model3d, project }
  const layer = scene.layers.find(item => item.id === ownerId && item.type === 'model3d' && !item.instanceOf)
  return layer?.model3d ? { data: layer.model3d, layer } : undefined
}

/** Before publishing a scripted or batched Look At edit, check the decoded
 * parent graph. Each inventory lease is released after copying its node and
 * revision metadata. The editor rechecks the document revision at commit. */
export async function verifyLookAtEdits(before: ChronoScene, scene: ChronoScene, signal: AbortSignal) {
  for (const owner of [...scene.layers, ...(scene.projectModelScenes ?? [])]) {
    const data = owner.model3d
    if (!data) continue
    const parents = pointParents(data)
    if (!data.lookAt && !parents.size) continue
    const old = resolveTarget(before, {ownerId:owner.id,instanceId:'primary'})?.data
    if (JSON.stringify(data.lookAt) === JSON.stringify(old?.lookAt) && old
      && JSON.stringify(Array.from(parents)) === JSON.stringify(Array.from(pointParents(old)))) continue
    const ids = new Set((data.lookAt?.links ?? []).flatMap(l => [l.source.instanceId, l.target.instanceId]))
    parents.forEach(ref => ids.add(ref.instanceId))
    const inventory = new Map<string, ModelInventory>()
    for (const instanceId of Array.from(ids)) {
      if (!data.content?.instances[instanceId]) continue
      inventory.set(instanceId, await withModelInventory(scene, {ownerId:owner.id, instanceId}, signal,
        (_, info) => ({ ...info, nodes: [...info.nodes] })))
    }
    checkLookAtHierarchy(data, id => inventory.get(id))
  }
}

/** Return detached eligible chain IDs and saved IK and pose driver settings.
 * The returned asset revision identifies the decoded inventory. */
export function inspectModelIk(scene: ChronoScene, address: ModelRigAddress, signal: AbortSignal) {
  return withModelInventory(scene, address, signal, ({ data }, inventory) => {
    const nodes = new Map(inventory.nodes.map(node => [node.id, node]))
    const chains = inventory.nodes.flatMap(tip => {
      const chain = modelIkChain(tip.id, id => nodes.get(id))
      return chain ? [{ ...chain, name: tip.name.slice(0, 120) }] : []
    })
    const instance = data.content?.instances[address.instanceId]
    return { ownerId: address.ownerId, instanceId: address.instanceId, assetRevision: inventory.revision, chains,
      ...(instance?.rig?.ik.contacts && {contactCues:contactCues(instance.rig.ik.contacts)}),
      ik: structuredClone(instance?.rig?.ik ?? null), poseDriver: structuredClone(instance?.poseDriver ?? null) }
  })
}

/** Prepare only the addressed model's new portable source. Save may promote a
 * legacy primary model via the native defaults. A missing control removal
 * returns the original snapshot. A stale asset revision rejects either edit. */
export function editModelIk(scene: ChronoScene, edit: ModelIkEdit, signal: AbortSignal): Promise<ChronoScene> {
  return withModelInventory(scene, edit, signal, ({ data, project, layer }, inventory) => {
    if (edit.assetRevision !== inventory.revision) throw new Error('3D IK asset revision changed. Inspect the instance again.')
    if (!edit.ik && !data.content?.instances[edit.instanceId]?.rig) return scene
    const model3d = withModelIk(withModelContent(data, inventory), edit.instanceId, inventory,
      edit.ik ? { ...edit.ik, chainLength: 2 } : null)
    return project
      ? { ...scene, projectModelScenes: scene.projectModelScenes!.map(item => item === project ? { ...item, model3d } : item) }
      : { ...scene, layers: scene.layers.map(item => item === layer ? { ...item, model3d } : item) }
  })
}
