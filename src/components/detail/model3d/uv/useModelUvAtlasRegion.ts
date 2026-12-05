'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { SelectionRegionSession } from '@/components/canvas/interactions/SelectionRegionSession'
import type { ModelUvChannel, UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvComponentMode, UvTopology } from '@/lib/model3d/uv/uvTopology'
import { selectionModeForModifiers, type SelectionMode, type SelectionRegion } from '@/lib/selection/selectionGesture'
import { isUvAtlasTransformTool, type UvAtlasTool } from './ModelUvAtlasToolbar'
import { pointInUvAtlasView } from './uvAtlasCoordinates'
import { uvAtlasRegionIds } from './uvAtlasRegion'

/** Own one atlas pointer selection, with the start frame and modifier chord
 * sampled once. A short press keeps the visual hit target. A drag selects all
 * touched components on release through the same linked atlas/viewport owner. */
export function useModelUvAtlasRegion({ root, topology, channel, tool, mode, origin, repeat, onSelect }: {
  root: { current: SVGSVGElement | null }
  topology?: UvTopology
  channel?: ModelUvChannel
  tool: UvAtlasTool
  mode: UvComponentMode
  origin: UvPoint
  repeat: boolean
  onSelect?(ids: readonly string[], mode: SelectionMode): void
}) {
  const gesture = useRef<SelectionRegionSession>()
  const [region, setRegion] = useState<SelectionRegion | null>(null)
  const enabled = !!(onSelect && topology && channel)
  const [u, v] = origin
  useEffect(() => () => { gesture.current?.cancel() }, [topology, channel, tool, mode, u, v, repeat, enabled])

  const begin = (event: PointerEvent) => {
    const svg = root.current, window = svg?.ownerDocument.defaultView, matrix = svg?.getScreenCTM()
    if (!svg || !window || !matrix || !onSelect || !topology || !channel || event.button !== 0 || gesture.current) return
    const target = event.target as Element
    if (target.closest('[data-uv-live-pin], [data-uv-transform-handle]')) return
    const component = target.closest('[data-uv-component]')?.getAttribute('data-uv-component')
    if (component && isUvAtlasTransformTool(tool)) return
    const style = tool === 'circle' || tool === 'lasso' ? tool : 'box'
    const inverse = matrix.inverse(), operation = selectionModeForModifiers(event)
    event.preventDefault()
    gesture.current = new SelectionRegionSession({ x: event.clientX, y: event.clientY }, style, operation, {
      eventTarget: window,
      world: point => pointInUvAtlasView(inverse, point.x, point.y),
      current: () => root.current === svg && svg.isConnected,
      query: shape => uvAtlasRegionIds(shape, topology, channel, mode, [u, v], repeat),
      show: setRegion,
      select: (ids, mode) => onSelect(Array.from(ids), mode),
      click: (_, mode) => { if (component || mode === 'replace') onSelect(component ? [component] : [], mode) },
      closed: () => { gesture.current = undefined },
    }, { pointerId: event.pointerId, currentTarget: svg, button: event.button, pointerType: event.pointerType })
  }
  return { enabled, region, begin, cancel: () => gesture.current?.cancel() }
}
