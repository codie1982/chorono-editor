import { characterDownload, fileStem } from '../../character/characterPackageIO'
import { withModelFace, type ModelFaceSettings } from '../modelFaceSource'
import type { Asset, ChronoScene } from '../../../types'
import { editorOutputResources, outputBase64 } from '../../../export/resources'
import { modelAssetService } from '../../resources/ModelAssetService'
import { characterPackageAsset } from '../../character/characterPackage'
import { projectCharacterScene } from '../../character/characterSource'
import { modelDefaults } from '../../source/modelDefaults'
import { MAX_MODEL_BYTES } from '../../source/readModelDocument'
import { withModelContent } from '../../content/modelContent'

export interface RegionSnapshot {
  source:ChronoScene | { name:string; capture():Promise<Uint8Array> }
  current():boolean
}

/** Open a private rest placement with the regular decoder. Native mesh
 * capture freezes evaluated modifiers in the detached project. The caller
 * must release the result after destroying its preview, including on cancel.
 * No model handles or capture data are stored in the original scene. */
export function acquireRegionPreview(snapshot:RegionSnapshot,signal:AbortSignal) {
  return editorOutputResources.run(async (scope,abort)=>{
    const source = snapshot.source
    let asset:Asset
    if ('capture' in source) {
      const bytes = await source.capture()
      scope.check(abort)
      if (bytes.byteLength>MAX_MODEL_BYTES) throw Error('Reduce the selected mesh to 16 MiB or less.')
      const url = 'data:model/gltf-binary;base64,'+outputBase64(scope,bytes,MAX_MODEL_BYTES,abort).value
      asset = {id:'faceSource',type:'model3d',name:source.name.slice(0,90)+'.glb',url}
    } else asset = characterPackageAsset(source)
    const resource = scope.adopt(await modelAssetService.acquire(asset,{signal:abort})).value
    scope.check(abort)
    const inventory = resource.inventory
    if (!inventory || !resource.createPlacement) throw Error('This model has no editable placement.')
    const rest = modelDefaults(asset.id)
    const scene = 'capture' in source ?
      projectCharacterScene(withModelContent(rest,inventory),{assets:[asset]},'primary') : source
    const instance = scene.projectModelScenes![0].model3d.content!.instances.primary
    if (!snapshot.current() || instance.revision!==inventory.revision) throw Error('Reopen the current model before selecting regions.')
    if (instance.meshSkins || instance.calibration)
      throw Error('Use a copy without a custom Skin modifier or measurement calibration.')
    // Child scopes close first so the placement never outlives its model pin.
    const view = scope.child().own(1,()=>resource.createPlacement!(rest),v=>v.dispose()).value
    view.root.traverse(node=>{
      if (instance.nodes[node.userData.choronoNode]?.visible===false) node.visible=false
    })
    return {scene,root:view.root,instance,inventory}
  },{signal})
}

/** Persist native evaluated geometry once with the authored hook attached.
 * No patch primitives or edits to the original modifier stack are made. */
export function nativeHelperProject(preview:Awaited<ReturnType<typeof acquireRegionPreview>>['value'],face:ModelFaceSettings,signal:AbortSignal) {
  return editorOutputResources.run(async (scope,abort)=>{
    const {scene,inventory} = preview, profile = scene.projectModelScenes![0]
    const model3d = withModelFace(profile.model3d,'primary',inventory,face)
    const temporary = scope.child()
    try {
      scope.check(abort)
      return characterDownload(scope,temporary,{...scene,projectModelScenes:[{...profile,model3d}]},fileStem(profile.name)+'-Rig.chorono.json')
    } finally { temporary.dispose() }
  },{signal})
}
