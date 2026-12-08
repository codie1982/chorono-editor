import { expect, it } from 'vitest'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { createGameLevelEntrySession, createGameLevelSession } from './createGameLevelSession'

const actor: SceneEntity = {
  id: 'actor', name: 'Actor', components: [],
  transform: { x: 16, y: 20, rotation: 0, scaleX: 1, scaleY: 1 },
}
const level: Level = {
  id: 'entry', name: 'Entry', width: 100, height: 100,
  entities: [actor],
  spawns: [{ id: 'first', name: 'Start', x: 60, y: 40 }, { id: 'second', name: 'Other', x: 75, y: 65 }],
  exits: [],
}
const source: GameProjectSourceV1 = {
  version: 1, games: [{ id: 'game', name: 'Game', levelIds: [level.id], entryLevelId: level.id }],
  levels: [level], definitions: [],
}

it('starts a playerless saved entry at its authored poses even with a legacy unused spawn', () => {
  const { session, spawnId } = createGameLevelEntrySession(source, level.id)
  expect(spawnId).toBeUndefined()
  expect(session.frame.actors).toMatchObject([{ id: actor.id, x: 16, y: 20, isPlayer: false }])
  expect(session.step().tick).toBe(1)
  session.stop()
  expect(() => createGameLevelSession(source, level.id, { spawnId: 'first' })).toThrow('No player for spawn Start in Entry.')
})

it('uses the first spawn for a player inherited from a shared definition without moving the saved actor', () => {
  const playerDefinition = {
    id: 'walker', name: 'Walker', revision: 1,
    components: [
      { id: 'controller', type: 'player2d', speed: 60 },
      { id: 'shape', type: 'boxCollider2d', width: 8, height: 8 },
    ] as const,
  }
  const entered = { ...source, definitions: [playerDefinition], levels: [
    { ...level, entities: [{ ...actor, definitionId: playerDefinition.id }] },
  ] }
  const { session, spawnId } = createGameLevelEntrySession(entered, level.id)
  expect(spawnId).toBe('first')
  expect(session.frame.actors).toMatchObject([{ id: actor.id, x: 60, y: 40, isPlayer: true }])
  session.stop()
  expect(entered.levels[0].entities[0].transform).toEqual(actor.transform)
  expect(() => createGameLevelSession(entered, level.id, { spawnId: 'missing' })).toThrow('Missing spawn missing in Entry.')
  const positional = createGameLevelSession(entered, level.id)
  expect(positional.frame.actors).toMatchObject([{ id: actor.id, x: 16, y: 20 }])
  positional.stop()
})
