import { assetSourcePool } from '../../../asset/sources'
import { portableSceneInScope } from '../../../export/portable'
import { editorOutputResources, outputBase64 } from '../../../export/resources'
import { BoundedBinaryReader } from '../../../resources/io'
import type { ChronoScene } from '../../../types'
import { characterPackageAsset } from '../../character/characterPackage'
import { characterDownload, fileStem } from '../../character/characterPackageIO'
import { modelAssetService } from '../../resources/ModelAssetService'
import { appendFaceRegions, bindFaceRegions } from '../regions/append'
import type { FaceRegion } from '../regions/surface'
import { digest } from '../../render/server/client'
import { MAX_MODEL_BYTES } from '../../source/readModelDocument'
import { projectModelInput, projectModelPattern } from '../../resources/ProjectModelSource'
import { validateModel } from '../../source/modelDefaults'
import { buildAdaGeometryInScope, bindAdaGeometry, type FaceGeometryOptions } from './adaGeometry'

/** Export the selected, isolated character as an editable 3D project. The
 * active draft borrows its model asset and cannot replace it. Decode the
 * derived GLB before publishing, release all temporary pins on cancellation
 * or error. Only the caller's download pin survives success. */
export function acquireFaceGeometryDownload(source: ChronoScene, options: FaceGeometryOptions | {regions:readonly FaceRegion[]; replace:boolean}, signal: AbortSignal) {
  return assetSourcePool.withAssets(source.assets, () => editorOutputResources.run(async (scope, abort) => {
    const temp = scope.child()
    try {
      const original = characterPackageAsset(source)
      const folder = projectModelPattern.test(original.url)
      if (!folder && !/^(data:|blob:|\/api\/model3d\/library\/[a-f0-9]{64}$)/.test(original.url))
        throw Error('Embed the character model before creating a face copy.')
      const input = folder ? await projectModelInput(original.url,abort)
        : await new BoundedBinaryReader({maxBytes:MAX_MODEL_BYTES,budget:scope.budget})
          .readResponse(await fetch(original.url,{signal:abort}),{signal:abort})
      const profile = source.projectModelScenes![0]
      const result = await (async () => {
        if (input.buffer.byteLength>MAX_MODEL_BYTES) throw Error('Face copies require a source under 16 MiB.')
        if (!('regions' in options)) return buildAdaGeometryInScope(temp,input.buffer,options,abort)
        if (await digest(new Uint8Array(input.buffer)) !== profile.model3d.content?.instances.primary.revision)
          throw Error('The source changed. Select regions again on the current model.')
        temp.check(abort)
        return temp.own(MAX_MODEL_BYTES,()=>appendFaceRegions(input.buffer,options.regions)).value
      })().finally(()=>input.release())
      const url = 'data:model/gltf-binary;base64,'+outputBase64(temp,new Uint8Array(result.output),MAX_MODEL_BYTES,abort).value
      const stem = 'regions' in options ? fileStem(original.name.replace(/\.(glb|gltf)$/i,''))+'-Face' : 'Ada-Face64-03'
      const name = stem+'.glb'
      const asset = { ...original,name,url,
        metadata:original.metadata && { ...original.metadata,filesize:result.output.byteLength },
        storage:{ mode:'embedded' as const,originalFileName:name } }
      const lease = await modelAssetService.acquire(asset,{signal:abort})
      try {
        scope.check(abort)
        const inventory = lease.value.inventory
        if (!inventory) throw Error('The new face rig could not be decoded.')
        const model3d = 'morphs' in result
          ? bindFaceRegions(profile.model3d,inventory,result.morphs,'replace' in options && options.replace)
          : bindAdaGeometry(profile.model3d,inventory,result.report)
        validateModel(model3d)
        const editable = await portableSceneInScope({ ...source, assets:source.assets.map(a => a.id === asset.id ? asset : a),
          projectModelScenes:[{ ...profile, name:'regions' in options ? stem : 'Ada · Face 64-03', model3d }] },temp,abort)
        if (editable.assets.some(a => !/^data:[^,]*;base64,/.test(a.url)))
          throw Error('Embed the character textures before creating a face copy.')
        return characterDownload(scope,temp,editable,stem+'.chorono.json')
      } finally { lease.release() }
    } finally { temp.dispose() }
  }, {signal}))
}
