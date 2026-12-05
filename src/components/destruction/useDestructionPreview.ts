'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { BakeService } from '@/lib/bake/BakeService'
import type { BakeJobHandle, BakeJobSnapshot } from '@/lib/bake/BakeContracts'
import { editorBakeExecutor } from '@/lib/bake/editorBakeExecutor'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { makeEditViewportHelperCmd } from '@/lib/editor/guides/measurementCommands'
import {
  fractureGeometrySourceFingerprint, sameFractureGeometrySettings,
  type FractureGeometrySettings,
} from '@/lib/fracture/FractureGeometryAuthoring'
import type { FractureGeometryCandidate } from '@/lib/fracture/FractureGeometryWorkerClient'
import { FRACTURE_MAX_POINT_GUIDES, FRACTURE_MIN_SITE_COUNT } from '@/lib/fracture/FractureVariableDistribution'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { ChronoScene } from '@/lib/types'
import type { FractureMaskMap, FracturePattern, FractureSplineGuide, FractureVariableDistribution } from '@/lib/types/fracture'
import { defaultDestructionMaskMap, defaultDestructionPatternDrafts, type DestructionPattern } from './destructionPatternDrafts'
import { destructionSourceScope, indexDestructionSources } from './destructionSources'
import { fractureSplineGuideContours } from './fractureSplineGuideSource'
import { captureDestructionPreviewRequest } from '@/lib/fracture/destructionPreviewRequest'

type Guide = FractureVariableDistribution['guides'][number]
type Draft = {
  readonly selection: { readonly layerId: string; readonly scopeId: string | null } | null
  readonly fragmentCount: number
  readonly seed: number
  readonly sizingMode: 'uniform' | 'variable'
  readonly variable: FractureVariableDistribution
  readonly selectedGuideId: string | null
  readonly splineGuide: FractureSplineGuide
  readonly patternKind: DestructionPattern
  readonly patternDrafts: typeof defaultDestructionPatternDrafts
  readonly maskMap: FractureMaskMap
  readonly woodSeed: number
}
type Snapshot = BakeJobSnapshot<FractureGeometryCandidate>
type View = {
  readonly document: AbortSignal
  readonly timeMs: number
  readonly enabled: boolean
  readonly draft: Draft
  readonly sourceScope: ReturnType<typeof destructionSourceScope>
  readonly settings: FractureGeometrySettings
}

const defaults: Draft = {
  selection: null, fragmentCount: 12, seed: 1, sizingMode: 'uniform', selectedGuideId: null,
  variable: { kind: 'variable', schemaVersion: 1, sizing: 'count', minSizePx: 18, maxSizePx: 60, guides: [] },
  splineGuide: { schemaVersion: 1, layerId: '', contourId: '', mode: 'density',
    startSizePx: 18, endSizePx: 60, influenceWidthPx: 80, reverse: false },
  patternKind: 'voronoi', patternDrafts: defaultDestructionPatternDrafts, maskMap: defaultDestructionMaskMap, woodSeed: 1,
}

/** Materialize only the active profile for workers and preview validity checks. */
function settingsFor(draft: Draft, scope: ReturnType<typeof destructionSourceScope>): FractureGeometrySettings {
  // A published fracture hides its source. Retain the picker choice so Undo
  // can restore it, while keeping the consumed source out of the active draft.
  const selection = draft.selection
  const explicit = selection?.scopeId === scope.scopeId && !scope.consumedHiddenSourceIds.has(selection.layerId)
    ? selection.layerId : undefined
  const sourceLayerId = explicit ?? scope.selectedSourceId ?? ''
  if (draft.patternKind === 'maskMap') return { sourceLayerId, fragmentCount: FRACTURE_MIN_SITE_COUNT,
    seed: 0, maskMap: draft.maskMap }
  if (draft.patternKind !== 'voronoi') return { sourceLayerId, fragmentCount: FRACTURE_MIN_SITE_COUNT,
    pattern: draft.patternDrafts[draft.patternKind], seed: draft.patternKind === 'wood' ? draft.woodSeed : 0 }
  return {
    sourceLayerId, fragmentCount: draft.fragmentCount, seed: draft.seed,
    ...(draft.sizingMode === 'variable' ? { distribution: draft.variable } : {}),
    ...(draft.splineGuide.layerId ? { splineGuide: draft.splineGuide } : {}),
  }
}

function isActive(snapshot?: Snapshot | null): boolean {
  return snapshot?.status === 'queued' || snapshot?.status === 'running' || snapshot?.status === 'preview-ready'
}

/** Own one Destruction preview per workspace. Its service borrows the same
 * bounded executor as Physics. Drafts and candidates stay outside scene JSON;
 * only confirmed Apply reaches the existing history command. */
export function useDestructionPreview(
  editor: EditorStateReturn, scene: ChronoScene, selectedLayerId: string | null, timeMs: number, enabled: boolean,
) {
  const document = editor.getDocumentSignal()
  const [stored, setDraft] = useState<{ document: AbortSignal; draft: Draft }>()
  const draft = stored?.document === document ? stored.draft : defaults
  const { layers, physics } = scene
  const sourceIndex = useMemo(() => indexDestructionSources({ layers, physics }), [layers, physics])
  const sourceScope = useMemo(() => destructionSourceScope(sourceIndex, selectedLayerId), [sourceIndex, selectedLayerId])
  const settings = useMemo(() => settingsFor(draft, sourceScope), [draft, sourceScope])
  const maskImages = useMemo(() => scene.assets.filter(asset => asset.type === 'image'), [scene.assets])
  const splineGuideLayers = useMemo(() => scene.layers.flatMap(layer => {
    if (layer.id === settings.sourceLayerId) return []
    const contours = fractureSplineGuideContours(layer)
    return contours.length ? [{ id: layer.id, name: layer.name || layer.id, contours }] : []
  }), [scene.layers, settings.sourceLayerId])
  const points = useMemo(() => (scene.editorGuides?.helpers ?? []).flatMap((helper, index) => {
    const center = helper.points[0]
    return helper.kind === 'point' && center
      ? [{ id: helper.id, label: `Point ${index + 1}`, center, hidden: !!helper.hidden, locked: !!helper.locked }] : []
  }), [scene.editorGuides?.helpers])
  const guideRows = useMemo(() => draft.variable.guides.map(guide => ({
    ...guide, point: points.find(point => point.id === guide.helperId),
  })), [draft.variable.guides, points])
  const cutGuide = !!draft.splineGuide.layerId && draft.splineGuide.mode === 'cut'
  const viewportGuides = useMemo(() => !cutGuide && draft.patternKind === 'voronoi' && draft.sizingMode === 'variable' ? guideRows.flatMap(guide => (
    guide.point && !guide.point.hidden
      ? [{ helperId: guide.helperId, radiusPx: guide.radiusPx, ...guide.point.center, locked: guide.point.locked }]
      : []
  )) : [], [cutGuide, draft.patternKind, draft.sizingMode, guideRows])
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState<string>()
  const latest = useRef<View>({ document, timeMs, enabled, settings, draft, sourceScope })
  const service = useRef<BakeService>()
  const job = useRef<BakeJobHandle<FractureGeometryCandidate>>()
  const unsubscribe = useRef<() => void>()

  const { getCommittedScene, getDocumentSignal, isTransactionActive, dispatchCommand } = editor
  const release = useCallback(() => {
    unsubscribe.current?.()
    unsubscribe.current = undefined
    job.current?.dispose()
    job.current = undefined
  }, [])

  useEffect(() => () => {
    release()
    service.current?.dispose()
    service.current = undefined
  }, [release])

  useLayoutEffect(() => {
    const prior = latest.current.document
    const current = draft.selection && draft.selection.scopeId !== sourceScope.scopeId ? { ...draft, selection: null } : draft
    latest.current = { document, timeMs, enabled, settings, draft: current, sourceScope }
    if (current !== draft) setDraft({ document, draft: current })
    if (prior !== document) { release(); setSnapshot(null); setError(undefined); return }
    if (isActive(job.current?.getSnapshot())) job.current?.checkSource()
  }, [document, timeMs, enabled, settings, draft, sourceScope, scene, release])

  /** Mutate only the current document's draft. A delayed placement callback
   * merges with the latest settings instead of overwriting intervening edits. */
  const editDraft = (edit: (current: Draft) => Draft) => {
    const view = latest.current
    if (!view.enabled || view.document.aborted || view.document !== getDocumentSignal()) return
    const updated = edit(view.draft)
    if (updated === view.draft) return
    const next = updated.patternKind === 'voronoi' && updated.splineGuide.layerId
      && updated.splineGuide.mode === 'density' && updated.sizingMode !== 'variable'
      ? { ...updated, sizingMode: 'variable' as const } : updated
    setDraft({ document: view.document, draft: next })
    setError(undefined)
    latest.current = { ...view, draft: next, settings: settingsFor(next, view.sourceScope) }
    if (isActive(job.current?.getSnapshot())) job.current?.checkSource()
  }
  const update = (patch: Partial<Omit<Draft, 'selection'>>) => editDraft(current => ({ ...current, ...patch }))
  /** Keep a picker choice tied to the selection scope where it was made. */
  const selectSource = (layerId: string) => editDraft(current => ({
    ...current,
    selection: layerId ? { layerId, scopeId: latest.current.sourceScope.scopeId } : null,
  }))
  const selectPattern = (patternKind: DestructionPattern) => update({ patternKind })
  /** Retain Mask Map placement when switching away to another pattern. */
  const updateMaskMap = (patch: Partial<FractureMaskMap>) => editDraft(current => current.patternKind === 'maskMap'
    ? { ...current, maskMap: { ...current.maskMap, ...patch } } : current)
  const updatePattern = (pattern: FracturePattern) => editDraft(current => current.patternKind === pattern.kind
    ? { ...current, patternDrafts: { ...current.patternDrafts, [pattern.kind]: pattern } } : current)
  const setWoodSeed = (woodSeed: number) => update({ woodSeed })
  const bindGlassCenter = (helperId: string) => editDraft(current => {
    if (current.patternKind !== 'glass') return current
    const glass = current.patternDrafts.glass
    if (glass.kind !== 'glass' || (helperId && !editor.getScene().editorGuides?.helpers?.some(helper => (
      helper.kind === 'point' && helper.id === helperId
    )))) return current
    return { ...current, patternDrafts: { ...current.patternDrafts, glass: { ...glass,
      center: helperId ? { helperId } : undefined } } }
  })
  /** Recheck the requesting profile after another panel or viewport interaction. */
  const canPlaceGlassCenter = () => {
    const view = latest.current
    return view.enabled && !view.document.aborted && getDocumentSignal() === view.document && view.draft.patternKind === 'glass'
  }
  /** Keep pending density Point placement tied to its editable Variable profile. */
  const canPlaceGuidePoint = () => {
    const view = latest.current
    return view.enabled && !view.document.aborted && getDocumentSignal() === view.document
      && view.draft.patternKind === 'voronoi' && view.draft.sizingMode === 'variable'
      && (!view.draft.splineGuide.layerId || view.draft.splineGuide.mode !== 'cut')
      && view.draft.variable.guides.length < FRACTURE_MAX_POINT_GUIDES
  }
  const updateVariable = (patch: Partial<Pick<FractureVariableDistribution, 'sizing' | 'minSizePx' | 'maxSizePx'>>) =>
    editDraft(current => ({ ...current, variable: { ...current.variable, ...patch } }))
  const updateSplineGuide = (patch: Partial<FractureSplineGuide>) =>
    editDraft(current => ({ ...current, splineGuide: { ...current.splineGuide, ...patch } }))
  const bindSplineGuide = (layerId: string) => {
    if (!layerId) { updateSplineGuide({ layerId: '', contourId: '' }); return }
    const layer = editor.getScene().layers.find(candidate => candidate.id === layerId)
    const contour = layer && fractureSplineGuideContours(layer)[0]
    if (!contour || layerId === latest.current.settings.sourceLayerId) return
    updateSplineGuide({ layerId, contourId: contour.id })
  }
  const selectGuide = (selectedGuideId: string) => update({ selectedGuideId })
  const addGuide = (helperId: string) => editDraft(current => {
    if (current.patternKind !== 'voronoi' || current.sizingMode !== 'variable' || current.variable.guides.length >= FRACTURE_MAX_POINT_GUIDES
      || current.variable.guides.some(guide => guide.helperId === helperId)
      || !editor.getScene().editorGuides?.helpers?.some(helper => helper.kind === 'point' && helper.id === helperId)) return current
    return { ...current, selectedGuideId: helperId, variable: {
      ...current.variable, guides: [...current.variable.guides, { helperId, radiusPx: 120, strength: 1, falloff: 2 }],
    } }
  })
  const removeGuide = (helperId: string) => editDraft(current => {
    const guides = current.variable.guides.filter(guide => guide.helperId !== helperId)
    return { ...current, selectedGuideId: current.selectedGuideId === helperId ? guides[0]?.helperId ?? null : current.selectedGuideId,
      variable: { ...current.variable, guides } }
  })
  const updateGuide = (helperId: string, patch: Partial<Pick<Guide, 'radiusPx' | 'strength' | 'falloff'>>) => editDraft(current => ({
    ...current, variable: { ...current.variable, guides: current.variable.guides.map(guide => (
      guide.helperId === helperId ? { ...guide, ...patch } : guide
    )) },
  }))

  /** Publish a finished Point center edit through the shared helper command.
   * The overlay owns transient drag state, so this creates one Undo step. */
  const moveGuideCenter = (helperId: string, center: Vec2) => {
    const view = latest.current
    if (!view.enabled || view.document.aborted || getDocumentSignal() !== view.document || isTransactionActive()) return
    const scene = getCommittedScene()
    const point = scene.editorGuides?.helpers?.find(helper => helper.kind === 'point' && helper.id === helperId)
    if (!point || !view.draft.variable.guides.some(guide => guide.helperId === helperId)
      || (point.points[0].x === center.x && point.points[0].y === center.y)) return
    try {
      dispatchCommand(makeEditViewportHelperCmd(scene, { kind: 'update', id: helperId, patch: { points: [center] } }))
      setError(undefined)
      if (isActive(job.current?.getSnapshot())) job.current?.checkSource()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  const start = () => {
    try {
      if (isTransactionActive() || !enabled) throw new Error('Finish the current viewport interaction before previewing.')
      const request = { ...latest.current, document: getDocumentSignal() }
      const { fingerprint, prepare } = captureDestructionPreviewRequest(getCommittedScene(), request.settings)
      release()
      setError(undefined)
      service.current ??= new BakeService({ executor: editorBakeExecutor })
      const next = service.current.createJob<FractureGeometryCandidate>({
        kind: 'fracture-geometry',
        label: 'Destruction geometry',
        source: { kind: 'fracture-geometry', ownerId: request.settings.sourceLayerId, revision: fingerprint },
        documentSignal: request.document,
        isSourceCurrent: () => {
          const view = latest.current
          if (getDocumentSignal() !== request.document || request.document.aborted || !view.enabled || view.timeMs !== request.timeMs) return false
          try { return sameFractureGeometrySettings(view.settings, request.settings)
            && fractureGeometrySourceFingerprint(getCommittedScene(), view.settings) === fingerprint }
          catch { return false }
        },
        prepare,
        discardPreview: candidate => candidate.release(),
      })
      job.current = next
      unsubscribe.current = next.subscribe(() => setSnapshot(next.getSnapshot()))
      setSnapshot(next.getSnapshot())
      void next.start()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  const apply = () => {
    if (isTransactionActive() || !enabled) { setError('Finish the current viewport interaction before applying fracture.'); return }
    const current = job.current
    if (!current) return
    setError(undefined)
    void current.commit(({ preview }) => dispatchCommand(makeApplyFractureGeometryCmd(preview, latest.current.settings)))
      .catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))
  }

  const cancel = () => { setError(undefined); job.current?.cancel() }
  return {
    sources: sourceScope.sources, groupName: sourceScope.groupName,
    sourceLineage: sourceIndex.origins.get(settings.sourceLayerId), directFragmentIds: sourceIndex.fragmentIds,
    settings, snapshot, error, update, selectSource, start, apply, cancel, maskImages, updateMaskMap,
    sizingMode: draft.sizingMode, variable: draft.variable, selectedGuideId: draft.selectedGuideId,
    splineGuide: draft.splineGuide, splineGuideLayers, bindSplineGuide, updateSplineGuide,
    patternKind: draft.patternKind, selectPattern, updatePattern, setWoodSeed, bindGlassCenter, canPlaceGlassCenter, canPlaceGuidePoint,
    updateVariable, points, guideRows, viewportGuides, selectGuide, addGuide, updateGuide, removeGuide, moveGuideCenter,
    canAddGuide: enabled && draft.patternKind === 'voronoi' && !cutGuide
      && draft.sizingMode === 'variable' && draft.variable.guides.length < FRACTURE_MAX_POINT_GUIDES,
    canEdit: enabled,
    preview: enabled && !isTransactionActive() && snapshot?.status === 'preview-ready' ? snapshot.preview?.preview : undefined,
  }
}

export type DestructionPreviewController = ReturnType<typeof useDestructionPreview>
