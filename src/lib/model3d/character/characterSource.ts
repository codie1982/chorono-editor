import {copiedLookAtWeight} from '../links/lookAtWeight'
import { copyModelLookAt } from '../links/modelLookAt'
import { modelLimits } from '@/lib/resources/modelLimits'
import type { ChronoScene, Track, Timeline } from '../../types'
import { emptyScene, nextKfId } from '../../defaults'
import type { Model3DData } from '../types'
import type { ModelContentInstance, ModelParameter } from '../content/types'
import { modelTextureAssetIds } from '../texture/modelTextureSets'
import { modelTextureDocumentAssetIds } from '../texture/modelTextureDocument'
import { parseTrackTarget, rebuildTrackTarget } from '../../timeline/TrackTargetParser'
import { validateModel } from '../source/modelDefaults'

const characterPrefix = (instanceId: string) => `model3d.content.instances.${instanceId}.`

/** Rewrite only channels belonging to this exact character. Names, joint
 * IDs, material IDs and asset revision stay local to the imported asset. */
function remapCharacterTrack(track: Track, from: string, to: string): Track[] {
  const parsed = parseTrackTarget(track.target), prefix = characterPrefix(from)
  if (parsed?.entityType !== 'layer') return []
  const propertyPath=parsed.propertyPath.startsWith(prefix) ? characterPrefix(to)+parsed.propertyPath.slice(prefix.length)
    : copiedLookAtWeight(parsed.propertyPath,'instance',{[from]:to})
  return propertyPath===parsed.propertyPath && !parsed.propertyPath.startsWith(prefix) ? [] : [{...track,target:rebuildTrackTarget({...parsed,propertyPath})}]
}

/** Select and remap exposed controls and their same-instance wire paths. */
function characterParameters(model: Model3DData, from: string, to: string): [string, ModelParameter][] {
  const prefix = characterPrefix(from), rewrite = (value: string) => characterPrefix(to) + value.slice(prefix.length)
  return Object.entries(model.content!.parameters).filter(([, p]) => p.target.startsWith(prefix))
    .map(([id, p]) => [id, { ...p, target: rewrite(p.target), ...(p.wire && { wire: { ...p.wire, source: p.wire.source.startsWith(prefix) ? rewrite(p.wire.source) : p.wire.source } }) }])
}

/** Detach only Texture Sets for one character. Project images remain shared
 * asset references and are included by the portable output adapter. */
function characterTextureSets(model: Model3DData, from: string, to: string) {
  return (model.textureSets?.sets ?? []).flatMap(set => set.assignment.kind === 'imported' && set.assignment.instanceId === from
    ? [{ ...set, assignment: { ...set.assignment, instanceId: to } }] : [])
}

/** Project one prepared imported instance to a portable standalone 3D
 * scene. Only its scoped controls, clips, textures and reachable assets are
 * included. Surrounding composition, placement, cameras and actors stay out. */
export function projectCharacterScene(model: Model3DData, source: Pick<ChronoScene, 'assets'>, instanceId: string): ChronoScene {
  const instance = model.content?.instances[instanceId]
  if (!instance) throw new Error('Select an imported character to package.')
  if(instance.rig?.ik.contacts?.some(c=>c.propId))throw Error('Rebind foot contacts to ground before isolating a character from its moving platform.')
  if (instance.rig?.ik.contacts?.length && (instance.scale !== 1 ||
    [...Object.values(instance.position), ...Object.values(instance.rotation)].some(value => value !== 0)))
    throw Error('Reset instance placement and recheck foot anchors before packaging ground contacts.')
  if (model.lookAt?.links.some(link => link.source.instanceId === instanceId))
    throw Error('Unlink Look At before isolating this character, or save the full 3D scene.')
  const { lookAt: _lookAt, modeling: _modeling, sceneObjects: _objects, textureSets: _textures, boxView: _view, boxShots: _shots, wires: _wires,
    measurement, ...presentation } = model
  const sets = characterTextureSets(model, instanceId, 'primary')
  const clipSource = model.animation
  const clips = clipSource?.clips.flatMap(clip => {
    const tracks = clip.tracks.flatMap(track => remapCharacterTrack(track, instanceId, 'primary'))
    return tracks.length || !clip.tracks.length ? [{ ...clip, tracks }] : []
  })
  const animation = clipSource && clips?.length ? { ...clipSource, clips,
    activeClipId: clips.some(clip => clip.id === clipSource.activeClipId) ? clipSource.activeClipId : null } : undefined
  const origin = { x: 0, y: 0, z: 0 }
  const prefix = characterPrefix(instanceId)
  const remap = (path: string) => characterPrefix('primary') + path.slice(prefix.length)
  const connections = (model.wires?.connections ?? []).flatMap(wire => {
    if (!wire.target.startsWith(prefix)) return []
    if (wire.enabled && !wire.source.startsWith(prefix)) throw new Error('Disconnect incoming scene wires before packaging the character.')
    if (!wire.source.startsWith(prefix)) return []
    return [{ ...wire, source: remap(wire.source), target: remap(wire.target) }]
  })
  const isolated: Model3DData = { ...presentation, version: model.version === 4 ? 4 : 3, assetId: instance.assetId, animation,
    ...(model.version === 4 && { modeling: { version: 1, objects: [] }, measurement }),
    position: origin, rotation: origin, scale: 1,
    content: { ...model.content!, explode: 0, turntable: { enabled: false, speed: 0 }, timeMs: undefined,
      instances: { primary: { ...instance, visible: true, frozen: false, renderable: true, position: origin, rotation: origin, scale: 1 } },
      parameters: Object.fromEntries(characterParameters(model, instanceId, 'primary')) },
    ...(sets.length > 0 && { textureSets: { version: 1, sets } }),
    ...(connections.length > 0 && { wires: { version: 1, connections } }),
  }
  validateModel(isolated)
  const ids = new Set([instance.assetId, ...modelTextureAssetIds(isolated), ...Array.from(modelTextureDocumentAssetIds(isolated, source.assets))])
  const assets = source.assets.filter(asset => ids.has(asset.id))
  if (assets.length !== ids.size) throw new Error('A Character Package dependency is missing from the project.')
  return { ...emptyScene(), assets, projectModelScenes: [{ id: 'character', name: instance.name || 'Character', model3d: isolated }] }
}

/** Duplicate the editable character and its exact private tracks in one draft
 * revision. Scene assets are shared, key/Texture Set/exposed IDs are fresh,
 * and no sampled values enter the clone. The duplicate starts at the same
 * authored placement and can be independently moved immediately. */
export function duplicateCharacter(scene: ChronoScene, instanceId: string, newId: string): ChronoScene {
  const layer = scene.layers[0]
  if (!layer?.model3d) throw Error('Select an imported character to duplicate.')
  const model3d = duplicateInstanceSource(layer.model3d,instanceId,newId)
  return { ...scene, layers: scene.layers.map(l=>l===layer ? {...layer,model3d} : l),
    timelines: duplicateInstanceTracks(scene.timelines,layer.id,instanceId,newId) }
}

/** Copy one instance's authored state, leaving GLB, images and external
 * sources shared. Never sample a pose or mutate the original placement. */
export function duplicateInstanceSource(model:Model3DData,instanceId:string,newId:string):Model3DData {
  return duplicateInstanceGroup(model,{[instanceId]:newId})
}

/** Copy a whole selection against the original snapshot. Internal wire
 * endpoints and Look At targets move to the same occurrence. External
 * target helpers remain shared, no new drivers touch the originals. */
export function duplicateInstanceGroup(source:Model3DData,mapping:Readonly<Record<string,string>>){
  let model=source
  const remap=(path:string)=>{
    const driver=copiedLookAtWeight(path,'instance',mapping)
    if(driver!==path)return driver
    for (const [from,to] of Object.entries(mapping)){
      const prefix=characterPrefix(from)
      if(path.startsWith(prefix))return characterPrefix(to)+path.slice(prefix.length)
    }
  }
  for(const [instanceId,newId] of Object.entries(mapping)){
  const content = model.content
  const original = content?.instances[instanceId]
  if (!model || !content || !original) throw new Error('Select an imported character to duplicate.')
  if (Object.hasOwn(content.instances, newId) || Object.keys(content.instances).length >= modelLimits.instances)
    throw new Error('This scene has reached its model slot limit or contains that instance ID.')
  const duplicate: ModelContentInstance = { ...structuredClone(original), name: `${original.name.slice(0, 113)} Copy`, frozen: false }
  const copied = structuredClone(characterTextureSets(model, instanceId, newId))
    .map(set => ({ ...set, id: `texture_${crypto.randomUUID().replaceAll('-', '')}` }))
  const parameters = characterParameters(model, instanceId, newId).map(([, param]) =>
    [`control_${crypto.randomUUID().replaceAll('-', '')}`, param.wire ? {...param,wire:{...param.wire,source:remap(param.wire.source)??param.wire.source}}:param] as const)
  model={ ...model,
    content: { ...content, instances: { ...content.instances, [newId]: duplicate },
      parameters: { ...content.parameters, ...Object.fromEntries(parameters) } },
    ...(copied.length > 0 && { textureSets: { version: 1 as const, sets: [...model.textureSets!.sets, ...copied] } }),
  }
  }
  if(source.wires){
    const copies=source.wires.connections.flatMap(wire=>{
      const from=remap(wire.source),to=remap(wire.target)
      return from && to ? [{...structuredClone(wire),id:'wire_'+crypto.randomUUID().replaceAll('-',''),source:from,target:to}] : []
    })
    if(copies.length)model={...model,wires:{...source.wires,connections:[...source.wires.connections,...copies]}}
  }
  return copyModelLookAt(model,ref=>Object.hasOwn(mapping,ref.instanceId)?{...ref,instanceId:mapping[ref.instanceId]}:undefined)
}

/** Remap only this owner's tracks. A private clip uses MODEL_CONTENT_ROOT.
 * Key identities are generated during preparation and reused on redo. */
export function duplicateInstanceTracks<T extends Timeline>(clips:readonly T[],owner:string,from:string,to:string):T[] {
  const used=new Set(clips.flatMap(c=>c.tracks.flatMap(t=>t.keyframes.map(k=>k.id))))
  let keyCount=0
  for(const clip of clips)for(const track of clip.tracks){
    const target=parseTrackTarget(track.target)
    if(target?.entityType!=='layer'||target.entityId!==owner||!target.propertyPath.startsWith('model3d.'))continue
    keyCount+=track.keyframes.length*(1+remapCharacterTrack(track,from,to).length)
    if(keyCount>8192)throw Error('Copy exceeds the 8192 model clip key budget.')
  }
  const keyId=()=>{let id=nextKfId();while(used.has(id))id=nextKfId();used.add(id);return id}
  return clips.map(clip=>({...clip,tracks:[...clip.tracks,...clip.tracks.flatMap(track=>{
    const target=parseTrackTarget(track.target)
    if(target?.entityType!=='layer'||target.entityId!==owner)return []
    return remapCharacterTrack(track,from,to).map(track=>{
      const copy=structuredClone(track)
      return {...copy,keyframes:copy.keyframes.map(key=>({...key,id:keyId()}))}
    })
  })]}))
}
