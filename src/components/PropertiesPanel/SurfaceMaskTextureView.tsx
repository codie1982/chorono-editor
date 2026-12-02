'use client'

import { useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { assetSourcePool } from '@/lib/asset/sources'
import { makeImportAssetsCmd } from '@/lib/editor/commands-import'
import { readSurfaceMaskAsset } from '@/lib/mesh2d/surfaceMask/codec'
import ScrubInput from '../inputs/ScrubInput'
import { SurfaceMaskPreview } from './SurfaceMaskPreview'

/** Inspect a generated UV frame without opening an editable source document.
 * Saving creates a separate PNG asset in one undoable history entry. */
export function SurfaceMaskTextureView({ editor, id, initialTime, close }: {
  editor: EditorStateReturn; id: string; initialTime: number; close(): void
}) {
  const [timeMs, setTime] = useState(initialTime)
  const [status, setStatus] = useState('')
  const canvas = useRef<HTMLCanvasElement>()
  const scene = editor.committedScene, layer = scene.layers.find(item => item.id === id)
  const clipAsset = scene.assets.find(item => item.id === layer?.surfaceMask2d?.assetId)
  if (!layer || !clipAsset) return <div className="p-3">Surface mask unavailable. <button onClick={close}>Back</button></div>
  let clip
  try { clip = readSurfaceMaskAsset(clipAsset) }
  catch { return <div className="p-3">Surface mask could not be loaded. <button onClick={close}>Back</button></div> }
  const save = () => {
    const document = editor.getDocumentSignal()
    canvas.current?.toBlob(blob => {
      if (!blob || document.aborted || editor.isTransactionActive()) return
      const source = assetSourcePool.create(blob), id = crypto.randomUUID(), name = layer.name + ' mask ' + Math.round(timeMs) + ' ms.png'
      try {
        editor.dispatchCommand(makeImportAssetsCmd([{
          id, name, type: 'image', url: source.url, width: clip.recipe.resolution, height: clip.recipe.resolution,
          runtime: { objectUrl: source.url }, storage: { mode: 'external', originalFileName: name },
        }], []))
        setStatus('Mask frame saved as a new asset.')
      } catch (error) { setStatus(error instanceof Error ? error.message : String(error)) }
      finally { source.release() }
    }, 'image/png')
  }
  return <section className="grid h-full content-start gap-3 overflow-auto bg-slate-950 p-4 text-sm text-slate-100" aria-label="Texture Mode UV mask">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold">{layer.name} · UV Mask</h2>
      <button type="button" className="rounded border border-slate-600 px-2 py-1" onClick={close}>Back to Mesh</button>
    </header>
    <div className="max-w-48">Composition time (ms)<ScrubInput fieldLabel="Mask preview time" value={timeMs}
      min={0} max={scene.composition.durationMs} step={1} onChange={setTime} /></div>
    <SurfaceMaskPreview clip={clip} timeMs={timeMs} onCanvas={node => { canvas.current = node }} />
    <div>{clip.recipe.resolution} × {clip.recipe.resolution} · {clip.stamps.length} stamps</div>
    <button type="button" className="w-fit rounded border border-blue-500 px-3 py-1.5" onClick={save}>Save Frame as PNG Asset</button>
    <p role="status">{status}</p>
  </section>
}
