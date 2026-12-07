'use client'

import { useRef, useState, type ReactNode } from 'react'
import type { Asset, Layer } from '@/lib/types'
import { assignedLayerImageId, canAssignLayerImage } from '@/lib/paint/layerImage'
import { STATIC_IMAGE_ACCEPT } from '@/lib/import/acceptFormats'
import { paintSelectClass } from './ImagePaintControls'

export interface LayerImageActionHandlers {
  assign(layerId: string, assetId: string): void
  importFile(layerId: string, file: File): void
  create(layerId: string): void
  edit(layerId: string): void
}

const buttonClass = 'min-w-0 rounded border border-slate-600 bg-slate-800 px-1.5 py-1 text-[11px] hover:bg-slate-700 focus-visible:outline focus-visible:outline-blue-400'

/** Native shared source picker. Both panels use the same commands and pass the
 * selected layer ID to each action. Meshes can supply their existing source
 * picker, which includes sprite sheets and the fallback fill. */
export function LayerImageActions({ layer, assets, handlers, sourcePicker }: {
  layer: Layer; assets: readonly Asset[]; handlers: LayerImageActionHandlers; sourcePicker?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  if (!canAssignLayerImage(layer)) return null
  const activeId = assignedLayerImageId(layer)
  const images = assets.filter(asset => asset.type === 'image')
  const active = assets.find(asset => asset.id === activeId)
  return <div aria-label="Image assignment" role="group" className="grid min-w-0 gap-1.5">
    <div className="grid grid-cols-2 gap-1.5">
      <button type="button" aria-expanded={open} className={buttonClass} onClick={() => setOpen(value => !value)}>Assign Image</button>
      <button type="button" className={buttonClass} onClick={() => handlers.create(layer.id)}>New Image…</button>
    </div>
    {active && <span className="truncate text-xs text-slate-300" title={active.name}>{active.name}</span>}
    {active?.type === 'image' && <button type="button" className={buttonClass}
      onClick={() => handlers.edit(layer.id)}>Edit Image…</button>}
    {open && <>
      {sourcePicker ?? <select aria-label="Choose project image" value={active?.id ?? ''} className={paintSelectClass}
        onChange={event => {
          if (event.target.value) handlers.assign(layer.id, event.target.value)
          setOpen(false)
        }}>
        <option value="">Choose an image…</option>
        {images.map(image => <option key={image.id} value={image.id}>{image.name}</option>)}
      </select>}
      <input hidden ref={picker} type="file" accept={STATIC_IMAGE_ACCEPT} aria-label="Choose image file"
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          handlers.importFile(layer.id, file)
          setOpen(false)
        }} />
      <button type="button" className={buttonClass} onClick={() => picker.current?.click()}>Import from File…</button>
    </>}
  </div>
}
