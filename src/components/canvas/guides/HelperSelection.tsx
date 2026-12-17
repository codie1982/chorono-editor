'use client'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode, type MutableRefObject, type MouseEvent } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeEditViewportHelperCmd, type ViewportHelperEdit } from '@/lib/editor/guides/measurementCommands'
import { resolveHelperLinks } from '@/lib/geometry/guides/helperLinks'
import type { ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import { useViewportCalibration } from './useViewportCalibration'
import { editHelperSelection, type SelectionOperation } from '@/lib/editor/guides/helperSelectionCommands'
import ContextMenu from '@/components/ui/ContextMenu'

export interface HelperSelection {
  helpers: readonly ViewportHelper[]
  selected: readonly ViewportHelper[]
  ids: ReadonlySet<string>
  calibration: ReturnType<typeof useViewportCalibration>
  disabled: boolean
  original: readonly ViewportHelper[]
  edit(operation: ViewportHelperEdit): void
  preview(rows?: readonly ViewportHelper[]): void
  apply(op: SelectionOperation, ids?: ReadonlySet<string>): void
  context(id: string, event: MouseEvent): void
  select(id: string | null, additive?: boolean): void
  update(id: string, patch: Partial<Omit<ViewportHelper, 'id' | 'kind'>>): void
}

const Selection = createContext<HelperSelection | null>(null)
const empty: readonly ViewportHelper[] = []

/** A dedicated selection namespace independent of layer IDs, history and playback.
 * The document signal, not scene object identity, scopes transient selection across
 * source edits and portals. A real layer selection supersedes the helper selection. */
export function HelperSelectionProvider({ scene, getScene, document, layerId, clearLayers, dispatch, disabled, children, actions, onActive }: {
  scene: ChronoScene; getScene(): ChronoScene; document?: AbortSignal; layerId?: string | null
  actions?: MutableRefObject<HelperSelection | null>; onActive?(value: boolean): void
  clearLayers(): void; dispatch(command: EditorCommand): void; disabled: boolean; children: ReactNode
}) {
  const original = scene.editorGuides?.helpers ?? empty
  const [draft, preview] = useState<readonly ViewportHelper[]>()
  const [menu, setMenu] = useState<{ x: number; y: number; portalTarget: HTMLElement }>()
  const helpers = useMemo(() => {
    if (!draft) return original
    const rows = original.map(row => draft.find(item => item.id === row.id) ?? row)
      .concat(draft.filter(item => !original.some(row => row.id === item.id)))
    try { return resolveHelperLinks(rows) } catch { return original }
  }, [draft, original])
  const [keys, setKeys] = useState<readonly string[]>([])
  const [error, setError] = useState('')
  const calibration = useViewportCalibration(scene.editorGuides?.calibration)
  useEffect(() => { setKeys([]); setError(''); setMenu(undefined) }, [document])
  useEffect(() => { preview(undefined) }, [document, original, disabled, keys])
  useEffect(() => { if (layerId) setKeys(previous => previous.length ? [] : previous) }, [layerId])
  const selected = useMemo(() => keys.flatMap(id => helpers.find(row => row.id === id) ?? []), [keys, helpers])
  useEffect(() => {
    if (keys.length !== selected.length) setKeys(selected.map(row => row.id))
  }, [keys, selected])
  const ids = useMemo(() => new Set(selected.map(row => row.id)), [selected])
  const select = (id: string | null, additive = false) => {
    if (document?.aborted) return
    setError('')
    setMenu(undefined)
    if (id && layerId) clearLayers()
    setKeys(previous => !id ? previous.length ? [] : previous : !additive ? [id]
      : previous.includes(id) ? previous.filter(key => key !== id) : [...previous, id])
  }
  const edit: HelperSelection['edit'] = operation => {
    if (disabled || document?.aborted) return
    try {
      dispatch(makeEditViewportHelperCmd(getScene(), operation))
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
  }
  const update: HelperSelection['update'] = (id, patch) => edit({ kind: 'update', id, patch })
  const apply: HelperSelection['apply'] = (op, targets = ids) => {
    preview(undefined)
    if (disabled || document?.aborted) return
    try {
      const { command, selected, warning } = editHelperSelection(getScene(), targets, op)
      if (command) {
        dispatch(command)
        if (op.kind === 'copy' || op.kind === 'remove') setKeys(selected)
      }
      setError(warning)
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
  }
  const context: HelperSelection['context'] = (id, event) => {
    event.stopPropagation(); event.preventDefault()
    if (!ids.has(id)) select(id)
    setMenu({ x: event.clientX, y: event.clientY, portalTarget: event.currentTarget.ownerDocument.body })
  }
  const state = { helpers, selected, ids, select, update, edit, calibration, disabled, apply, original, preview, context }
  useLayoutEffect(() => {
    if (actions) actions.current = ids.size ? state : null
    return () => { if (actions) actions.current = null }
  })
  useEffect(() => { onActive?.(!!ids.size) }, [onActive, ids.size])
  return <Selection.Provider value={state}>
    {children}
    {menu && ids.size > 0 && <ContextMenu {...menu} label="Helper actions" onClose={() => setMenu(undefined)} items={[
      { kind: 'action', label: 'Duplicate', shortcut: 'D', disabled, onSelect: () => apply({ kind: 'copy', offset: { x: 16, y: 16 } }) },
      { kind: 'action', label: 'Delete', shortcut: 'Delete', disabled, onSelect: () => apply({ kind: 'remove' }) },
    ]} />}
    {error && <button className="absolute inset-x-8 bottom-4 z-50 bg-gray-900 px-3 py-2 text-amber-200" type="button"
      onClick={() => setError('')}><span role="alert">{error}</span> · Dismiss</button>}
  </Selection.Provider>
}

/** Detached consumers outside the workbench remain read-only. */
export function useHelperSelection() { return useContext(Selection) }
