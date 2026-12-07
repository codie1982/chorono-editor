'use client'

import { useEffect, useRef, type PointerEvent } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { resolveUvTransformPivot, uvAffineDrag, type UvDragAxis } from '@/lib/model3d/uv/transform/uvAffine'
import type { UvTransformOperation } from '@/lib/model3d/uv/transform/planUvTransform'
import { resolveUvTransformSelection, type UvTransformScope } from '@/lib/model3d/uv/transform/uvTransformSelection'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { isUvAtlasTransformTool, type UvAtlasTool } from './ModelUvAtlasToolbar'
import { pointInUvAtlas } from './uvAtlasCoordinates'

export interface UvAtlasTransformOwner {
  scope: string
  basis: ChronoScene
  dragging: boolean
  error?: string
  sample(selection: UvTransformScope, operation: UvTransformOperation, resolution: UvPoint, phase: 'preview' | 'commit'): void
  cancel(): void
}

/** Track one UV-space drag from immutable source inputs. Preview samples are
 * coalesced to the owning window's animation frame, while release sends the
 * final position through the same validation and atomic draft command. */
export function useModelUvAtlasTransform({ tool, owner, root, topology, origin, resolution }: {
  tool: UvAtlasTool
  owner?: UvAtlasTransformOwner
  root: { current: SVGSVGElement | null }
  topology?: UvTopology
  origin: UvPoint
  resolution: UvPoint
}) {
  const gesture = useRef<PointerGestureSession>()
  const latest = useRef(owner)
  latest.current = owner
  const { scope, basis } = owner ?? {}
  const [u, v] = origin
  useEffect(() => () => { gesture.current?.cancel('escape') }, [scope, basis, tool, u, v])

  const begin = (event: PointerEvent<SVGElement>, selection: UvTransformScope, axis: UvDragAxis = 'both') => {
    const element = root.current
    const host = element?.ownerDocument.defaultView, transform = element?.getScreenCTM()
    if (!isUvAtlasTransformTool(tool) || !element || !host || !transform || !owner || !topology ||
      gesture.current || !selection.ids.length || event.button !== 0) return
    const inverse = transform.inverse()
    const point = (sample: Pick<PointerGestureSample, 'clientX' | 'clientY'>): UvPoint => {
      const [x, y] = pointInUvAtlas(inverse, sample.clientX, sample.clientY)
      return [x + u, y + v]
    }
    const start = point(event), x = event.clientX, y = event.clientY
    let points: readonly UvPoint[]
    try { points = resolveUvTransformSelection(topology, selection).points.map(vertex => vertex.point) }
    catch { return }
    const pivot = resolveUvTransformPivot(points, 'bounds')
    let rotationStart = Math.hypot(start[0] - pivot[0], start[1] - pivot[1]) < 1e-6 ? undefined : start
    let sampleFrame: number | undefined
    let moved = false
    const sample = (event: PointerGestureSample, phase: 'preview' | 'commit') => {
      const active = latest.current
      if (active?.scope !== scope || active?.basis !== basis || !active) return
      if (!moved && Math.hypot(event.clientX - x, event.clientY - y) < 2) return
      moved = true
      const next = point(event)
      if (tool === 'rotate' && !rotationStart) {
        rotationStart = next
        if (phase === 'commit') active.cancel()
        return
      }
      const options = uvAffineDrag(tool, axis, pivot, tool === 'rotate' ? rotationStart! : start, next, resolution)
      active.sample(selection, { kind: 'affine', options }, resolution, phase)
    }
    const stopFrame = () => { if (sampleFrame !== undefined) host.cancelAnimationFrame(sampleFrame) }
    event.preventDefault()
    event.stopPropagation()
    gesture.current = new PointerGestureSession({
      eventTarget: host,
      move: event => { stopFrame(); sampleFrame = host.requestAnimationFrame(() => sample(event, 'preview')) },
      up: event => { stopFrame(); gesture.current = undefined; sample(event, 'commit') },
      cancel: () => { stopFrame(); gesture.current = undefined; if (moved) owner.cancel() },
      diagnostics: { owner: 'uv-atlas-transform' },
    }, { pointerId: event.pointerId, currentTarget: element, button: event.button, pointerType: event.pointerType })
  }

  /** Give a focused handle a discrete, undoable step in the current tile. */
  const nudge = (selection: UvTransformScope, axis: UvDragAxis, dx: number, dy: number, large: boolean) => {
    if (!isUvAtlasTransformTool(tool) || !owner || !topology || gesture.current) return
    let points: readonly UvPoint[]
    try { points = resolveUvTransformSelection(topology, selection).points.map(vertex => vertex.point) }
    catch { return }
    const pivot = resolveUvTransformPivot(points, 'bounds'), step = large ? 10 : 1
    const sign = (axis === 'v' ? dy : axis === 'u' ? dx : dx || dy)
    if (tool !== 'move' && !sign) return
    const factor = 1 + sign * step / 100
    const offset: UvPoint = tool === 'move' ? [axis !== 'v' ? step * dx : 0,
      axis !== 'u' ? step * dy : 0] : [0, 0]
    if (tool === 'move' && offset[0] === 0 && offset[1] === 0) return
    const scale: UvPoint = tool === 'scale' ? [axis !== 'v' ? factor : 1, axis !== 'u' ? factor : 1] : [1, 1]
    owner.sample(selection, { kind: 'affine', options: {
      pivot, units: 'texels', offset, scale, angle: tool === 'rotate' ? sign * step : 0,
    } }, resolution, 'commit')
  }
  return { begin, nudge }
}
