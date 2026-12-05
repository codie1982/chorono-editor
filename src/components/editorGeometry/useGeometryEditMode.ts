'use client'
import { useEffect, useRef, useState } from 'react'
import type { Layer } from '@/lib/types'
import type { SplineEditController } from '@/components/splineEdit/useSplineEditSelection'

export type GeometryEditLevel = 'point' | 'edge' | 'border' | 'object' | 'face'

export interface GeometryEditMode {
  readonly active: boolean
  readonly mode: GeometryEditLevel
  enter(mode?: GeometryEditLevel): boolean
  exit(): void
}

/** Owns transient source-edit focus for a single layer/document. Modifier UI is
 * independent of this session. Editable splines
 * reuse their existing sub-object controller; meshes own Vertex/Edge/Face
 * component sessions and generated splines retain their settings admission. Changing selection, kind or document invalidates the
 * session synchronously. No geometry, history or persisted state is changed. */
export function useGeometryEditMode(layer: Layer | null, spline: SplineEditController, document: AbortSignal): GeometryEditMode {
  const [session, setSession] = useState<{ layer: Layer['id']; kind: Layer['type']; document: AbortSignal; mode: GeometryEditLevel } | null>(null)
  const supported = layer?.type === 'spline' || layer?.type === 'mesh2d'
  useEffect(() => { setSession(null) }, [layer?.id, layer?.type, document])
  const subObjects = !!layer && spline.layerId === layer.id
  const previousSubObjects = useRef(subObjects)
  const sameSession = session?.layer === layer?.id && session?.kind === layer?.type && session?.document === document
  const returningToSource = subObjects && !previousSubObjects.current && sameSession
  const rememberedSplineMode = session?.mode === 'point' || session?.mode === 'edge' ? session.mode : 'object'
  // Adding a geometry modifier can make direct point editing read-only. Retain
  // an existing source-edit session, without creating one for modifier actions.
  useEffect(() => {
    const returning = subObjects && !previousSubObjects.current
    previousSubObjects.current = subObjects
    if (!subObjects || !layer) return
    if (spline.active) setSession({ layer: layer.id, kind: layer.type, document, mode: spline.mode })
    // Disabling/removing the final operation or Bake restores an editable
    // source. Its old sub-selection was pruned; restore the existing mode
    // without starting an Edit session for a previously inactive layer.
    else if (returning && sameSession) {
      if (!spline.pendingFocusMode) {
        spline.enter(rememberedSplineMode)
        setSession({ layer: layer.id, kind: layer.type, document, mode: rememberedSplineMode })
      }
    } else setSession(null)
  }, [subObjects, spline.active, spline.mode, spline.pendingFocusMode, layer?.id, layer?.type, document, sameSession, rememberedSplineMode, spline.enter])
  const active = !!supported && (subObjects ? spline.active || returningToSource : sameSession)
  return { active, mode: returningToSource ? spline.pendingFocusMode ?? rememberedSplineMode : subObjects ? spline.mode : session?.mode ?? 'object',
    enter(mode = 'object') {
      if (!supported || !layer || layer.locked || layer.hidden || layer.frozen || layer.instanceOf) return false
      if (mode === 'border' && layer.type !== 'mesh2d') return false
      const level = layer.type === 'spline' && mode === 'face' ? 'object' : mode
      setSession({ layer: layer.id, kind: layer.type, document, mode: level })
      if (subObjects && level !== 'face' && level !== 'border') spline.enter(level)
      return true
    },
    exit() { spline.exit(); setSession(null) },
  }
}
