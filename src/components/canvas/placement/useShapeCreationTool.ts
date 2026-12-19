'use client'
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { ToolMode } from '@/components/TopToolbar/ToolGroup'
import { availableShapeTemplate, canPlaceLayer } from '@/lib/editor/placement'

import { automaticFill } from '@/lib/editor/placement/automaticFill'

interface CreationState { kind: string; template: Layer; createNext: () => Layer }
interface Options {
  toolMode: ToolMode
  setToolMode: Dispatch<SetStateAction<ToolMode>>
  onSelect: (id: string) => void
  documentSignal: AbortSignal
  /** Read the current authored source at allocation, including the just-committed
   * shape. A scene imported after page load may already use factory counter IDs. */
  getScene: () => Pick<ChronoScene, 'layers'>
}

/** Persistent native placement-tool selection, shared by the editor and its native
 * acceptance adapter. Holds a registry factory and one unused template outside
 * source/history. Each committed gesture selects its ID and allocates a fresh
 * collision-free template for the next gesture, preserving the exact menu kind
 * (including Rounded Rect). Source IDs are checked again after each commit,
 * so loading saved counter-based IDs cannot strand the next gesture. Selecting
 * that kind again toggles the tool off.
 *
 * The pointer session owns preview/history and reports completion here. Cancel,
 * document abort or an explicit tool change discards only the unused template;
 * source shapes remain untouched. Factories execute outside React state updater
 * functions so Strict Mode replay cannot allocate a second ID for one update.
 */
export function useShapeCreationTool(options: Options) {
  const [state, setState] = useState<CreationState | null>(null)
  const lastFill = useRef<string>()
  const latest = useRef({ options, state })
  latest.current = { options, state }

  /** Exit creation while preserving any explicitly selected replacement tool. */
  const close = useCallback(() => {
    setState(null)
    latest.current.options.setToolMode(previous => previous === 'shape-draw' ? 'select' : previous)
  }, [])

  /** Arm a supported registry default or toggle the already-active kind off.
   * Returns false for layers with separate creation workflows; callers retain their own workflow.
   * The factory must return a fresh stable ID and equivalent default geometry. */
  const choose = useCallback((kind: string, template: Layer, createNext: () => Layer): boolean => {
    if (!canPlaceLayer(template)) return false
    const current = latest.current
    if (current.state?.kind === kind && current.options.toolMode === 'shape-draw') close()
    else {
      const available = availableShapeTemplate(template, createNext, current.options.getScene().layers)
      setState({ kind, template: automaticFill(available, lastFill.current), createNext }); current.options.setToolMode('shape-draw')
    }
    return true
  }, [close])

  /** A committed ID remains in source; refresh only the next unused template.
   * Undefined means a genuine cancellation, rather than normal mouse release. */
  const complete = useCallback((id?: string) => {
    if (!id) { close(); return }
    const current = latest.current
    current.options.onSelect(id)
    if (current.state && current.options.toolMode === 'shape-draw') {
      const committed = current.state.template.style?.fill
      if (committed?.type === 'solid') lastFill.current = committed.color
      const next = availableShapeTemplate(current.state.createNext(), current.state.createNext, current.options.getScene().layers)
      setState({ ...current.state, template: automaticFill(next, lastFill.current) })
    }
  }, [close])

  useEffect(() => { if (options.toolMode !== 'shape-draw') setState(null) }, [options.toolMode])
  useEffect(() => {
    const reset = () => { lastFill.current = undefined; close() }
    options.documentSignal.addEventListener('abort', reset, { once: true })
    return () => options.documentSignal.removeEventListener('abort', reset)
  }, [options.documentSignal, close])

  return { kind: state?.kind ?? null, template: state?.template ?? null, choose, complete, close }
}
