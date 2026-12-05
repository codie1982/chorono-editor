'use client'

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { selectionModeForModifiers } from '@/lib/selection/selectionGesture'
import { inspectionPointerMode } from '@/lib/model3d/inspection/viewPresets'
import { modelPrimaryNavigation, type ModelViewportTool } from '@/lib/model3d/inspection/viewportTools'
import { modelCursorStyle, type ModelCursorKind, type ModelMeshCursor } from './modelCursorGlyphs'
import type { ModelCursorPreferences } from './modelCursorPreferences'

export type ModelCursorHit = { selected: boolean; component?: 'vertex' | 'edge' | 'polygon'; point?: { x: number; y: number } }

/** Coalesce geometry picking to one query per painted frame. Pointer position
 * is owned by the guide DOM node, while React updates only when a glyph changes. */
export function useModelViewportCursor(settings: ModelCursorPreferences, tool: ModelViewportTool, active: boolean,
  special: ModelMeshCursor | 'crosshair' | undefined, dollyHeld: () => boolean, pick: (x: number, y: number) => ModelCursorHit | undefined) {
  const [kind, setKind] = useState<ModelCursorKind>()
  const guide = useRef<HTMLDivElement>(null)
  const pending = useRef<{ window: Window; id: number }>()
  const latest = useRef({ pick, tool, settings, active, special, dollyHeld })
  latest.current = { pick, tool, settings, active, special, dollyHeld }
  const clearFrame = () => {
    if (pending.current) pending.current.window.cancelAnimationFrame(pending.current.id)
    pending.current = undefined
  }
  const leave = () => {
    clearFrame()
    if (guide.current) { guide.current.dataset.inside = 'false'; guide.current.dataset.hit = 'false' }
    setKind(undefined)
  }
  useEffect(() => { leave(); return clearFrame }, [tool, active, special, settings])
  const defaultKind: ModelCursorKind = special ?? (tool === 'pan' ? 'grab' : tool === 'orbit' || tool === 'dolly' ? tool : 'default')
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!active || event.pointerType === 'touch') return
    const canvas = event.currentTarget, window = canvas.ownerDocument.defaultView
    if (!window) return
    const { clientX, clientY, buttons, metaKey, shiftKey, altKey, ctrlKey } = event
    clearFrame()
    pending.current = { window, id: window.requestAnimationFrame(() => {
      pending.current = undefined
      const current = latest.current
      if (!canvas.isConnected || !current.active) return
      const rect = canvas.getBoundingClientRect(), x = clientX - rect.left, y = clientY - rect.top
      const modifiers = { metaKey, shiftKey, altKey, ctrlKey }
      const button = buttons & 1 ? 0 : buttons & 4 ? 1 : buttons & 2 ? 2 : -1
      const navigation = buttons ? modelPrimaryNavigation({ button, ...modifiers }, current.tool, current.dollyHeld())
        ?? (button !== 0 || altKey || ctrlKey ? inspectionPointerMode(button, shiftKey, altKey, ctrlKey) : undefined) : undefined
      const nav = navigation ?? (current.tool === 'pan' || current.tool === 'orbit' || current.tool === 'dolly' ? current.tool : undefined)
      let hit: ModelCursorHit | undefined
      if (!nav && !buttons && current.special !== 'crosshair' && (current.settings.contextual || current.settings.highlight)) {
        try { hit = current.pick(x, y) } catch { /* Picking is optional feedback for a ready resource. */ }
      }
      const selection = selectionModeForModifiers(modifiers)
      const ordinary = !hit || !current.settings.contextual ? 'default' : selection === 'add' || selection === 'subtract' ? selection
        : hit.selected && (current.tool === 'move' || current.tool === 'rotate' || current.tool === 'scale') ? current.tool : hit.component ?? 'select'
      const next: ModelCursorKind = nav === 'pan' ? buttons ? 'grabbing' : 'grab' : nav === 'tilt' || nav === 'roll' ? 'orbit' : nav ?? current.special ?? ordinary
      setKind(value => value === next ? value : next)
      if (!guide.current) return
      const { style, dataset } = guide.current
      style.setProperty('--cursor-x', `${x}px`); style.setProperty('--cursor-y', `${y}px`)
      style.setProperty('--target-x', `${hit?.point?.x ?? x}px`); style.setProperty('--target-y', `${hit?.point?.y ?? y}px`)
      dataset.inside = `${x >= 0 && x <= rect.width && y >= 0 && y <= rect.height}`
      dataset.hit = `${!!hit}`
    }) }
  }
  return { move, leave, guide, kind: kind ?? defaultKind, style: modelCursorStyle(kind ?? defaultKind, settings) }
}
