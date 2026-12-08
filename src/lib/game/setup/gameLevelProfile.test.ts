import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import { createGameLevelSession } from '../runtime'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { assertGameProject } from '../validation'
import { planGameLevelProfile, resolveGameLevelProfile } from './gameLevelProfile'

const player: SceneEntity = {
  id: 'player', name: 'Player', transform: { x: 32, y: 24, rotation: 0, scaleX: 1, scaleY: 1 },
  components: [{ id: 'playerBox', type: 'boxCollider2d', width: 8, height: 8 }, { id: 'controller', type: 'player2d', speed: 120 }],
}
const fixtureLevel: Level = {
  id: 'room', name: 'Room', width: 256, height: 128, entities: [player], spawns: [], exits: [],
  camera2d: { id: 'camera', name: 'Game Camera', x: 64, y: 48, viewHeight: 320 },
}
const fixture: GameProjectSourceV1 = { version: 1, games: [], definitions: [], levels: [fixtureLevel] }

it('switches a Level atomically while preserving its world poses and portable history', () => {
  expect(resolveGameLevelProfile(fixtureLevel)).toBe('2d')
  expect(planGameLevelProfile(fixture, fixtureLevel.id, '2d')).toBe(fixture)
  const legacy = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Create Room', () => fixture))
  const changed = dispatchGameCommand(legacy, makeGameCommand('Change to 2.5D', source => planGameLevelProfile(source!, fixtureLevel.id, '2.5d')))
  const persisted = changed.gameWorkspace!.present!.levels[0]
  expect(persisted).toEqual({ ...fixtureLevel, profile: '2.5d' })
  expect(persisted.entities).toBe(fixtureLevel.entities)
  expect(persisted.camera2d).toBe(fixtureLevel.camera2d)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(changed, 'project')))).history
  expect(reopened.gameWorkspace?.present?.levels[0]).toEqual(persisted)
  expect(stepGameHistory(reopened, 'undo').gameWorkspace?.present?.levels[0]).toEqual(fixtureLevel)

  const original = createGameLevelSession(fixture, fixtureLevel.id)
  const projected = createGameLevelSession(reopened.gameWorkspace!.present!, fixtureLevel.id)
  original.input.press('KeyD')
  projected.input.press('KeyD')
  const first = original.step()
  const next = projected.step()
  expect(first.profile).toBe('2d')
  expect(next.profile).toBe('2.5d')
  expect(next.actors[0]).toMatchObject({ x: 34, y: 24 })
  expect(next).toEqual({ ...first, profile: '2.5d' })
  original.stop()
  projected.stop()
})

it('rejects unsupported profiles, rotated colliders and missing linked visuals before publishing a Level', () => {
  expect(() => planGameLevelProfile(fixture, fixtureLevel.id, '3d')).toThrow('3D Game rendering and physics')
  expect(() => assertGameProject({ ...fixture, levels: [{ ...fixtureLevel, profile: '3d' }] })).toThrow('level room at profile')
  const rotated = { ...player, transform: { ...player.transform, rotation: 45 } }
  const rotatedLevel = { ...fixtureLevel, entities: [rotated] }
  expect(() => planGameLevelProfile({ ...fixture, levels: [rotatedLevel] }, fixtureLevel.id, '2.5d')).toThrow('Rotated boxes')
  const linked: SceneEntity = { ...player, components: [...player.components, { id: 'visual', type: 'visual2d', compositionId: 'missing' }] }
  const linkedLevel = { ...fixtureLevel, entities: [linked] }
  expect(() => planGameLevelProfile({ ...fixture, levels: [linkedLevel] }, fixtureLevel.id, '2.5d', new Set())).toThrow('Player: missing 2D composition.')
  expect(rotatedLevel).not.toHaveProperty('profile')
  expect(linkedLevel).not.toHaveProperty('profile')
})
