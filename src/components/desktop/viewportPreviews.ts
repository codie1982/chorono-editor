'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { canvasRenderer } from '@/lib/render/CanvasRenderer'
import type { AssetElementMap } from '@/lib/renderer'
import type { CanvasRenderOptions } from '@/lib/render/CanvasRenderer'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import type { ChronoScene } from '@/lib/types'
import { desktopProjects, type ProjectFile, type ViewportPreviews } from './desktopProjects'

export type ViewportKind = keyof ViewportPreviews

const MAX_CAPTURE = 256
const MAX_CACHE = 128

/** Allocate a short-lived output surface of at most 256 pixels per side. */
function previewCanvas(width: number, height: number) {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, MAX_CAPTURE / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (context) return { canvas, context }
}

/** Encode the small preview within the folder broker's write budget. */
function encodePreview(canvas: HTMLCanvasElement) {
  const data = canvas.toDataURL('image/webp', .78)
  if (data.startsWith('data:image/webp;base64,') && data.length <= 128 * 1024) return data
}

/** Render the complete 2D composition in its logical pixel space at the
 * sampled playhead (ms), independently of editor zoom and clipping.
 * Draws synchronously through the existing renderer with borrowed asset leases. */
export function captureGraphicsViewport(scene: ChronoScene, timeMs: number, assets: AssetElementMap,
  { overrides, paramValues }: Pick<CanvasRenderOptions, 'overrides' | 'paramValues'>) {
  const { width, height } = scene.composition
  const target = previewCanvas(width, height)
  if (!target) return
  const { canvas, context } = target
  const backing = { width: canvas.width, height: canvas.height, scaleX: canvas.width / width, scaleY: canvas.height / height }
  try {
    context.scale(backing.scaleX, backing.scaleY)
    canvasRenderer.render(context, scene, timeMs, null, assets, {
      renderMode: 'preview', overrides, paramValues, backing, visibleArea: { x: 0, y: 0, width, height },
    })
    return encodePreview(canvas)
  } catch { /* A busy or protected resource can leave the previous preview in place. */ }
}

/** Draw the applied 3D source through its output camera at the authored
 * render aspect. The resource and lookup are borrowed for this bounded draw. */
export function captureModelViewport(data: Model3DData, resource: Model3DResource | undefined, lookup: ModelResourceLookup) {
  if (!resource) return
  const { width, height } = data.render ?? defaultModelRenderSettings()
  const target = previewCanvas(width, height)
  if (!target) return
  const { canvas, context } = target
  try {
    resource.draw(context, data, canvas.width, canvas.height, lookup)
    return encodePreview(canvas)
  } catch { /* A retired or unavailable resource leaves the previous preview in place. */ }
}

/** Keep recent captures outside source history. Mutations are synchronous for
 * Save, while subscribers redraw only when an image actually changes. */
export function useViewportPreviews() {
  const captures = useRef(new Map<string, { kind: ViewportKind; id: string; data: string }>())
  const [images, setImages] = useState<ReadonlyMap<string, string>>(new Map())
  const remember = useCallback((kind: ViewportKind, id: string, data: string | undefined) => {
    const key = kind + ':' + id
    if (!data || captures.current.get(key)?.data === data) return
    captures.current.delete(key)
    captures.current.set(key, { kind, id, data })
    if (captures.current.size > MAX_CACHE) captures.current.delete(captures.current.keys().next().value!)
    setImages(new Map(Array.from(captures.current, ([key, capture]) => [key, capture.data])))
  }, [])
  const reset = useCallback(() => { captures.current.clear(); setImages(new Map()) }, [])
  const snapshot = (): ViewportPreviews => {
    const previews: ViewportPreviews = { '2d': Object.create(null), '3d': Object.create(null) }
    captures.current.forEach(({ kind, id, data }) => { previews[kind][id] = data })
    return previews
  }
  return { images, remember, reset, snapshot }
}

/** Find broker-verified preview paths for the requested scene family. */
export function viewportPreviewPaths(tree: ProjectFile[], kind: ViewportKind) {
  const root = tree.find(file => file.path === 'assets')?.children?.find(file => file.name === 'scenes')
  const group = root?.children?.find(file => file.name === kind)
  return new Map(group?.children?.flatMap(file => file.sceneId && file.scenePreview ? [[file.sceneId, file.scenePreview] as const] : []))
}

/** Read saved images only once a card is visible. Each card owns its object
 * URL and ignores retired results on project switch or unmount. */
export function useSavedViewportPreview(key?: string, path?: string, recent = false) {
  const ref = useRef<HTMLSpanElement>(null)
  const [loaded, setLoaded] = useState<{ key: string; path: string; url: string }>()
  useEffect(() => {
    const api = desktopProjects(), element = ref.current
    if (!api || !key || !path || !element) return
    let url: string | undefined, cancelled = false
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      void (recent ? api.readRecentPreview(key, path) : api.readAsset(key, path)).then(bytes => {
        if (cancelled) return
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/webp' }))
        setLoaded({ key, path, url })
      }).catch(() => undefined)
    })
    observer.observe(element)
    return () => { cancelled = true; observer.disconnect(); if (url) URL.revokeObjectURL(url) }
  }, [key, path, recent])
  return { ref, url: loaded?.key === key && loaded?.path === path ? loaded?.url : undefined }
}
