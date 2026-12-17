'use client'
import { desktopProjects } from '@/components/desktop/desktopProjects'
import {useCallback} from 'react'
import type {ChronoScene} from '@/lib/types'
import {acquireSceneText,acquireTextDownload,type SceneTextKind} from '@/lib/export/text'
import {downloadOutput} from '@/lib/export/resources'
import {useOutputOperation} from '@/components/export/hooks/useOutputOperation'
import {toast} from '@/lib/toast/toast'
import { useSessionIdentity } from '@/components/editorSession/SessionOutputContext'
import { sessionOutputFilename } from '@/lib/editor/session/sessionIdentity'
import type { HistoryState } from '@/lib/editor/history'

interface SceneOutputCallbacks {
  onExported?(): void
  onError?(message: string): void
}

/** File menu output orchestration only. Domain serialization/admission belongs
 * to export/text. The common operation hook handles document/unmount cancellation
 * and double clicks; native clipboard completion is awaited before releasing its
 * text pin. Download URL/pin handoff has its own finite ownership. No scene
 * mutation, filesystem handles or extra job queue is owned by this hook. */
export function useSceneOutputActions(scene:ChronoScene,documentSignal:AbortSignal,getHistory?:()=>HistoryState){
  const session=useSessionIdentity()
  const operation=useOutputOperation(documentSignal)
  const save=useCallback((kind:SceneTextKind,callbacks?:SceneOutputCallbacks)=>operation.run(
    signal=>acquireTextDownload(scene,kind,kind==='editor-json'&&session&&getHistory?{session:{sessionId:session.getId(),history:getHistory()}}:{}, {signal}),async(lease, context)=>{
      const result=lease.value
      // Retain the existing runtime file naming and toast behavior.
      const filename=sessionOutputFilename(kind==='runtime-json'?`chorono-runtime-${Date.now()}.json`:result.filename,session?.getId())
      const native = kind === 'editor-json' && desktopProjects()?.saveSceneCopy
      if (native) {
        const text = await result.blob.text()
        if (!context.isCurrent()) return
        const saved = await native(filename, text)
        if (!context.isCurrent() || !saved) return
        if (!saved.durable) {
          toast.warning('Scene written', { detail: 'The file was verified but folder synchronization failed.' })
          return
        }
      } else downloadOutput(lease,value=>value.blob,filename)
      toast.success(kind==='runtime-json'?'Runtime JSON exported':native ? 'Exported scene JSON' : `Download started for ${filename}`,{
        detail:result.warnings.length?result.warnings.join(' '):undefined,
      })
      callbacks?.onExported?.()
    },message=>{
      if(callbacks?.onError)callbacks.onError(message)
      else toast.error('Export failed',{detail:message})
    },kind),[scene,operation.run,session?.getId,getHistory])
  const saveSceneJson=useCallback(()=>save('editor-json'),[save])
  const exportSceneHtml=useCallback((callbacks?:SceneOutputCallbacks)=>save('html',callbacks),[save])
  const exportRuntimeJson=useCallback((callbacks?:SceneOutputCallbacks)=>save('runtime-json',callbacks),[save])
  const exportWebPlayerJson=useCallback((callbacks?:SceneOutputCallbacks)=>save('web-player-json',callbacks),[save])
  const copySceneJson=useCallback(()=>operation.run(
    signal=>acquireSceneText(scene,'editor-json',{}, {signal}),async(lease,context)=>{
      await navigator.clipboard.writeText(lease.value.text)
      if(context.isCurrent())toast.success('Scene JSON copied to clipboard')
    },message=>toast.error('Clipboard write failed',{detail:message}),'clipboard'),[scene,operation.run])
  return {saveSceneJson,copySceneJson,exportSceneHtml,exportRuntimeJson,exportWebPlayerJson,
    busy:operation.busy,cancel:operation.cancel,cancelling:operation.cancelling}
}
