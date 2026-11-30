'use client'

import { useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { acquireTextDownload } from '@/lib/export/text'
import { acquireDotLottieDownload } from '@/lib/export/dotlottie/DotLottieOutput'
import { acquireAePackageDownload } from '@/lib/export/afterEffects/AePackageOutput'
import { downloadOutput } from '@/lib/export/resources'
import { useSessionOutputFilename } from '@/components/editorSession/SessionOutputContext'
import BaseExportDialog from './BaseExportDialog'
import { useOutputOperation } from './hooks/useOutputOperation'

export type EditableAnimationExportFormat = 'json' | 'package' | 'after-effects'

interface Props {
  scene:ChronoScene
  format?:EditableAnimationExportFormat
  selectedTimelineId?:string
  documentSignal?:AbortSignal
  onClose:()=>void
  onExported:(filename:string)=>void
}

/** Select an authored timeline for editable Lottie or After Effects transfer.
 * Conversion errors stay visible in the dialog and no file is downloaded. */
export function LottieExportDialog({scene,format='json',selectedTimelineId,documentSignal,onClose,onExported}:Props){
  const [timelineId,setTimelineId]=useState(selectedTimelineId||scene.timelines[0]?.id||'')
  const [workArea,setWorkArea]=useState(false)
  const [error,setError]=useState('')
  const operation=useOutputOperation(documentSignal)
  const sessionFilename=useSessionOutputFilename()
  const timeline=scene.timelines.find(item=>item.id===timelineId)
  const packed = format === 'package'
  const afterEffects = format === 'after-effects'
  const title = afterEffects ? 'After Effects Project' : packed ? 'dotLottie v2' : 'Lottie JSON'
  /** Start one owned download and keep any conversion failure in this dialog. */
  function download(){
    setError('')
    const options={timelineId:timeline?.id,workArea}
    void operation.run(signal=>afterEffects ? acquireAePackageDownload(scene,options,{signal})
      : packed ? acquireDotLottieDownload(scene,options,{signal})
        : acquireTextDownload(scene,'lottie-json',{lottie:options},{signal}),lease=>{
      const filename=sessionFilename(lease.value.filename)
      downloadOutput(lease,result=>result.blob,filename)
      onExported(filename)
      onClose()
    },setError,afterEffects?'after-effects':packed?'dotlottie':'lottie-json')
  }
  const button='min-h-11 rounded px-3 text-xs font-medium focus-visible:outline focus-visible:outline-blue-400 disabled:opacity-50'
  const helpTopic = afterEffects ? 'export/editable-animation#transfer-an-after-effects-composition'
    : 'export/editable-animation#exchange-lottie-json-and-dotlottie'
  return <BaseExportDialog title={title} helpTopic={helpTopic} onClose={onClose} closeDisabled={operation.busy} footer={<>
    <button type="button" onClick={operation.busy?operation.cancel:onClose} disabled={operation.cancelling} className={`${button} bg-gray-700 text-white`}>Cancel</button>
    <button type="button" onClick={download} disabled={operation.busy} className={`${button} bg-blue-600 text-white`}>
      {operation.busy?'Preparing…':afterEffects?'Export package':packed?'Export .lottie':'Export JSON'}
    </button>
  </>}>
    {scene.timelines.length>0&&<>
      <label className="flex flex-col gap-1 text-xs text-gray-200">Timeline
        <select value={timeline?.id??''} disabled={operation.busy} onChange={event=>{setTimelineId(event.target.value);setError('')}}
          className="min-h-11 rounded border border-gray-600 bg-gray-800 px-2 focus-visible:outline focus-visible:outline-blue-400">
          {scene.timelines.map(item=><option key={item.id} value={item.id}>{item.id}</option>)}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-xs text-gray-200">
        <input type="checkbox" checked={workArea} disabled={operation.busy} onChange={event=>setWorkArea(event.target.checked)} /> Work area only
      </label>
    </>}
    {afterEffects ? <div className="space-y-2 text-xs text-gray-300">
      <p>Run the Chorono Bridge in After Effects to import the editable composition and its PNG or JPEG footage.</p>
      <a href="/after-effects/ChoronoBridge.jsx" download className="inline-flex min-h-11 items-center text-blue-300 underline">Download Chorono Bridge for After Effects</a>
    </div> : packed ? <p className="text-xs text-gray-300">Includes the selected animation and its PNG, JPEG and WebP images.</p>
      : <p className="text-xs text-gray-300">Basic 2D shapes, paths, solid paint and supported transform keyframes stay editable.</p>}
    {error&&<p role="alert" className="mt-2 rounded border border-red-700 px-2 py-2 text-xs text-red-200">{error}</p>}
  </BaseExportDialog>
}
