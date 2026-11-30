import type {ChronoScene} from '../../types'
import {measureJson} from '../../format/json'
import {sceneSourceData} from '../../format/scene/sceneSourceData'
import type {RuntimePackage} from '../../types/runtime'
import {defaultRuntimeExporter} from '../RuntimeExporter'
import {portableSceneInScope} from '../portable'
import type {OutputScope} from '../resources'

/** Prepare the interactive runtime package for File, JSON preview and MCP.
 * The caller owns the scope through serialization. Local Blob media retained
 * by the compiler is embedded under the same budget, with abort propagated
 * through fetch/read. External URLs remain dependencies of the exported file.
 * A 256-byte source-node estimate covers metadata and track normalization. */
export async function runtimePackageInScope(scene:ChronoScene,scope:OutputScope,signal?:AbortSignal):Promise<RuntimePackage>{
  scope.check(signal)
  const source=scope.own(Math.max(1,scene.assets.length*256),()=>sceneSourceData(scene)).value
  const measured=measureJson(source,{maxBytes:96*1024**2})
  const exported=scope.own(Math.max(1,measured.nodes*256),()=>defaultRuntimeExporter.export(source)).value
  const runtime=await portableSceneInScope(exported.runtime,scope,signal)
  const separateAudio=source.layers.some(layer=>layer.type==='audio')
  const warnings=separateAudio?[...exported.warnings,{
    code:'AUDIO_SEPARATE_OUTPUT' as const,
    message:'Runtime JSON excludes audio layers. Export the WAV mix separately.',
  }]:exported.warnings
  return {
    ...exported,runtime,warnings,
    dependencies:{
      audio:separateAudio?'separate':'none',
      assets:runtime.assets.map(({id,type,url})=>({id,type,storage:url.startsWith('data:')?'embedded':'external'})),
    },
  }
}
