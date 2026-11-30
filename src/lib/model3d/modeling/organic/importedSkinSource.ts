import type { ModelContentInstance, ModelInventory } from '../../content/types'
import type { ModelUvFaceTarget } from '../../inspection/types'
import { assertNativeSkinSource, type NativeSkinSource } from './nativeSkinSource'
import { nativeSkinVertexEvaluator } from './applyNativeSkin'
import type { MeshSnapshot } from '../poly/meshSnapshot'
import type { Model3DData } from '../../types'

/** Store the additive bind-space rig per decoded primitive in the enclosing
 * asset revision. The GLB remains the authoritative base geometry and rig. */
export const IMPORTED_RIG_VERTEX_LIMIT = 16384
export const IMPORTED_RIG_TRIANGLE_LIMIT = 24576
/** Imported anatomical cross-sections may be gently curved around a joint. */
export const IMPORTED_LOOP_PLANAR_DEVIATION = .22
export interface ImportedRigMesh {
  readonly guide: MeshSnapshot
  readonly bind: MeshSnapshot
}

export type ImportedSkinTable = Readonly<Record<string, Readonly<Record<string, NativeSkinSource>>>>

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** Admit only bounded mesh addresses and validated FK skin recipes. */
export function assertImportedSkinSource(instance: ModelContentInstance): void {
  const table = instance.meshSkins
  if (table === undefined) return
  if (!record(table) || Object.keys(table).length > 32) throw new Error('Invalid imported mesh Skin table.')
  for (const [node, rows] of Object.entries(table)) {
    if (!/^n\d+$/.test(node) || !Object.hasOwn(instance.nodes, node) || !record(rows) || !Object.keys(rows).length || Object.keys(rows).length > 8)
      throw new Error('Invalid imported mesh Skin owner.')
    for (const [mesh, source] of Object.entries(rows)) {
      if (!/^g\d+$/.test(mesh)) throw new Error('Invalid imported mesh Skin identity.')
      assertNativeSkinSource(source)
      if (source.morphs.length) throw new Error('Imported loop Skin uses its original GLB morph channels.')
    }
  }
}

/** Verify that every stored primitive still exists at the exact import revision. */
export function assertImportedSkinInventory(instance: ModelContentInstance, inventory: ModelInventory): void {
  for (const [node, rows] of Object.entries(instance.meshSkins ?? {})) for (const id of Object.keys(rows))
    if (instance.revision !== inventory.revision || !inventory.uvMeshes?.[node]?.some(mesh => mesh.id === id))
      throw new Error('Imported mesh Skin belongs to a missing primitive or a different asset revision.')
}

/** Replace one revision-scoped imported Skin from a validated committed basis.
 * The draft caller owns history, and never writes into the GLB asset. */
export function withImportedSkin(data: Model3DData, target: ModelUvFaceTarget, inventory: ModelInventory, mesh: MeshSnapshot, source: NativeSkinSource): Model3DData {
  const content = data.content, instance = content?.instances[target.instanceId], node = instance?.nodes[target.nodeId]
  if (!content || !instance || !node || !target.meshId || instance.revision !== inventory.revision) throw new Error('The imported mesh is no longer available.')
  if (instance.frozen || instance.visible === false || node.frozen || !node.visible) throw new Error('Show and unfreeze the imported mesh before editing its Skin.')
  const rows = instance.meshSkins?.[target.nodeId]
  const next: ModelContentInstance = { ...instance, meshSkins: { ...instance.meshSkins, [target.nodeId]: { ...rows, [target.meshId]: source } } }
  assertImportedSkinSource(next)
  assertImportedSkinInventory(next, inventory)
  nativeSkinVertexEvaluator(mesh, source)
  return { ...data, content: { ...content, instances: { ...content.instances, [target.instanceId]: next } } }
}
