import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { initHistory } from '@/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '@/lib/editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '@/lib/editor/session/SessionProject'
import { editGameComponents } from '../componentAuthoring'
import { resolveLevelEntities } from '../project'
import { createGameLevelSession } from '../runtime/createGameLevelSession'
import type { GameAssemblyMember, GameProjectSourceV1 } from '../types'
import { setGameParameterInput } from './authoring'
import { gameGeneratedMemberId } from './setupFlow'
import { applyGameWorkshopSetup, createGameSetupFlow, updateGameSetupFlow } from './setupFlowAuthoring'
import type { GameParameterSchema } from './types'

const origin = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }
const members: GameAssemblyMember[] = [
  { id: 'platform', name: 'Platform', transform: origin, components: [] },
  { id: 'sensor', name: 'Sensor', transform: { ...origin, x: 12 }, parentId: 'platform', components: [] },
]
const inputs: GameParameterSchema = { version: 1, fields: [
  { id: 'span', name: 'Span', type: 'number', unit: 'design units', defaultValue: 96, exposed: true },
], setup: [
  { id: 'shape', memberId: 'platform', field: 'shape2d.width', parameterId: 'span' },
  { id: 'box', memberId: 'platform', field: 'boxCollider2d.width', parameterId: 'span' },
  { id: 'trigger', memberId: 'sensor', field: 'trigger2d.width', parameterId: 'span' },
  { id: 'layout', memberId: 'platform', field: 'transform.y', parameterId: 'span' },
] }

/** Attach one independently published asset to different Object Definitions. */
function reusableSetup() {
  let serial = 0
  const nextId = () => `placed-${++serial}`
  const blank: GameProjectSourceV1 = { version: 1, games: [], definitions: ['alpha', 'beta'].map(id => ({
    id, name: id, revision: 1, components: [], parameters: { version: 1, fields: [
      { id: `${id}-width`, name: 'Width', type: 'number', unit: 'design units', defaultValue: 100, exposed: true },
    ] },
  })), levels: [{
    id: 'test', name: 'Test Level', width: 800, height: 600, spawns: [], exits: [],
    entities: ['alpha', 'beta'].map((id, index) => ({
      id: `${id}-actor`, name: id, definitionId: id, transform: { ...origin, x: 100 + index * 350 }, components: [],
    })),
  }] }
  let source = createGameSetupFlow(blank, 'flow', 'Module generator', 'game/scripts')
  source = updateGameSetupFlow(source, source.setupFlows![0], members, inputs, nextId)
  for (const id of ['alpha', 'beta']) {
    source = applyGameWorkshopSetup(source, id, 1, { version: 1, members: [] }, undefined,
      { flowId: 'flow', inputs: [{ id: 'span', parameterId: `${id}-width` }] }, nextId)
  }
  source = setGameParameterInput(source, 'test', 'beta-actor', 'beta-width', { id: 'beta-width', kind: 'value', value: 160 })
  return { source, nextId }
}

it('publishes a reusable hierarchy, updates linked definitions, and preserves scoped instance IDs and overrides', () => {
  const { source, nextId } = reusableSetup()
  const before = source.levels[0]
  const beta = before.entities.find(actor => actor.assemblyMember?.rootId === 'beta-actor'
    && actor.assemblyMember.memberId === gameGeneratedMemberId('flow', 'platform'))!
  const first = resolveLevelEntities(source, before)
  expect(first.entities.filter(actor => actor.assemblyMember).map(actor => [actor.transform.x, actor.transform.y,
    actor.components.map(component => 'width' in component ? component.width : null)])).toEqual([
    [100, 100, [100, 100]], [112, 100, [100]], [450, 160, [160, 160]], [462, 160, [160]],
  ])
  const local = { ...source, levels: [{ ...before, entities: before.entities.map(actor => actor.id === beta.id
    ? { ...actor, transform: { ...actor.transform, y: 180 }, components: actor.components.map(component =>
      component.type === 'boxCollider2d' ? { ...component, width: 135 } : component) } : actor) }] }
  const history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Setup Flow actors', () => local))
  const edited = dispatchGameCommand(history, makeGameCommand('Edit Setup Flow', current => updateGameSetupFlow(current!,
    current!.setupFlows![0], [...members, { id: 'trim', name: 'Trim', parentId: 'platform', transform: origin, components: [] }],
    inputs, nextId)))
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(edited, 'reusable-setup')))).history
  expect(reopened.gameWorkspace!.present).toEqual(edited.gameWorkspace!.present)
  const undo = stepGameHistory(reopened, 'undo')
  expect(undo.gameWorkspace!.present).toEqual(local)
  const next = stepGameHistory(undo, 'redo').gameWorkspace!.present!
  expect(next.levels[0].entities).toHaveLength(8)
  expect(next.definitions.map(definition => definition.revision)).toEqual([3, 3])
  const resolvedBeta = resolveLevelEntities(next, next.levels[0]).entities.find(actor => actor.id === beta.id)
  expect(resolvedBeta?.transform.y).toBe(180)
  expect(resolvedBeta?.components.find(component => component.type === 'boxCollider2d')).toMatchObject({ width: 135 })
  expect(next.levels[0].entities.find(actor => actor.id === beta.id)?.assemblyMember).toEqual(beta.assemblyMember)
})

it('retains every instance and refuses a recipe update that removes a referenced output', () => {
  const { source, nextId } = reusableSetup()
  const level = source.levels[0]
  const target = level.entities.find(actor => actor.assemblyMember?.memberId === gameGeneratedMemberId('flow', 'sensor'))!
  const current = { ...source, levels: [{ ...level, entities: [...level.entities,
    { id: 'attachment', name: 'Dependent object', parentId: target.id, transform: origin, components: [] }],
  }] }
  expect(() => updateGameSetupFlow(current, current.setupFlows![0], members.slice(0, 1),
    { ...inputs, setup: inputs.setup?.filter(rule => rule.memberId !== 'sensor') }, nextId)).toThrow(/Dependent object/)
  expect(current.setupFlows![0].members.map(member => member.id)).toEqual(['platform', 'sensor'])
  expect(current.levels[0].entities.find(actor => actor.id === 'attachment')?.parentId).toBe(target.id)
})

it('keeps a removed generated collider absent in Scene and Play after a Setup Flow update', () => {
  const { source, nextId } = reusableSetup()
  const level = source.levels[0]
  const outputId = gameGeneratedMemberId('flow', 'platform')
  const alpha = level.entities.find(actor => actor.assemblyMember?.rootId === 'alpha-actor'
    && actor.assemblyMember.memberId === outputId)!
  const beta = level.entities.find(actor => actor.assemblyMember?.rootId === 'beta-actor'
    && actor.assemblyMember.memberId === outputId)!
  const removed = editGameComponents(source, level.id, alpha.id, { kind: 'remove', role: 'boxCollider2d' })
  const updated = updateGameSetupFlow(removed, removed.setupFlows![0], members.map(member => ({ ...member, name: member.name + ' 2' })),
    inputs, nextId)
  const scene = resolveLevelEntities(updated, updated.levels[0])
  expect(scene.entities.find(actor => actor.id === alpha.id)?.components.map(component => component.type)).toEqual(['shape2d'])
  const session = createGameLevelSession(updated, level.id)
  try {
    expect(session.frame.actors.find(actor => actor.id === alpha.id)?.collider).toBeUndefined()
    expect(session.frame.actors.find(actor => actor.id === beta.id)?.collider?.width).toBe(160)
  } finally { session.stop() }
})
