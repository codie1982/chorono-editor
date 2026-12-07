'use client'

import { useState } from 'react'
import type { useSceneOutputActions } from '@/app/hooks/useSceneOutputActions'
import { compositionExportFormats, type CompositionExportFormat } from '@/components/TopToolbar/exportMenuItems'
import type { ChronoScene } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import { toast } from '@/lib/toast/toast'
import BaseExportDialog from './BaseExportDialog'
import { LottieExportDialog, type EditableAnimationExportFormat } from './LottieExportDialog'
import RasterExportDialog from './RasterExportDialog'
import RenderSettingsDialog from './RenderSettingsDialog'
import SequenceExportDialog from './SequenceExportDialog'
import SVGExportDialog from './SVGExportDialog'

type TextOutput = ReturnType<typeof useSceneOutputActions>
type TextFormat = 'html' | 'web-player-json' | 'runtime-json'
const textExport = {
  html: { action: 'exportSceneHtml', description: 'A standalone page that plays the animation.' },
  'web-player-json': { action: 'exportWebPlayerJson', description: 'Scene data prepared for the Chorono Web Player.' },
  'runtime-json': { action: 'exportRuntimeJson', description: 'Compact scene data for a Chorono runtime integration.', helpTopic: 'export/runtime-json' },
} as const
const animationFormats = { lottie: 'json', dotlottie: 'package', 'after-effects': 'after-effects' } as const satisfies Record<string, EditableAnimationExportFormat>

/** Shows the explicit confirmation and errors for a text output, using the same
 * download/cancel owner as the original file commands. */
function TextOutputForm({ format, output, onClose }: { format: TextFormat; output: TextOutput; onClose(): void }) {
  const [error, setError] = useState('')
  const { action, description } = textExport[format]
  const title = compositionExportFormats.find(choice => choice.id === format)!.title
  return <BaseExportDialog title={title} onClose={onClose} helpTopic={format === 'runtime-json' ? textExport[format].helpTopic : undefined} closeDisabled={output.busy} footer={<>
    <button type="button" onClick={output.busy ? output.cancel : onClose} disabled={output.cancelling}
      className="rounded bg-slate-700 px-3 py-2 text-xs text-slate-100 disabled:opacity-50">{output.cancelling ? 'Cancelling…' : 'Cancel'}</button>
    <button type="button" disabled={output.busy} onClick={() => {
      setError('')
      void output[action]({ onExported: onClose, onError: setError })
    }} className="rounded bg-blue-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50">{output.busy ? 'Preparing…' : 'Export'}</button>
  </>}>
    <p className="text-xs text-slate-300">{description}</p>
    {error && <p role="alert" className="mt-3 text-xs text-red-200">{error}</p>}
  </BaseExportDialog>
}

/** Mounts the chosen exporter with its existing evaluated/committed scene
 * contract. Desktop and web use the same forms and existing output services. */
export function CompositionExportForm({ format, scene, committedScene, assets, timeMs, selectedTimelineId, documentSignal, output, onClose }: {
  format: CompositionExportFormat; scene: ChronoScene; committedScene: ChronoScene; assets: AssetElementMap
  timeMs: number; selectedTimelineId?: string; documentSignal: AbortSignal; output: TextOutput; onClose(): void
}) {
  const completed = (message: string, warnings: string[] = []) =>
    toast.success(message, warnings.length ? { detail: warnings.join(' ') } : undefined)
  const exported = (filename: string, warnings: string[]) => completed(`Exported ${filename}`, warnings)
  const error = (title: string) => (detail: string) => toast.error(title, { detail })
  const props = { scene, documentSignal, onClose }
  switch (format) {
    case 'image':
      return <RasterExportDialog {...props} assets={assets} timeMs={timeMs} onExported={exported} onError={error('Image export failed')} />
    case 'svg':
      return <SVGExportDialog {...props} timeMs={timeMs} onExported={exported} onError={error('SVG export failed')} />
    case 'sequence':
      return <SequenceExportDialog {...props} assets={assets} onExported={(filename, count, warnings) =>
        completed(`Exported ${filename} (${count} frames)`, warnings)} onError={error('Sequence export failed')} />
    case 'lottie': case 'dotlottie': case 'after-effects':
      return <LottieExportDialog {...props} scene={committedScene} format={animationFormats[format]}
        selectedTimelineId={selectedTimelineId} onExported={filename => completed(`Exported ${filename}`)} />
    case 'render':
      return <RenderSettingsDialog {...props} assets={assets} currentTimeMs={timeMs}
        selectedTimelineId={selectedTimelineId} onCompleted={(result, warnings) => {
          const message = result.filename ? `Rendered ${result.filename} (${result.frameCount} frames)` : result.backend === 'chorono'
            ? `Opened ${result.intent === 'still' ? 'current frame' : `${result.frameCount}-frame video source`} in Chorono Render`
            : `Rendered ${result.artifact === 'png' ? 'PNG' : 'PNG sequence'} with the built-in renderer`
          completed(message, warnings)
        }} onError={error('Render failed')} />
    case 'html': case 'web-player-json': case 'runtime-json':
      return <TextOutputForm format={format} output={output} onClose={onClose} />
  }
}
