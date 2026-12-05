'use client'

import { useEffect, useRef } from 'react'
import { surfaceMaskPixels } from '@/lib/render/surfaceInk2d/SurfaceMaskRender'
import { dynamicMeshPixels, type DynamicMeshClip } from '@/lib/mesh2d/surfaceMask/dynamicMask'
import type { SurfaceMaskClip } from '@/lib/mesh2d/surfaceMask/types'

/** Render the same canonical alpha raster sampled by the mesh renderer. No
 * additional decoder or editable bitmap is created by opening the inspector. */
export function SurfaceMaskPreview({ clip, timeMs, onCanvas, resolution = 256 }: {
  clip?: SurfaceMaskClip | DynamicMeshClip; resolution?: number; timeMs: number; onCanvas?(element: HTMLCanvasElement): void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const size = clip?.recipe.resolution ?? resolution
  useEffect(() => {
    const node = canvas.current, context = node?.getContext('2d')
    if (!node || !context) return
    const image = context.createImageData(size, size)
    if (clip) image.data.set(clip.version === 2 ? dynamicMeshPixels(clip, timeMs, true) : surfaceMaskPixels(clip, timeMs))
    else image.data.fill(255)
    context.putImageData(image, 0, 0)
    onCanvas?.(node)
  }, [clip, size, timeMs, onCanvas])
  return <canvas ref={canvas} width={size} height={size} aria-label="Surface mask UV preview"
    className="block aspect-square max-h-[50vh] max-w-full rounded border border-slate-700 bg-slate-950 object-contain" />
}
