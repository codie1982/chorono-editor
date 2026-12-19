import { planUvPack, type UvPackResult } from '../../model3d/uv/pack/planUvPack'
import { setUvPackTile, setUvPackPolicy, type UvIslandPackPolicy } from '../../model3d/uv/pack/uvPackingSource'
import { inspectUvQuality } from '../../model3d/uv/quality/inspectUvQuality'
import { uvTileForPoints } from '../../model3d/uv/uvTiles'
import type { UvPoint } from '../../model3d/uv/modelUvChannels'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { ChronoScene } from '../../types'
import { hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { objectMeshSnapshot } from '../../model3d/modeling/poly/editableMesh'
import { updatePrimitive, type PrimitiveObject } from '../../model3d/modeling/poly/primitiveSource'
import { editPrimitiveUv, editPrimitiveUvEdges, primitiveUvProjectionFaces, primitiveUvSource, projectPrimitiveUv } from '../../model3d/uv/primitiveUvChannels'
import { buildUvTopology, uvCornerPointId, uvCutCorners } from '../../model3d/uv/uvTopology'
import { unwrapModelUv, type UvUnwrapMethod } from '../../model3d/uv/unwrap/unwrapModelUv'
import { relaxModelUv } from '../../model3d/uv/unwrap/relaxModelUv'
import { makeModel3DContentCommand, resolveModelOwner } from './Model3DContentCommand'

type Edit = {kind:'mark'|'clear'|'cut', edgeIds:string[]}
  | {kind:'pin',cornerIds:string[],enabled:boolean}
  | {kind:'unwrap',faceIds:string[],method?:UvUnwrapMethod,autoCut?:boolean}
  | {kind:'relax',faceIds:string[],iterations?:number,strength?:number,preserveBoundary?:boolean}
  | {kind:'tile',tile:number,resolution:UvPoint}
  | {kind:'policy',faceIds:string[],policy:UvIslandPackPolicy}
  | {kind:'pack',faceIds:string[],targetTiles?:number[],gap:number,border:number,rotate?:boolean,fitToTile?:boolean,
    resolution:UvPoint,profile?:'contour'|'rectangle',scale?:number}
type Target = {ownerId:string,objectId:string,channelId?:string}
const id = {type:'string',minLength:1,maxLength:160}
const target = {ownerId:{...id,description:'Source box or project 3D scene ID.'},
  objectId:{...id,description:'Native primitive or editable mesh ID. Imported nodes require the UV workspace.'},
  channelId:{...id,description:'Stable UV channel ID. Defaults to the first channel.'}}
const ids = {type:'array',items:id,minItems:1,maxItems:512,uniqueItems:true}
const tile = {type:'integer',minimum:1001,maximum:41960}
const tiles = {type:'array',minItems:1,maxItems:128,items:tile,uniqueItems:true}
const resolution = {type:'array',minItems:2,maxItems:2,items:{type:'integer',minimum:1,maximum:32768},
  description:'Fallback tile 1001 width and height in pixels. Explicit tile sizes take precedence.'}
const lock = {type:'boolean',description:'Supply true to lock. Omit to clear.'}
const pixels = {type:'number',minimum:0,maximum:32768}
const operation: import("../../ai/types").AIToolProperty = {description:'Native UV edit. A pin fixes a face corner at its current UV. Supply explicit faces for a bounded solve.',
  anyOf:[
    {type:'object',additionalProperties:false,properties:{kind:{enum:['tile']},tile,resolution},required:['kind','tile','resolution']},
    {type:'object',additionalProperties:false,properties:{kind:{enum:['policy']},faceIds:ids,policy:{type:'object',additionalProperties:false,
      description:'Replace locks on these faces. Empty clears. Allowed tiles must be configured.',
      properties:{position:lock,rotation:lock,scale:lock,tile,allowed:tiles}}},required:['kind','faceIds','policy']},
    {type:'object',additionalProperties:false,properties:{kind:{enum:['pack']},faceIds:ids,targetTiles:tiles,gap:pixels,border:pixels,
      rotate:{type:'boolean'},fitToTile:{type:'boolean'},resolution,profile:{enum:['rectangle','contour']},scale:{type:'number',minimum:.01,maximum:4}},
      required:['kind','faceIds','resolution','gap','border']},
    {type:'object',additionalProperties:false,properties:{kind:{enum:['mark','clear','cut']},edgeIds:ids},required:['kind','edgeIds']},
    {type:'object',additionalProperties:false,properties:{kind:{enum:['pin']},cornerIds:ids,enabled:{type:'boolean'}},required:['kind','cornerIds','enabled']},
    {type:'object',additionalProperties:false,properties:{kind:{enum:['unwrap']},faceIds:ids,autoCut:{type:'boolean'},
      method:{enum:['automatic','lscm','convex','abf++','arap','slim']}},required:['kind','faceIds']},
    {type:'object',additionalProperties:false,properties:{kind:{enum:['relax']},faceIds:ids,
      iterations:{type:'integer',minimum:1,maximum:32},strength:{type:'number',exclusiveMinimum:0,maximum:1},
      preserveBoundary:{type:'boolean'}},required:['kind','faceIds']},
  ]}

/** Fingerprint the evaluated rest corners (including position and winding)
 * and channel ownership together. A resize invalidates a solver preview even
 * when the logical vertex and edge IDs have not changed. */
function basis(object: PrimitiveObject, channelId?:string) {
  const mesh = objectMeshSnapshot(object)
  const source = primitiveUvSource(object,mesh)
  const channel = channelId ? source.channels.find(c=>c.id===channelId) : source.channels[0]
  if (!channel) throw new Error('Unknown UV channel.')
  const faces = primitiveUvProjectionFaces(mesh)
  const topology = buildUvTopology(faces,channel,corner=>uvCornerPointId(channel,corner))
  const fingerprint = hashCanonicalRecords('model-uv-v1',[object.id,JSON.stringify(faces),JSON.stringify(channel)])
  return {object,source,channel,topology,fingerprint}
}

/** Native seam intent is separate from cutting. Unwrap and Relax use the
 * workspace validators and unit-square metric. No client-supplied coordinates
 * are trusted and no detached result is applied to a different basis. */
function apply(input:ReturnType<typeof basis>, edit:Edit, report?:(result:UvPackResult)=>void) {
  const {object,source,channel,topology} = input
  if ('edgeIds' in edit) {
    if (edit.edgeIds.some(id=>!topology.edges.has(id))) throw new Error('Unknown UV edge.')
    return editPrimitiveUvEdges(object,source,channel.id,edit.kind,edit.edgeIds,
      edit.kind==='cut'?uvCutCorners(topology,edit.edgeIds):{})
  }
  if (edit.kind==='pin') {
    const byId = new Map(Array.from(topology.faces.values()).flatMap(f=>f.corners.map(c=>[c.id,c.uv] as const)))
    const values = Object.fromEntries(edit.cornerIds.map(id=>{
      const uv = byId.get(id)
      if (!uv) throw new Error('Unknown UV corner.')
      return [id,edit.enabled?{uv}:null]
    }))
    return editPrimitiveUv(object,source,{kind:'pins',channelId:channel.id,values}).object
  }
  if (edit.kind==='tile') return editPrimitiveUv(object,source,{kind:'packing',channelId:channel.id,
    value:setUvPackTile(channel.packing,edit.tile,edit.resolution)}).object
  const {faceIds} = edit
  if (faceIds.some(id=>!topology.faces.has(id))) throw new Error('Unknown UV face.')
  const scope = {topology,faceIds,pins:channel.pins??{}}
  if (edit.kind==='policy') return editPrimitiveUv(object,source,{kind:'packing',channelId:channel.id,
    value:setUvPackPolicy(channel.packing,faceIds,edit.policy)}).object
  if (edit.kind==='pack') {
    if (topology.faces.size>512) throw Error('Use UV workspace for packing more than 512 faces.')
    if (edit.fitToTile && edit.scale!==undefined) throw Error('Choose scale or fitToTile.')
    const result=planUvPack({...scope,packing:channel.packing,resolution:edit.resolution,options:{
      profile:edit.profile??'contour',gap:edit.gap,border:edit.border,rotate:edit.rotate??true,
      fitToTile:edit.fitToTile,scale:edit.scale,rasterCell:4,allowHoles:false,targetTiles:edit.targetTiles}})
    report?.(result)
    return projectPrimitiveUv(object,source,channel.id,result.corners,[],result.pins,undefined,{points:result.points})
  }
  if (edit.kind==='unwrap') {
    const result = unwrapModelUv({...scope,autoCut:edit.autoCut??false,method:edit.method})
    return projectPrimitiveUv(object,source,channel.id,result.corners,result.cuts)
  }
  const result = relaxModelUv({...scope,options:{goal:'shape',strength:edit.strength??0.5,
    iterations:edit.iterations??4,preserveBoundary:edit.preserveBoundary??true}})
  return projectPrimitiveUv(object,source,channel.id,result.corners)
}

/** Page by logical face. An island may span pages, with stable IDs and total
 * sizes. A preview returns proposed UVs with the original commit fingerprint. */
function inspect(scene:ChronoScene,args:Target & {preview?:Edit,qualityResolution?:UvPoint,offset?:number,limit?:number}) {
  const {model} = resolveModelOwner(scene,args.ownerId)
  const object = model.modeling?.objects.find(item=>item.id===args.objectId)
  if (!object || object.referenceOf) throw new Error('Choose the native mesh source.')
  const original = basis(object,args.channelId)
  let pack
  const {source,channel,topology} = args.preview ? basis(apply(original,args.preview,result=>{
    const {protected:fixed,transfers,minimumGap,edgeClearance,tiles,placedCoverage}=result
    pack={fixed,transfers,minimumGap,edgeClearance,tiles,placedCoverage}
  }),original.channel.id) : original
  const resolution=args.preview?.kind==='pack'?args.preview.resolution:args.qualityResolution
  if(resolution && topology.faces.size>512)throw Error('Use UV workspace to measure more than 512 faces.')
  const quality=resolution && inspectUvQuality({topology,faceIds:[],resolution,anisotropyLimit:4,packing:channel.packing})
  const offset = args.offset??0
  return {fingerprint:original.fingerprint,pack,packing:channel.packing,
    quality:quality&&{resolution,units:quality.units,totals:quality.totals,islands:quality.islands,overlap:quality.overlap},channelId:channel.id,channels:source.channels.map(({id,name,set})=>({id,name,set})),
    count:topology.faces.size,islandCount:topology.islands.size,offset,preview:!!args.preview,
    faces:Array.from(topology.faces.values()).slice(offset,offset+(args.limit??50)).map(face=>{
      const island = topology.faceIsland.get(face.id)!
      return {id:face.id,tile:uvTileForPoints(face.corners.map(c=>c.uv)),island,islandSize:topology.islands.get(island)?.length,
        corners:face.corners.map(({id,pointId,uv})=>({id,pointId,uv,pin:channel.pins?.[id]})),
        edges:face.edges.map(id=>({id,seam:topology.seams.has(id),cut:topology.cuts.has(id)}))}
    })}
}

/** Register paired preview and transactional edit actions for native meshes. */
export function registerModel3DUvActions(registry:ActionRegistry) {
  registry.register<Target & {preview?:Edit,qualityResolution?:UvPoint,offset?:number,limit?:number}>({
    id:'model3d.inspectUv',toolName:'get_model3d_uv',description:'Read native rest UV channels, islands, corners, seams and pins or preview an edit. Pack reports pixel gaps. qualityResolution measures overlap and texel density in local mesh units. Use the original fingerprint to publish.',
    parameters:{type:'object',properties:{...target,preview:operation,qualityResolution:resolution,offset:{type:'integer',minimum:0},
      limit:{type:'integer',minimum:1,maximum:100}},required:['ownerId','objectId']},
    read:(args,scene)=>JSON.stringify(inspect(scene,args)),
  })
  registry.register<Target & {fingerprint:string,edit:Edit}>({
    id:'model3d.editUv',toolName:'edit_model3d_uv',description:'Mark, clear or cut seams, pin corners, unwrap, relax, configure UDIM tiles and locks or pack up to 512 faces of a native mesh in one Undo.',
    parameters:{type:'object',properties:{...target,edit:operation,fingerprint:{...id,description:'Current fingerprint from get_model3d_uv.'}},
      required:['ownerId','objectId','channelId','fingerprint','edit']},
    toCommand:(args,scene)=>makeModel3DContentCommand(scene,args.ownerId,'Edit 3D UV',data=>
      updatePrimitive(data,args.objectId,object=>{
        if (object.referenceOf) throw new Error('Choose the native mesh source.')
        const input = basis(object,args.channelId)
        if (input.fingerprint!==args.fingerprint) throw new Error('UV topology or channel changed. Read and preview again.')
        return apply(input,args.edit)
      })),
  })
}
