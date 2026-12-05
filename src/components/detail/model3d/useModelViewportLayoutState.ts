'use client'

import { useEffect, useMemo } from 'react'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { decodeModelViewportPreferences, promoteRigViewport, saveRigViewport, MODEL_VIEWPORT_LAYOUTS, type ModelViewportLayoutId,
  type ModelViewportPanePreferences, type ModelViewportPreferences, type RigViewportSlot } from './modelViewportPreferences'

interface ViewportLayoutSnapshot { preferences: ModelViewportPreferences; active: number }
type SplitRatios = { x: number; y: number }

/** Own local pane state independently of the dock leaf that displays it.
 * Layout and Snap observe the same immutable snapshots. Dock reparenting
 * keeps the active pane, and consumers never mutate a published snapshot. */
export class ModelViewportLayoutState {
  private snapshot: ViewportLayoutSnapshot
  private listeners = new Set<() => void>()

  constructor(preferences: ModelViewportPreferences) { this.snapshot = { preferences, active: 0 } }

  readonly getSnapshot = () => this.snapshot
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private publish(preferences: ModelViewportPreferences, active = this.snapshot.active) {
    if (this.snapshot.preferences === preferences && this.snapshot.active === active) return
    this.snapshot = { preferences, active }
    this.listeners.forEach(listener => listener())
  }

  /** Copy a rig preview into the main view without replacing the other slots. */
  promoteRigView(index: number) { this.publish(promoteRigViewport(this.snapshot.preferences, index), 0) }

  /** Save the main view to the requested rig slot through the shared adapter. */
  saveRigView(slot: RigViewportSlot, copy: boolean) { this.publish(saveRigViewport(this.snapshot.preferences, slot, copy)) }

  /** Activate a pane in the current layout without persisting focus. */
  activate(index: number) {
    const { preferences } = this.snapshot
    if (index >= 0 && index < MODEL_VIEWPORT_LAYOUTS[preferences.layout].count) this.publish(preferences, index)
  }

  /** Keep hidden pane preferences available when changing the pane count. */
  setLayout(layout: ModelViewportLayoutId) {
    const { preferences, active } = this.snapshot
    if (preferences.layout !== layout) this.publish({ ...preferences, layout }, Math.min(active, MODEL_VIEWPORT_LAYOUTS[layout].count - 1))
  }

  /** Apply fractional divider movement while the borrowing layout is current. */
  resize(layout: ModelViewportLayoutId, axis: keyof SplitRatios, ratio: number, fallback: SplitRatios) {
    const { preferences } = this.snapshot
    if (layout !== preferences.layout) return
    const current = preferences.ratios[layout] ?? fallback
    if (current[axis] !== ratio) this.publish({ ...preferences, ratios: { ...preferences.ratios, [layout]: { ...current, [axis]: ratio } } })
  }

  /** Merge a patch into one pane, preserving independent values in other panes. */
  patchPane(index: number, patch: Partial<ModelViewportPanePreferences>) {
    const { preferences } = this.snapshot, pane = preferences.panes[index]
    if (!pane || Object.entries(patch).every(([key, value]) => pane[key as keyof ModelViewportPanePreferences] === value)) return
    this.publish({ ...preferences, panes: preferences.panes.map((item, i) => i === index ? { ...item, ...patch } : item) })
  }
}

/** Persist preferences under the existing scene/workspace key. The detail
 * keeps a synchronous copy for workspace changes before a disk flush. */
export function useModelViewportLayoutState(storageKey: string, initialCamera: ModelViewCamera, memory: Map<string, ModelViewportPreferences>, rig = false) {
  const state = useMemo(() => {
    const cached = memory.get(storageKey)
    if (cached) return new ModelViewportLayoutState(cached)
    try { return new ModelViewportLayoutState(decodeModelViewportPreferences(localStorage.getItem(storageKey), initialCamera, rig)) }
    catch { return new ModelViewportLayoutState(decodeModelViewportPreferences(null, initialCamera, rig)) }
  }, [storageKey, initialCamera, memory, rig])

  useEffect(() => {
    let current = state.getSnapshot().preferences
    let timer: number | undefined
    const flush = () => {
      window.clearTimeout(timer)
      try { localStorage.setItem(storageKey, JSON.stringify(current)) } catch { /* Profiles may disable storage. */ }
    }
    const update = () => {
      const next = state.getSnapshot().preferences
      if (next === current) return
      current = next
      memory.set(storageKey, current)
      window.clearTimeout(timer)
      timer = window.setTimeout(flush, 180)
    }
    memory.set(storageKey, current)
    const unsubscribe = state.subscribe(update)
    window.addEventListener('pagehide', flush)
    return () => { unsubscribe(); window.removeEventListener('pagehide', flush); flush() }
  }, [state, storageKey, memory])
  return state
}
