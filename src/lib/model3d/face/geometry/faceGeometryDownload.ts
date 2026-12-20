import { assetSourcePool } from '../../../asset/sources'
import { portableSceneInScope } from '../../../export/portable'
import { editorOutputResources, outputBase64 } from '../../../export/resources'
import { BoundedBinaryReader } from '../../../resources/io'
import type { ChronoScene } from '../../../types'
import { characterPackageAsset } from '../../character/characterPackage'
import { characterDownload } from '../../character/characterPackageIO'
import { modelAssetService } from '../../resources/ModelAssetService'
import { validateModel } from '../../source/modelDefaults'
import { buildAdaGeometryInScope, bindAdaGeometry, type FaceGeometryOptions } from './adaGeometry'

/** Export the selected, isolated character as an editable 3D project. The
 * active draft borrows its model asset and cannot replace it. Decode the
 * derived GLB before publishing, release all temporary pins on cancellation
 * or error. Only the caller's download pin survives success. */
export function acquireFaceGeometryDownload(source: ChronoScene, options: FaceGeometryOptions, signal: AbortSignal) {
  return assetSourcePool.withAssets(source.assets, () => editorOutputResources.run(async (scope, abort) => {
    const temp = scope.child()
    try {
      const scene = await portableSceneInScope(source,temp,abort)
      const original = characterPackageAsset(scene)
      if (scene.assets.some(a => !/^data:[^,]*;base64,/.test(a.url)))
        throw Error('Embed the character assets before creating a face copy.')
      const input = await new BoundedBinaryReader({maxBytes:16*1024**2,budget:scope.budget})
        .readResponse(await fetch(original.url,{ signal:abort }),{ signal:abort })
      const result = await buildAdaGeometryInScope(temp,input.buffer,options,abort).finally(() => input.release())
      const url = 'data:model/gltf-binary;base64,'+outputBase64(temp,new Uint8Array(result.output),16*1024**2,abort).value
      const name = 'Ada-Face64-03.glb'
      const asset = { ...original,name,url,
        metadata:original.metadata && { ...original.metadata,filesize:result.output.byteLength },
        storage:original.storage && { ...original.storage,originalFileName:name } }
      const lease = await modelAssetService.acquire(asset,{signal:abort})
      try {
        scope.check(abort)
        const inventory = lease.value.inventory
        if (!inventory) throw Error('The new face rig could not be decoded.')
        const profile = scene.projectModelScenes![0]
        const model3d = bindAdaGeometry(profile.model3d,inventory,result.report)
        validateModel(model3d)
        const editable = { ...scene, assets:scene.assets.map(a => a.id === asset.id ? asset : a),
          projectModelScenes:[{ ...profile, name:'Ada · Face 64-03', model3d }] }
        return characterDownload(scope,temp,editable,'Ada-Face64-03.chorono.json')
      } finally { lease.release() }
    } finally { temp.dispose() }
  }, {signal}))
}
