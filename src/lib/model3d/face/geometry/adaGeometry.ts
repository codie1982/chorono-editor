import { editorOutputResources, type OutputScope } from '../../../export/resources'
import { readModelDocument } from '../../source/readModelDocument'
import { encodeDerived, stream, type Stream } from '../../modeling/optimize/binary'
import { contentInstance, assertModelContent } from '../../content/modelContent'
import type { ModelInventory } from '../../content/types'
import type { Model3DData } from '../../types'
import { assertInstanceInventory } from '../../content/assertInstanceInventory'
import { neutralFaceValues, withModelFace, type ModelFaceSettings } from '../modelFaceSource'
import { append, palette } from './mesh.mjs'
import { eye, mouth } from './features.mjs'

import { ADA_FACE_BASE, faceGeometryDefaults, type FaceGeometryOptions } from './faceCalibration'
export { ADA_FACE_BASE, type FaceGeometryOptions } from './faceCalibration'
interface Part { name: string; nodeId: string; vertices: number; triangles: number; roles: string[] }
interface GeometryReport {
  sourceRevision: string
  mapping: { name: string; nodeId: string; jointIndex: number; pivot: number[]; weightedRows: number }[]
  binding: Omit<ModelFaceSettings,'values'>
  geometry: { parts: Part[]; bodyTriangles: number }
}

/** Restore painted skin to the head. Eye weights move to the two globes.
 * The 64-02 source uses binary fractions so the sum remains exact. */
function detach(rows: Stream[]) {
  const j = rows[3].data, w = rows[4].data
  for (let k = 0; k < j.length; k++) {
    if (j[k] !== 67 && j[k] !== 68) continue
    const offset = k - k%4
    const head = j.subarray(offset,offset+4).indexOf(5)
    if (head < 0) j[k] = 5
    else {
      w[offset+head] += w[k]
      j[k] = w[k] = 0
    }
  }
}

/** Count weighted rows over all parts. Refuse partial or stale bindings. */
function inspect(doc: ReturnType<typeof readModelDocument>['json'],rows: Stream[],report: GeometryReport) {
  for (const mesh of doc.meshes) {
    const { JOINTS_0, WEIGHTS_0 } = mesh.primitives[0].attributes
    const j = rows[JOINTS_0].data, w = rows[WEIGHTS_0].data
    for (let i = 0; i < j.length; i+=4) {
      let sum = 0
      for (let k = i; k < i+4; ++k) {
        if (!(w[k] >= 0 && j[k] < 69)) throw Error('Invalid facial joint.')
        if (w[k] && j[k] >= 66) report.mapping[j[k]-66].weightedRows++
        sum += w[k]
      }
      if (!(Math.abs(sum-1) < 1e-8)) throw Error('Invalid facial weight sum.')
    }
  }
}

/** Build a private GLB from a verified 64-02 input. Work in bind space,
 * Y up, +Z forward. Copy bytes before hashing so a changing caller cannot
 * invalidate the calibration. The caller owns and releases the output pin. */
export function buildAdaGeometry(input: ArrayBuffer, options: FaceGeometryOptions = faceGeometryDefaults,
  signal?: AbortSignal) {
  return editorOutputResources.run((scope, abort) => buildAdaGeometryInScope(scope, input, options, abort), { signal })
}

/** Scoped variant for the character project exporter. Never queue a
 * second output operation from within a running output job. */
export async function buildAdaGeometryInScope(scope: OutputScope, input: ArrayBuffer, options: FaceGeometryOptions, abort: AbortSignal) {
    const { irisPercent, lipPercent } = options
    if (!(irisPercent >= 85 && irisPercent <= 105 && lipPercent >= 90 && lipPercent <= 105))
      throw Error('Choose iris size 85–105% and lip width 90–105%.')
    if (input.byteLength > 16*1024**2) throw Error('Face source exceeds 16 MiB.')
    const temp = scope.child()
    try {
      const bytes = temp.own(Math.max(1,input.byteLength), () => input.slice(0)).value
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
      if (Array.from(digest,x => x.toString(16).padStart(2,'0')).join('') !== ADA_FACE_BASE)
        throw Error('Face geometry requires the unmodified Ada 64-02 rig.')
      scope.check(abort)
      const { json: doc,binary } = readModelDocument(bytes)
      if (!binary || doc.meshes[0].primitives[0].targets) throw Error('Unexpected facial topology.')
      const rows = doc.accessors.map((_:unknown,index:number) => stream(doc,binary,index))
      const report: GeometryReport = { sourceRevision: ADA_FACE_BASE, geometry: { parts: [], bodyTriangles: 0 },
        mapping: [[0,.925,.054],[.070,.997,.112],[-.072,.996,.112]].map((pivot,i) => ({
          name: doc.nodes[68+i].name, nodeId: 'n'+(68+i), jointIndex: 66+i, pivot, weightedRows: 0 })),
        binding: { jaw: { nodeId:'n68',axis:'x',degrees:6 }, eyes: { leftId:'n69',rightId:'n70',
          horizontal:{axis:'y',degrees:9},vertical:{axis:'x',degrees:-7} }, morphs:{} } }
      detach(rows)
      const images = await palette(doc,temp,abort)
      scope.check(abort)
      const parts = [...eye(doc,rows,report.mapping[1],'L',irisPercent/100),
        ...eye(doc,rows,report.mapping[2],'R',irisPercent/100), ...mouth(rows,lipPercent/100)]
      for (const mesh of parts) append(doc,rows,report,mesh)
      report.geometry.bodyTriangles = rows[5].a.count / 3
      inspect(doc,rows,report)
      const output = scope.own(16*1024**2,() => encodeDerived(doc,binary,rows,images)).value
      readModelDocument(output)
      return { output, report }
    } finally { temp.dispose() }
}

/** Rebind a detached character to its decoded copy. Keep placement, clip,
 * existing bone limits and authored materials. Topology-bound corrections
 * cannot be migrated by vertex index and prevent publication. */
export function bindAdaGeometry(data: Model3DData, inventory: ModelInventory, report: GeometryReport): Model3DData {
  const content = data.content, source = content?.instances.primary
  if (!content || !source || source.revision !== ADA_FACE_BASE || source.frozen || source.meshSkins ||
    source.meshUvs || source.calibration || source.poseDriver || source.poseLibrary?.length ||
    Object.values(source.nodes).some(node => node.frozen) || Object.keys(source.face?.morphs ?? {}).length)
    throw Error('Use a clean, unlocked 64-02 rig without topology edits, poses, drivers or calibration.')
  const base = contentInstance(source.assetId,inventory)
  // Preserve sparse pose ownership. Materializing rest rotations for a
  // native clip would author them again, including cross-engine rounding.
  const nodes = { ...source.nodes }
  for (const {nodeId} of [...report.mapping,...report.geometry.parts]) {
    const rest = base.nodes[nodeId]
    nodes[nodeId] = { ...rest,...nodes[nodeId],position:rest.position }
  }
  const primary = { ...source,nodes,revision:inventory.revision,name:'Ada · Face 64-03',
    materials:{ ...base.materials,...source.materials } }
  const model = withModelFace({ ...data,content:{ ...content,instances:{...content.instances,primary} } },
    'primary',inventory,{ ...report.binding,...source.face,morphs:report.binding.morphs,
      values:{ ...neutralFaceValues(),...source.face?.values } })
  assertModelContent(model.content!)
  assertInstanceInventory(model.content!.instances.primary,inventory)
  return model
}
