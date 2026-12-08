import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { createGameCodeComponent } from '@/lib/game/behavior/authoring'
import { compileGameCodeComponent } from '@/lib/game/behavior/codeCompiler'
import type { GameBehaviorGraph } from '@/lib/game/behavior/types'
import { initHistory } from '@/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '@/lib/editor/session/GameWorkspace'
import { assignGameObjectDefinition, unpackGameObjectDefinition } from '@/lib/game/componentAuthoring'
import { describeLevelIssues, reparentGameEntity, resolveLevelEntities } from '@/lib/game/project'
import { createGameLevelSession } from '@/lib/game/runtime/createGameLevelSession'
import { createGameEntryFlow } from '@/lib/game/setup/gameEntryFlow'
import type { EntityDefinition, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { assertGameProject } from '@/lib/game/validation'
import { duplicateGameLevel, duplicateGameObject } from './cloneGameRecords'
import { createGameEntity, createGameLevel, createGameStarterLevel, deleteGameEntity, deleteGameLevel, deleteGameSpawn, relinkGameActorEmitter } from './gameAuthoring'

function entity(id: string, x: number, y: number, parentId?: string): SceneEntity {
  return { id, name: id, ...(parentId ? { parentId } : {}), components: [],
    transform: { x, y, rotation: 0, scaleX: 1, scaleY: 1 } }
}

const first: Level = {
  id: 'a', name: 'Courtyard', width: 100, height: 100,
  entities: [entity('dial', 10, 10), entity('door', 20, 0, 'dial')],
  spawns: [{ id: 'west', name: 'West', x: 2, y: 5 }],
  exits: [{ id: 'loop', entityId: 'door', levelId: 'a', spawnId: 'west' }],
  behaviors: [{ entityId: 'door', graphId: 'door-graph', switchId: 'dial', exitId: 'loop' }],
}

it('authors a Side Scroller template with the player and Start spawn exactly on editable ground', () => {
  const level = createGameStarterLevel(0, { name: 'Motion', template: 'side-scroller', display: { width: 960, height: 540, scaling: 'fit' } })
  const [player, ground] = level.entities
  const playerBox = player.components.find(component => component.type === 'boxCollider2d')!
  const groundBox = ground.components.find(component => component.type === 'boxCollider2d')!
  expect(level.physics2d).toEqual({ kind: 'side-scroller', gravityY: 980, maxFallSpeed: 920 })
  expect(ground.components.find(component => component.type === 'shape2d')).toMatchObject({ width: groundBox.width, height: groundBox.height })
  expect(player.transform).toMatchObject({ x: level.spawns[0].x, y: level.spawns[0].y })
  expect(player.transform.y + playerBox.height / 2).toBe(ground.transform.y - groundBox.height / 2)
  expect(player.transform.x).toBeGreaterThan(ground.transform.x - groundBox.width / 2)
  expect(player.transform.x).toBeLessThan(ground.transform.x + groundBox.width / 2)
})
const other: Level = {
  ...first,
  id: 'b', name: 'Bridge', entities: [entity('arrival', 15, 15)], spawns: [],
  exits: [{ id: 'return', entityId: 'arrival', levelId: 'a', spawnId: 'west' }], behaviors: [],
}
const project: GameProjectSourceV1 = {
  version: 1, levels: [first, other], definitions: [],
  games: [{ id: 'game', name: 'Game', levelIds: ['a', 'b'], entryLevelId: 'a' }],
  behaviorGraphs: [{
    id: 'door-graph', name: 'Gate', version: 1, entries: { enter: 'lock' }, nodes: [
      { id: 'lock', type: 'branchSwitch', switchId: 'dial', ifTrue: 'exit' },
      { id: 'exit', type: 'requestLevel', exitId: 'loop' },
    ],
  }],
}

it('rebinds Actor literals on each copied Level while preserving the shared Code Component', () => {
  const text = `function onEnter() {
    if (game.parameter("input") === "target") game.setParameter("output", "target");
  }`
  const graph = compileGameCodeComponent(createGameCodeComponent('code', 'Select target'), text)
  let source: GameProjectSourceV1 = { ...project, behaviorGraphs: [graph], definitions: [{
    id: 'selectable', name: 'Selectable', revision: 1, components: [], parameters: { version: 1, fields: [
      { id: 'current', name: 'Current', exposed: true, type: 'actor', defaultValue: null },
      { id: 'selection', name: 'Selection', exposed: true, writable: true, type: 'actor', defaultValue: null },
    ] },
  }], levels: [{
    ...first, spawns: [], exits: [], entities: [
      { ...entity('listener', 50, 50), definitionId: 'selectable',
        parameterInputs: [{ id: 'current', kind: 'value', value: 'target' }],
        components: [{ id: 'sensor', type: 'trigger2d', width: 20, height: 20, priority: 0 }] },
      createGameEntity(first, 'player', { x: 50, y: 50 }),
      entity('target', 80, 80),
    ], behaviors: [{ entityId: 'listener', graphId: graph.id, parameterBindings: [
      { id: 'input', parameterId: 'current' }, { id: 'output', parameterId: 'selection' },
    ] }],
  }, other] }
  let nextLevel = first.id
  for (let i = 0; i < 2; i++) {
    const copied = duplicateGameLevel(source, nextLevel)
    source = copied.source
    nextLevel = copied.levelId
    assertGameProject(source)
    const level = source.levels.find(item => item.id === nextLevel)!
    const target = level.entities.find(item => item.name === 'target')!
    expect(target.id).not.toBe('target')
    expect(source.behaviorGraphs).toEqual([graph])
    expect(level.behaviors?.[0].parameterActorRemaps).toEqual([{ id: 'target', actorId: target.id }])
    const session = createGameLevelSession(source, level.id)
    try {
      expect(session.step().behaviorEvents).toContainEqual({
        kind: 'parameter', tick: 1, entityId: level.behaviors![0].entityId, parameterId: 'selection', value: target.id,
      })
    } finally { session.stop() }
  }
})

it('remaps explicit IK reads in a copied Level and keeps Graph Actor reads relative', () => {
  const graph: GameBehaviorGraph = { id: 'door-graph', name: 'Read chain', version: 2, entries: {}, nodes: [], dataLinks: [],
    dataNodes: [
      { id: 'pose', type: 'ikTipPosition', actorId: 'dial', chainId: 'upper-joint' },
      { id: 'reach', type: 'ikTargetDistance', chainId: 'upper-joint' },
    ] }
  const copy = duplicateGameLevel({ ...project, behaviorGraphs: [graph] }, first.id)
  const level = copy.source.levels.find(item => item.id === copy.levelId)!
  const duplicated = copy.source.behaviorGraphs?.find(item => item.id === level.behaviors?.[0].graphId)
  expect(duplicated?.id).not.toBe(graph.id)
  expect(duplicated?.dataNodes).toEqual([
    { ...graph.dataNodes[0], actorId: level.entities.find(item => item.name === 'dial')?.id },
    graph.dataNodes[1],
  ])
  expect(copy.source.behaviorGraphs?.[0]).toBe(graph)
})

it('places a linked emitter at its drop point and accepts the requested layer from the source picker', () => {
  const composition = { id: 'effects', name: 'Embers', emitters: [{ id: 'embers', name: 'Embers' }, { id: 'sparks', name: 'Sparks' }] }
  const dropped = createGameEntity(first, composition, { x: 15, y: 25 })
  expect(dropped.transform).toMatchObject({ x: 15, y: 25 })
  expect(dropped.components).toMatchObject([{ type: 'visual2d', compositionId: 'effects', emitterLayerId: 'embers' }])
  expect(createGameEntity(first, { ...composition, emitterLayerId: 'sparks' }).components[0]).toMatchObject({ emitterLayerId: 'sparks' })
  expect(() => createGameEntity(first, { ...composition, emitterLayerId: 'stale' })).toThrow('Choose an available emitter layer.')
})

it('repairs an inherited emitter with an Actor override and retains the shared definition', () => {
  const visual = { id: 'visual', type: 'visual2d', compositionId: 'old-effects', emitterLayerId: 'embers' } as const
  const definition = { id: 'effects', name: 'Effects', revision: 1, components: [visual] }
  const actor = { ...first.entities[0], definitionId: definition.id }
  const source = { ...project, definitions: [definition], levels: [{ ...first, entities: [actor, first.entities[1]] }, other] }
  const previous = { actorId: actor.id, compositionId: visual.compositionId, emitterLayerId: visual.emitterLayerId }
  const next = { compositionId: 'effects', emitterLayerId: 'sparks' }
  const relinked = relinkGameActorEmitter(source, first.id, previous, next)
  expect(relinked.definitions[0].components[0]).toBe(visual)
  expect(relinked.levels[0].entities[0].components[0]).toMatchObject(next)
  expect(relinked.levels[0].entities[0].components[0].id).not.toBe(visual.id)
  expect(relinked.levels[0].entities[0].transform).toBe(actor.transform)
  expect(relinked.levels[0].entities[1]).toBe(first.entities[1])
  expect(() => relinkGameActorEmitter(relinked, first.id, previous, next)).toThrow('The Particle Emitter link changed.')
})

it('duplicates attached objects, internal graph references and local routes in a single undo entry', () => {
  const original = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Fixture', () => project))
  const changed = dispatchGameCommand(original, makeGameCommand('Duplicate object', source => duplicateGameObject(source!, first.id, 'dial').source))
  const level = changed.gameWorkspace!.present!.levels[0]
  const [, , dial, door] = level.entities
  const copiedRoute = level.exits[1]
  const copiedBinding = level.behaviors![1]
  const copiedGraph = changed.gameWorkspace!.present!.behaviorGraphs!.find(item => item.id === copiedBinding.graphId)
  expect(door.parentId).toBe(dial.id)
  expect(dial.id).not.toBe('dial')
  expect(copiedBinding).toMatchObject({ entityId: door.id, switchId: dial.id, exitId: copiedRoute.id })
  expect(copiedRoute).toMatchObject({ entityId: door.id, levelId: first.id, spawnId: 'west' })
  expect(copiedGraph?.nodes).toMatchObject([{ switchId: dial.id }, { exitId: copiedRoute.id }])
  expect(changed.gameWorkspace!.past).toHaveLength(original.gameWorkspace!.past.length + 1)
  expect(stepGameHistory(changed, 'undo').gameWorkspace!.present).toEqual(project)
  expect(stepGameHistory(stepGameHistory(changed, 'undo'), 'redo').gameWorkspace!.present).toEqual(changed.gameWorkspace!.present)
})

it('duplicates a level and its internal spawn link without changing external incoming references', () => {
  const camera2d = { id: 'camera', name: 'Courtyard view', x: 50, y: 50, viewHeight: 90, follow: {
    targetId: 'walker', deadZone: { x: 12, y: 8 }, smoothingSeconds: 0.5, bounds: { kind: 'level' as const },
  } }
  const walker = { ...entity('walker', 50, 50), components: [
    { id: 'body', type: 'boxCollider2d' as const, width: 6, height: 6 }, { id: 'move', type: 'player2d' as const, speed: 60 },
  ] }
  const copy = duplicateGameLevel({ ...project, levels: [{ ...first, camera2d, entities: [...first.entities, walker] }, other] }, first.id)
  const clone = copy.source.levels[2]
  expect(clone.id).toBe(copy.levelId)
  expect(clone.exits[0]).toMatchObject({ entityId: clone.entities[1].id, levelId: clone.id, spawnId: clone.spawns[0].id })
  expect(clone.camera2d?.id).not.toBe(camera2d.id)
  const copiedWalker = clone.entities.find(actor => actor.components.some(component => component.type === 'player2d'))!
  expect(clone.camera2d).toMatchObject({ x: 50, y: 50, viewHeight: 90,
    follow: { ...camera2d.follow, targetId: copiedWalker.id } })
  expect(copiedWalker.id).not.toBe(walker.id)
  expect(copy.source.levels[1]).toBe(other)
  expect(copy.source.games[0].levelIds).toEqual(['a', 'b', clone.id])
})

it('assigns, clones, deletes and unpacks a linked assembly through normal scene commands', () => {
  const definition: EntityDefinition = { id: 'assembly', name: 'Assembly', revision: 1, components: [],
    assembly: { version: 1, members: [entity('leaf', 20, 0), entity('handle', 8, 0, 'leaf')] } }
  const initial = { ...project, definitions: [definition], levels: [{ ...first, entities: [entity('root', 20, 20), entity('outside', 70, 70)],
    exits: [], behaviors: [] }, other] }
  let id = 0
  const next = () => `allocated-${++id}`
  const placed = assignGameObjectDefinition(initial, 'a', 'root', definition.id, next)
  expect(() => assertGameProject(placed)).not.toThrow()
  const [root, outside, leaf, handle] = placed.levels[0].entities
  expect(root).toMatchObject({ id: 'root', definitionId: definition.id })
  expect(outside).toBe(initial.levels[0].entities[1])
  expect(handle).toMatchObject({ parentId: leaf.id, assemblyMember: { rootId: root.id, memberId: 'handle' } })
  expect(() => reparentGameEntity(placed.levels[0], handle.id)).toThrow(/Object Workshop/)
  expect(() => deleteGameEntity(placed.levels[0], leaf.id)).toThrow(/Object Workshop/)

  const copy = duplicateGameObject(placed, 'a', root.id)
  const copiedMembers = copy.source.levels[0].entities.filter(item => item.assemblyMember?.rootId === copy.entityId)
  expect(copiedMembers.map(item => item.assemblyMember?.memberId)).toEqual(['leaf', 'handle'])
  expect(copiedMembers[1].parentId).toBe(copiedMembers[0].id)
  expect(copiedMembers[0].id).not.toBe(leaf.id)
  expect(() => assertGameProject(copy.source)).not.toThrow()
  expect(() => assertGameProject(duplicateGameLevel(placed, 'a').source)).not.toThrow()

  const attached = reparentGameEntity(placed.levels[0], outside.id, handle.id)
  const removed = deleteGameEntity(attached, root.id)
  expect(removed.entities).toEqual([outside])
  const unpacked = unpackGameObjectDefinition(placed, 'a', root.id, definition, next)
  expect(() => assertGameProject(unpacked)).not.toThrow()
  expect(unpacked.levels[0].entities.map(item => item.id)).toEqual([root.id, outside.id, leaf.id, handle.id])
  expect(unpacked.levels[0].entities.every(item => !item.assemblyMember && !item.definitionId)).toBe(true)
  expect(unpacked.levels[0].entities[3].parentId).toBe(leaf.id)
})

it('requires an explicit EntryFlow repair before deleting its current target', () => {
  const game = { ...project.games[0], entryFlow: createGameEntryFlow('game', 'a') }
  const source = { ...project, games: [game] }
  expect(() => deleteGameLevel(source, 'a')).toThrow(/Choose another runtime entry/)
  expect(deleteGameLevel(source, 'b').games[0].entryFlow).toBe(game.entryFlow)
})

it('deletes a parent while keeping attached children in world space and retains repairable incoming links', () => {
  const next = deleteGameEntity(first, 'dial')
  expect(next.entities[0].parentId).toBeUndefined()
  expect(resolveLevelEntities(project, next).entities[0].transform.x).toBe(30)
  expect(next.entities[0].id).toBe('door')
  const levelDeleted = deleteGameLevel(project, 'a')
  expect(levelDeleted.games[0].entryLevelId).toBe('b')
  expect(describeLevelIssues(levelDeleted, other)).toContain('Exit return: missing destination spawn.')
  const spawnDeleted = { ...project, levels: [deleteGameSpawn(first, 'west'), other] }
  expect(spawnDeleted.levels[1].exits[0]).toBe(other.exits[0])
  expect(describeLevelIssues(spawnDeleted, other)).toContain('Exit return: missing destination spawn.')
})

it('rejects an unrepresentable child detach without changing the authored records', () => {
  const level = { ...first, entities: [
    { ...first.entities[0], transform: { ...first.entities[0].transform, scaleX: 2 } },
    { ...first.entities[1], transform: { ...first.entities[1].transform, rotation: 45 } },
  ] }
  const before = structuredClone(level)
  expect(() => deleteGameEntity(level, 'dial')).toThrow(/requires shear/)
  expect(level).toEqual(before)
})

it('creates an empty named object or a registered player with its required collider', () => {
  expect(createGameEntity(first, 'empty', { x: 30, y: 25 }, ' Test prop ')).toMatchObject({
    name: 'Test prop', transform: { x: 30, y: 25 }, components: [],
  })
  expect(createGameEntity(first, 'player').components).toMatchObject([
    { type: 'boxCollider2d', width: 32, height: 32 }, { type: 'player2d', speed: 210 },
  ])
})

it('creates a spawnless level for Blank 2D and keeps the ordinary Start spawn policy', () => {
  const blank = createGameLevel(0, undefined, { startSpawn: false, design: { width: 9, height: 16 } })
  expect(blank).toMatchObject({ name: 'Level 1', entities: [], spawns: [], exits: [],
    camera2d: { name: 'Game Camera', x: 480, y: 270 } })
  expect(blank.camera2d?.viewHeight).toBeCloseTo(960 * 16 / 9)
  expect(createGameEntity(blank, 'player').transform).toMatchObject({ x: blank.width / 2, y: blank.height / 2 })

  const ordinary = createGameLevel(1, ' Courtyard ')
  expect(ordinary).toMatchObject({ name: 'Courtyard', entities: [], spawns: [{ name: 'Start', x: 160, y: 270 }] })
  expect(createGameEntity(ordinary, 'player').transform).toMatchObject({ x: 160, y: 270 })
})
