'use client'

import { useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { physicsWorldSettings, type PhysicsWorldEdit } from '@/lib/physics/worldAuthoring'
import { assertPhysicsFluid, MAX_PHYSICS_FLUIDS } from '@/lib/simulation/fluid/PhysicsFluidAuthoring'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsFluidAuthoring } from '@/lib/types/physics'
import { labelClass, PhysicsInlineNotice } from '../PhysicsFormControls'
import { meshPhysicsButtonClass } from '../PhysicsMeshBakeControls'
import { PhysicsWorldTiming } from '../PhysicsWorldTiming'
import { PhysicsFluidAppearance } from './PhysicsFluidAppearance'
import { PhysicsFluidBakeControls } from './PhysicsFluidBakeControls'
import { PhysicsFluidFields } from './PhysicsFluidFields'
import type { PhysicsFluidBakeController } from './usePhysicsFluidBake'

/** Liquid authoring explicitly belongs to a Physics Scene. Numeric edits are
 * undoable source commands. Invalid cross-region edits can be corrected as
 * one local draft before dispatch, without staling a valid existing source. */
export function PhysicsFluidPanel({ scene, selectedLayerId, disabled, controller, onEditWorld, onAddFluid,
  onUpdateFluid, onRemoveFluid, onUpdateLayer }: {
  scene: ChronoScene
  selectedLayerId: string | null
  disabled: boolean
  controller: PhysicsFluidBakeController
  onEditWorld(edit: PhysicsWorldEdit): void
  onAddFluid(id: string): void
  onUpdateFluid(settings: PhysicsFluidAuthoring): void
  onRemoveFluid(id: string): void
  onUpdateLayer(layer: Layer): void
}) {
  const [selection, setSelection] = useState<{ id: string; selectedLayerId: string | null }>()
  const [pending, setPending] = useState<{ base: PhysicsFluidAuthoring; value: PhysicsFluidAuthoring; error: string }>()
  const [error, setError] = useState('')
  const world = scene.physics?.world
  const fluids = world?.fluids ?? []
  const implicit = fluids.find(item => item.layerId === selectedLayerId)
  const explicit = selection && (selection.selectedLayerId === selectedLayerId || !implicit)
    ? fluids.find(item => item.id === selection.id) : undefined
  const fluid = explicit ?? implicit ?? fluids.find(item => item.id === controller.targetId) ?? fluids[0]
  const currentPending = pending && pending.base === fluid ? pending : undefined
  const draft = currentPending?.value ?? fluid
  const layer = scene.layers.find(item => item.id === fluid?.layerId)
  const applying = controller.snapshot?.status === 'committing'
  const fieldsDisabled = disabled || applying
  const timing = physicsWorldSettings(scene)

  /** Local source selection never changes the selected artwork or Timeline. */
  const select = (id: string) => {
    setSelection({ id, selectedLayerId })
    setPending(undefined)
    setError('')
  }
  const run = async (action: () => void | Promise<void>) => {
    try { setError(''); await action() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
  }
  /** Publish all pending cross-field changes once the shared domain validates. */
  const update = (patch: Partial<PhysicsFluidAuthoring>) => {
    if (!fluid || !draft || fieldsDisabled) return
    const next = { ...draft, ...patch }
    try {
      assertPhysicsFluid(next)
      onUpdateFluid(next)
      setPending(undefined)
      setError('')
    } catch (issue) {
      setPending({ base: fluid, value: next, error: issue instanceof Error ? issue.message : String(issue) })
    }
  }
  return <section data-physics-liquid-panel="" aria-label="Liquid simulation" className="space-y-3">
    {!world ? <>
      <PhysicsInlineNotice>Create a Physics Scene to share Timeline timing, scale and gravity with Liquid.</PhysicsInlineNotice>
      <button type="button" className={meshPhysicsButtonClass} disabled={disabled}
        onClick={() => void run(() => onEditWorld({ kind: 'create' }))}>Create Physics Scene</button>
    </> : <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <label className={labelClass}>Liquid source
          <SelectControl aria-label="Liquid source" value={fluid?.id ?? ''} disabled={!fluids.length || applying}
            className="min-h-9 w-full" onChange={event => select(event.target.value)}>
            {!fluids.length && <option value="">No Liquid source</option>}
            {fluids.map(item => <option key={item.id} value={item.id}>
              {scene.layers.find(layer => layer.id === item.layerId)?.name || item.layerId}
            </option>)}
          </SelectControl>
        </label>
        <button type="button" className={meshPhysicsButtonClass} disabled={fieldsDisabled || fluids.length >= MAX_PHYSICS_FLUIDS}
          onClick={() => void run(() => {
            const id = `liquid_${crypto.randomUUID()}`
            onAddFluid(id)
            select(id)
          })}>Add Liquid</button>
      </div>
      {fluid && draft && <>
        <p className="text-gray-300">{timing.startTimeMs}–{timing.startTimeMs + timing.durationMs} ms · {timing.stepHz} Hz solver · {timing.sampleFps} FPS</p>
        <PhysicsFluidBakeControls scene={scene} source={fluid} draft={draft} layer={layer} timing={timing}
          disabled={disabled} controller={controller} onRun={run} />
        {currentPending && <div className="space-y-2 rounded border border-amber-800 bg-amber-950/25 p-2 text-amber-200">
          <p role="alert">{currentPending.error}</p>
          <button type="button" className={meshPhysicsButtonClass}
            onClick={() => setPending(undefined)}>Reset uncommitted Liquid edits</button>
        </div>}
        {!layer && <PhysicsInlineNotice tone="warning">The Liquid output layer is missing. Undo its removal or remove this setup.</PhysicsInlineNotice>}
        {layer && <PhysicsFluidAppearance layer={layer} spacingPx={fluid.spacingPx}
          disabled={fieldsDisabled || !!layer.locked || !!layer.frozen} onChange={next => void run(() => onUpdateLayer(next))} />}
        <PhysicsFluidFields fluid={draft} disabled={fieldsDisabled || !layer} onChange={update} />
        <button type="button" className={meshPhysicsButtonClass} disabled={fieldsDisabled} onClick={() => void run(() => {
          onRemoveFluid(fluid.id)
          if (controller.targetId === fluid.id) controller.discard()
          setPending(undefined)
        })}>Remove Liquid Setup</button>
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
