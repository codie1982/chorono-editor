import { expect, it } from 'vitest'
import type { SceneEntity } from './types'
import { createGameCollisionPreview, defaultGameCollisionSweep, sweepGameCollisionPreview,
  type GameCollisionPreviewShape } from './collisionPreview'

const actor: SceneEntity = {
  id: 'actor', name: 'Actor', transform: { x: 42, y: 48, rotation: 0, scaleX: 1, scaleY: 1 }, components: [],
}
const box: GameCollisionPreviewShape = { id: 'box', type: 'boxCollider2d', width: 2, height: 6 }
const sensor: GameCollisionPreviewShape = { id: 'sensor', type: 'trigger2d', width: 2, height: 4, priority: 1 }
const sweep = { from: { x: -10, y: 0 }, to: { x: 10, y: 0 }, width: 2, height: 2 }

it('draws saved and draft geometry in world units using the same mirrored Actor origin', () => {
  const transformed: SceneEntity = {
    ...actor, transform: { ...actor.transform, scaleX: -2, scaleY: 3 },
    components: [{ id: 'art', type: 'shape2d', kind: 'polygon', width: 24, height: 10, color: '#abcd12' }],
  }
  const saved = createGameCollisionPreview(transformed, [box], { width: 70, height: 70 })
  const draft = createGameCollisionPreview(transformed, [{ ...box, width: 10, height: 8 }])
  expect(saved.origin).toEqual({ x: 42, y: 48 })
  expect(draft.origin).toEqual(saved.origin)
  expect(saved.shapes[0].bounds).toMatchObject({ x: -2, y: -9, width: 4, height: 18 })
  expect(draft.shapes[0].bounds).toMatchObject({ x: -10, y: -12, width: 20, height: 24 })
  expect(saved.visual).toMatchObject({ local: { width: 24, height: 10 }, world: { x: -24, y: -15, width: 48, height: 30 }, shape: { kind: 'polygon' } })
  expect(defaultGameCollisionSweep(draft)).toMatchObject({ from: { x: -40, y: 0 }, to: { x: 40, y: 0 } })
})

it('shows the rotated composition design frame while rejecting non-world-aligned physics', () => {
  const rotated = { ...actor, transform: { ...actor.transform, rotation: 90 } }
  const state = createGameCollisionPreview(rotated, [box], { width: 20, height: 88 })
  expect(state.visual?.world.width).toBeCloseTo(88)
  expect(state.visual?.world.height).toBeCloseTo(20)
  expect(state.shapes).toEqual([])
  expect(state.issues[0]).toContain('Rotated boxes')
  expect(sweepGameCollisionPreview(state, sweep)).toMatchObject({ status: 'unavailable' })
})

it('sweeps the accepted path and only reports sensor edges that the runtime can reach', () => {
  const passage = sweepGameCollisionPreview(createGameCollisionPreview(actor, [sensor]), sweep)
  expect(passage).toMatchObject({ status: 'clear', position: sweep.to, events: [
    { type: 'enter', targetId: 'sensor' }, { type: 'exit', targetId: 'sensor' },
  ] })
  const blocked = sweepGameCollisionPreview(createGameCollisionPreview(actor, [box, sensor]), sweep)
  expect(blocked).toMatchObject({ status: 'blocked', position: { x: -2, y: 0 }, events: [] })
  const blockedInsideSensor = sweepGameCollisionPreview(createGameCollisionPreview(actor, [box, { ...sensor, width: 8 }]), sweep)
  expect(blockedInsideSensor).toMatchObject({ status: 'blocked', events: [{ type: 'enter', targetId: 'sensor' }] })
  expect(sweepGameCollisionPreview(createGameCollisionPreview(actor, [box]), { ...sweep, from: { x: 0, y: 0 } }))
    .toMatchObject({ status: 'unavailable', issue: 'The probe starts inside the solid Box.' })
})
