import type { ModelContentInstance, ModelInventory } from '../../content/types'
import type { Model3DData } from '../../types'
import type { ImportedUvMesh } from '../../uv/importedUvChannels'
import { scaleSkinInfluences, type SkinInfluence } from '../../../animation/skin/skinInfluences'
import { setNativeInfluence } from './nativeSkinBinding'

export type WeightRows = Readonly<Record<string, readonly SkinInfluence[]>>
export type ImportedWeights = Readonly<Record<string, WeightRows>>
export type WeightEdit = { nodeId: string; meshId: string; first: number; last: number } & (
  | { kind: 'reset_weights' }
  | { kind: 'set_weights'; boneId: string; weight: number; lockedBoneIds?: readonly string[] }
)
export const MAX_EDITED_VERTICES = 4096
const address = (node: string, id: string) => node + '.' + id

/** Borrowed access follows the descriptor's lifetime, with no buffers in
 * a structured clone, inventory response, scene or history snapshot. */
export const originalSkinRows = new WeakMap<ImportedUvMesh, (vertex: number) => SkinInfluence[]>()

/** List only revision-bound primitives that expose actual glTF joint streams. */
export function weightedMeshes(inventory: ModelInventory) {
  return Object.entries(inventory.uvMeshes ?? {}).flatMap(([nodeId, meshes]) =>
    meshes.flatMap((mesh) =>
      mesh.skinJoints
        ? [{ nodeId, meshId: mesh.id, vertexCount: mesh.vertexCount, joints: mesh.skinJoints }]
        : [],
    ),
  )
}

/** Reject invalid sparse rows on reopen, then check precise primitive,
 * accessor and bone identity once a matching source is loaded. */
export function assertImportedWeights(instance: ModelContentInstance, inventory?: ModelInventory) {
  const table = instance.skinWeights
  if (table === undefined) return
  const record = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length
  if (!record(table) || (inventory && instance.revision !== inventory.revision))
    throw Error('Invalid or stale imported weights.')
  let total = 0
  for (const [key, rows] of Object.entries(table)) {
    const [node, id] = key.split('.')
    const mesh = inventory?.uvMeshes?.[node]?.find((m) => m.id === id)
    if (
      !/^n\d+\.g\d+$/.test(key) ||
      !Object.hasOwn(instance.nodes, node) ||
      !record(rows) ||
      (inventory && !mesh?.skinJoints)
    )
      throw Error('Missing imported weight owner or skeleton.')
    for (const [vertex, row] of Object.entries(rows)) {
      if (
        ++total > MAX_EDITED_VERTICES ||
        !/^(0|[1-9]\d*)$/.test(vertex) ||
        !Number.isSafeInteger(+vertex) ||
        (mesh && +vertex >= mesh.vertexCount) ||
        !Array.isArray(row) ||
        !row.length ||
        row.length > 4 ||
        row.some(
          (w) =>
            !w ||
            typeof w.boneId !== 'string' ||
            !/^n\d+$/.test(w.boneId) ||
            (mesh && !mesh.skinJoints!.includes(w.boneId)) ||
            !Number.isFinite(w.weight) ||
            w.weight <= 0 ||
            w.weight > 1,
        ) ||
        new Set(row.map((w) => w.boneId)).size !== row.length ||
        Math.abs(row.reduce((a, w) => a + w.weight, 0) - 1) > 1e-6
      )
        throw Error('Check imported vertex limits, bone IDs and normalized weights.')
    }
  }
}

/** Read the edited row or merge duplicate source joint slots, normalizing
 * quantized GLB weights once. The loader owns the original streams. */
export function vertexWeights(
  instance: ModelContentInstance,
  node: string,
  mesh: ImportedUvMesh,
  vertex: number,
): readonly SkinInfluence[] {
  const row = instance.skinWeights?.[address(node, mesh.id)]?.[vertex]
  if (row) return row
  const original = originalSkinRows.get(mesh)?.(vertex)
  if (!original) throw Error('Reload the original skin before painting.')
  const weights = new Map<string, number>()
  for (const w of original) {
    if (!w.boneId || !Number.isFinite(w.weight) || w.weight < 0)
      throw Error('Invalid original joint weights.')
    if (w.weight) weights.set(w.boneId, (weights.get(w.boneId) ?? 0) + w.weight)
  }
  return scaleSkinInfluences(
    Array.from(weights, ([boneId, weight]) => ({ boneId, weight })),
    1,
  )
}

/** Apply one inclusive, zero-based accessor range atomically. Weight locks
 * apply to this operation. A reset removes overrides and restores exact
 * GLB streams. Bones, bind matrices and source bytes are never modified. */
export function editImportedWeights(
  model: Model3DData,
  instanceId: string,
  inventory: ModelInventory,
  edit: WeightEdit,
): Model3DData {
  const content = model.content,
    instance = content?.instances[instanceId]
  const { nodeId, meshId, first, last } = edit
  const node = instance?.nodes[nodeId],
    mesh = inventory.uvMeshes?.[nodeId]?.find((m) => m.id === meshId)
  if (
    !content ||
    !instance ||
    !node ||
    !mesh?.skinJoints ||
    instance.revision !== inventory.revision ||
    instance.frozen ||
    instance.visible === false ||
    node.frozen ||
    !node.visible
  )
    throw Error('Select a visible, unlocked mesh with its original skeleton.')
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 0 ||
    last < first ||
    last >= mesh.vertexCount ||
    last - first >= MAX_EDITED_VERTICES
  )
    throw Error('Choose a valid range of up to 4096 vertices.')
  const key = address(nodeId, meshId)
  const { skinWeights, ...base } = instance
  const table = { ...skinWeights },
    rows = { ...table[key] }
  const bones = mesh.skinJoints.map((id) => ({ id, deform: true }))
  const locked = new Set(edit.kind === 'set_weights' ? edit.lockedBoneIds : [])
  if (Array.from(locked).some((id) => !mesh.skinJoints!.includes(id))) throw Error('Unknown locked joint.')
  for (let i = first; i <= last; i++) {
    if (edit.kind === 'reset_weights') delete rows[i]
    else
      rows[i] = setNativeInfluence(
        vertexWeights(instance, nodeId, mesh, i),
        bones,
        edit.boneId,
        edit.weight,
        locked,
      )
  }
  if (Object.keys(rows).length) table[key] = rows
  else delete table[key]
  const next = Object.keys(table).length ? { ...base, skinWeights: table } : base
  assertImportedWeights(next, inventory)
  return { ...model, content: { ...content, instances: { ...content.instances, [instanceId]: next } } }
}
