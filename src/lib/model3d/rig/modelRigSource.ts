import { assertFootContacts, type FootContact } from './footContacts'
import { removeModelIkTracks } from '../animation/removeInstanceTracks'
import { assertModelFaceSource } from '../face/modelFaceSource'
import { copyModelNodePose } from '../content/nodePose'
import type { ModelContentInstance, ModelInventory, ModelNodeInfo, ModelVector } from '../content/types'
import type { Model3DData } from '../types'

/** Frame result reported by both the saved and temporary IK paths. */
export type ModelIkStatus = 'straight-knee' | 'reached' | 'clamped' | 'blended' | 'disabled' | 'unsupported-transform' | 'degenerate-chain'

/** Offsets in normalized instance axes. Target starts at the sampled FK tip
 * and pole at the sampled root. Influence blends local joint rotations. */
export interface ModelIkSettings {
  readonly tipId: string
  readonly chainLength: 1 | 2
  readonly targetOffset: ModelVector
  readonly poleOffset: ModelVector
  readonly influence: number
  readonly contacts?:readonly FootContact[]
}

/** One authored two-link chain on an imported skeleton. Bone IDs belong to
 * the exact asset bytes. Instances share that skeleton and own their settings. */
export interface ModelRigSource {
  readonly version: 1
  readonly assetRevision: string
  readonly ik: ModelIkSettings & { readonly chainLength: 2; readonly rootId: string; readonly middleId: string }
}

/** Validate portable source before resources are decoded. Hierarchy is checked
 * against the matching inventory separately. Missing rig means legacy FK. */
export function assertModelRigSource(instance: ModelContentInstance): void {
  const rig = instance.rig
  if (rig === undefined) return
  const ik = rig?.ik
  if(ik?.contacts!==undefined)assertFootContacts(ik.contacts)
  const inRange = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max
  const validOffset = (offset: ModelVector) => offset && [offset.x, offset.y, offset.z].every(value => inRange(value, -10, 10))
  if (rig?.version !== 1 || rig.assetRevision !== instance.revision || ik?.chainLength !== 2
    || new Set([ik.rootId, ik.middleId, ik.tipId]).size !== 3
    || ![ik.rootId, ik.middleId, ik.tipId].every(id => typeof id === 'string' && /^n\d+$/.test(id) && Object.hasOwn(instance.nodes, id))
    || !validOffset(ik.targetOffset) || !validOffset(ik.poleOffset) || !inRange(ik.influence, 0, 1)) {
    throw new Error('Invalid or stale 3D IK binding.')
  }
}

/** Resolve the tip and its two immediate bone ancestors by stable source ID.
 * Unavailable nodes or non-bone parents make a tip ineligible. */
export function modelIkChain(tipId: string, node: (id: string) => ModelNodeInfo | undefined) {
  const tip = node(tipId)
  const middle = tip?.parentId ? node(tip.parentId) : undefined
  const root = middle?.parentId ? node(middle.parentId) : undefined
  if (tip?.kind !== 'Bone' || middle?.kind !== 'Bone' || root?.kind !== 'Bone') return undefined
  return { tipId, middleId: middle.id, rootId: root.id }
}

/** Confirm that the saved IDs denote consecutive bones on the decoded source.
 * A dissimilar revision or hierarchy requires explicit setup. */
export function assertModelRigInventory(instance: ModelContentInstance, inventory: ModelInventory): void {
  const ik = instance.rig?.ik
  if (!ik) return
  const chain = modelIkChain(ik.tipId, id => inventory.nodes.find(node => node.id === id))
  if (instance.rig?.assetRevision !== inventory.revision || !chain || chain.middleId !== ik.middleId || chain.rootId !== ik.rootId)
    throw new Error('3D IK needs three consecutive bones from the bound asset revision.')
}

/** Replace the selected instance's authored chain, or remove it with null.
 * Removing an animated chain also removes its private clip tracks from
 * portable source. The caller owns Undo and any projected draft clip copies. */
export function withModelIk(data: Model3DData, instanceId: string, inventory: ModelInventory,
  settings: ModelIkSettings | null): Model3DData {
  const content = data.content, instance = content?.instances[instanceId]
  if (!content || !instance || instance.revision !== inventory.revision) throw new Error('Wait for the bound 3D asset before editing IK.')
  const { rig: oldRig, ...base } = instance
  if (!settings && !oldRig) return data
  let next: ModelContentInstance = base
  if (settings) {
    const chain = modelIkChain(settings.tipId, id => inventory.nodes.find(node => node.id === id))
    if (settings.chainLength !== 2 || !chain) throw new Error('Select a two-bone IK chain before saving.')
    const contacts=settings.contacts??(chain.tipId===oldRig?.ik.tipId?oldRig.ik.contacts:undefined)
    if(contacts)assertFootContacts(contacts,data)
    // Some project snapshots store only authored node poses. Bind the
    // missing chain bones from this revision without replacing any edits.
    const nodes={...base.nodes}
    for (const id of [chain.rootId,chain.middleId,chain.tipId]) {
      if (!Object.hasOwn(nodes,id)) nodes[id]=copyModelNodePose(inventory.nodes.find(n=>n.id===id)!)
    }
    next = { ...base, nodes, rig: { version: 1, assetRevision: instance.revision, ik: {
      ...chain,...(contacts?.length && {contacts:structuredClone(contacts)}), chainLength: 2, influence: settings.influence,
      targetOffset: { ...settings.targetOffset }, poleOffset: { ...settings.poleOffset },
    } } }
    assertModelRigSource(next)
    assertModelFaceSource(next)
  }
  const animation = !settings && data.animation
    ? { ...data.animation, clips: removeModelIkTracks(data.animation.clips, instanceId) } : data.animation
  return { ...data, ...(animation ? { animation } : {}), content: { ...content, instances: { ...content.instances, [instanceId]: next } } }
}
