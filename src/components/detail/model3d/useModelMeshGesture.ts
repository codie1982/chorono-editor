'use client'

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { MAX_FACE_CAP_SCALE, MIN_FACE_CAP_SCALE } from '@/lib/model3d/modeling/poly/editPolySource'
import { resolveMeshDrag, type MeshDragKind } from '@/lib/model3d/modeling/poly/meshToolShortcuts'
import { shortcutRegistry } from '@/lib/shortcuts'

export interface ModelMeshInteraction {
  active?: string
  error?: string
  canStart(kind: MeshDragKind): boolean
  start(kind: MeshDragKind): boolean
  previewId(kind: MeshDragKind): string | undefined
  sample(kind: MeshDragKind, value: { distance?: number; scale?: number }): void
  commit(kind: MeshDragKind): void
  cancel(kind: MeshDragKind): void
  connect(): boolean
  adjustEdge(direction: number, metres: number): boolean
}

interface ScalePhase { clear(): void; applyAt(clientX: number): void; cancel(): void }

/** Resolve primary-button sculpting intent on a selected mesh hit. Chorded
 * navigation keeps priority while Shift+Z or an explicit camera tool is active. */
export function meshDragForModifiers(mode: string, modifier: {
  button: number; metaKey: boolean; shiftKey: boolean; ctrlKey: boolean; altKey: boolean
}): MeshDragKind | undefined {
  return resolveMeshDrag(mode, modifier, id => shortcutRegistry.getById(id))
}

/** Own the two phases of one preview lease. The native pointer session starts
 * mutation only after a four CSS pixel movement, so a modifier-click can stay
 * a selection action. Bevel releases pointer capture between height and scale;
 * movement over the borrowing canvas samples scale until click/Enter commits. */
export function useModelMeshGesture(interaction: ModelMeshInteraction | undefined, enabled: boolean, selection: unknown) {
  const capture = useRef<PointerGestureSession>()
  const scale = useRef<ScalePhase>()
  const [phase, setPhase] = useState<'height' | 'scale'>()
  useEffect(() => {
    if (!enabled) {
      capture.current?.cancel('escape')
      scale.current?.cancel()
    } else if (interaction?.active !== 'bevel-face') scale.current?.clear()
  }, [enabled, interaction?.active])
  useEffect(() => () => {
    capture.current?.cancel('escape')
    scale.current?.cancel()
  }, [selection])

  const finishScale = (event: ReactPointerEvent<Element>) => {
    if (event.button || !scale.current) return false
    event.preventDefault(); event.stopPropagation()
    scale.current.applyAt(event.clientX)
    return true
  }

  const begin = (event: ReactPointerEvent<Element>, surface: Element, owner: Window, kind: MeshDragKind, metresPerPixel: number,
    shortClick: () => void, error: (failure: unknown) => void) => {
    if (!enabled || !interaction?.canStart(kind) || capture.current || scale.current) return false
    const { clientX, clientY, pointerId } = event
    const closed = () => { capture.current = undefined; setPhase(undefined) }
    let attempted = false, previewId: string | undefined, last = 0
    const ownsPreview = () => previewId !== undefined && interaction.previewId(kind) === previewId
    const move = (point: PointerGestureSample) => {
      const dx = point.clientX - clientX, dy = point.clientY - clientY
      if (!attempted && Math.hypot(dx, dy) < 4) return
      if (!attempted) {
        attempted = true
        if (interaction.start(kind)) previewId = interaction.previewId(kind)
        if (previewId && kind === 'bevel-face') setPhase('height')
      }
      if (!ownsPreview()) return
      last = kind === 'chamfer-edges' || kind === 'fillet-edges' ? Math.max(0, (dx - dy) * metresPerPixel) : -dy * metresPerPixel
      interaction.sample(kind, { distance: Math.max(-1000, Math.min(1000, last)) })
    }
    capture.current = new PointerGestureSession({ eventTarget: owner, move,
      up: point => {
        move(point)
        closed()
        if (!attempted) { shortClick(); return }
        if (!ownsPreview()) return
        if (kind !== 'bevel-face') { interaction.commit(kind); return }
        if (Math.abs(last) <= 1e-9) { interaction.cancel(kind); return }
        const sampleScale = (clientX: number) => {
          const value = Math.exp((clientX - point.clientX) / 100)
          interaction.sample(kind, { scale: Math.max(MIN_FACE_CAP_SCALE, Math.min(MAX_FACE_CAP_SCALE, value)) })
        }
        const scaleMove = (sample: Event) => {
          const pointer = sample as PointerEvent
          if (pointer.buttons || pointer.isPrimary === false || !ownsPreview()) return
          sampleScale(pointer.clientX)
        }
        const clear = () => {
          surface.removeEventListener('pointermove', scaleMove)
          owner.removeEventListener('blur', abort)
          scale.current = undefined
          setPhase(undefined)
        }
        const abort = () => scale.current?.cancel()
        scale.current = {
          clear,
          applyAt: clientX => {
            clear()
            if (!ownsPreview()) return
            sampleScale(clientX)
            interaction.commit(kind)
          },
          cancel: () => { clear(); if (ownsPreview()) interaction.cancel(kind) },
        }
        surface.addEventListener('pointermove', scaleMove)
        owner.addEventListener('blur', abort)
        setPhase('scale')
      },
      cancel: () => { closed(); if (ownsPreview()) interaction.cancel(kind) }, error,
      diagnostics: { owner: 'model3d.mesh-component-drag' },
    }, { pointerId, currentTarget: surface, button: event.button })
    event.preventDefault(); event.stopPropagation()
    return true
  }
  return { begin, finishScale, phase }
}
