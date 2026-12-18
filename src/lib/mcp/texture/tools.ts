import { MATERIAL_TEXTURE_PORTS } from '../../model3d/material/materialGraph'
import { extra } from '../tools/extraTool'

export const textureMethods={read:'get_model3d_texture',edit:'edit_model3d_texture'} as const
const id={type:'string',minLength:1,maxLength:160}
const unit={type:'number',minimum:0,maximum:1}
const tile={type:'integer',minimum:1001,maximum:41960,description:'Registered UDIM number, default 1001.'}
const port={type:'string',enum:MATERIAL_TEXTURE_PORTS.map(item=>item.id),description:'Material texture channel.'}
const size={type:'array',minItems:2,maxItems:2,items:{type:'integer',minimum:1,maximum:32768}}
const value={oneOf:[unit,{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}],description:'Scalar in [0,1], RGB hex or linear tangent normal hex.'}
const point={type:'array',minItems:3,maxItems:3,items:{type:'number',minimum:0,maximum:32768}}
const coordinate={type:'number',minimum:-10000,maximum:10000}
const camera={type:'object',additionalProperties:false,required:['yaw','pitch','distance','targetX','targetY','targetZ','fov','projection','orthoHeight'],
  properties:{yaw:coordinate,pitch:coordinate,roll:coordinate,targetX:coordinate,targetY:coordinate,targetZ:coordinate,
    distance:{...coordinate,minimum:.001},fov:{type:'number',minimum:1,maximum:179},projection:{enum:['perspective','orthographic']},
    orthoHeight:{...coordinate,minimum:.001}}}
const slotId={...id,description:'Exact material slot ID. Use base for a default primitive.'}
const address={ownerId:{...id,description:'Source 3D box or project scene ID.'},
  assignment:{description:'Exact native object or imported mesh, revision and material slot.',oneOf:[
    {type:'object',additionalProperties:false,properties:{kind:{const:'primitive'},objectId:id,slotId},required:['kind','objectId','slotId']},
    {type:'object',additionalProperties:false,properties:{kind:{const:'imported'},instanceId:id,nodeId:id,meshId:id,revision:id,slotId},
      required:['kind','instanceId','nodeId','meshId','revision','slotId']}]}}
const layerId={...id,description:'Texture Set layer ID, independent of the 2D timeline.'}

/** Keep variants closed so no misspelt mask, tile or target is silently dropped. */
function command(kind:string,fields:Record<string,unknown>,required=Object.keys(fields)){
  return {type:'object',additionalProperties:false,properties:{kind:{const:kind},...fields},required:['kind',...required]}
}
const brush={layerId,value,diameter:{type:'number',minimum:1,maximum:1024},flow:unit,opacity:unit,hardness:unit,
  spacing:{type:'number',minimum:.05,maximum:1},erase:{type:'boolean'},mask:{type:'boolean'},
  points:{type:'array',minItems:1,maxItems:4096,items:point,description:'Triples [u,v,pressure] tile-local V up, or [x,y,pressure] CSS px Y down for surface.'}}
const strokes=['layerId','value','diameter','points']
const edits=[
  command('create',{uvChannelId:id,resolution:size}),
  command('addLayer',{port,name:{...id,maxLength:80},fill:value,opacity:unit},['port','name']),
  command('patchLayer',{layerId,opacity:unit,enabled:{type:'boolean'},blend:{enum:['normal','multiply']}},['layerId']),
  command('faceMask',{layerId,faceIds:{type:'array',minItems:1,maxItems:8192,uniqueItems:true,items:id}}),
  command('paintMask',{layerId,value:unit}),
  command('clearMask',{layerId}),
  command('stroke',{...brush,tile},strokes),
  command('surface',{...brush,camera,frame:size},[...strokes,'camera','frame']),
]
const jobId={...id,description:'Handle returned by startBake for this assignment, document and client.'}
const distance={type:'number',minimum:0,maximum:1000,description:'Cage distance in evaluated 3D scene units.'}
const jobs=[
  command('startBake',{mode:{enum:['normal','ao']},sourceId:{...id,description:'High mesh ID from inspect. Assignment is the low mesh.'},
    tile,resolution:{...size,items:{type:'integer',minimum:1,maximum:4096}},outward:distance,inward:distance,aoRadius:{...distance,minimum:.001}},
    ['mode','sourceId','resolution','outward','inward']),
  command('cancelBake',{jobId}),
  command('applyBake',{jobId,allowPartial:{type:'boolean',description:'Accept misses, overlaps or ambiguous hits after inspecting diagnostics.'}},['jobId']),
]
const required=['ownerId','assignment']
export const textureTools=[
  extra(textureMethods.read,'Inspect a Texture Set, optional evaluated face IDs and bake sources. Preview an edit without publishing. Request a layer-only PNG per tile with port.',{
    ...address,jobId,includePreview:{type:'boolean',description:'Return the map and cage diagnostic PNGs of this job.'},inspect:{type:'boolean',description:'Capture exact UV triangles and available high meshes at the source pose.'},
    preview:{oneOf:edits,description:'Evaluate one layer or paint command without writing.'},
    port,tile,maskLayerId:{...layerId,description:'Return this layer mask instead of channel color.'},
  },required,true),
  extra(textureMethods.edit,'Create a Texture Set or edit its layers, face masks and UV or projected strokes or start, cancel and apply normal or AO bakes. Use explicit face masks for restricted coverage.',{
    ...address,edit:{oneOf:[...edits,...jobs],description:'One Texture Set command. Omit fill for an empty paint layer.'},
  },[...required,'edit']),
]
