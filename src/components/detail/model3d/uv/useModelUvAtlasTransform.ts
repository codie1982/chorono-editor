'use client'

import { useEffect, useRef, type PointerEvent } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { resolveUvTransformPivot } from '@/lib/model3d/uv/transform/uvAffine'
import type { UvTransformOperation } from '@/lib/model3d/uv/transform/planUvTransform'
import { resolveUvTransformSelection, type UvTransformScope } from '@/lib/model3d/uv/transform/uvTransformSelection'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { UvAtlasTool } from './ModelUvAtlasToolbar'
import { pointInUvAtlas } from './uvAtlasCoordinates'

export interface UvAtlasTransformOwner {
  scope: string
  basis: ChronoScene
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

  return (event: PointerEvent<SVGElement>, selection: UvTransformScope) => {
    const element = root.current
    const host = element?.ownerDocument.defaultView, transform = element?.getScreenCTM()
    if ((tool !== 'rotate' && tool !== 'move') || !element || !host || !transform || !owner || !topology ||
      gesture.current || !selection.ids.length || event.button !== 0) return
    const inverse = transform.inverse()
    const point = (sample: Pick<PointerGestureSample, 'clientX' | 'clientY'>): UvPoint => {
      const [x, y] = pointInUvAtlas(inverse, sample.clientX, sample.clientY)
      return [x + u, y + v]
    }
    const start = point(event), x = event.clientX, y = event.clientY
    const points = resolveUvTransformSelection(topology, selection).points.map(vertex => vertex.point)
    const pivot = resolveUvTransformPivot(points, 'bounds')
    const angleAt = ([x, y]: UvPoint) => Math.atan2(y - pivot[1], x - pivot[0])
    let firstAngle = Math.hypot(start[0] - pivot[0], start[1] - pivot[1]) < 1e-6 ? undefined : angleAt(start)
    let sampleFrame: number | undefined
    let moved = false
    const sample = (event: PointerGestureSample, phase: 'preview' | 'commit') => {
      const active = latest.current
      if (active?.scope !== scope || active?.basis !== basis || !active) return
      if (!moved && Math.hypot(event.clientX - x, event.clientY - y) < 2) return
      moved = true
      const next = point(event)
      firstAngle ??= angleAt(next)
      active.sample(selection, { kind: 'affine', options: {
        units: 'uv', scale: [1, 1], pivot,
        offset: tool === 'move' ? [next[0] - start[0], next[1] - start[1]] : [0, 0],
        angle: tool === 'rotate' ? (angleAt(next) - firstAngle) * 180 / Math.PI : 0,
      } }, resolution, phase)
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
}
