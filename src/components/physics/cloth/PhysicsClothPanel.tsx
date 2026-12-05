'use client'

import { useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { makeSetPhysicsClothPinsCmd } from '@/lib/editor/physics/clothCommands'
import { isMesh2DPinSelectionCurrent } from '@/lib/mesh2d/Mesh2DAuthoring'
import { physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import { hasTransformDriver } from '@/lib/scene/properties/hasTransformDriver'
import { isPhysicsClothMesh, MAX_PHYSICS_CLOTHS } from '@/lib/simulation/cloth/PhysicsClothAuthoring'
import { compilePhysicsClothBake } from '@/lib/simulation/cloth/PhysicsClothBake'
import type { ChronoScene } from '@/lib/types'
import type { PhysicsClothAuthoring } from '@/lib/types/physics'
import { PhysicsFieldset, PhysicsInlineNotice, labelClass } from '../PhysicsFormControls'
import { meshPhysicsButtonClass, PhysicsMeshBakeControls } from '../PhysicsMeshBakeControls'
import type { PhysicsDeformationBakeController } from '../usePhysicsDeformationBake'

export type ClothPinPreset = Parameters<typeof makeSetPhysicsClothPinsCmd>[1]
const pinChoices: ReadonlyArray<readonly [ClothPinPreset, string]> = [
  ['topCorners', 'Top corners'], ['topEdge', 'Top edge'], ['corners', 'Corners'], ['boundary', 'Boundary'], ['none', 'None'],
]
const fields = [
  { key: 'surfaceDensityKgPerSquareMeter', label: 'Surface Density', unit: 'kg/m²', min: 0.000001, max: 100000, step: 0.01 },
  { key: 'collisionRadiusPx', label: 'Collision Radius', unit: 'local px', min: 0, max: 512, step: 0.25 },
  { key: 'stretchCompliance', label: 'Stretch Compliance', unit: 'm/N', min: 0, max: 100, step: 0.00005 },
  { key: 'shearCompliance', label: 'Shear Compliance', unit: 'm/N', min: 0, max: 100, step: 0.0001 },
  { key: 'bendCompliance', label: 'Bend Compliance', unit: 'm/N', min: 0, max: 100, step: 0.001 },
  { key: 'dampingPerSecond', label: 'Damping', unit: '1/s', min: 0, max: 100, step: 0.1 },
  { key: 'iterations', label: 'Iterations', min: 1, max: 32, step: 1, integer: true },
] as const

/** Register a chosen Mesh2D explicitly and edit its shared stable-ID pins.
 * Cloth never creates substitute artwork or rewrites source appearance. */
export function PhysicsClothPanel({ scene, selectedLayerId, disabled, controller, onCreateWorld, onAddCloth, onUpdateCloth,
  onRemoveCloth, onSetPins, onOpenMeshEdit }: {
  scene: ChronoScene
  selectedLayerId: string | null
  disabled: boolean
  controller: PhysicsDeformationBakeController
  onCreateWorld(): void
  onAddCloth(layerId: string): void
  onUpdateCloth(settings: PhysicsClothAuthoring): void
  onRemoveCloth(id: string): void
  onSetPins(id: string, preset: ClothPinPreset): void
  onOpenMeshEdit(layerId: string): void
}) {
  const [choice, setChoice] = useState<{ targetId: string; selectedLayerId: string | null }>()
  const [error, setError] = useState('')
  const world = scene.physics?.world
  const cloths = world?.cloths ?? []
  const implicit = cloths.find(cloth => cloth.layerId === selectedLayerId)
  const explicit = choice && (choice.selectedLayerId === selectedLayerId || !implicit)
    ? cloths.find(cloth => cloth.id === choice.targetId) : undefined
  const cloth = explicit ?? implicit ?? cloths.find(cloth => cloth.id === controller.targetId) ?? cloths[0]
  const selected = scene.layers.find(layer => layer.id === selectedLayerId)
  const canAdd = !!selected && isPhysicsClothMesh(selected) && !selected.locked && !selected.hidden && !selected.frozen
    && !selected.modifierStack?.modifiers.some(modifier => modifier.enabled)
    && !selected.instanceOf && !world?.ropes?.some(rope => rope.layerId === selected.id)
    && !implicit && cloths.length < MAX_PHYSICS_CLOTHS
  const layer = scene.layers.find(item => item.id === cloth?.layerId)
  const applying = cloth?.id === controller.targetId && controller.snapshot?.status === 'committing'
  const timing = physicsWorldSettings(scene)
  const pins = layer?.mesh2d?.pins
  const pinsCurrent = !layer || isMesh2DPinSelectionCurrent(layer)
  const targets = scene.layers.filter(item => item.id !== cloth?.layerId && !item.parentId && !item.instanceOf
    && !hasTransformDriver(scene, item) && !world?.ropes?.some(rope => rope.layerId === item.id)
    && !cloths.some(other => other.layerId === item.id))
  const run = async (action: () => void | Promise<void>) => {
    try { setError(''); await action() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
  }
  const update = (patch: Partial<PhysicsClothAuthoring>) => {
    if (cloth) void run(() => onUpdateCloth({ ...cloth, ...patch }))
  }
  return <section data-physics-cloth-panel="" aria-label="Cloth simulation" className="space-y-3">
    {!world ? <>
      <PhysicsInlineNotice>Create a Physics Scene to set Cloth timing, gravity, wind and colliders.</PhysicsInlineNotice>
      <button type="button" className={meshPhysicsButtonClass} disabled={disabled}
        onClick={() => void run(onCreateWorld)}>Create Physics Scene</button>
    </> : <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <label className={labelClass}>Cloth source
          <SelectControl aria-label="Cloth source" value={cloth?.id ?? ''} disabled={!cloths.length || applying}
            className="min-h-9 w-full" onChange={event => { setChoice({ targetId: event.target.value, selectedLayerId }); setError('') }}>
            {!cloths.length && <option value="">No Cloth source</option>}
            {cloths.map(item => <option key={item.id} value={item.id}>
              {scene.layers.find(layer => layer.id === item.layerId)?.name || item.layerId}
            </option>)}
          </SelectControl>
        </label>
        <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying || !canAdd}
          onClick={() => { if (selected) void run(() => onAddCloth(selected.id)) }}>Add Selected Mesh</button>
      </div>
      {!cloth && <PhysicsInlineNotice>Select an editable Mesh2D with fixed topology to add Cloth.</PhysicsInlineNotice>}
      {cloth && <>
        <p className="text-gray-400">{timing.startTimeMs}–{timing.startTimeMs + timing.durationMs} ms · {timing.stepHz} Hz solver · {timing.sampleFps} FPS</p>
        <PhysicsFieldset title="Pins">
          <p role="status" data-cloth-pin-count={pins?.vertexIds.length ?? 0} className={pinsCurrent ? 'text-gray-300' : 'text-amber-200'}>
            {pinsCurrent ? `${pins?.vertexIds.length ?? 0} pinned vertices` : 'Pins belong to older topology. Select pins again.'}
          </p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <label className={labelClass}>Pin preset
              <SelectControl aria-label="Cloth pin preset" className="min-h-9 w-full" value=""
                disabled={disabled || applying || !layer} onChange={event => {
                  const preset = pinChoices.find(([id]) => event.target.value === id)?.[0]
                  if (preset) void run(() => onSetPins(cloth.id, preset))
                }}>
                <option value="">Choose preset</option>
                {pinChoices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </SelectControl>
            </label>
            <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying || !layer}
              onClick={() => { if (layer) onOpenMeshEdit(layer.id) }}>Open Mesh Edit</button>
          </div>
          <label className={labelClass}>Pin target
            <SelectControl aria-label="Cloth pin target" className="min-h-9 w-full" value={cloth.pinTargetLayerId ?? ''}
              disabled={disabled || applying} onChange={event => update({ pinTargetLayerId: event.target.value || undefined })}>
              <option value="">Keep pins in place</option>
              {cloth.pinTargetLayerId && !targets.some(item => item.id === cloth.pinTargetLayerId)
                && <option value={cloth.pinTargetLayerId}>Target unavailable</option>}
              {targets.map(item => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}
            </SelectControl>
          </label>
        </PhysicsFieldset>
        <PhysicsFieldset title="Cloth settings">
          <div className="grid grid-cols-2 gap-2">
            {fields.map(({ key, label, ...field }) => <label key={key} className={labelClass}>
              <span className="flex justify-between gap-2"><span>{label}</span>{'unit' in field && <span>{field.unit}</span>}</span>
              <ScrubInput fieldLabel={`Cloth ${label}`} value={cloth[key]} min={field.min} max={field.max}
                step={field.step} integer={'integer' in field ? field.integer : undefined} disabled={disabled || applying}
                onChange={value => update({ [key]: value })} />
            </label>)}
          </div>
        </PhysicsFieldset>
        <PhysicsMeshBakeControls family="Cloth" scene={scene} layer={layer} targetId={cloth.id} disabled={disabled}
          controller={controller} readRevision={readClothRevision} onRun={run} onRemove={() => onRemoveCloth(cloth.id)} />
      </>}
    </>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>
}

/** Compare the baked binding with the live world and source revision. */
function readClothRevision(scene: ChronoScene, targetId: string): string {
  return compilePhysicsClothBake(scene, targetId).source.revision
}
