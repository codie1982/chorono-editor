'use client'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '../canvas/interactions/PointerGestureSession'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { Layer } from '@/lib/types'
import { emitterGuide, resizeEmission, scaleEmitter } from '@/lib/particles/animation/emitterControls'

type Control = 'width' | 'height' | 'radius' | 'scale'
/** Editor-only guide. Measure client deltas in the captured emitter basis so
 * parent rotation and zoom do not change local sizes. A cancelled or stale
 * pointer session discards its draft. Only release commits the source patch. */
export function EmissionHandles({ layer, matrix, zoom, change }: {
  layer: Layer; matrix: Matrix2D; zoom: number; change(layer: Layer): void
}) {
  const [draft, setDraft] = useState<{ next: Layer; factor: number }>()
  const session = useRef<PointerGestureSession>()
  useEffect(() => () => session.current?.cancel('pointercancel'), [layer, zoom])
  const cfg = (draft?.next ?? layer).particleEmitter!
  const bounds = emitterGuide(cfg)
  const world = matrix.scale(draft?.factor ?? 1)
  if (Math.abs(matrix.determinant()) < 1e-9 || zoom <= 0) return null
  const at = (x: number, y: number) => {
    const p = world.applyToPoint({ x, y })
    return { x: p.x * zoom, y: p.y * zoom }
  }
  const points = (x: number, y: number) => [[-x,-y],[x,-y],[x,y],[-x,y]].map(([u,v]) => {
    const p = at(u,v)
    return p.x + ',' + p.y
  }).join(' ')
  const start = (e: PointerEvent<SVGRectElement>, key: Control) => {
    if (e.button !== 0 || session.current) return
    e.stopPropagation(); e.preventDefault()
    const x = e.clientX, y = e.clientY, inverse = matrix.invert()
    const measure = (event: PointerGestureSample) => {
      const dx = event.clientX - x, dy = event.clientY - y
      if (Math.hypot(dx,dy) < 2) return
      const delta = inverse.applyToVector({ x: dx / zoom, y: dy / zoom })
      if (key === 'scale') {
        const factor = Math.max(.01, 1 + (delta.x * bounds.width + delta.y * bounds.height) /
          (bounds.width ** 2 + bounds.height ** 2))
        return { next: scaleEmitter(layer, factor), factor }
      }
      const pixels = key === 'height' ? 2 * (bounds.y + delta.y) : (key === 'width' ? 2 : 1) * (bounds.x + delta.x)
      return { next: resizeEmission(layer, key, Math.round(pixels)), factor: 1 }
    }
    const clear = () => { session.current = undefined; setDraft(undefined) }
    session.current = new PointerGestureSession({
      eventTarget: e.currentTarget.ownerDocument.defaultView!,
      move(sample) { setDraft(measure(sample)) },
      up(sample) { const value = measure(sample); clear(); if (value) change(value.next) },
      cancel: clear,
    }, e)
  }
  const handle = (key: Control, x: number, y: number) => {
    const p = at(x,y)
    return <rect key={key} x={p.x-6} y={p.y-6} width={12} height={12} rx={key === 'scale' ? 1 : 6}
      aria-label={'Drag emitter ' + key} fill={key === 'scale' ? '#2563eb' : '#0f766e'} stroke="white"
      className="pointer-events-auto cursor-move" onPointerDown={e => start(e,key)}>
      <title>{key === 'scale' ? 'Effect Scale' : 'Emission Area · ' + key}</title>
    </rect>
  }
  const { x,y,width,height } = bounds
  const origin = at(0,0)
  return <svg aria-label="Particle emission controls" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" fill="none">
    <polygon points={points(width,height)} stroke="#3b82f6" strokeDasharray="5 4" />
    {cfg.emitter.shape === 'circle' && <>
      <circle r={x} transform={`matrix(${world.toArray().map(n => n * zoom).join(' ')})`} vectorEffect="non-scaling-stroke" stroke="#14b8a6" />
      {handle('radius',x,0)}
    </>}
    {cfg.emitter.shape === 'rectangle' && <>
      <polygon points={points(x,y)} stroke="#14b8a6" />
      {handle('width',x,0)}{handle('height',0,y)}
    </>}
    {cfg.emitter.shape === 'point' && <circle cx={origin.x} cy={origin.y} r={7} stroke="#14b8a6" />}
    {handle('scale',width,height)}
  </svg>
}
