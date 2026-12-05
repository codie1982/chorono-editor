'use client'

import { useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { PhysicsWorldBody } from '@/lib/types/physics'
import { getRigidBodyCollider } from '@/lib/physics/RigidBodyLayerCompiler'
import type { PhysicsWorldEdit } from '@/lib/physics/worldAuthoring'
import { PhysicsBodySettings } from './PhysicsBodySettings'
import { inputClass, labelClass, PhysicsFieldset, PhysicsInlineNotice } from './PhysicsFormControls'

const buttonClass = 'min-h-11 rounded border border-gray-600 bg-gray-800 px-3 py-1 text-gray-100 focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-40'

const roles = [
  ['dynamic', 'Dynamic'],
  ['static', 'Ground / Static'],
  ['kinematic', 'Kinematic'],
] as const

/** Presents explicit body membership and role editing. The current canvas
 * selection can suggest a candidate. It never writes physics source by itself.
 */
export function PhysicsWorldBodies({ scene, selectedLayerId, pixelsPerMeter, onEdit }: {
  readonly scene: ChronoScene
  readonly selectedLayerId: string | null
  readonly pixelsPerMeter: number
  onEdit(edit: PhysicsWorldEdit): void
}) {
  const world = scene.physics?.world
  const [pickId, setPickId] = useState<string | null>(null)
  const [bodyId, setBodyId] = useState<string | null>(null)
  const [role, setRole] = useState<PhysicsWorldBody['motionType']>('dynamic')
  if (!world) return <PhysicsFieldset title="Physics Scene">
    <p className="text-gray-400">Create a physics scene, then add the artwork that should take part.</p>
    <button type="button" className={buttonClass} onClick={() => onEdit({ kind: 'create' })}>Create Physics Scene</button>
  </PhysicsFieldset>

  const members = new Set(world.bodies.map(body => body.layerId))
  const candidates = scene.layers.filter(layer => !members.has(layer.id) && getRigidBodyCollider(layer))
  const candidate = candidates.find(layer => layer.id === (pickId ?? selectedLayerId))
  return <PhysicsFieldset title="Bodies">
    {world.bodies.length ? <ul className="space-y-2" aria-label="Physics bodies">
      {world.bodies.map(body => {
        const layer = scene.layers.find(item => item.id === body.layerId)
        const layerName = layer?.name ?? body.layerId
        const active = bodyId === body.layerId
        return <li key={body.layerId} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <label className={labelClass}>
            <span className="truncate" title={layerName}>{layerName}</span>
            <select aria-label={`Role for ${layerName}`} className={inputClass} value={body.motionType}
              onChange={event => {
                const motionType = event.target.value as PhysicsWorldBody['motionType']
                const { initialActivation, ...rest } = body
                onEdit({ kind: 'update', body: { ...rest, motionType,
                  ...(motionType === 'dynamic' && initialActivation ? { initialActivation } : {}) } })
              }}>
              {roles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <div className="flex gap-1">
            <button type="button" className={buttonClass} aria-label={`Edit physics body ${layerName}`} aria-pressed={active}
              onClick={() => setBodyId(active ? null : body.layerId)}>Edit</button>
            <button type="button" className={buttonClass} aria-label={`Remove physics body ${layerName}`}
              onClick={() => onEdit({ kind: 'remove', layerId: body.layerId })}>Remove</button>
          </div>
          {active && layer && getRigidBodyCollider(layer) === body.collider && <div className="col-span-2">
            <PhysicsBodySettings body={body} layer={layer} pixelsPerMeter={pixelsPerMeter}
              onChange={updated => onEdit({ kind: 'update', body: updated })} />
          </div>}
          {!layer || getRigidBodyCollider(layer) !== body.collider
            ? <div className="col-span-2"><PhysicsInlineNotice tone="warning">
              {layer ? 'This layer no longer has supported rigid-body geometry.' : 'This source layer is missing.'}
            </PhysicsInlineNotice></div> : null}
        </li>
      })}
    </ul> : <PhysicsInlineNotice>No bodies in this Physics Scene.</PhysicsInlineNotice>}
    <div className="grid gap-2">
      <label className={labelClass}>Layer to add
        <select aria-label="Layer to add as physics body" className={inputClass} value={candidate?.id ?? ''}
          onChange={event => setPickId(event.target.value)}>
          <option value="">Choose a layer</option>
          {candidates.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
        </select>
      </label>
      {!candidates.length ? <p className="text-gray-400">Add a root rectangle, circle or image with positive uniform scale.</p> : null}
      <div className="flex items-end gap-2">
        <label className={`${labelClass} flex-1`}>Body role
          <select aria-label="New physics body role" className={inputClass} value={role}
            onChange={event => setRole(event.target.value as PhysicsWorldBody['motionType'])}>
            {roles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="button" className={buttonClass} disabled={!candidate} onClick={() => {
          if (candidate) {
            onEdit({ kind: 'add', layerId: candidate.id, motionType: role })
            setPickId(null)
          }
        }}>Add Body</button>
      </div>
    </div>
  </PhysicsFieldset>
}
