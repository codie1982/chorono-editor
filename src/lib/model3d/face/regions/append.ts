import type { BufferAttribute, InterleavedBufferAttribute } from 'three'
import { packGlb } from '../../modeling/optimize/binary'
import { embedded, readModelDocument } from '../../source/readModelDocument'
import { contentInstance, assertModelContent } from '../../content/modelContent'
import { assertInstanceInventory } from '../../content/assertInstanceInventory'
import { assertTextureSetInventory } from '../../texture/modelTextureSets'
import type { ModelInventory } from '../../content/types'
import type { Model3DData } from '../../types'
import { neutralFaceValues, withModelFace, type FaceMorphChannel, type FaceMorphTarget } from '../modelFaceSource'
import { facePatch, regionRoles } from './patch'
import { regionLabels, regionIds, type FaceRegion } from './surface'

type Mapping = Partial<Record<FaceMorphChannel,FaceMorphTarget>>

/** Append to the first buffer, retaining all view, mesh, node, skin, clip
 * and material indices. This preserves interleaved and sparse accessors.
 * Old additional embedded buffers keep their data URIs. Only the private
 * parsed JSON changes. Caller owns the new GLB and the original stays intact. */
export function appendFaceRegions(input:ArrayBuffer,regions:readonly FaceRegion[]) {
  if (!regions.length || regions.length>regionIds.length || new Set(regions.map(r=>r.id)).size!==regions.length)
    throw Error('Select each face region at most once.')
  const {json:doc,binary} = readModelDocument(input)
  const buffer = doc.buffers?.[0]
  if (!buffer) throw Error('The model has no surface buffer.')
  const bytes = buffer.uri ? embedded(buffer.uri) : binary
  if (!bytes) throw Error('Missing embedded model data.')
  delete buffer.uri
  const parts = [bytes.subarray(0,buffer.byteLength)], offsets = [0]
  let length = (buffer.byteLength+3)&~3
  const morphs:Mapping = {}
  doc.materials ??= []
  doc.bufferViews ??= []
  // The loader assigns the first unused slot to implicit glTF defaults.
  const implicit = doc.materials.length
  for (const mesh of doc.meshes) for (const primitive of mesh.primitives) if (primitive.material === undefined) {
    if (doc.materials.length===implicit) doc.materials.push({name:'Default material'})
    primitive.material = implicit
  }

  /** All new streams are packed float attributes or unsigned short indices.
   * Positions (including morph deltas) need exact component bounds. */
  function save(attribute:BufferAttribute|InterleavedBufferAttribute,position=false) {
    const {array,itemSize,count} = attribute
    if (!(array instanceof Float32Array || array instanceof Uint16Array)) throw Error('Unexpected face attribute.')
    const bufferView = doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:array.byteLength})-1
    parts.push(new Uint8Array(array.buffer,array.byteOffset,array.byteLength))
    offsets.push(length)
    length += (array.byteLength+3)&~3
    const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity]
    if (position) array.forEach((v,i) => {
      min[i%3] = Math.min(min[i%3],v)
      max[i%3] = Math.max(max[i%3],v)
    })
    return doc.accessors.push({bufferView,count,componentType:array instanceof Uint16Array ? 5123:5126,
      type:itemSize===1 ? 'SCALAR' : 'VEC'+itemSize,...(position && {min,max})})-1
  }

  const sourceCount = doc.nodes.length
  for (const region of regions) {
    const parent = doc.nodes[region.parent]
    if (!regionIds.includes(region.id) || region.parent>=sourceCount || parent?.mesh===undefined ||
      (parent.skin!==undefined)!==!!region.skin) throw Error('The selected surface no longer matches this model.')
    const name = 'Face · '+regionLabels[region.id]
    const geometry = facePatch(region)
    try {
      const roles = regionRoles(region.id), attrs = geometry.attributes
      const attributes = {POSITION:save(attrs.position,true),NORMAL:save(attrs.normal),COLOR_0:save(attrs.color),
        ...(region.skin && {JOINTS_0:save(attrs.skinIndex),WEIGHTS_0:save(attrs.skinWeight)})}
      const material = doc.materials.push({name,doubleSided:true,
        pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:region.id.startsWith('eye') ? .29 : .73}})-1
      const targets = geometry.morphAttributes.position!.map(delta=>({POSITION:save(delta,true)}))
      const primitive = {attributes,indices:save(geometry.index!),material,targets}
      const mesh = doc.meshes.push({name,primitives:[primitive],weights:roles.map(()=>0),extras:{targetNames:roles}})-1
      const node = doc.nodes.push({name,mesh,skin:parent.skin})-1
      ;(parent.children ??= []).push(node)
      roles.forEach((role,index)=>{morphs[role]={nodeId:'n'+node,index}})
    } finally {geometry.dispose()}
  }
  buffer.byteLength = length
  const output = packGlb(doc,parts,length,offsets)
  readModelDocument(output)
  return {output,morphs}
}

/** Publish only after re-decoding the GLB. Preserve sparse poses, animation,
 * custom materials and existing assignments unless replacement was requested.
 * Appending leaves the original topology and bone order intact. Carry their
 * scoped references forward only after verifying the new decoded inventory. */
export function bindFaceRegions(data:Model3DData,inventory:ModelInventory,morphs:Mapping,replace=false) {
  const content = data.content, source = content?.instances.primary
  if (!content || !source || source.frozen || source.meshSkins || source.calibration)
    throw Error('Use an unlocked copy without a custom Skin modifier or measurement calibration.')
  const base = contentInstance(source.assetId,inventory), nodes = {...source.nodes}
  for (const {nodeId} of Object.values(morphs)) {
    const node = inventory.nodes.find(item=>item.id===nodeId)
    if (!node?.parentId || source.nodes[node.parentId]?.frozen) throw Error('Select an unlocked mesh.')
    nodes[nodeId] = base.nodes[nodeId]
  }
  const revision = inventory.revision
  const primary = {...source,nodes,revision,materials:{...base.materials,...source.materials},
    ...(source.rig && {rig:{...source.rig,assetRevision:revision}}),
    ...(source.poseDriver && {poseDriver:{...source.poseDriver,assetRevision:revision}}),
    ...(source.poseLibrary && {poseLibrary:source.poseLibrary.map(pose=>({...pose,revision}))})}
  const textureSets = data.textureSets && {...data.textureSets,sets:data.textureSets.sets.map(set=>
    set.assignment.kind==='imported' ? {...set,assignment:{...set.assignment,revision}} : set)}
  const old = source.face
  const model = withModelFace({...data,textureSets,content:{...content,instances:{...content.instances,primary}}},
    'primary',inventory,{...old,morphs:replace ? {...old?.morphs,...morphs} : {...morphs,...old?.morphs},
      values:{...neutralFaceValues(),...old?.values}})
  assertModelContent(model.content!)
  assertInstanceInventory(model.content!.instances.primary,inventory)
  for (const set of model.textureSets?.sets ?? []) assertTextureSetInventory(model,set,inventory)
  return model
}
