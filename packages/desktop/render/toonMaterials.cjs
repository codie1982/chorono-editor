const { captureBindings } = require('./captureBindings.cjs')
const { createHash } = require('node:crypto')
const { readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')

const hash = value => createHash('sha256').update(value).digest('hex')
const {rgb,linear,srgb} = require('./linearColor.cjs')

/** The CPU integrator selects the left stop at u >= position for Cel.
 * Stops multiply linear light per sample (handbook 11.05, 19.01).
 * Duplicate the final value at 1 so a front-lit sample stays in the top band. */
function stops(t) {
  const low = rgb(t.shadow).map(linear), high = rgb(t.light).map(linear)
  if (!Number.isInteger(t.bands) || t.bands<2 || t.bands>5) throw Error('Invalid Toon band count.')
  const result = Array.from({length:t.bands},(_,i)=>({
    position:i===0?0:i===1?t.threshold:t.stops?.[i-2]??(t.threshold+(1-t.threshold)*(i-1)/(t.bands-1)),
    value:low.map((c,k)=>c+(high[k]-c)*i/(t.bands-1)),
  }))
  if (result.some(({position},i)=>!Number.isFinite(position) || position>=1 || i>0 && position<=result[i-1].position))
    throw Error('Toon transitions must increase strictly inside (0,1).')
  result.push({position:1,value:high})
  return result
}

/** Translate only the frozen GLB's embedded PNG/JPEG views. Never resolve
 * user URIs. Preserve sampler, color/data channel and UV transform exactly.
 * Paths for companion image assets derive only from the image content. */
async function texture(info,channel,ctx) {
  if (!info) return null
  const {doc,bin,scene,root,signal,images} = ctx
  const texture = doc.textures[info.index]
  const image = doc.images[texture.source]
  let asset = images.get(texture.source)
  if (!asset) {
    const view = doc.bufferViews[image.bufferView]
    if (!view || view.buffer!==0 || !['image/png','image/jpeg'].includes(image.mimeType))
      throw Error('Toon requires embedded PNG or JPEG images.')
    const start = view.byteOffset??0
    if (!Number.isSafeInteger(start) || start<0 || !Number.isSafeInteger(view.byteLength)
      || view.byteLength<=0 || start+view.byteLength>bin.length) throw Error('Invalid Toon image range.')
    const data = bin.subarray(start,start+view.byteLength)
    const sha256 = hash(data), id = 'img_'+sha256.slice(0,32)
    const path = 'assets/'+id+(image.mimeType==='image/png'?'.png':'.jpg')
    asset = {id,kind:'image',path,sha256,byteLength:data.length,mediaType:image.mimeType}
    if (!scene.assets.some(item=>item.id===id)) {
      await writeFile(join(root,path),data,{signal,flag:'wx'})
      scene.assets.push(asset)
    }
    images.set(texture.source,asset)
  }
  const sampler = doc.samplers?.[texture.sampler]
  const wrap = value => value===33071?'clamp':value===33648?'mirror':'repeat'
  const uv = info.extensions?.KHR_texture_transform??{}
  const texCoord = uv.texCoord??info.texCoord??0
  if (![0,1].includes(texCoord)) throw Error('Desktop Toon supports texture UV0 and UV1 only.')
  return {assetId:asset.id,channel,texCoord,wrapU:wrap(sampler?.wrapS),wrapV:wrap(sampler?.wrapT),
    uvTransform:{offset:uv.offset??[0,0],scale:uv.scale??[1,1],rotationRadians:uv.rotation??0,pivot:[0,0]},
    uvAuthority:'parameters',uvMatrix3:null,normalYSign:1,flipY:false}
}

/** Preserve the current pose's evaluated maps, tint, transparency and normals.
 * A surface override replaces the entire native material, including its maps. */
async function material(source,id,t,ctx) {
  const p = source.pbrMetallicRoughness??{}, color = p.baseColorFactor??[1,1,1,1]
  const advanced=t.family!=='unlit' && ['keyGain','fillGain','receiveShadow','castShadow','view','region','edges','face'].some(k=>t[k]!=null)
  const r=t.region
  const fromTexture=advanced && r?.source==='occlusion'
  if(fromTexture && !source.occlusionTexture) throw Error('Connect a linear Occlusion map for the Toon region or choose Paint.')
  const view=t.view??'composite'
  return {id,family:t.family,...(advanced && {
    regionMap:fromTexture?await texture(source.occlusionTexture,'r',ctx):null,
    toonControls:{version:1,keyGain:t.keyGain??1,fillGain:t.fillGain??1,receiveShadow:t.receiveShadow??true,
      castShadow:t.castShadow??true,view,...(t.face && {face:{...t.face,shadow:rgb(t.shadow),light:rgb(t.light)}}),...(t.edges && {edges:t.edges}),region:r?{marks:r.marks,palette:r.palette.map(rgb),amount:r.amount,ink:r.ink,
        light:rgb(r.light),shadow:rgb(r.shadow),threshold:r.threshold}:null},
  }),baseColor:color.slice(0,3).map(srgb),shadeColor:[1,1,1],
    baseMap:await texture(p.baseColorTexture,'rgba',ctx),normalMap:await texture(source.normalTexture,'rgb',ctx),
    alphaMap:null,emissiveMap:await texture(source.emissiveTexture,'rgb',ctx),gradient:null,
    ramp:{stops:stops(t)},rampSoftness:t.softness,normalScale:source.normalTexture?.scale??1,
    opacityMode:(source.alphaMode??'OPAQUE').toLowerCase(),opacity:color[3],alphaCutoff:source.alphaCutoff??.5,
    specularStrength:t.specular,specularExponent:32,rimStrength:t.rim,rimExponent:2,
    emissiveLinear:source.emissiveFactor??[0,0,0],outline:{enabled:t.outline>0 && ['composite','contour'].includes(view),color:rgb(t.ink),widthPx:t.outline},
    doubleSided:source.doubleSided??false}
}

/** Match the pinned companion's punctual node order for frozen editor GLBs.
 * Authored IDs are stable across reordered lights. Never select a lamp by its
 * display name or silently substitute a different directional key. */
function faceKey(doc,scene,keyId) {
  if(keyId==='@key')return keyId
  const lights=doc.nodes.filter(node=>node.extensions?.KHR_lights_punctual?.light!=null)
  const hits=lights.flatMap((node,i)=>node.extras?.choronoLight?.id===keyId?[i]:[])
  if(!hits.length)return keyId // legacy native IDs are validated by the engine
  const key=scene.lights.find(light=>light.id==='source-light-'+hits[0])
  if(hits.length!==1||lights.length!==scene.lights.length||key?.kind!=='directional'||key.role!=='key')
    throw Error('Face Shadow requires one exported directional key light.')
  return key.id
}

/** Bind slots on the private per-frame source snapshot, before the pinned
 * companion validates it and hashes the job. Its occurrence IDs use the root,
 * GLB hash and JSON pointers (contracts/index.ts), never material names.
 * Older GLBs and PBR passes keep the unmodified import path. */
async function bindToonMaterials(root,signal,look,frozen) {
  const path = join(root,'source-record.json')
  const record = JSON.parse(await readFile(path,{signal,encoding:'utf8'}))
  const scene = record.layer.scene
  const { doc, bin, primitives, heads } = await captureBindings(root, scene, signal)
  if (frozen) {
    // Reuse CPU motion identities, including repeated material groups.
    // Untagged legacy meshes receive spatial ink, never a guessed owner.
    const tagged = primitives.filter(({instance,extras}) => instance
      ? extras?.choronoMaterialSlots?.ownerId && extras.choronoMaterialSlots.meshId
      : extras?.choronoPrimitiveId)
    const { bindings } = require('./dataPlanes.cjs').bindPlanes(tagged, [], undefined, true)
    for (const [key, binding] of Object.entries(bindings)) frozen[key] = String(binding[3] ?? binding[1])
  }
  const ctx = {doc, root, scene, signal, bin, images:new Map()}
  const ids = new Map()
  let assigned = 0
  for (const {node, instance, primitive, primitiveOccurrenceId} of primitives) {
    const source = doc.materials?.[primitive.material], t = source?.extras?.choronoToon
    if (!t || t.family==='pbr') continue
    const headId=t.face && (t.face.headId==='@surface'?'@surface':heads.get(JSON.stringify([instance,t.face.headId])))
    if(t.face && !headId)throw Error('Missing or ambiguous Face Shadow head node in this instance.')
    const key=JSON.stringify([primitive.material,headId])
    if (!ids.has(key)) {
      const id = 'slot_'+primitive.material+(t.face?'_'+ids.size:'')
      scene.materials.push(await material(source,id,t.face?{...t,face:{...t.face,headId,keyId:look==='studio'?'@key':faceKey(doc,scene,t.face.keyId)}}:t,ctx))
      ids.set(key,id)
    }
    node.materialOverrides.push({primitiveOccurrenceId,materialId:ids.get(key),outline:null})
    assigned++
  }
  if (look==='studio') require('./softCelStudio.cjs').softCelStudio(scene,new Set(ids.values()))
  if (assigned) await writeFile(path,JSON.stringify(record),{signal})
  return assigned
}
/** Only local CPU Toon and the opt-in WebGL2 Linear profile consume frozen
 * per-primitive overrides. Earlier profiles retain their GLB appearance. */
function usesToonSlots({device,shader,renderer,toonProfile}) {
  return shader==='toon' && (device==='cpu' ||
    (device==='gpu' && renderer==='gpu-webgl2' && toonProfile==='linear'))
}
module.exports = { bindToonMaterials, stops, faceKey, usesToonSlots }
