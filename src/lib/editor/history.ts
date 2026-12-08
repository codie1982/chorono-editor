// ── Undo / Redo History ───────────────────────────────────────────────────────
// Pure functions — no React, no side effects.

import type { ChronoScene } from '../types'
import type { Project2DWorkspace } from './session/Project2DWorkspace'
import type { GameWorkspace } from './session/GameWorkspace'

const MAX_HISTORY = 50

export interface SnapshotHistory<Source> {
  past: Source[]
  present: Source
  future: Source[]
}

export type SceneHistory = SnapshotHistory<ChronoScene>

export interface HistoryState extends SceneHistory {
  workspace2D?: Project2DWorkspace
  gameWorkspace?: GameWorkspace
}

/** Push the current present into past and set next as the new present. */
export function pushHistory<State extends SnapshotHistory<unknown>>(state: State, next: State['present']): State {
  return {
    ...state,
    past: [...state.past.slice(-(MAX_HISTORY - 1)), state.present],
    present: next,
    future: [],
  }
}

/** Move one step backward in history. No-op if already at the start. */
export function undoHistory<State extends SnapshotHistory<unknown>>(state: State): State {
  if (state.past.length === 0) return state
  const previous = state.past[state.past.length - 1]
  return {
    ...state,
    past:    state.past.slice(0, -1),
    present: previous,
    future:  [state.present, ...state.future],
  }
}

/** Move one step forward in history. No-op if already at the end. */
export function redoHistory<State extends SnapshotHistory<unknown>>(state: State): State {
  if (state.future.length === 0) return state
  const next = state.future[0]
  return {
    ...state,
    past:    [...state.past, state.present],
    present: next,
    future:  state.future.slice(1),
  }
}

/** Create an initial HistoryState from the starting scene. */
export function initHistory(scene: ChronoScene): HistoryState {
  return { past: [], present: scene, future: [] }
}

/** Enumerate sources in active-first order for resource ownership and encoding.
 * Only immutable 2D history snapshots are included, with no workspace recursion. */
export function historyScenes(history: HistoryState): ChronoScene[] {
  const scenes = [history.present, ...history.past, ...history.future]
  for (const entry of history.workspace2D?.scenes ?? []) {
    const saved = entry.history
    if (saved) scenes.push(saved.present, ...saved.past, ...saved.future)
  }
  return scenes
}
