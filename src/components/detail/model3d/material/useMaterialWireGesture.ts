'use client'

import { useRef, useState, type PointerEvent } from 'react'
import { connectMaterialPorts, sameMaterialPort, type MaterialGraph, type MaterialGraphPoint, type MaterialPort, type MaterialPortRef } from '@/lib/model3d/material/materialGraph'
import type { MaterialEndpoint as Endpoint } from './materialNodeCreation'
import type { useMaterialGraphNavigation } from './useMaterialGraphNavigation'

type Direction = 'in' | 'out'
type Preview = { origin: Endpoint; point: MaterialGraphPoint; target?: Endpoint }

export const materialSocketKey = (direction: Direction, { node, port }: MaterialPortRef) => `${direction}:${node}.${port}`

/** The same graph-space Bézier is used for saved links and the pointer preview. */
export function materialCablePath(start: MaterialGraphPoint, end: MaterialGraphPoint): string {
  const handle = Math.max(14, Math.min(72, Math.abs(end.x - start.x) * .45))
  return `M ${start.x} ${start.y} C ${start.x + handle} ${start.y}, ${end.x - handle} ${end.y}, ${end.x} ${end.y}`
}

/** Resolve a pair from either direction through the authoritative graph validator. */
function connection(graph: MaterialGraph, first: Endpoint, second: Endpoint): MaterialGraph | undefined {
  if (first.direction === second.direction || first.type !== second.type) return
  const [from, to] = first.direction === 'out' ? [first.ref, second.ref] : [second.ref, first.ref]
  return connectMaterialPorts(graph, from, to)
}

/** Own transient wire picking and captured pointer previews for one graph viewport.
 * The terminating gesture validates against the latest graph and publishes at
 * most one edit. Same-direction, incompatible and cyclic drops leave links intact. */
export function useMaterialWireGesture(nav: ReturnType<typeof useMaterialGraphNavigation>, graph: MaterialGraph,
  disabled: boolean | undefined, onChange: (next: MaterialGraph) => void, report: (message: string) => void,
  onBlankDrop: (origin: Endpoint, clientX: number, clientY: number) => void) {
  const [picked, setPicked] = useState<Endpoint>()
  const [preview, setPreview] = useState<Preview>()
  const suppressClick = useRef(false)
  const latest = useRef({ graph, disabled, onChange })
  latest.current = { graph, disabled, onChange }

  const clear = () => { setPicked(undefined); setPreview(undefined) }

  /** Commit a valid pair or report its rejection without editing source. */
  const finish = (first: Endpoint, second: Endpoint) => {
    if (latest.current.disabled) return
    const next = connection(latest.current.graph, first, second)
    if (!next) { report('Use compatible ports and avoid loops.'); return }
    latest.current.onChange(next)
    clear()
    report('')
  }

  /** Captured events retain the source button, so hit-test in its owning document. */
  const endpointAt = (x: number, y: number): Endpoint | undefined => {
    const viewport = nav.viewport.current
    const hit = viewport?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLButtonElement>('button[data-port-node]')
    if (!hit || hit.disabled || !viewport?.contains(hit)) return
    const { portNode, portId, direction, type } = hit.dataset
    if (!portNode || !portId || (direction !== 'in' && direction !== 'out') || !type) return
    return { ref: { node: portNode, port: portId }, direction, type: type as MaterialPort['type'] }
  }

  /** Share the graph navigation capture, threshold and Escape cancellation. */
  const start = (event: PointerEvent<HTMLButtonElement>, origin: Endpoint) => {
    const viewport = nav.viewport.current
    if (disabled || event.button !== 0 || event.ctrlKey || !viewport) return
    event.stopPropagation()
    event.currentTarget.focus({ preventScroll: true })
    suppressClick.current = false
    const { clientX, clientY } = event
    nav.start(event, delta => {
      const x = clientX + delta.x, y = clientY + delta.y
      const bounds = viewport.getBoundingClientRect()
      const camera = nav.current.current
      const target = endpointAt(x, y)
      setPicked(undefined)
      setPreview({ origin, point: { x: (x - bounds.left - camera.x) / camera.zoom, y: (y - bounds.top - camera.y) / camera.zoom },
        target: target && connection(latest.current.graph, origin, target) ? target : undefined })
    }, (delta, sample) => {
      if (!delta) return
      suppressClick.current = true
      clear()
      const target = endpointAt(sample.clientX, sample.clientY)
      if (target) finish(origin, target)
      else if (!latest.current.disabled && origin.direction === 'in') {
        const hit = viewport.ownerDocument.elementFromPoint(sample.clientX, sample.clientY)
        if (hit && viewport.contains(hit) && !hit.closest('article,[data-wire-hit],[data-graph-control]'))
          onBlankDrop(origin, sample.clientX, sample.clientY)
      }
    }, () => {
      suppressClick.current = true
      clear()
      report('')
    })
  }

  /** Click or press a socket from either direction using the same validation. */
  const choose = (endpoint: Endpoint, keyboard: boolean) => {
    if (suppressClick.current && !keyboard) { suppressClick.current = false; return }
    report('')
    if (picked && picked.direction !== endpoint.direction) finish(picked, endpoint)
    else setPicked(picked && sameMaterialPort(picked.ref, endpoint.ref) ? undefined : endpoint)
  }

  return { picked, preview, clear, start, choose, pick: setPicked }
}
