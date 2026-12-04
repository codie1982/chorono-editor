'use client'

import { useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { compilePhysicsRopeBake } from '@/lib/simulation/rope/PhysicsRopeBake'
import { MAX_PHYSICS_ROPES } from '@/lib/simulation/rope/PhysicsRopeAuthoring'
import { physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import type { ChronoScene } from '@/lib/types'
import type { PhysicsRopeAuthoring } from '@/lib/types/physics'
import { PhysicsInlineNotice, labelClass } from '../PhysicsFormControls'
import { PhysicsRopeFields, type RopeEndpoint } from './PhysicsRopeFields'
import { PhysicsMeshBakeControls, meshPhysicsButtonClass } from '../PhysicsMeshBakeControls'
import type { PhysicsRopeBakeController } from './usePhysicsRopeBake'

/** The Rope family uses the current Physics Scene world and its timing.
 * Setup edits and preview publication remain owned by editor commands. */
export function PhysicsRopePanel({ scene, selectedLayerId, disabled, controller, onCreateWorld, onAddRope, onUpdateRope,
  onRemoveRope, onPickEndpoint }: {
  scene: ChronoScene
  selectedLayerId: string | null
  disabled: boolean
  controller: PhysicsRopeBakeController
  onCreateWorld(): void
  onAddRope(ownerWindow: Window | null): void
  onUpdateRope(rope: PhysicsRopeAuthoring): void
  onRemoveRope(ropeId: string): void
  onPickEndpoint(ropeId: string, endpoint: RopeEndpoint, ownerWindow: Window | null): void
}) {
  const [choice, setChoice] = useState<{ ropeId: string; selectedLayerId: string | null }>()
  const [error, setError] = useState('')
  const world = scene.physics?.world
  const ropes = world?.ropes ?? []
  const implicit = ropes.find(rope => rope.layerId === selectedLayerId)
  const explicit = choice && (choice.selectedLayerId === selectedLayerId || !implicit)
    ? ropes.find(rope => rope.id === choice.ropeId) : undefined
  const rope = explicit ?? implicit ?? ropes.find(rope => rope.id === controller.ropeId) ?? ropes[0]
  const layer = scene.layers.find(layer => layer.id === rope?.layerId)
  const snapshot = rope && controller.ropeId === rope.id ? controller.snapshot : undefined
  const applying = snapshot?.status === 'committing'
  const timing = physicsWorldSettings(scene)
  const run = async (action: () => void | Promise<void>) => {
    try { setError(''); await action() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
  }
  return <section data-physics-rope-panel="" aria-label="Rope simulation" className="space-y-3">
    {!world ? <>
      <PhysicsInlineNotice>Create a Physics Scene to set Rope timing, gravity, wind and colliders.</PhysicsInlineNotice>
      <button type="button" className={meshPhysicsButtonClass} disabled={disabled}
        onClick={() => void run(onCreateWorld)}>Create Physics Scene</button>
    </> : <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <label className={labelClass}>Rope source
          <SelectControl aria-label="Rope source" value={rope?.id ?? ''} disabled={!ropes.length || applying}
            className="min-h-9 w-full" onChange={event => { setChoice({ ropeId: event.target.value, selectedLayerId }); setError('') }}>
            {!ropes.length && <option value="">No rope</option>}
            {ropes.map(item => <option key={item.id} value={item.id}>
              {scene.layers.find(layer => layer.id === item.layerId)?.name || item.id}
            </option>)}
          </SelectControl>
        </label>
        <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying || ropes.length >= MAX_PHYSICS_ROPES}
          onClick={event => { const ownerWindow = event.currentTarget.ownerDocument.defaultView; void run(() => onAddRope(ownerWindow)) }}>
          Add Rope
        </button>
      </div>
      {!rope && <PhysicsInlineNotice>Add a Rope, then place its two endpoints on Canvas.</PhysicsInlineNotice>}
      {rope && <>
        <p className="text-gray-400">{timing.startTimeMs}–{timing.startTimeMs + timing.durationMs} ms · {timing.stepHz} Hz solver · {timing.sampleFps} FPS</p>
        <PhysicsRopeFields rope={rope} layers={scene.layers} disabled={disabled || applying}
          onChange={updated => void run(() => onUpdateRope(updated))}
          onPickEndpoint={(endpoint, ownerWindow) => void run(() => onPickEndpoint(rope.id, endpoint, ownerWindow))} />
        <PhysicsMeshBakeControls family="Rope" scene={scene} layer={layer} targetId={rope.id} controller={controller}
          disabled={disabled} readRevision={readRopeRevision} onRun={run} onRemove={() => onRemoveRope(rope.id)} />
      </>}
    </>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>
}

/** Compare detached playback with the exact current world recipe. */
function readRopeRevision(scene: ChronoScene, targetId: string): string {
  return compilePhysicsRopeBake(scene, targetId).source.revision
}
