'use client'

import { useEffect, useMemo, useState } from 'react'
import { BakeJobStatusCard } from '@/components/bake/BakeJobStatusCard'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import FractureBondedClusterCard from '@/components/physics/FractureBondedClusterCard'
import { FractureOverlayControls } from '@/components/physics/FractureOverlayControls'
import PhysicsBakeInspector from '@/components/physics/PhysicsBakeInspector'
import PhysicsBakePreview from '@/components/physics/PhysicsBakePreview'
import { PhysicsInlineNotice, labelClass } from '@/components/physics/PhysicsFormControls'
import type { PhysicsViewportOverlaySettings } from '@/components/physics/PhysicsViewportOverlayState'
import type { PhysicsBakeController } from '@/components/physics/usePhysicsBakeController'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { appliedFractureBakeInput, type AppliedFractureBakeInput } from '@/lib/physics/AppliedFractureBakeCompiler'
import { resolveBondDefaults } from '@/lib/physics/PhysicsBakeRecipeFactory'
import { physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import { SimulationClock } from '@/lib/simulation/SimulationClock'
import type { ChronoScene, Layer } from '@/lib/types'
import type { FractureRegionGeneration } from '@/lib/types/fracture'
import { AppliedFractureFields, type AppliedFractureDraft } from './AppliedFractureFields'

const actionButton = 'min-h-9 rounded border border-gray-600 px-2 py-1 text-xs disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'

interface Candidate {
  readonly generation: FractureRegionGeneration
  readonly group: Layer
}

/** Author physics on an existing fragment group. The shared workspace
 * controller owns preparation, exact pending input and publication. The
 * panel only owns draft values and its Settings/Inspect selection. */
export function AppliedFracturePhysics({ scene, selectedLayerId, canEdit, controller, onOpenPhysics, viewportOverlay, onViewportOverlayChange }: {
  scene: ChronoScene
  selectedLayerId: string | null
  canEdit: boolean
  controller: PhysicsBakeController
  onOpenPhysics(): void
  viewportOverlay: PhysicsViewportOverlaySettings
  onViewportOverlayChange(settings: PhysicsViewportOverlaySettings): void
}) {
  const { layers, physics } = scene
  const index = useMemo(() => new LayerIndex(layers), [layers])
  const candidates = useMemo(() => completeCandidates(index, physics?.fractureGenerations), [index, physics?.fractureGenerations])
  const records = physics?.rigidBakes.filter(record => record.recipe.appliedFracture) ?? []
  const pending = controller.descriptor?.appliedFractureRequest
  const resumed = pending && !pending.documentSignal.aborted ? pending.request : undefined
  const context = candidates.find(candidate => candidate.group.id === selectedLayerId
    || candidate.generation.source.ownerId === selectedLayerId
    || candidate.generation.fragments.some(fragment => fragment.id === selectedLayerId))
  const world = physics?.world
  const timing = physicsWorldSettings(scene)
  const [choice, setChoice] = useState(() => resumed
    ? { generationId: resumed.input.generationId, selectedLayerId } : undefined)
  const [view, setView] = useState<'setup' | 'inspect'>(controller.snapshot?.status === 'completed' && resumed ? 'inspect' : 'setup')
  const explicitId = choice && (choice.selectedLayerId === selectedLayerId || !context) ? choice.generationId : undefined
  const target = candidates.find(candidate => candidate.generation.generationId === explicitId) ?? context ?? candidates[0]
  const [error, setError] = useState('')
  const generationId = target?.generation.generationId
  const ownsJob = generationId === resumed?.input.generationId && !!resumed
  const [replacement, setReplacement] = useState(() => resumed?.replaceRecordId
    ? { generationId: resumed.input.generationId, recordId: resumed.replaceRecordId } : undefined)
  const replaceTarget = replacement?.generationId === generationId ? replacement?.recordId : undefined
  const [storedDraft, setStoredDraft] = useState<{ generationId?: string; value: AppliedFractureDraft }>()
  const draft = storedDraft?.generationId === generationId && storedDraft ? storedDraft.value
    : initialDraft(scene, target, timing.durationMs, ownsJob ? resumed?.input : undefined)
  const snapshot = ownsJob ? controller.snapshot : null
  const preview = snapshot?.preview
  const active = snapshot?.status === 'queued' || snapshot?.status === 'running'
  const applying = snapshot?.status === 'committing'
  const replaceId = ownsJob ? resumed?.replaceRecordId : undefined
  const inspection = replacementInspection(controller, replaceId)
  const conflicting = inspection?.canSafelyMutate === false
  const ambiguous = inspection?.issues.some(issue => issue.kind === 'duplicate-track' || issue.kind === 'duplicate-generated-layer')
  const alreadyBaked = records.some(record => record.recipe.appliedFracture?.generationId === generationId)
  const colliders = world?.bodies.flatMap(body => {
    const layer = index.get(body.layerId)
    return layer && !layer.hidden && body.motionType !== 'static' && layer.id !== target?.group.id
      && layer.id !== target?.generation.source.ownerId ? [{ id: layer.id, name: layer.name || layer.id }] : []
  }) ?? []
  const selectedColliders = draft.colliderLayerIds.filter(id => colliders.some(body => body.id === id))

  useEffect(() => { if (ownsJob) controller.checkSource() }, [controller.checkSource, ownsJob, scene])

  const edit = (patch: Partial<AppliedFractureDraft>) => {
    if (ownsJob) controller.discard()
    setError('')
    setStoredDraft({ generationId, value: { ...draft, ...patch } })
  }
  const selectTarget = (id: string) => {
    if (ownsJob) controller.discard()
    setChoice({ generationId: id, selectedLayerId })
    setError('')
    setReplacement(undefined)
    setStoredDraft({ generationId: id, value: initialDraft(scene,
      candidates.find(candidate => candidate.generation.generationId === id), timing.durationMs) })
  }
  const start = () => {
    if (!world || !target) return
    try {
      const input = requestFor(target.generation.generationId, draft, selectedColliders, new SimulationClock(timing))
      if (input.trigger.kind === 'time') setStoredDraft({ generationId, value: { ...draft, timeMs: input.trigger.timeMs } })
      controller.start({ mode: 'applied-fracture', input, ...(replaceTarget ? { replaceRecordId: replaceTarget } : {}) })
      setChoice({ generationId: target.generation.generationId, selectedLayerId })
      setError('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  const apply = async () => {
    try {
      await controller.commit(conflicting ? 'discard-edits' : 'reject')
      setError('')
      setReplacement(undefined)
      setView('inspect')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  return <section aria-label="Fracture physics" className="space-y-3">
    {records.length > 0 && <div className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={view === 'setup'} className={actionButton} onClick={() => setView('setup')}>Physics Setup</button>
      <button type="button" aria-pressed={view === 'inspect'} className={actionButton} onClick={() => setView('inspect')}>Inspect Bake</button>
    </div>}
    {view === 'inspect' && records.length > 0
      ? <>
        <FractureOverlayControls records={records} settings={viewportOverlay} onChange={onViewportOverlayChange} applied />
        <PhysicsBakeInspector scene={scene} controller={controller} bakeMode="applied-fracture" onRebakeStarted={({ record }) => {
        const input = appliedFractureBakeInput(record.recipe)
        setChoice({ generationId: input.generationId, selectedLayerId })
        setStoredDraft({ generationId: input.generationId, value: initialDraft(scene, target, timing.durationMs, input) })
        setReplacement({ generationId: input.generationId, recordId: record.id })
        setError('')
        setView('setup')
        }} />
      </>
      : <>
        <label className={labelClass}>Applied fracture
          <SelectControl aria-label="Applied fracture" className="min-h-9 w-full" value={generationId ?? ''}
            disabled={!canEdit || applying || !candidates.length} onChange={event => selectTarget(event.target.value)}>
            {!candidates.length && <option value="">No complete applied fracture</option>}
            {candidates.map(candidate => <option key={candidate.generation.generationId} value={candidate.generation.generationId}>
              {candidate.group.name || candidate.group.id}
            </option>)}
          </SelectControl>
        </label>
        {!target && <PhysicsInlineNotice>Apply fracture geometry to a complete group first.</PhysicsInlineNotice>}
        {!world ? <PhysicsInlineNotice tone="warning">Create a Physics Scene to configure bodies, timing and forces.</PhysicsInlineNotice>
          : <p className="text-gray-400">{timing.startTimeMs}–{timing.startTimeMs + timing.durationMs} ms · {timing.stepHz} Hz solver · {timing.sampleFps} FPS</p>}
        <button type="button" className={actionButton} onClick={onOpenPhysics}>Open Physics Scene</button>
        {world && target && <AppliedFractureFields value={draft} colliders={colliders} onChange={edit}
          stepMs={1000 / timing.stepHz} durationMs={timing.durationMs} />}
        {alreadyBaked && !replaceTarget && <PhysicsInlineNotice>Use Inspect Bake to prepare a replacement for this group.</PhysicsInlineNotice>}
        {snapshot && <BakeJobStatusCard snapshot={snapshot} sourceLabel={target?.group.name} />}
        {preview && <><PhysicsBakePreview scene={scene} preview={preview} /><FractureBondedClusterCard recipe={preview.recipe} /></>}
        {conflicting && <PhysicsInlineNotice tone="warning">{ambiguous
          ? 'Resolve duplicate bake targets before replacing this output.'
          : 'The existing bake contains edits. Replacing it removes those edits from its owned output.'}</PhysicsInlineNotice>}
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {active ? <button type="button" className={actionButton} onClick={controller.cancel}>Cancel physics preview</button>
            : <button type="button" className={actionButton} onClick={start}
              disabled={!canEdit || !world || !target || applying || (alreadyBaked && !replaceTarget)
                || (draft.triggerKind === 'impact' && !selectedColliders.length)}>Physics Preview</button>}
          <button type="button" className={actionButton} disabled={!snapshot || active || applying}
            onClick={controller.discard}>Discard preview</button>
          <button type="button" className={`${actionButton} border-blue-500 bg-blue-700`}
            disabled={!canEdit || snapshot?.status !== 'preview-ready' || !preview || !!ambiguous || (!!replaceId && !inspection)}
            onClick={() => void apply()}>{conflicting ? 'Replace edited bake' : replaceId ? 'Replace Bake' : 'Apply Bake'}</button>
        </div>
      </>}
  </section>
}

/** Derive complete groups from actual manifest layers, including independent
 * child generations. Hidden or replaced members cannot enter this route. */
function completeCandidates(index: LayerIndex, generations: NonNullable<ChronoScene['physics']>['fractureGenerations']): Candidate[] {
  return (generations ?? []).flatMap(generation => {
    if (generation.schemaVersion !== 2 || !generation.geometryAuthoring) return []
    const fragments = generation.fragments.map(fragment => index.get(fragment.id))
    const groupId = fragments[0]?.parentId
    const group = groupId ? index.get(groupId) : undefined
    return group?.type === 'group' && !group.hidden && fragments.every(layer => layer?.type === 'mesh2d'
      && !layer.hidden && layer.parentId === group.id) ? [{ generation, group }] : []
  })
}

/** Initialize the effect center in composition coordinates and preserve
 * all settings when remounting a retained or replacing request. */
function initialDraft(scene: ChronoScene, target: Candidate | undefined, durationMs: number, input?: AppliedFractureBakeInput): AppliedFractureDraft {
  const bounds = target?.generation.source.boundsPx
  const center = target && bounds ? resolveLayerWorldMatrix(target.group, scene, 0).applyToPoint({
    x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2,
  }) : { x: scene.composition.width / 2, y: scene.composition.height / 2 }
  const trigger = input?.trigger
  return {
    triggerKind: trigger?.kind ?? 'time', timeMs: trigger?.kind === 'time' ? trigger.timeMs : Math.min(500, durationMs / 2),
    minimumSpeed: trigger?.kind === 'impact' ? trigger.minimumRelativeNormalSpeedPxPerSecond : 120,
    colliderLayerIds: trigger?.kind === 'impact' ? trigger.colliderLayerIds : [],
    waitForTrigger: input?.waitForTrigger ?? true,
    explosion: !!input?.radialImpulse,
    radialImpulse: input?.radialImpulse ?? { centerWorldPx: center, radiusPx: 200, impulseNewtonSeconds: 1, falloff: 1 },
    bonds: !!input?.bonds,
    bondDefaults: resolveBondDefaults(input?.bonds?.defaults, target?.generation.rootSeed ?? 1),
  }
}

/** Align time to the explicit world's solver ticks. Collider IDs have been
 * filtered against its current Dynamic and Kinematic members. */
function requestFor(generationId: string, draft: AppliedFractureDraft, colliderLayerIds: readonly string[],
  clock: SimulationClock): AppliedFractureBakeInput {
  const tick = Math.max(1, Math.min(clock.totalTicks, Math.round(draft.timeMs / clock.stepDurationMs)))
  return {
    generationId,
    trigger: draft.triggerKind === 'time' ? { kind: 'time', timeMs: clock.timeMsForTick(tick) }
      : { kind: 'impact', colliderLayerIds, minimumRelativeNormalSpeedPxPerSecond: draft.minimumSpeed },
    waitForTrigger: draft.waitForTrigger,
    ...(draft.explosion ? { radialImpulse: draft.radialImpulse } : {}),
    ...(draft.bonds ? { bonds: { defaults: draft.bondDefaults } } : {}),
  }
}

/** A removed or unreadable replacement cannot publish owned changes. */
function replacementInspection(controller: PhysicsBakeController, recordId?: string) {
  if (!recordId) return undefined
  try { return controller.inspectBake(recordId) }
  catch { return undefined }
}
