'use client'

import { useEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ChronoScene } from '@/lib/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { UvPin, UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvProjectionFace, UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import { defaultUvProjectionFrame, projectUvInFrame, type UvProjectionFrame } from '@/lib/model3d/uv/uvProjectionFrame'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { uvUnwrapWorker } from '@/lib/model3d/uv/unwrap/UvUnwrapWorkerClient'
import type { UvUnwrapResult } from '@/lib/model3d/uv/unwrap/unwrapModelUv'
import { useModelUvLiveUnwrap } from './useModelUvLiveUnwrap'
import type { ModelClipEditor } from '../../ModelContentTimeline'

type WriteUv = (source: Model3DData, projected: Readonly<Record<string, UvPoint>>, cuts?: readonly string[], pins?: Readonly<Record<string, UvPin>>) => Model3DData
interface Recipe {
  scope: string
  ids: readonly string[]
  options: UvProjectionOptions
  frame: UvProjectionFrame
}
type Result = { kind: 'projection'; recipe: Recipe } | { kind: 'unwrap' | 'live-unwrap'; solve: UvUnwrapResult }
interface PendingUv {
  scope: string
  basis: ChronoScene
  applied: Model3DData
  draw: Model3DData
  result: Result
}
interface SolveOwner {
  controller: AbortController
  basis: ChronoScene
  scope: string
  selected: ReadonlySet<string>
  aspect: UvProjectionFrame['aspect']
}

/** Own the exclusive draft preview for projection and LSCM. The worker is
 * private to its source/selection snapshot and terminates when superseded.
 * Both operations use the same atomic Apply and isolated playhead draw copy. */
export function useModelUvProjection(draft: EditorStateReturn, model: ModelClipEditor, scope: string,
  faces: readonly UvProjectionFace[] | undefined, selected: ReadonlySet<string>, disabled: boolean, write: WriteUv,
  query: {
    world(source: Model3DData): readonly number[] | undefined
    selectFaces(ids: readonly string[]): void
    topology?: UvTopology
    pins?: Readonly<Record<string, UvPin>>
  }) {
  const [options, setOptions] = useState<UvProjectionOptions>({ kind: 'planar', axis: 'auto' })
  const [frame, setFrame] = useState(defaultUvProjectionFrame)
  const [pending, setPending] = useState<PendingUv>()
  const [recipes, setRecipes] = useState(() => new Map<string, Recipe>())
  const [failure, setFailure] = useState<{ scope: string; kind: Result['kind']; message: string }>()
  const [autoCut, setAutoCut] = useState(true)
  const [solving, setSolving] = useState(false)
  const [liveEnabled, setLiveEnabled] = useState(false)
  const job = useRef<SolveOwner>()
  const last = recipes.get(scope)
  const basis = draft.getCommittedScene()
  const drawSource = model.previewLayer.model3d!
  const current = useRef({ scope, selected, disabled, aspect: frame.aspect, drawSource })
  current.current = { scope, selected, disabled, aspect: frame.aspect, drawSource }
  const active = pending?.scope === scope && pending.basis === basis && !disabled ? pending : undefined

  useEffect(() => { if (pending && !active) setPending(undefined) }, [pending, active])
  useEffect(() => {
    const owner = job.current
    if (owner && (owner.basis !== basis || owner.scope !== scope || owner.selected !== selected || owner.aspect !== frame.aspect || disabled)) {
      owner.controller.abort()
      job.current = undefined
      setSolving(false)
    }
  }, [basis, scope, selected, frame.aspect, disabled])
  useEffect(() => () => { job.current?.controller.abort() }, [])

  /** Prepare rest-source and evaluated playhead copies without dispatching. */
  const stage = (result: Result, source: Model3DData, corners: Readonly<Record<string, UvPoint>>, cuts?: readonly string[], pins?: Readonly<Record<string, UvPin>>) => {
    const applied = write(source, corners, cuts, pins)
    const drawn = current.current.drawSource
    const draw = source === drawn ? applied : write(drawn, corners, cuts, pins)
    model.playback.handlePause()
    setPending({ scope, basis, applied, draw, result })
  }
  const live = useModelUvLiveUnwrap({
    draft, basis, scope, enabled: liveEnabled, disabled: disabled || solving || !!active && active.result.kind !== 'live-unwrap',
    topology: query.topology, pins: query.pins, autoCut, aspect: frame.aspect, onBegin: model.playback.handlePause,
    onPreview: (solve, nextPins) => stage({ kind: 'live-unwrap', solve }, basis.layers[0].model3d!, solve.corners, solve.cuts, nextPins),
    onCancel: () => setPending(current => current?.result.kind === 'live-unwrap' ? undefined : current),
  })
  /** Publish a diagnostic only for the owning tool and scoped mesh. */
  const report = (kind: Result['kind'], error: unknown) => setFailure({
    scope, kind, message: error instanceof Error ? error.message : String(error),
  })
  /** Compute a synchronous projection for the current private draft. */
  const previewRecipe = (recipe: Recipe) => {
    if (!faces || disabled || active || live.state || job.current || draft.isTransactionActive()) return
    setFailure(undefined)
    try {
      const source = basis.layers[0].model3d!
      const world = recipe.frame.space === 'local' ? undefined : query.world(source)
      const projected = projectUvInFrame(faces, new Set(recipe.ids), recipe.options, recipe.frame, world)
      stage({ kind: 'projection', recipe }, source, projected)
    } catch (error) { report('projection', error) }
  }
  /** Run a cancellable solve and discard worker results from a stale source. */
  const previewUnwrap = async () => {
    if (!query.topology || !selected.size || disabled || active || live.state || job.current || draft.isTransactionActive()) return
    const owner = { controller: new AbortController(), basis, scope, selected, aspect: frame.aspect }
    job.current = owner
    setFailure(undefined)
    setSolving(true)
    try {
      const result = await uvUnwrapWorker.execute({ topology: query.topology, faceIds: Array.from(selected),
        pins: query.pins ?? {}, autoCut, aspect: frame.aspect }, owner.controller.signal)
      const latest = current.current
      if (job.current !== owner || owner.controller.signal.aborted || latest.scope !== scope || latest.selected !== selected
        || latest.disabled || latest.aspect !== owner.aspect || draft.getCommittedScene() !== basis || draft.isTransactionActive()) return
      stage({ kind: 'unwrap', solve: result }, basis.layers[0].model3d!, result.corners, result.cuts)
    } catch (error) {
      if (job.current === owner && !owner.controller.signal.aborted) report('unwrap', error)
    } finally {
      if (job.current === owner) {
        job.current = undefined
        setSolving(false)
      }
    }
  }
  /** Commit once, guarded by the rest-source snapshot. */
  const apply = () => {
    if (!active || draft.isTransactionActive() || draft.getCommittedScene() !== active.basis) return
    const { result } = active
    if (result.kind === 'live-unwrap' && !live.state?.canApply) return
    model.change(result.kind === 'projection' ? 'Project UV faces' : result.kind === 'live-unwrap' ? 'Move UV pin and unwrap' : 'Unwrap UV faces', scene => {
      if (scene !== active.basis) throw new Error('The model changed. Preview the UV edit again.')
      return { ...scene, layers: [{ ...scene.layers[0], model3d: active.applied }] }
    })
    if (result.kind === 'projection') setRecipes(current => new Map(current).set(scope, result.recipe))
    if (result.kind === 'live-unwrap') live.cancel()
    setPending(undefined)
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
  return {
    options, onOptions: (next: UvProjectionOptions) => { setOptions(next); setFailure(undefined) },
    frame, onFrame: (next: UvProjectionFrame) => { setFrame(next); setFailure(undefined) },
    selected, preview: () => previewRecipe({ scope, ids: Array.from(selected), frame, options }), apply,
    canReproject: !!last, reproject, cancel: () => setPending(undefined), data: active?.draw,
    blocked: solving || !!live.state || active?.result.kind === 'unwrap' || active?.result.kind === 'live-unwrap',
    projectionPreview: active?.result.kind === 'projection',
    error: failure?.scope === scope && failure.kind === 'projection' ? failure.message : undefined,
    live: { ...live, scope, enabled: liveEnabled, setEnabled: (enabled: boolean) => {
      if (!enabled) live.cancel()
      setLiveEnabled(enabled)
    } },
    unwrap: {
      preview: previewUnwrap, solving, stop: () => job.current?.controller.abort(), autoCut, setAutoCut,
      result: active?.result.kind === 'unwrap' ? active.result.solve : undefined,
      error: failure?.scope === scope && failure.kind === 'unwrap' ? failure.message : undefined,
    },
  }
}
