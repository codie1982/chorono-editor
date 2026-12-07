'use client'

import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { PolyEdgeRoutes, type PolyEdgePath } from '@/lib/model3d/modeling/poly/edgeSelection'
import { isModelRingLoopModifier } from '@/lib/model3d/modeling/poly/meshToolShortcuts'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'

type Point = { x: number; y: number }

/** Own pointer-only previews for the currently active Edge selection. The
 * click and preview query the same logical topology and viewport picker. */
export function useModelEdgePath({ mesh, ids, ownerWindow, pickEdge }: {
  mesh?: MeshSnapshot; ids?: readonly string[]; ownerWindow?: Window | null; pickEdge?(p: Point): string | undefined
}) {
  const hasStart = !!ids?.length
  const routes = useMemo(() => mesh && hasStart ? new PolyEdgeRoutes(mesh) : undefined, [mesh, hasStart])
  const pointer = useRef<Point>()
  const anchor = useRef<{ routes: PolyEdgeRoutes; edge: string; selection: readonly string[] }>()
  const cache = useRef<{ routes: PolyEdgeRoutes; from: string; to: string; path: PolyEdgePath | undefined }>()
  const preferred = anchor.current
  const anchorId = preferred && preferred.routes === routes && ids && ids.length === preferred.selection.length && ids.every((id, index) => id === preferred.selection[index])
    ? preferred.edge : ids?.at(-1)
  const resolve = (point: Point) => {
    if (!routes || !anchorId) return undefined
    const to = pickEdge?.(point)
    if (!to) return undefined
    const hit = cache.current
    if (hit?.routes === routes && hit.from === anchorId && hit.to === to) return hit.path
    const path = routes.path(anchorId, to)
    cache.current = { routes, from: anchorId, to, path }
    return path
  }
  const [candidate, setCandidate] = useState<{ routes: PolyEdgeRoutes; anchorId: string; path: PolyEdgePath }>()
  const preview = (modifiers: Parameters<typeof isModelRingLoopModifier>[0]) => {
    const path = pointer.current && isModelRingLoopModifier(modifiers) ? resolve(pointer.current) : undefined
    setCandidate(previous => path && routes && anchorId
      ? previous && previous.path === path && previous.routes === routes && previous.anchorId === anchorId ? previous : { routes, anchorId, path }
      : undefined)
  }
  const latestPreview = useRef(preview)
  latestPreview.current = preview
  useEffect(() => {
    if (!routes || !anchorId) return
    const owner = ownerWindow ?? window
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Shift' && event.key !== 'Meta' && event.key !== 'Control' && event.key !== 'Alt') return
      if ((event.target as Element | null)?.closest?.('input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]')) {
        setCandidate(undefined)
        return
      }
      latestPreview.current(event)
    }
    const blur = () => setCandidate(undefined)
    owner.addEventListener('keydown', key)
    owner.addEventListener('keyup', key)
    owner.addEventListener('blur', blur)
    return () => {
      owner.removeEventListener('keydown', key)
      owner.removeEventListener('keyup', key)
      owner.removeEventListener('blur', blur)
    }
  }, [ownerWindow, routes, anchorId])
  return {
    candidate: pickEdge && candidate?.routes === routes && candidate?.anchorId === anchorId ? candidate?.path : undefined,
    move(event: PointerEvent<HTMLCanvasElement>) {
      if (!routes || !anchorId || !pickEdge) return
      if (event.buttons) { pointer.current = undefined; setCandidate(undefined); return }
      const rect = event.currentTarget.getBoundingClientRect()
      pointer.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      preview(event)
    },
    leave() { pointer.current = undefined; setCandidate(undefined) },
    hasHit(point: Point) { return !!pickEdge?.(point) },
    pick(point: Point) {
      const path = resolve(point)
      if (path && routes) anchor.current = { routes, edge: path.ids.at(-1)!, selection: Array.from(new Set([...(ids ?? []), ...path.ids])) }
      setCandidate(undefined)
      return path
    },
  }
}
