import type { Model3DData, Model3DResource } from '../../model3d/types'
import type { ModelResourceLookup } from '../../model3d/inspection/types'
import { resolveModelOwner } from '../../editor/geometryAuthoring/Model3DContentCommand'
import { emptyScene } from '../../defaults'
import { modelResourceLookup } from '../../model3d/inspection/modelResourceLookup'
import { MAX_MODEL_BYTES, readModelDocument } from '../../model3d/source/readModelDocument'
import { withMediaFrame } from '../../render/media/withMediaFrame'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import type { ChronoScene } from '../../types'

/** Run the same current-pose inspector and exporter as the 3D workspace.
 * Pin source media only within the callback. Re-admit the embedded result
 * through the import reader before publication. A job cannot choose a path,
 * invoke an external converter, or change the underlying authored model. */
export async function exchangeModel(scene: ChronoScene, ownerId:string, timeMs:number,
  write:boolean, formats:string[], signal:AbortSignal) {
  return withModelInspector(scene,ownerId,timeMs,signal,async ({model,source,lookup})=>{
    if (!source.inspectGlb || !source.exportGlb) throw Error('GLB inspection and export are unavailable on this backend.')
    const width=model.render?.width??1024,height=model.render?.height??1024
    const report=source.inspectGlb(model,width,height,lookup)
    const losses=report.materials.flatMap(material=>material.entries.filter(item=>item.status!=='native')
      .map(item=>({material:material.name,...item})))
    const summary={ownerId,timeMs,unit:'m',up:'Y',formats,automationFormats:['glb'],maxBytes:MAX_MODEL_BYTES,
      report,losses,requiresBake:losses.some(item=>item.status==='needs-bake')||!!report.textureNotices?.length,
      limitations:['Current pose only. Native editing history, timelines and simulation caches stay in the project.']}
    if (!write) return {summary}
    signal.throwIfAborted()
    if (report.blockers.length) throw Error(report.blockers.join(' · '))
    const bytes=await source.exportGlb(model,width,height,lookup)
    signal.throwIfAborted()
    if (bytes.length>MAX_MODEL_BYTES) throw Error('The GLB exceeds the 16 MiB import budget.')
    const reopened=readModelDocument(new Uint8Array(bytes).buffer)
    return {summary:{...summary,reopened:{meshes:reopened.json.meshes?.length??0,
      nodes:reopened.json.nodes?.length??0,warnings:reopened.warnings}},bytes}
  })
}

export interface InspectorSnapshot {model:Model3DData;source:Model3DResource;lookup:ModelResourceLookup}

/** Borrow the evaluated inspector and its source images for one operation.
 * Only detached results may outlive the media lease. Time is in milliseconds. */
export async function withModelInspector<T>(scene:ChronoScene,ownerId:string,timeMs:number,signal:AbortSignal,
  read:(snapshot:InspectorSnapshot)=>Promise<T>) {
  const {layer,project}=resolveModelOwner(scene,ownerId)
  const base=project?{...emptyScene(),layers:[layer],assets:scene.assets}:scene
  const evaluated=prepareRenderFrame(base,timeMs).scene.layers.find(item=>item.id===ownerId)
  const model=evaluated?.model3d
  if (!model || !evaluated) throw Error('The model is unavailable at this time.')
  const context=document.createElement('canvas').getContext('2d')
  if (!context) throw Error('The model inspector needs a desktop 2D context.')
  const snapshot={...emptyScene(),layers:[{...evaluated,hidden:false}],assets:scene.assets}
  return withMediaFrame(snapshot,timeMs,context,{rootIds:[ownerId],includeBackground:false,signal},async assets=>{
    const lookup=modelResourceLookup(assets)
    const source=lookup(model.assetId)
    if (!source) throw Error('The evaluated model is unavailable.')
    return read({model,source,lookup})
  })
}
