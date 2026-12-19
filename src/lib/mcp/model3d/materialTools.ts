import { extra } from '../tools/extraTool'
import { surfaceFamilies, toonViews } from '../../model3d/material/toonSurface'

export const materialMethods = {read:'get_model3d_material',edit:'edit_model3d_material'} as const
const id = {type:'string',minLength:1,maxLength:128}
const address = {ownerId:{...id,description:'Source 3D layer or project scene.'},
  instanceId:{...id,description:'Imported instance ID, or @primitive for native objects.'},
  nodeId:{...id,description:'Native object or direct imported node ID.'},slotId:{...id,description:'Exact slot ID from the material list.'}}
const unit = {type:'number',minimum:0,maximum:1}
const color = {type:'string',pattern:'^#[a-fA-F0-9]{6}$'}
const port = {type:'object',additionalProperties:false,properties:{node:id,port:id},required:['node','port']}
const gain={type:'number',minimum:0,maximum:4}
const mark={type:'object',additionalProperties:false,required:['u','v','radius','value'],
  properties:{u:{...unit,description:'Normalized horizontal UV0 coordinate.'},v:{...unit,description:'Normalized vertical GLB UV0 coordinate.'},
    radius:{...unit,exclusiveMinimum:0,description:'Brush radius in normalized UV units.'},value:{...unit,description:'Mask value. Zero restores the original look.'}}}
const region={type:'object',additionalProperties:false,required:['source','marks','palette','amount','ink','light','shadow','threshold'],
  properties:{source:{enum:['paint','occlusion'],description:'Use a black base or the linear Occlusion red channel.'},
    marks:{type:'array',maxItems:256,items:mark,description:'Ordered UV0 brush stamps. Last stamp wins.'},
    palette:{type:'array',minItems:1,maxItems:8,items:color,description:'Fixed sRGB palette in nearest-color tie order.'},
    amount:{...unit,description:'Linear color simplification amount. Zero preserves the base.'},
    ink:{...unit,description:'Regional outline contribution.'},light:color,shadow:color,threshold:unit}}
const faceBits={type:'string',pattern:'^[a-f0-9]+$',minLength:4,maxLength:262144}
const axis={type:'array',minItems:3,maxItems:3,items:{type:'number'}}
const faceFields={version:{description:'Directional face mask settings version.',const:1},encoding:{description:'Signed distance field in texture space.',const:'directional-sdf-texel'},headId:{...id,description:'Stable head node ID on this instance or @surface for a rigid mesh.'},
  keyId:{...id,description:'Directional light ID or @key for the key light.'},right:{...axis,description:'Local right axis of the head.'},forward:{...axis,description:'Local forward axis of the head.'},
  amount:unit,size:{description:'Width and height of each square mask in texels.',type:'integer',minimum:4,maximum:1024,multipleOf:4},rangeTexels:{description:'Signed distance range in texels.',type:'integer',minimum:1,maximum:128},
  softnessTexels:{description:'Width of the softened shadow boundary in texels.',type:'number',minimum:0,maximum:128},faceMask:{...faceBits,description:'Hexadecimal mask for the face region.'},protectMask:{...faceBits,description:'Hexadecimal mask for regions excluded from face shading.'},
  directions:{description:'Masks indexed by the signed angle of the key light.',type:'array',minItems:3,maxItems:32,items:{type:'object',additionalProperties:false,required:['degrees','mask'],
    properties:{degrees:{description:'Signed angle of the key light in degrees.',type:'number',minimum:-180,exclusiveMaximum:180},mask:{...faceBits,description:'Binary UV0 lit region, packed as four bits per hexadecimal digit.'}}}}}
const toon = {type:'object',additionalProperties:false,minProperties:1,properties:{
  family:{type:'string',enum:surfaceFamilies},bands:{type:'integer',minimum:2,maximum:5},
  threshold:{type:'number',minimum:.01,maximum:.99},softness:unit,light:color,shadow:color,ink:color,
  stops:{type:'array',items:unit,maxItems:3,description:'Strictly increasing transitions above threshold and below 1. Supply bands minus two entries.'},
  face:{description:'CPU Cel Toon. Packed UV0 masks in row order, four pixels per hex digit. Null disables.',anyOf:[
    {type:'null'},{type:'object',additionalProperties:false,properties:faceFields,required:Object.keys(faceFields)}]},
  edges:{type:'object',additionalProperties:false,description:'CPU Toon and GPU Geometry outline sources. Union applied once per visible sample.',
    required:['version','silhouette','depth','normal','depthPercent','normalDegrees'],properties:{
      version:{const:1,description:'Edge selection format version.'},
      silhouette:{type:'boolean',description:'Background and instance boundaries.'},
      depth:{type:'boolean',description:'Compare adjacent camera depths.'},
      normal:{type:'boolean',description:'Compare geometric face normals.'},
      depthPercent:{type:'number',minimum:0,maximum:100,description:'Relative depth difference in percent. Default 1.'},
      normalDegrees:{type:'number',minimum:0,maximum:180,description:'Face angle in degrees. Default 45.'}}},
  view:{enum:toonViews,description:'CPU diagnostic output. Use composite to restore the final appearance.'},
  keyGain:{...gain,description:'Multiplier for the key light.'},fillGain:{...gain,description:'Multiplier for non-key lights.'},
  castShadow:{type:'boolean',description:'Allow the slot to cast shadows.'},receiveShadow:{type:'boolean',description:'Allow the slot to receive shadows.'},
  region:{anyOf:[{type:'null'},region],description:'Second shaded Toon look with mask, palette and ink. Null clears it.'},
  outline:{type:'number',minimum:0,maximum:16,description:'Width in output pixels.'},specular:unit,rim:unit,
}}
const node = {type:'object',additionalProperties:false,required:['id','kind'],properties:{
  id,kind:{type:'string',enum:['color','number','mix','material','bitmap','checker','noise','normalDecode',
    'mask','uvTransform','channelExtract','layerStack','projectImage','compositeColor']},
  color,factor:unit,value:unit,channel:{type:'string',enum:['r','g','b','a','roughness','metalness','specular']},
  roughness:unit,metalness:unit,specular:unit,image:{type:'integer',minimum:0,maximum:2047},
  convention:{type:'string',enum:['opengl','directx']},strength:{type:'number',minimum:0,maximum:4},
  opacity:unit,colorA:color,colorB:color,tilesU:{type:'integer'},tilesV:{type:'integer'},algorithm:{const:1},
  seed:{type:'integer'},scale:{type:'number'},octaves:{type:'integer'},
  transform:{type:'object',additionalProperties:false,properties:Object.fromEntries(
    ['set','offsetU','offsetV','rotation','pivotU','pivotV','scaleU','scaleV'].map(key=>[key,{type:'number'}]))},
}}
/** Union branches are closed so mixed assignment and surface edits fail atomically. */
function variant(kind:string,properties:Record<string,unknown>) {
  return {type:'object',additionalProperties:false,required:['kind',...Object.keys(properties)],
    properties:{kind:{type:'string',const:kind},...properties}}
}
export const materialTools = [
  extra(materialMethods.read,'List slots in one instance. Supply nodeId and slotId together for graph, ports, users, textures and effective shader. Identical names do not imply shared identity.',{
    ...address,offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:100},
  },['ownerId','instanceId'],true),
  extra(materialMethods.edit,'Edit a revision-bound slot. Assign an existing material in this instance, make it unique, apply Cartoon Film, edit output or graph. Re-read before the next edit.',{
    ...address,assetRevision:{...id,description:'Asset revision from get_model3d_material. Native slots report native.'},
    materialId:{...id,description:'Currently bound stable ID from the slot listing.'},
    edit:{description:'One slot or node operation. Node replacement retains its ID. The native graph validates typed ports, cycles and UV parameters.',
      oneOf:[variant('assign',{id}),variant('unique',{name:id}),variant('cartoonFilm',{}),variant('surface',{toon}),
        variant('addNode',{node}),variant('replaceNode',{node}),variant('removeNode',{id}),
        variant('connect',{from:port,to:port}),variant('disconnect',{to:port})]},
  },['ownerId','instanceId','nodeId','slotId','assetRevision','materialId','edit']),
]
