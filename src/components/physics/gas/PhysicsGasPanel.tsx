'use client'

import { useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { physicsWorldSettings, type PhysicsWorldEdit } from '@/lib/physics/worldAuthoring'
import { assertPhysicsGas, isGasOutput, MAX_PHYSICS_GASES } from '@/lib/simulation/gas/PhysicsGasAuthoring'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsGasAuthoring } from '@/lib/types/physics'
import { labelClass, PhysicsInlineNotice } from '../PhysicsFormControls'
import { meshPhysicsButtonClass } from '../PhysicsMeshBakeControls'
import { PhysicsWorldTiming } from '../PhysicsWorldTiming'
import { PhysicsGasAppearance } from './PhysicsGasAppearance'
import { PhysicsGasBakeControls } from './PhysicsGasBakeControls'
import { PhysicsGasCombustion } from './PhysicsGasCombustion'
import { PhysicsGasFields } from './PhysicsGasFields'
import type { PhysicsGasBakeController } from './usePhysicsGasBake'

/** Explicit Smoke membership, authored grid settings and detached field
 * preview. Paired region changes remain a local draft until they are valid
 * together, then publish through the standard editor history. */
export function PhysicsGasPanel({ scene, selectedLayerId, disabled, controller, onEditWorld, onAddGas,
  onUpdateGas, onRemoveGas, onUpdateLayer }: {
  scene: ChronoScene
  selectedLayerId: string | null
  disabled: boolean
  controller: PhysicsGasBakeController
  onEditWorld(edit: PhysicsWorldEdit): void
  onAddGas(id: string): void
  onUpdateGas(settings: PhysicsGasAuthoring): void
  onRemoveGas(id: string): void
  onUpdateLayer(layer: Layer): void
}) {
  const [selection, setSelection] = useState<{ id: string; selectedLayerId: string | null }>()
  const [pending, setPending] = useState<{ base: PhysicsGasAuthoring; value: PhysicsGasAuthoring; error: string }>()
  const [error, setError] = useState('')
  const world = scene.physics?.world
  const gases = world?.gases ?? []
  const implicit = gases.find(item => item.layerId === selectedLayerId)
  const explicit = selection && (selection.selectedLayerId === selectedLayerId || !implicit)
    ? gases.find(item => item.id === selection.id) : undefined
  const gas = explicit ?? implicit ?? gases.find(item => item.id === controller.targetId) ?? gases[0]
  const currentPending = pending && pending.base === gas ? pending : undefined
  const draft = currentPending?.value ?? gas
  const output = scene.layers.find(item => item.id === gas?.layerId)
  const layer = isGasOutput(output) ? output : undefined
  const applying = controller.snapshot?.status === 'committing'
  const fieldsDisabled = disabled || applying
  const flameVisible = !!draft?.combustion || layer?.gasPlayback?.solverVersion === 2
  const timing = physicsWorldSettings(scene)

  /** Change only the panel's inspected source. The Timeline remains in place. */
  const select = (id: string) => {
    setSelection({ id, selectedLayerId })
    setPending(undefined)
    setError('')
  }
  const run = async (action: () => void | Promise<void>) => {
    try { setError(''); await action() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
  }
  /** Commit one complete region/solver setting through the domain validator. */
  const update = (patch: Partial<PhysicsGasAuthoring>) => {
    if (!gas || !draft || fieldsDisabled) return
    const next = { ...draft, ...patch }
    try {
      assertPhysicsGas(next)
      onUpdateGas(next)
      setPending(undefined)
      setError('')
    } catch (issue) {
      setPending({ base: gas, value: next, error: issue instanceof Error ? issue.message : String(issue) })
    }
  }
  return <section data-physics-smoke-panel="" aria-label="Smoke simulation" className="space-y-3">
    {!world ? <>
      <PhysicsInlineNotice>Create a Physics Scene to set Smoke timing and shared colliders.</PhysicsInlineNotice>
      <button type="button" className={meshPhysicsButtonClass} disabled={disabled}
        onClick={() => void run(() => onEditWorld({ kind: 'create' }))}>Create Physics Scene</button>
    </> : <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <label className={labelClass}>Smoke source
          <SelectControl aria-label="Smoke source" value={gas?.id ?? ''} disabled={!gases.length || applying}
            className="min-h-9 w-full" onChange={event => select(event.target.value)}>
            {!gases.length && <option value="">No Smoke source</option>}
            {gases.map(item => <option key={item.id} value={item.id}>
              {scene.layers.find(candidate => candidate.id === item.layerId)?.name || item.layerId}
            </option>)}
          </SelectControl>
        </label>
        <button type="button" className={meshPhysicsButtonClass} disabled={fieldsDisabled || gases.length >= MAX_PHYSICS_GASES}
          onClick={() => void run(() => {
            const id = `smoke_${crypto.randomUUID()}`
            onAddGas(id)
            select(id)
          })}>Add Smoke</button>
      </div>
      {gas && draft && <>
        <p className="text-gray-300">{timing.startTimeMs}–{timing.startTimeMs + timing.durationMs} ms · {timing.stepHz} Hz solver · {timing.sampleFps} FPS</p>
        <PhysicsGasBakeControls scene={scene} source={gas} draft={draft} layer={layer} timing={timing}
          disabled={disabled} controller={controller} onRun={run} />
        {currentPending && <div className="space-y-2 rounded border border-amber-800 bg-amber-950/25 p-2 text-amber-200">
          <p role="alert">{currentPending.error}</p>
          <button type="button" className={meshPhysicsButtonClass}
            onClick={() => setPending(undefined)}>Reset uncommitted Smoke edits</button>
        </div>}
        {!layer && <PhysicsInlineNotice tone="warning">The Smoke output layer is missing. Undo its removal or remove this setup.</PhysicsInlineNotice>}
        <PhysicsGasCombustion key={gas.id} value={draft.combustion} disabled={fieldsDisabled || !layer}
          onChange={combustion => update({ combustion })} />
        {layer && <PhysicsGasAppearance layer={layer} flameVisible={flameVisible} disabled={fieldsDisabled || !!layer.locked || !!layer.frozen}
          onChange={next => void run(() => onUpdateLayer(next))} />}
        <PhysicsGasFields gas={draft} disabled={fieldsDisabled || !layer} onChange={update} />
        <button type="button" className={meshPhysicsButtonClass} disabled={fieldsDisabled} onClick={() => void run(() => {
          onRemoveGas(gas.id)
          if (controller.targetId === gas.id) controller.discard()
          setPending(undefined)
        })}>Remove Smoke Setup</button>
      </>}
      <details className="space-y-2 rounded border border-gray-700 p-2">
        <summary className="cursor-pointer px-1 text-gray-200">Shared world settings</summary>
        <fieldset disabled={fieldsDisabled} className="min-w-0">
          <PhysicsWorldTiming settings={timing} timelines={scene.timelines}
            onChange={settings => void run(() => onEditWorld({ kind: 'settings', settings }))} />
        </fieldset>
      </details>
    </>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>
}
