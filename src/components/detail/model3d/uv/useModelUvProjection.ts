'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ChronoScene } from '@/lib/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { UvPin, UvPoint, UvWindingPatch } from '@/lib/model3d/uv/modelUvChannels'
import type { UvProjectionFace, UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import { defaultUvProjectionFrame, fitUvProjectionFrame, projectUvInFrame, type UvProjectionFrame } from '@/lib/model3d/uv/uvProjectionFrame'
import { uvProjectionBoundaryCuts, type UvTopology } from '@/lib/model3d/uv/uvTopology'
import { uvSolverWorker } from '@/lib/model3d/uv/UvSolverWorkerClient'
import type { UvQuadFlowOptions } from '@/lib/model3d/uv/quadFlow/planUvQuadFlow'
import type { UvRelaxOptions } from '@/lib/model3d/uv/unwrap/relaxModelUv'
import type { UvBrushSettings } from '@/lib/model3d/uv/unwrap/planUvBrush'
import { uvPackNoLayout, type UvPackOptions } from '@/lib/model3d/uv/pack/planUvPack'
import type { UvPackCheckpoint, UvPackSearchSettings, UvPackSearchUpdate } from '@/lib/model3d/uv/pack/runUvPackSearch'
import type { UvStackBake } from '@/lib/model3d/uv/pack/uvPackGroups'
import type { UvPackingSource } from '@/lib/model3d/uv/pack/uvPackingSource'
import type { UvSolverRequest, UvSolverResult } from '@/lib/model3d/uv/uvSolverTask'
import type { UvUnwrapMethod, UvUnwrapResult } from '@/lib/model3d/uv/unwrap/unwrapModelUv'
import type { UvCornerEdit } from '@/lib/model3d/uv/uvCornerEdit'
import type { UvStitchOptions } from '@/lib/model3d/uv/join/uvStitch'
import type { UvDensityMethod } from '@/lib/model3d/uv/quality/planUvDensity'
import { planUvTransform, type UvTransformOperation } from '@/lib/model3d/uv/transform/planUvTransform'
import type { UvTransformScope } from '@/lib/model3d/uv/transform/uvTransformSelection'
import type { UvWeldPlacement, UvWeldSelection } from '@/lib/model3d/uv/join/uvWeld'
import { useModelUvLiveUnwrap } from './useModelUvLiveUnwrap'
import type { ModelClipEditor } from '../../ModelContentTimeline'

type WriteUv = (source: Model3DData, edit: UvCornerEdit) => Model3DData
type SolveSettings =
  | { kind: 'unwrap' }
  | { kind: 'relax'; options: UvRelaxOptions }
  | { kind: 'quad-flow'; options: UvQuadFlowOptions }
  | { kind: 'brush'; settings: UvBrushSettings; samples: readonly UvPoint[]; resolution?: UvPoint }
  | { kind: 'pack'; options: UvPackOptions; quality?: UvPackSearchSettings; resume?: UvPackCheckpoint }
  | { kind: 'stack'; islands: readonly string[]; master: string; bake: UvStackBake }
  | { kind: 'stitch'; edges: readonly string[]; options: UvStitchOptions }
  | { kind: 'weld'; selection: UvWeldSelection; placement: UvWeldPlacement; bias: number }
  | { kind: 'density'; islands: readonly string[]; method: UvDensityMethod }
  | { kind: 'transform'; scope: UvTransformScope; operation: UvTransformOperation }
interface Recipe {
  scope: string
  ids: readonly string[]
  options: UvProjectionOptions
  frame: UvProjectionFrame
}
type Result = Exclude<UvSolverResult, { kind: 'inspect' | 'pack-quality' }> | { kind: 'projection'; recipe: Recipe } | { kind: 'live-unwrap'; solve: UvUnwrapResult }
interface PendingUv {
  scope: string
  basis: ChronoScene
  applied: Model3DData
  draw: Model3DData
  result: Result
  direct?: boolean
  solverContext?: { selected: ReadonlySet<string>; aspect: UvProjectionFrame['aspect'] }
}
interface SolveOwner {
  controller: AbortController
  basis: ChronoScene
  scope: string
  selected: ReadonlySet<string>
  aspect: UvProjectionFrame['aspect']
  stopPack?: boolean
}

interface PackSession {
  owner: SolveOwner
  options: UvPackOptions
  settings: UvPackSearchSettings
  checkpoint: UvPackCheckpoint
  end?: UvPackSearchUpdate['end'] | 'stopped' | 'failed'
}

/** Own the exclusive draft preview for projection and UV solvers. The worker is
 * private to its source/selection snapshot and terminates when superseded.
 * Both operations use the same atomic Apply and isolated playhead draw copy. */
export function useModelUvProjection(draft: EditorStateReturn, model: ModelClipEditor, scope: string,
  faces: readonly UvProjectionFace[] | undefined, selected: ReadonlySet<string>, disabled: boolean, write: WriteUv,
  query: {
    world(source: Model3DData): readonly number[] | undefined
    selectFaces(ids: readonly string[]): void
    topology?: UvTopology
    pins?: Readonly<Record<string, UvPin>>
    packing?: UvPackingSource
    physicalUv: boolean
  }) {
  const [options, setOptions] = useState<UvProjectionOptions>({ kind: 'planar', axis: 'auto' })
  const [frame, setFrame] = useState(defaultUvProjectionFrame)
  const [pending, setPending] = useState<PendingUv>()
  const [packSession, setPackSession] = useState<PackSession>()
  const [recipes, setRecipes] = useState(() => new Map<string, Recipe>())
  const [failure, setFailure] = useState<{ scope: string; kind: Result['kind']; message: string }>()
  const [autoCut, setAutoCut] = useState(true)
  const [quadFlowSeed, setQuadFlowSeed] = useState<{ scope: string; id: string }>()
  const [quadFlowVisible, setQuadFlowVisible] = useState(false)
  const quads = useMemo(() => Array.from(selected).filter(id => query.topology?.faces.get(id)?.corners.length === 4),
    [selected, query.topology])
  const activeQuad = quadFlowSeed?.scope === scope && quads.includes(quadFlowSeed.id) ? quadFlowSeed.id : quads[0]
  const [method, setMethod] = useState<UvUnwrapMethod>('automatic')
  const [solving, setSolving] = useState<UvSolverRequest['kind']>()
  const [liveEnabled, setLiveEnabled] = useState(false)
  const [brushEnabled, setBrushEnabled] = useState(false)
  const [brushSettings, setBrushSettings] = useState<UvBrushSettings>({
    mode: 'relax', radius: 128, falloff: 'smooth', strength: .75, preserveBoundary: true,
  })
  const job = useRef<SolveOwner>()
  const direct = useRef<{ basis: ChronoScene; scope: string; selected: ReadonlySet<string> }>()
  const last = recipes.get(scope)
  const basis = draft.getCommittedScene()
  const drawSource = model.previewLayer.model3d!
  const current = useRef({ scope, selected, disabled, aspect: frame.aspect, drawSource })
  current.current = { scope, selected, disabled, aspect: frame.aspect, drawSource }
  const active = pending?.scope === scope && pending.basis === basis && !disabled
    && (!pending.solverContext || pending.solverContext.selected === selected && pending.solverContext.aspect === frame.aspect)
    ? pending : undefined
  const packOwner = packSession?.owner
  const packSearch = packOwner?.scope === scope && packOwner.basis === basis && !disabled
    && packOwner.selected === selected && packOwner.aspect === frame.aspect ? packSession : undefined
  const brushSnapshot = useMemo(() => ({ scope, basis, selected, settings: brushSettings, aspect: frame.aspect }),
    [scope, basis, selected, brushSettings, frame.aspect])

  useEffect(() => { if (pending && !active) setPending(undefined) }, [pending, active])
  useEffect(() => { if (packSession && !packSearch) setPackSession(undefined) }, [packSession, packSearch])
  useEffect(() => {
    const owner = job.current
    if (owner && (owner.basis !== basis || owner.scope !== scope || owner.selected !== selected || owner.aspect !== frame.aspect || disabled)) {
      owner.controller.abort()
      job.current = undefined
      setSolving(undefined)
    }
  }, [basis, scope, selected, frame.aspect, disabled])
  useEffect(() => () => { job.current?.controller.abort() }, [])

  /** Cancel discards the checkpoint. Stop keeps the last validated report. */
  const cancel = useCallback(() => {
    job.current?.controller.abort()
    direct.current = undefined
    setPending(undefined)
    setPackSession(undefined)
  }, [])

  const escapablePreview = hasUvEscape(active?.result.kind)
  useEffect(() => {
    if (!escapablePreview && !hasUvEscape(solving) && !packSearch) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [cancel, escapablePreview, packSearch, solving])

  /** Prepare rest-source and evaluated playhead copies without dispatching. */
  const stage = (result: Result, source: Model3DData, edit: UvCornerEdit, direct = false) => {
    const applied = write(source, edit)
    const drawn = current.current.drawSource
    const draw = source === drawn ? applied : write(drawn, edit)
    model.playback.handlePause()
    setPending({ scope, basis, applied, draw, result, direct,
      solverContext: result.kind === 'brush' || result.kind === 'pack' || result.kind === 'stack' || result.kind === 'quad-flow' ? { selected, aspect: frame.aspect } : undefined })
  }
  const live = useModelUvLiveUnwrap({
    draft, basis, scope, enabled: liveEnabled, disabled: disabled || brushEnabled || !!solving || !!active && active.result.kind !== 'live-unwrap',
    topology: query.topology, pins: query.pins, autoCut, aspect: frame.aspect, onBegin: model.playback.handlePause,
    onPreview: (solve, nextPins) => stage({ kind: 'live-unwrap', solve }, basis.layers[0].model3d!,
      { ...solve, pins: nextPins, winding: solvedUvWinding(query.topology, solve.corners) }),
    onCancel: () => setPending(current => current?.result.kind === 'live-unwrap' ? undefined : current),
  })
  /** Publish a diagnostic only for the owning tool and scoped mesh. */
  const report = (kind: Result['kind'], error: unknown) => setFailure({
    scope, kind, message: error instanceof Error ? error.message : String(error),
  })
  /** Compute a synchronous projection for the current private draft. */
  const previewRecipe = (recipe: Recipe) => {
    if (!faces || disabled || active && active.result.kind !== 'projection' || direct.current || live.state || job.current || draft.isTransactionActive()) return
    setFailure(undefined)
    try {
      const source = basis.layers[0].model3d!
      const world = recipe.frame.space === 'local' ? undefined : query.world(source)
      const projectedFaces = new Set(recipe.ids)
      const projected = projectUvInFrame(faces, projectedFaces, recipe.options, recipe.frame, world)
      stage({ kind: 'projection', recipe }, source,
        { corners: projected, cuts: uvProjectionBoundaryCuts(query.topology, projectedFaces), detach: 'boundary',
          winding: Object.fromEntries(recipe.ids.map(id => [id, null])) })
    } catch (error) {
      setPending(current => current?.result.kind === 'projection' ? undefined : current)
      report('projection', error)
    }
  }
  /** Run a cancellable solve and discard worker results from a stale source. */
  const previewSolve = async (settings: SolveSettings) => {
    const needsSelection = settings.kind !== 'brush' && settings.kind !== 'pack'
    const resumingPack = settings.kind === 'pack' && !!settings.resume && (!active || active.result.kind === 'pack')
    if (!query.topology || needsSelection && !selected.size || disabled || active && !resumingPack
      || direct.current || live.state || job.current || draft.isTransactionActive()) return
    if (!resumingPack) setPackSession(undefined)
    const owner: SolveOwner = { controller: new AbortController(), basis, scope, selected, aspect: frame.aspect }
    job.current = owner
    setFailure(undefined)
    const { kind } = settings
    setSolving(kind)
    const request = { topology: query.topology, faceIds: Array.from(selected), pins: query.pins ?? {}, aspect: frame.aspect }
    const ownsCurrentSource = () => {
      const latest = current.current
      return job.current === owner && latest.scope === scope && latest.selected === selected
        && !latest.disabled && latest.aspect === owner.aspect && draft.getCommittedScene() === basis && !draft.isTransactionActive()
    }
    const quality = settings.kind === 'pack' && settings.quality ? { settings, search: settings.quality } : undefined
    let latestCheckpoint = quality?.settings.resume
    let stagedHash = latestCheckpoint?.best?.hash
    /** Only the current snapshot may publish or retain a validated pack. */
    const publishPack = (checkpoint: UvPackCheckpoint, end?: PackSession['end']) => {
      if (!quality || !ownsCurrentSource()) return
      latestCheckpoint = checkpoint
      setPackSession({ owner, options: quality.settings.options, settings: quality.search, checkpoint, end })
      const best = checkpoint.best
      if (best && best.hash !== stagedHash) {
        stagedHash = best.hash
        if (Object.keys(best.result.points ?? {}).length) stage({ kind: 'pack', solve: best.result }, basis.layers[0].model3d!, best.result)
        else setPending(undefined)
      }
    }
    try {
      let task: UvSolverRequest
      switch (kind) {
        case 'unwrap': task = { kind, request: { ...request, autoCut, method } }; break
        case 'quad-flow': task = { kind, request: { ...request, options: settings.options } }; break
        case 'relax':
          if (settings.options.density !== undefined && !query.physicalUv)
            throw new Error('Calibrate the imported instance before editing physical texel density.')
          task = { kind, request: { ...request, options: settings.options,
            world: settings.options.density === undefined ? undefined : query.world(basis.layers[0].model3d!) } }
          break
        case 'brush': task = { kind, request: { ...request, resolution: settings.resolution ?? frame.aspect ?? [1024, 1024],
          settings: settings.settings, samples: settings.samples } }; break
        case 'pack': {
          const packRequest = { ...request, packing: query.packing, resolution: frame.aspect ?? [1024, 1024] as UvPoint, options: settings.options }
          task = settings.quality ? { kind: 'pack-quality', request: packRequest, settings: settings.quality, resume: settings.resume }
            : { kind, request: packRequest }
          break
        }
        case 'stack': task = { kind, request: { ...request, packing: query.packing, islands: settings.islands, master: settings.master, bake: settings.bake } }; break
        case 'stitch': task = { kind, request: { ...request, edges: settings.edges, options: settings.options } }; break
        case 'weld': task = { kind, request: { ...request, selection: settings.selection, placement: settings.placement, bias: settings.bias } }; break
        case 'density':
          if (!query.physicalUv) throw new Error('Calibrate the imported instance before editing physical texel density.')
          task = { kind, request: { ...request, islands: settings.islands, method: settings.method,
            world: query.world(basis.layers[0].model3d!), resolution: frame.aspect ?? [1024, 1024], packing: query.packing } }
          break
        case 'transform': task = { kind, request: { ...request, scope: settings.scope,
          operation: settings.operation, resolution: frame.aspect ?? [1024, 1024] } }; break
      }
      const result = await uvSolverWorker.execute(task, owner.controller.signal, quality ? {
        timeoutMs: Math.ceil(quality.search.seconds * 1000) + 2500,
        onProgress: update => { if (!owner.controller.signal.aborted) publishPack(update.checkpoint) },
      } : undefined)
      if (!ownsCurrentSource() || owner.controller.signal.aborted) return
      if (result.kind === 'pack-quality') {
        publishPack(result.update.checkpoint, result.update.end)
        if (!result.update.checkpoint.best && quality) report('pack', uvPackNoLayout(quality.settings.options, result.update.checkpoint.attempts))
        return
      }
      if (result.kind === 'inspect') throw new Error('The UV worker returned an inspection instead of an edit.')
      if (result.kind === 'relax' && !Object.keys(result.solve.corners).length)
        throw new Error(result.solve.limited ? 'No valid Relax step could improve the UVs.' : 'No movable UVs can improve with these settings.')
      const edit = result.kind === 'unwrap' ? { ...result.solve, winding: solvedUvWinding(query.topology, result.solve.corners) } : result.solve
      stage(result, basis.layers[0].model3d!, edit)
    } catch (error) {
      if (ownsCurrentSource()) {
        if (owner.stopPack) {
          if (latestCheckpoint) publishPack(latestCheckpoint, 'stopped')
        } else if (!owner.controller.signal.aborted) {
          if (latestCheckpoint) publishPack(latestCheckpoint, 'failed')
          report(kind, error)
        }
      }
    } finally {
      if (job.current === owner) {
        job.current = undefined
        setSolving(undefined)
      }
    }
  }
  /** Discard only the atlas pointer preview. Other UV tools own their drafts. */
  const cancelDrag = () => {
    direct.current = undefined
    setPending(current => current?.direct ? undefined : current)
  }
  /** Solve against the frozen source on each pointer sample. The final
   * validated sample publishes one command without waiting for a React paint. */
  const drag = (selection: UvTransformScope, operation: UvTransformOperation, resolution: UvPoint,
    phase: 'preview' | 'commit') => {
    if (disabled || !query.topology || active && !active.direct || live.state || job.current || draft.isTransactionActive()) {
      if (direct.current) cancelDrag()
      return
    }
    const owner = direct.current ??= { basis, scope, selected }
    if (owner.basis !== basis || owner.scope !== scope || !sameUvFaceScope(owner.selected, selected)) {
      cancelDrag()
      return
    }
    try {
      const solve = planUvTransform({ topology: query.topology, pins: query.pins ?? {}, scope: selection, operation, resolution })
      const source = basis.layers[0].model3d!
      setFailure(undefined)
      if (phase === 'preview') {
        stage({ kind: 'transform', solve }, source, solve, true)
      } else {
        const next = write(source, solve)
        model.change('Transform UVs', scene => {
          if (scene !== owner.basis) throw new Error('The model changed during the UV drag.')
          return { ...scene, layers: [{ ...scene.layers[0], model3d: next }] }
        })
        cancelDrag()
      }
    } catch (error) {
      if (phase === 'commit') cancelDrag()
      report('transform', error)
    }
  }
  useEffect(() => {
    const owner = direct.current
    if (owner && (owner.basis !== basis || owner.scope !== scope || !sameUvFaceScope(owner.selected, selected) || disabled)) {
      direct.current = undefined
      setPending(current => current?.direct ? undefined : current)
    }
  }, [basis, scope, selected, disabled])

  /** Commit once, guarded by the rest-source snapshot. */
  const apply = () => {
    if (!active || active.direct || draft.isTransactionActive() || draft.getCommittedScene() !== active.basis) return
    const { result } = active
    if (result.kind === 'live-unwrap' && !live.state?.canApply || result.kind === 'pack' && solving === 'pack') return
    const label = { projection: 'Project UV faces', unwrap: 'Unwrap UV faces', relax: 'Relax UV faces', 'quad-flow': 'Propagate quad UVs', brush: 'Brush UV points', pack: 'Pack UV islands', stack: 'Stack UV islands', stitch: 'Stitch UV edges', weld: 'Weld UV points', transform: 'Transform UVs', density: 'Scale UV texel density', 'live-unwrap': 'Move UV pin and unwrap' }
    model.change(label[result.kind], scene => {
      if (scene !== active.basis) throw new Error('The model changed. Preview the UV edit again.')
      return { ...scene, layers: [{ ...scene.layers[0], model3d: active.applied }] }
    })
    if (result.kind === 'projection' && draft.getCommittedScene() !== active.basis) {
      setRecipes(current => new Map(current).set(scope, result.recipe))
      query.selectFaces(result.recipe.ids)
    }
    if (result.kind === 'live-unwrap') live.cancel()
    setPending(undefined)
    setPackSession(undefined)
  }
  /** Restore the last projection settings, then recompute on this revision. */
  const reproject = () => {
    if (!last || !faces) return
    const available = new Set(faces.map(face => face.id))
    if (last.ids.some(id => !available.has(id))) {
      report('projection', 'The faces used by the last projection are unavailable.')
      return
    }
    query.selectFaces(last.ids)
    setOptions(last.options)
    setFrame(last.frame)
    previewRecipe(last)
  }
  /** Keep the viewport wire shape and pending recipe on the same explicit
   * frame. If the new frame is invalid, previewRecipe clears the old result. */
  const changeFrame = (next: UvProjectionFrame, mapping = options) => {
    setFrame(next)
    if (mapping !== options) setOptions(mapping)
    if (active?.result.kind === 'projection') previewRecipe({ ...active.result.recipe, frame: next, options: mapping })
    else setFailure(undefined)
  }
  /** Set the frame from the current selection only when explicitly requested. */
  const fit = (centerOnly = false) => {
    if (!faces || disabled || !selected.size) return
    try {
      const world = query.world(basis.layers[0].model3d!)
      if (!world) throw new Error('The mesh world transform is unavailable.')
      const fitted = fitUvProjectionFrame(faces.filter(face => selected.has(face.id)), frame, world)
      changeFrame(centerOnly ? { ...frame, space: 'gizmo', origin: fitted.origin } : fitted)
    } catch (error) { report('projection', error) }
  }
  return {
    options, onOptions: (next: UvProjectionOptions) => {
      setOptions(next)
      if (active?.result.kind === 'projection') previewRecipe({ ...active.result.recipe, options: next })
      else setFailure(undefined)
    },
    frame, onFrame: changeFrame, fit,
    selected, preview: () => previewRecipe({ scope, ids: Array.from(selected), frame, options }), apply,
    canReproject: !!last, reproject, cancel, data: active?.draw,
    blocked: !!solving || !!packSearch || !!live.state || !!active && active.result.kind !== 'projection',
    projectionPreview: active?.result.kind === 'projection',
    error: failure?.scope === scope && failure.kind === 'projection' ? failure.message : undefined,
    live: { ...live, scope, enabled: liveEnabled, setEnabled: (enabled: boolean) => {
      if (!enabled) live.cancel()
      setLiveEnabled(enabled)
    } },
    unwrap: {
      preview: () => previewSolve({ kind: 'unwrap' }), solving: solving === 'unwrap', stop: () => job.current?.controller.abort(),
      autoCut, setAutoCut, method, setMethod,
      result: active?.result.kind === 'unwrap' ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'unwrap' ? failure.message : undefined,
    },
    quadFlow: {
      quads, activeFace: activeQuad, visible: quadFlowVisible, setVisible: setQuadFlowVisible,
      selectActiveFace: (id: string) => { setQuadFlowSeed({ scope, id }); setFailure(undefined) },
      preview: (options: UvQuadFlowOptions) => previewSolve({ kind: 'quad-flow', options }),
      solving: solving === 'quad-flow', stop: () => job.current?.controller.abort(),
      result: active?.result.kind === 'quad-flow' ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'quad-flow' ? failure.message : undefined,
    },
    relax: {
      physical: query.physicalUv,
      preview: (options: UvRelaxOptions) => previewSolve({ kind: 'relax', options }), solving: solving === 'relax', stop: () => job.current?.controller.abort(),
      result: active?.result.kind === 'relax' ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'relax' ? failure.message : undefined,
    },
    brush: {
      enabled: brushEnabled, setEnabled: (enabled: boolean) => { setBrushEnabled(enabled); setFailure(undefined) },
      settings: brushSettings, setSettings: (settings: UvBrushSettings) => { setBrushSettings(settings); setFailure(undefined) },
      canDraw: brushEnabled && !disabled && !active && !solving && !live.state && !!query.topology,
      snapshot: brushSnapshot, resolution: frame.aspect ?? [1024, 1024] as UvPoint,
      preview: (samples: readonly UvPoint[], resolution?: UvPoint) => previewSolve({ kind: 'brush', settings: brushSettings, samples, resolution }),
      result: active?.result.kind === 'brush' ? active.result.solve : undefined,
      solving: solving === 'brush', stop: () => job.current?.controller.abort(),
      error: failure?.scope === scope && failure.kind === 'brush' ? failure.message : undefined,
    },
    density: {
      physical: query.physicalUv,
      preview: (islands: readonly string[], method: UvDensityMethod) => previewSolve({ kind: 'density', islands, method }),
      solving: solving === 'density',
      stop: () => job.current?.controller.abort(),
      result: active?.result.kind === 'density' ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'density' ? failure.message : undefined,
    },
    pack: {
      preview: (options: UvPackOptions, quality?: UvPackSearchSettings) => previewSolve({ kind: 'pack', options, quality }),
      solving: solving === 'pack', search: packSearch,
      resume: () => {
        if (packSearch?.end) void previewSolve({ kind: 'pack', options: packSearch.options,
          quality: packSearch.settings, resume: packSearch.checkpoint })
      },
      stop: () => {
        if (job.current && solving === 'pack') {
          job.current.stopPack = true
          job.current.controller.abort()
        }
      },
      result: active?.result.kind === 'pack' ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'pack' ? failure.message : undefined,
    },
    stack: {
      preview: (islands: readonly string[], master: string, bake: UvStackBake) => previewSolve({ kind: 'stack', islands, master, bake }),
      solving: solving === 'stack', stop: () => job.current?.controller.abort(),
      result: active?.result.kind === 'stack' ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'stack' ? failure.message : undefined,
    },
    transform: {
      drag, cancelDrag, dragging: !!active?.direct,
      preview: (scope: UvTransformScope, operation: UvTransformOperation) => previewSolve({ kind: 'transform', scope, operation }),
      solving: solving === 'transform',
      stop: () => job.current?.controller.abort(),
      result: active?.result.kind === 'transform' && !active.direct ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'transform' ? failure.message : undefined,
    },
    join: {
      stitch: (edges: readonly string[], options: UvStitchOptions) => previewSolve({ kind: 'stitch', edges, options }),
      weld: (selection: UvWeldSelection, placement: UvWeldPlacement, bias: number) => previewSolve({ kind: 'weld', selection, placement, bias }),
      solving: solving === 'stitch' || solving === 'weld',
      stop: () => job.current?.controller.abort(),
      pending: active?.result.kind === 'stitch' || active?.result.kind === 'weld' ? active.result : undefined,
      error: failure?.scope === scope && (failure.kind === 'stitch' || failure.kind === 'weld') ? failure.message : undefined,
    },
  }
}

/** A fresh topology preview can produce a new Set with the same authored IDs. */
function sameUvFaceScope(first: ReadonlySet<string>, second: ReadonlySet<string>): boolean {
  if (first === second) return true
  return first.size === second.size && Array.from(first).every(id => second.has(id))
}

/** These isolated UV tools claim Escape for their preview or worker. */
function hasUvEscape(kind?: string): boolean { return kind === 'projection' || kind === 'transform' || kind === 'brush' || kind === 'pack' || kind === 'stack' || kind === 'quad-flow' }

/** Unwrap validates all written faces with positive winding. Replace only
 * complete solved faces, including a Live Unwrap island's implicit scope. */
function solvedUvWinding(topology: UvTopology | undefined, corners: Readonly<Record<string, UvPoint>>): UvWindingPatch {
  return Object.fromEntries(Array.from(topology?.faces.values() ?? [])
    .filter(face => face.corners.every(corner => Object.hasOwn(corners, corner.id)))
    .map(face => [face.id, 1 as const]))
}
