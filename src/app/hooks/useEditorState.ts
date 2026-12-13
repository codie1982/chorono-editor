'use client'
import { rememberProject2DPlayhead, type Project2DPlayhead, type Project2DWorkspace } from '@/lib/editor/session/Project2DWorkspace'
import { publishExternal2DComposition } from '@/lib/editor/session/External2DComposition'
import { assertSceneModifierStacks, normalizeSceneSplineModifierSources } from '@/lib/modifiers'
import { createLegacyKeyframeNormalizer } from '@/lib/timeline/legacyKeyframeIds'
import { assertSceneBooleanOperations } from '@/lib/booleanOperations/validation'
import { useState, useRef, useCallback, useLayoutEffect, useEffect } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import {
  initHistory, pushHistory, undoHistory, redoHistory, historyScenes,
  type HistoryState,
} from '@/lib/editor/history'
import type { CloneMetadata } from '@/lib/clone/CloneTypes'
import { isCloneArrayCommand } from '@/lib/editor/commands-clone'
import { AssetSourceOwner, assetSourcePool } from '@/lib/asset/sources'
import { executeAuthoredCommand, assertAuthoringData, commandAuthoringHints } from '@/lib/editor/authoring'
import { EditorDocumentLifetime } from '@/lib/editor/lifecycle/EditorDocumentLifetime'
import { CommittedScene } from '@/lib/editor/persistence/recovery/CommittedScene'
import { CommittedSnapshot } from '@/lib/editor/persistence/recovery/CommittedSnapshot'
import { HISTORY_POLICY, type HistoryBudgetResult, type HistoryPolicy } from '@/lib/editor/history/historyBudget'
import { prepareHistory } from '@/lib/editor/history/HistoryGraph'
import { assertDepth25DEditView, type Depth25DView } from '@/lib/depth25d/authoringView'
import { editorAnalytics } from '@/lib/editor/analytics'
import type { AnalyticsWorkspace, InteractionSource } from '@/lib/editor/analytics/events'
import { dispatchGameAnimationCommand, dispatchGameCommand, selectGameLevel, stepGameHistory, type GameEditorStartupEdit, type GameWorkspace } from '@/lib/editor/session/GameWorkspace'

// ── Transaction ref ────────────────────────────────────────────────────────────
// A transaction lets a drag op preview many intermediate scenes without each
// one becoming its own undo step. On commit, only the final command is pushed.

interface Transaction {
  /** Snapshot taken at beginTransaction() — restored by cancelTransaction() */
  baseScene: ChronoScene
}

/** Native duplication and forest/array batches expose copy lineage through the
 * existing authoring contract. Metadata does not permit changing copied depth. */
function copiedLayers(command:EditorCommand):ReadonlyMap<string,string> {
  return new Map((commandAuthoringHints(command).copies??[]).flatMap(copy=>copy.from[0]==='layer'&&copy.to[0]==='layer'?[[copy.to[1],copy.from[1]]]:[]))
}

/** Adopt legacy modifier sources and missing key IDs on document load,
 * including restored Undo/Redo items, without creating an edit. */
function normalizeLoadedHistory(history: HistoryState): HistoryState {
  const normalizeKeys = createLegacyKeyframeNormalizer()
  const normalize = (scene: ChronoScene) => normalizeKeys(normalizeSceneSplineModifierSources(scene))
  return { ...history, present: normalize(history.present),
    past: history.past.map(normalize), future: history.future.map(normalize) }
}

export interface EditorStateReturn {
  /** Transient inspection, separate from persisted output and Undo/revision.
   * Optional for hosts/mocks that only consume the source command contract. */
  viewportProjection?: Depth25DView
  setViewportProjection?: (view: Depth25DView) => void
  scene: ChronoScene
  committedScene: ChronoScene
  committedHistory: HistoryState
  historyBudget: Omit<HistoryBudgetResult, 'history'>
  canUndo: boolean
  canRedo: boolean
  getScene: () => ChronoScene
  /** Last committed source, excluding an active gesture's preview. */
  getCommittedScene: () => ChronoScene
  /** Synchronous commit/reset/undo/redo notifications; no preview/evaluation events. */
  subscribeCommitted: (listener: (scene: ChronoScene) => void) => () => void
  getCommittedHistory: () => HistoryState
  subscribeHistory: (listener: (history: HistoryState) => void) => () => void
  getRevision: () => number
  /** Runtime identity: resets abort old async work; edits and undo preserve it. */
  getDocumentSignal: () => AbortSignal
  isTransactionActive: () => boolean
  dispatchCommand: (cmd: EditorCommand) => void
  beginTransaction: () => void
  previewTransaction: (scene: ChronoScene) => void
  commitTransaction: (cmd: EditorCommand) => void
  cancelTransaction: (options?: { preserveScene?: boolean }) => void
  undo: () => void
  redo: () => void
  /** Undo or redo scene history with a trusted source for usage attribution. */
  stepSourceHistory?: (direction: 'undo' | 'redo', source: InteractionSource) => void
  /** Replace the entire scene without history (use sparingly — e.g. Clear). */
  resetScene: (scene: ChronoScene) => void
  /** Replace the document with validated saved history; transaction previews are discarded. */
  resetHistory: (history: HistoryState) => void
  /** Publish an inactive-scene edit without replacing the active document. */
  setProject2DWorkspace: (workspace: Project2DWorkspace) => void
  /** Capture editor view metadata for disk and local recovery. */
  recordProject2DPlayhead: (playhead: Project2DPlayhead) => HistoryState
  /**
   * BL-59 — Editor-level metadata map for Clone & Array System.
   * Keys are layer ids; values describe the clone relationship to the
   * source (mode, arrayGroupId, createdAt). Lives OUTSIDE scene JSON
   * so SDK / file export stays clean.
   */
  layerMetaById: Record<string, CloneMetadata>
  /** Returns all layer ids that share an arrayGroupId with `layerId`. */
  getSiblingsInArray: (layerId: string) => string[]
  /** Clear all clone metadata (e.g. on scene reset). */
  clearLayerMeta: () => void
}

interface GameEditorState {
  /** Publish a staged file into the same project snapshot as its library entry. */
  publishExternalComposition: (id: string, fileName: string, source: ChronoScene,
    target: { readonly folder: string } | { readonly previous: ChronoScene }) => void
  dispatchGameCommand: (command: EditorCommand<GameWorkspace['present']>, startup?: GameEditorStartupEdit) => void
  dispatchGameAnimationCommand: (compositionId: string, updateScene: (scene: ChronoScene) => ChronoScene,
    command?: EditorCommand<GameWorkspace['present']>) => void
  selectGameLevel: (id: string, gameId?: string) => void
  stepGameHistory: (direction: 'undo' | 'redo') => void
}

/**
 * Central editor state: history stack + transaction system.
 *
 * All scene mutations MUST go through dispatchCommand() or the transaction
 * helpers — never call setScene directly from a component.
 *
 * Owns original Blob URL leases for present/past/future and the active transaction
 * base. Replacing history acquires new source sets before releasing dropped ones;
 * source handles never enter scene/history JSON. Decoded media has separate owners.
 * Authoring attribution is stamped once on command/gesture commit, stored in
 * the same immutable history snapshot. Preview/cancel/evaluation do not stamp;
 * undo/redo restores the original attribution.
 * Optional historyPolicy is a stable composition-time limit for a private
 * authoring host; omission preserves the main editor's existing budget. It
 * bounds retained history, not native media or the current source's total RAM.
 * Layout setup/cleanup supports StrictMode replay through the pool's deferred
 * final release. Reset discards both history and an in-progress transaction.
 */
export function useEditorState(initialScene: ChronoScene, restoredHistory?: HistoryState,
  historyPolicy: Readonly<HistoryPolicy> = HISTORY_POLICY, analyticsWorkspace?: AnalyticsWorkspace): EditorStateReturn & GameEditorState {
  const workspaceForAnalytics = useRef(analyticsWorkspace)
  useLayoutEffect(() => { workspaceForAnalytics.current = analyticsWorkspace }, [analyticsWorkspace])
  /** Measure a committed human command without reading source data or its label. */
  const recordCommand = useCallback((cmd: EditorCommand, changed: boolean) => {
    const workspace = workspaceForAnalytics.current
    if (!workspace || !changed || !cmd.analyticsCommand) return
    const actor = cmd.authoring?.stamp?.actor.kind
    if (!actor || actor === 'human')
      editorAnalytics.command(cmd.analyticsCommand, cmd.analyticsCommand === 'edit_texture' ? 'texture' : workspace)
  }, [])
  const [viewportProjection, setProjection] = useState<Depth25DView>((restoredHistory?.present??initialScene).composition.depth25d?.enabled ? 'perspective' : 'flat2d')
  const projectionRef = useRef(viewportProjection)
  const setViewportProjection = useCallback((view: Depth25DView) => { projectionRef.current = view; setProjection(view) }, [])
  const policy = { ...historyPolicy, assetBytes: (asset: ChronoScene['assets'][number]) => asset.url.startsWith('blob:')
    ? assetSourcePool.getSourceBytes(asset.url) ?? asset.metadata?.filesize ?? HISTORY_POLICY.maxBytes : 0 }
  const budgetRef = useRef<HistoryBudgetResult>()
  const [history, setHistory] = useState<HistoryState>(() => {
    budgetRef.current = prepareHistory(normalizeLoadedHistory(restoredHistory ?? initHistory(initialScene)), policy)
    return budgetRef.current.history
  })
  const txRef = useRef<Transaction | null>(null)
  const historyRef = useRef(history)
  const revisionRef = useRef(0)
  const committed = useRef<CommittedScene>()
  if (!committed.current) committed.current = new CommittedScene(history.present)
  const committedHistory = useRef<CommittedSnapshot<HistoryState>>()
  if (!committedHistory.current) committedHistory.current = new CommittedSnapshot(history)
  const documentRef = useRef<EditorDocumentLifetime | null>(null)
  if (!documentRef.current) documentRef.current = new EditorDocumentLifetime()
  const sourcesRef = useRef<AssetSourceOwner | null>(null)
  if (!sourcesRef.current) sourcesRef.current = new AssetSourceOwner()
  /** Reconcile retained immutable asset arrays, including an asset-less preview's
   * base. The owner coalesces repeated arrays across history states. */
  const syncSources = useCallback((value: HistoryState) => {
    const scenes = historyScenes(value)
    if (txRef.current) scenes.push(txRef.current.baseScene)
    sourcesRef.current!.update(scenes.map(item => item.assets))
  }, [])
  useLayoutEffect(() => {
    documentRef.current!.start()
    syncSources(historyRef.current); sourcesRef.current!.start()
    return () => { documentRef.current!.stop(); sourcesRef.current!.stop() }
  }, [syncSources])
  /** Apply a synchronous state transition and reconcile source ownership even for
   * no-op transaction setup or a throwing command. A failed command keeps the
   * previous history; any changed transaction ref is still reflected by the owner. */
  const updateHistory = useCallback((update: (prev: HistoryState) => HistoryState) => {
    const prev = historyRef.current
    let next = prev
    try {
      next = update(prev)
      if (!txRef.current && next !== prev) { budgetRef.current = prepareHistory(next, policy); next = budgetRef.current.history }
    } finally { syncSources(next) }
    if (next === prev) { if (!txRef.current) { committed.current!.publish(next.present); committedHistory.current!.publish(next) }; return }
    historyRef.current = next
    revisionRef.current++
    setHistory(next)
    if (!txRef.current) { committed.current!.publish(next.present); committedHistory.current!.publish(next) }
  }, [syncSources])
  const getScene = useCallback(() => historyRef.current.present, [])
  const getRevision = useCallback(() => revisionRef.current, [])
  const getDocumentSignal = useCallback(() => documentRef.current!.signal, [])
  const isTransactionActive = useCallback(() => txRef.current !== null, [])

  // BL-59 — Editor-level clone/array metadata, kept OUTSIDE scene JSON.
  // useState (not ref) so re-renders pick up new entries; mutation goes
  // through setLayerMetaById which preserves immutability for React.
  const [layerMetaById, setLayerMetaById] = useState<Record<string, CloneMetadata>>({})

  const scene   = history.present
  const canUndo = history.past.length > 0
  const canRedo = history.future.length > 0

  // ── Normal command dispatch ────────────────────────────────────────────────
  const dispatchCommand = useCallback((cmd: EditorCommand) => {
    let changed = false
    updateHistory((h) => {
      const next = executeAuthoredCommand(cmd, h.present)
      assertDepth25DEditView(h.present, next, cmd.viewportProjection ?? projectionRef.current, copiedLayers(cmd))
      changed = next !== h.present
      return cmd.viewportProjection && next===h.present ? h : pushHistory(h, next)
    })
    if (cmd.viewportProjection) setViewportProjection(cmd.viewportProjection)
    // BL-59 — Clone/Array commands carry per-clone metadata. Merge it
    // into the editor-state map so "Select all instances" works.
    if (isCloneArrayCommand(cmd)) {
      setLayerMetaById((prev) => ({ ...prev, ...cmd.layerMetadata }))
    }
    recordCommand(cmd, changed && !txRef.current)
  }, [updateHistory, setViewportProjection, recordCommand])

  // ── Transaction: used by all drag operations ───────────────────────────────
  const beginTransaction = useCallback(() => {
    updateHistory((h) => {
      txRef.current = { baseScene: h.present }
      return h
    })
  }, [updateHistory])

  const previewTransaction = useCallback((next: ChronoScene) => {
    if (!txRef.current) return
    assertDepth25DEditView(txRef.current.baseScene, next, projectionRef.current)
    // Update present directly WITHOUT pushing to past (no history entry yet)
    updateHistory((h) => ({ ...h, present: next }))
  }, [updateHistory])

  const commitTransaction = useCallback((cmd: EditorCommand) => {
    if (!txRef.current) { dispatchCommand(cmd); return }
    const base = txRef.current.baseScene
    // Validation may reject a whole key edit. Restore its baseline before
    // propagating the diagnostic; no preview or partial attribution survives.
    let next: ChronoScene
    try { next = executeAuthoredCommand(cmd, base); assertDepth25DEditView(base, next, cmd.viewportProjection ?? projectionRef.current, copiedLayers(cmd)) }
    catch (error) {
      txRef.current = null
      updateHistory(h => ({ ...h, present: base }))
      throw error
    }
    txRef.current = null
    updateHistory((h) => pushHistory({ ...h, present: base }, next))
    // Clone-drag commits carry per-clone metadata — merge it so instance
    // tracking ("Select all instances") works for drag-created clones too.
    if (isCloneArrayCommand(cmd)) {
      setLayerMetaById((prev) => ({ ...prev, ...cmd.layerMetadata }))
    }
    recordCommand(cmd, next !== base)
  }, [dispatchCommand, updateHistory, recordCommand])

  /** End a gesture. Normal cancellation restores its baseline. A caller that
   * detects an intervening source edit may preserve the current scene instead;
   * abandoning that stale gesture must never restore an older user document. */
  const cancelTransaction = useCallback((options?: { preserveScene?: boolean }) => {
    if (!txRef.current) return
    const base = txRef.current.baseScene
    txRef.current = null
    updateHistory((h) => options?.preserveScene ? h : ({ ...h, present: base }))
  }, [updateHistory])

  // ── Undo / Redo ────────────────────────────────────────────────────────────
  /** Use the same history transition for UI controls and authenticated MCP. */
  const stepSourceHistory = useCallback((direction: 'undo' | 'redo', source: InteractionSource) => {
    const before = historyRef.current
    updateHistory(direction === 'undo' ? undoHistory : redoHistory)
    const workspace = source === 'mcp' ? '2d' : workspaceForAnalytics.current
    if (workspace && !txRef.current && historyRef.current !== before) editorAnalytics.command(direction, workspace, source)
  }, [updateHistory])
  const undo = useCallback(() => stepSourceHistory('undo', 'user'), [stepSourceHistory])
  const redo = useCallback(() => stepSourceHistory('redo', 'user'), [stepSourceHistory])

  // ── Hard reset (used by "Clear" — bypasses undo on purpose) ──────────────
  const resetScene = useCallback((next: ChronoScene) => {
    assertSceneBooleanOperations(next)
    assertSceneModifierStacks(next)
    assertAuthoringData(next.authoring)
    documentRef.current!.replace()
    setViewportProjection(next.composition.depth25d?.enabled ? 'perspective' : 'flat2d')
    txRef.current = null
    updateHistory(() => normalizeLoadedHistory(initHistory(next)))
    setLayerMetaById({})
  }, [updateHistory,setViewportProjection])

  /** Adopt data-only history, never execute saved commands. The owning project
   * converter validates source/graph structure before invoking this boundary. */
  const resetHistory = useCallback((next: HistoryState) => {
    for (const value of [next.present, ...next.past, ...next.future]) { assertSceneBooleanOperations(value); assertSceneModifierStacks(value); assertAuthoringData(value.authoring) }
    documentRef.current!.replace(); txRef.current = null
    setViewportProjection(next.present.composition.depth25d?.enabled ? 'perspective' : 'flat2d')
    updateHistory(() => normalizeLoadedHistory(next)); setLayerMetaById({})
  }, [updateHistory,setViewportProjection])

  /** Store a validated inactive edit as one project change. The current
   * document signal and active Undo/Redo stacks remain valid. */
  const setProject2DWorkspace = useCallback((workspace2D: Project2DWorkspace) => {
    if (txRef.current) throw new Error('Finish the current gesture first.')
    updateHistory(current => ({ ...current, workspace2D }))
  }, [updateHistory])

  /** Record the last visible time for a save. Source, revision and media sets
   * are identical, so only the history snapshot and recovery subscribers
   * receive the new workspace metadata. A gesture preview stays private. */
  const recordProject2DPlayhead = useCallback((playhead: Project2DPlayhead): HistoryState => {
    if (txRef.current) return committedHistory.current!.getSnapshot()
    const current = historyRef.current, next = rememberProject2DPlayhead(current, playhead)
    if (next !== current) {
      historyRef.current = next
      setHistory(next)
      committedHistory.current!.publish(next)
    }
    return next
  }, [])

  // ── BL-59 helpers ──────────────────────────────────────────────────────────
  const getSiblingsInArray = useCallback((layerId: string): string[] => {
    const meta = layerMetaById[layerId]
    if (!meta?.arrayGroupId) return [layerId]
    const groupId = meta.arrayGroupId
    return Object.entries(layerMetaById)
      .filter(([, m]) => m.arrayGroupId === groupId)
      .map(([id]) => id)
  }, [layerMetaById])

  const clearLayerMeta = useCallback(() => {
    setLayerMetaById({})
  }, [])

  return {
    viewportProjection, setViewportProjection,
    scene, committedScene: committed.current.getScene(), canUndo, canRedo, getScene, getCommittedScene: committed.current.getScene,
    subscribeCommitted: committed.current.subscribe, committedHistory: committedHistory.current.getSnapshot(),
    getCommittedHistory: committedHistory.current.getSnapshot, subscribeHistory: committedHistory.current.subscribe,
    historyBudget: { estimatedBytes: budgetRef.current!.estimatedBytes, retainedSteps: budgetRef.current!.retainedSteps,
      droppedSteps: budgetRef.current!.droppedSteps, presentExceedsBudget: budgetRef.current!.presentExceedsBudget },
    getRevision, getDocumentSignal, isTransactionActive,
    dispatchCommand,
    beginTransaction, previewTransaction, commitTransaction, cancelTransaction,
    undo, redo, stepSourceHistory, resetScene, resetHistory, setProject2DWorkspace, recordProject2DPlayhead,
    publishExternalComposition(id, fileName, source, target) {
      if (txRef.current) throw new Error('Finish the current gesture first.')
      updateHistory(current => publishExternal2DComposition(current, id, fileName, source, target))
    },
    dispatchGameCommand(command, startup) {
      if (txRef.current) throw new Error('Finish the current gesture first.')
      const before = historyRef.current.gameWorkspace?.present
      updateHistory(current => dispatchGameCommand(current, command, startup))
      if (historyRef.current.gameWorkspace?.present !== before) editorAnalytics.command('edit_game', 'game')
    },
    dispatchGameAnimationCommand(compositionId, updateScene, command) {
      if (txRef.current) throw new Error('Finish the current gesture first.')
      updateHistory(current => dispatchGameAnimationCommand(current, compositionId, updateScene, command))
    },
    selectGameLevel(id, gameId) {
      if (!txRef.current) updateHistory(current => selectGameLevel(current, id, gameId))
    },
    stepGameHistory(direction) {
      if (!txRef.current) updateHistory(current => stepGameHistory(current, direction))
    },
    layerMetaById,
    getSiblingsInArray,
    clearLayerMeta,
  }
}
