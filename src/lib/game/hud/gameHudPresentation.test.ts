import { expect, it } from 'vitest'
import { GameSession } from '../runtime/GameSession'
import type { Level } from '../types'
import { gameHudHealth, gameHudHealthDisplay, gameHudPanelMetrics, gameHudTimeMs } from './gameHudPresentation'

it('uses the completed player health and suppresses a playerless behavior default', () => {
  const empty: Level = { id: 'level', name: 'Health fixture', width: 240, height: 180, entities: [], spawns: [], exits: [] }
  const behavior = { initialHealth: 85, graphs: [], bindings: [] }
  const playerless = new GameSession(empty, behavior)
  expect(playerless.frame.health).toBe(85)
  expect(gameHudHealth(playerless.frame)).toBeUndefined()
  const withPlayer = new GameSession({ ...empty, entities: [{
    id: 'player', name: 'Player', transform: { x: 100, y: 90, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'movement', type: 'player2d', speed: 60 },
      { id: 'body', type: 'boxCollider2d', width: 16, height: 16 }],
  }] }, behavior)
  expect(gameHudHealth(withPlayer.frame)).toBe(85)
  expect(gameHudHealthDisplay(gameHudHealth(withPlayer.step())!)).toEqual({ value: '85', fraction: 0.85 })
})

it('samples artwork at the camera fraction and fits the authored panel when it shrinks', () => {
  expect(gameHudTimeMs({ tick: 0, alpha: 0 })).toBe(0)
  expect(gameHudTimeMs({ tick: 6, alpha: 0.25 })).toBeCloseTo(87.5)
  expect(gameHudTimeMs({ tick: 6, alpha: 1 })).toBe(100)
  const tiny = gameHudPanelMetrics(8, 6)
  expect(tiny.fontSize).toBeGreaterThan(0)
  expect(tiny.inset * 2 + tiny.fontSize + tiny.barHeight).toBeLessThan(6)
  expect(tiny.inset * 2 + tiny.innerWidth).toBe(8)
})
