import { expect, it } from 'vitest'
import type { EntityDefinition, GameProjectSourceV1, GameVisual2D, SceneEntity } from './types'
import { gameVisualLinkUses, relinkGameVisuals } from './gameVisualLinks'
import { assertGameProject } from './validation'
import { placeGameAssembly } from './assembly'
import { expandGameSetupFlow, type GameSetupFlow } from './parameters/setupFlow'

it('repairs one missing texture across local, inherited, and assembly visuals with independent footprints', () => {
  const visual = (width: number, compositionId: string) => ({
    id: 'visual', type: 'visual2d', compositionId, sprite: { assetId: 'old', width, height: 20 },
  }) as const
  const actor = (id: string, x: number): SceneEntity => ({
    id, name: id, transform: { x, y: 16, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'box', type: 'boxCollider2d', width: x, height: 20 },
      { id: 'trigger', type: 'trigger2d', height: x, width: 50, priority: x }],
  })
  const inherited = { ...actor('Left', 20), definitionId: 'shared' }
  const independent = actor('Right', 90)
  const placedMember = { ...actor('part', 32), parentId: 'Left', assemblyMember: { rootId: 'Left', memberId: 'member' },
    components: [visual(20, 'img_b')] }
  const definition: EntityDefinition = { id: 'shared', name: 'Shared', revision: 1, components: [visual(40, 'img_a')],
    assembly: { version: 1, members: [{ ...actor('member', 32), components: [visual(20, 'img_b')] }] } }
  const source: GameProjectSourceV1 = { version: 1, games: [], definitions: [definition], levels: [{
    id: 'level', name: 'Level', width: 200, height: 80, spawns: [], exits: [],
    entities: [inherited, { ...independent, components: [visual(30, 'img_c'), ...independent.components] }, placedMember],
  }] }
  const previous = { kind: 'sprite', assetId: 'old' } as const
  expect(gameVisualLinkUses(source)).toEqual([{ name: 'Shared', link: previous, actors: 3 }])
  const next = relinkGameVisuals(source, previous, { kind: 'sprite', assetId: 'new' })
  expect(next.levels[0].entities[0]).toBe(inherited)
  const [right] = next.levels[0].entities.slice(1)
  expect(right.transform).toBe(independent.transform)
  expect(right.components.slice(1)).toEqual(independent.components)
  expect(right.components[1]).toBe(independent.components[0])
  expect(next.definitions[0].revision).toBe(2)
  const linked = [next.definitions[0].components[0], next.definitions[0].assembly!.members[0].components[0], right.components[0]] as GameVisual2D[]
  expect(linked.map(link => [link.compositionId, link.sprite])).toEqual([
    ['img_a', { assetId: 'new', width: 40, height: 20 }], ['img_b', { assetId: 'new', width: 20, height: 20 }],
    ['img_c', { assetId: 'new', width: 30, height: 20 }],
  ])
  expect((definition.components[0] as GameVisual2D).sprite?.assetId).toBe('old')
  expect(() => assertGameProject(next)).not.toThrow()
  expect(() => relinkGameVisuals(next, previous, { kind: 'sprite', assetId: 'another' })).toThrow(/changed/)
})

it('changes a deleted 2D layer address without changing the Actor pose or component ID', () => {
  const visual = { id: 'linked', type: 'visual2d', compositionId: 'old', sourceLayerId: 'lost' } as const
  const actor: SceneEntity = { id: 'actor', name: 'Actor', transform: { x: 10, y: 20, rotation: 0, scaleX: 1, scaleY: 1 }, components: [visual] }
  const project: GameProjectSourceV1 = { version: 1, games: [], definitions: [], levels: [{
    id: 'level', name: 'Level', width: 100, height: 100, entities: [actor], exits: [], spawns: [],
  }] }
  const next = relinkGameVisuals(project, { kind: 'layer', compositionId: 'old', layerId: 'lost' },
    { kind: 'layer', compositionId: 'new', layerId: 'found' })
  expect(next.levels[0].entities[0]).toEqual({ ...actor, components: [{ ...visual, compositionId: 'new', sourceLayerId: 'found' }] })
  expect(() => relinkGameVisuals(project, { kind: 'layer', compositionId: 'old', layerId: 'lost' },
    { kind: 'sprite', assetId: 'image' })).toThrow(/compatible/)
})

it('repairs a Setup Flow visual both before placement and in all of its materialized records', () => {
  const transform = { x: 32, y: 28, rotation: 0, scaleX: 1, scaleY: 1 }
  const flow: GameSetupFlow = { id: 'flow', version: 1, revision: 1, name: 'Reusable visual', parameters: { version: 1, fields: [] },
    members: [{ id: 'part', name: 'Part', transform, components: [
      { id: 'visual', type: 'visual2d', compositionId: 'old' },
      { id: 'collider', type: 'boxCollider2d', width: 12, height: 8 },
    ] }] }
  const template: GameProjectSourceV1 = { version: 1, games: [], levels: [], definitions: [], setupFlows: [flow] }
  const previous = { kind: 'composition', compositionId: 'old' } as const
  const replacement = { kind: 'composition', compositionId: 'new' } as const
  expect(gameVisualLinkUses(template)).toEqual([{ name: 'Reusable visual / Part', link: previous, actors: 0 }])
  expect(relinkGameVisuals(template, previous, replacement).setupFlows?.[0].revision).toBe(2)
  let serial = 0
  const project = placeGameAssembly({ ...template, definitions: [{
    id: 'definition', name: 'Object', revision: 1, components: [], setupFlow: { flowId: 'flow', inputs: [] },
    assembly: expandGameSetupFlow({ version: 1, members: [] }, flow),
  }], levels: [{ id: 'level', name: 'Level', width: 100, height: 100, entities: [], exits: [], spawns: [] }] }, 'level',
  { id: 'root', name: 'Root', definitionId: 'definition', transform, components: [] }, () => `allocated-${++serial}`)
  const before = project.levels[0].entities[1]
  const repaired = relinkGameVisuals(project, previous, replacement)
  assertGameProject(repaired)
  const after = repaired.levels[0].entities[1]
  expect(gameVisualLinkUses(repaired)).toEqual([{ name: 'Part', link: replacement, actors: 1 }])
  expect(after).toEqual({ ...before, components: [
    { ...before.components[0], compositionId: 'new' }, before.components[1],
  ] })
  expect(repaired.definitions[0].assembly?.members[0].components[0]).toMatchObject({ compositionId: 'new' })
  expect(repaired.setupFlows?.[0].members[0].components[0]).toMatchObject({ compositionId: 'new' })
})
