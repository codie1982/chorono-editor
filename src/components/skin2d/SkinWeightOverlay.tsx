'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { projectModifierLayer } from '@/lib/modifiers'
import { paintSkinWeights } from '@/lib/mesh2d/skin2d'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { assertLayerAncestors } from '@/lib/scene/hierarchy/assertLayerAncestors'
import type { SkinPaintSettings } from './SkinPaintSettings'
import { distToSegmentSq } from '@/lib/geometry/segmentDistance'

interface Stroke {
  readonly scene: ChronoScene
  readonly source: Layer
  readonly base: Layer
  readonly falloffs: Map<string, number>
  readonly pointerId: number
  draft: Layer
  last: { x: number; y: number }
}

/** Screen-space weight brush over the exact evaluated vertices. A stroke applies
 * its maximum falloff once per vertex from an immutable starting snapshot, so
 * event frequency cannot multiply strength. Pointer cancellation/Escape discards
 * the private draft; pointer-up commits one source edit only if the document is
 * unchanged. This overlay is UI-only and is absent from preview/export. */
export function SkinWeightOverlay({ scene, timeMs, overrides, zoom, width, height, settings, getScene, dispatch, warning }: {
  scene: ChronoScene; timeMs: number; overrides?: OverrideMap; zoom: number; width: number; height: number
  settings: SkinPaintSettings; getScene: () => ChronoScene; dispatch: (command: EditorCommand) => void; warning: (message: string) => void
}) {
  const stroke = useRef<Stroke | null>(null)
  const [draft, setDraft] = useState<Layer | null>(null)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const points = useMemo(() => {
    const frameOverrides = overrides ?? evaluateSceneFrame(scene, timeMs).overrides
    const frame = materializeRenderScene(scene, frameOverrides), layer = frame.layers.find(l => l.id === settings.layerId)
    if (!layer?.mesh2d) return []
    const matrix = resolveLayerWorldMatrix(layer, frame, timeMs, frameOverrides)
    return layer.mesh2d.geometry.topology.vertexIds.map((id, i) => {
      const point = matrix.applyToPoint({ x: layer.mesh2d!.geometry.positions[i * 2], y: layer.mesh2d!.geometry.positions[i * 2 + 1] })
      return { id, x: point.x * zoom, y: point.y * zoom }
    })
  }, [scene, timeMs, overrides, settings.layerId, zoom])
  const source = scene.layers.find(l => l.id === settings.layerId)
  const heatPoints = useMemo(() => {
    const weights = new Map((draft ?? source)?.mesh2d?.skin?.vertices.map(v => [v.vertexId, v.influences.find(w => w.boneId === settings.boneId)?.weight ?? 0]))
    return points.map(point => ({ x: point.x, y: point.y, weight: weights.get(point.id) ?? 0 }))
  }, [draft, source, points, settings.boneId])
  useEffect(() => {
    if (!stroke.current) return
    stroke.current = null; setDraft(null)
    warning('Pose or brush settings changed. Weight stroke cancelled.')
  }, [points, settings.boneId, settings.mode, settings.radius, settings.strength, settings.falloff, warning])
  const cancel = () => { stroke.current = null; setDraft(null) }
  const localPoint = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const dab = (point: { x: number; y: number }) => {
    const current = stroke.current
    if (!current) return
    for (const vertex of points) {
      const d = Math.sqrt(distToSegmentSq(vertex.x, vertex.y, current.last.x, current.last.y, point.x, point.y).dSq)
      if (d > settings.radius) continue
      const falloff = settings.falloff ? Math.pow(1 - d / settings.radius, settings.falloff) : 1
      current.falloffs.set(vertex.id, Math.max(current.falloffs.get(vertex.id) ?? 0, falloff))
    }
    current.last = point
    try {
      current.draft = paintSkinWeights(current.base, { boneId: settings.boneId, mode: settings.mode, value: settings.strength,
        vertexIds: Array.from(current.falloffs.keys()), falloffs: Array.from(current.falloffs.values()) })
      setDraft(current.draft); warning('')
    } catch (error) { cancel(); warning(error instanceof Error ? error.message : String(error)) }
  }
  return <svg tabIndex={0} aria-label="Skin weight paint viewport" role="application"
    width={width * zoom} height={height * zoom} className="absolute left-0 top-0 z-50 cursor-crosshair outline-none"
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); cancel() } }}
    onPointerDown={e => {
      if (e.button !== 0) return
      e.stopPropagation(); e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId)
      try {
        const current = getScene(), layer = current.layers.find(l => l.id === settings.layerId)
        if (!layer?.mesh2d?.skin) return
        assertLayerAncestors(current, layer, { editable: true })
        const base = projectModifierLayer(layer, true), point = localPoint(e)
        stroke.current = { scene: current, source: layer, base, draft: base, falloffs: new Map(), pointerId: e.pointerId, last: point }
        dab(point)
      } catch (error) { warning(String(error)) }
    }}
    onPointerMove={e => { const point = localPoint(e); setCursor(point); if (stroke.current) { e.stopPropagation(); dab(point) } }}
    onPointerUp={e => {
      const current = stroke.current
      if (!current || current.pointerId !== e.pointerId) return
      e.stopPropagation()
      if (getScene() !== current.scene) warning('Scene changed during weight painting. Stroke cancelled.')
      else if (current.falloffs.size) dispatch(makeUpdateLayerCmd(current.source.id,
        { ...current.source, mesh2d: { ...current.source.mesh2d!, skin: current.draft.mesh2d!.skin } }, current.source))
      cancel()
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel} onPointerLeave={() => setCursor(null)}>
    <desc>Blue means low weight, red means high weight. Inspect exact selected weights in the Skin panel.</desc>
    <SkinWeightHeatmap points={heatPoints} />
    {cursor && <circle cx={cursor.x} cy={cursor.y} r={settings.radius} fill="none" stroke="#bfdbfe" strokeWidth={1} pointerEvents="none" />}
  </svg>
}

export interface SkinHeatPoint { readonly x: number; readonly y: number; readonly weight: number }

/** Shared editor-only heat markers in CSS pixels. A bounded number of paths
 * draws normalized weights for both staged binding and painting. */
export function SkinWeightHeatmap({ points }: { points: readonly SkinHeatPoint[] }) {
  const paths = useMemo(() => {
    const grouped = Array.from({ length: 32 }, () => '')
    for (const point of points) {
      const band = Math.min(31, Math.floor(point.weight * 32))
      grouped[band] += `M${point.x - 2} ${point.y - 2}h4v4h-4Z`
    }
    return grouped
  }, [points])
  return <>{paths.map((path, band) => {
    const weight = (band + .5) / 32
    return path ? <path key={band} d={path} fill={`rgb(${Math.round(weight * 255)},80,${Math.round((1 - weight) * 255)})`} stroke="white" strokeWidth={.5} /> : null
  })}</>
}
