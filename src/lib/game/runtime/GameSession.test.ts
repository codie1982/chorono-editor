import { describe, expect, it } from 'vitest'
import type { GameComponent, Level, SceneEntity } from '../types'
import { GameSession } from '.'

/** Fixture coordinates are resolved Level units. The controller covers 20 units per tick. */
function entity(id: string, x: number, y: number, components: readonly GameComponent[], parentId?: string): SceneEntity {
  return { id, name: id, parentId, transform: { x, y, rotation: 0, scaleX: 1, scaleY: 1 }, components }
}

function player(x = 5, y = 10, speed = 1200) {
  return entity('player', x, y, [
    { id: 'body', type: 'boxCollider2d', width: 2, height: 2 },
    { id: 'controller', type: 'player2d', speed },
  ])
}

function wall(id: string, x: number) {
  return entity(id, x, 50, [{ id: 'body', type: 'boxCollider2d', width: 1, height: 100 }])
}

function trigger(id: string, x: number, priority = 0) {
  return entity(id, x, 10, [{ id: 'sensor', type: 'trigger2d', width: 1, height: 6, priority }])
}

function level(...entities: SceneEntity[]): Level {
  return { id: 'level', name: 'Level', width: 100, height: 100, entities, spawns: [], exits: [] }
}

describe('GameSession preview', () => {
  it.each([30, 60, 120])('simulates identical ticks and distance at %d Hz presentation', rate => {
    const session = new GameSession(level(player(5, 10, 60)))
    session.play()
    session.input.press('KeyD')
    for (let i = 0; i < rate; i++) session.advance(1000 / rate)
    expect(session.frame.tick).toBe(60)
    expect(session.frame.actors[0].x).toBe(65)
    expect(session.frame.droppedMs).toBe(0)
    expect(session.frame.alpha).toBe(0)
  })

  it('bounds catch-up and preserves a fractional remainder for interpolation', () => {
    const session = new GameSession(level())
    session.play()
    expect(session.advance(150)).toMatchObject({ tick: 5, alpha: 0, droppedMs: 4000 / 60 })
    expect(session.advance(250 + 12)).toMatchObject({ tick: 10, alpha: 0, droppedMs: 4000 / 60 + 10000 / 60 + 12 })
    expect(session.advance(8)).toMatchObject({ tick: 10, alpha: .48 })
  })

  it('pauses, steps exactly once and stops without editing or aliasing source positions', () => {
    const source = level(player(), entity('hat', 5, 8, [], 'player'))
    const before = structuredClone(source)
    const session = new GameSession(source)
    const initial = session.frame
    session.play()
    session.input.press('KeyD')
    expect(session.advance(17).actors[0].x).toBe(25)
    session.pause()
    expect(session.advance(5000).tick).toBe(1)
    session.input.press('KeyD')
    const stepped = session.step()
    expect(stepped.tick).toBe(2)
    expect(stepped.actors.map(actor => actor.x)).toEqual([45, 45])
    expect(initial.actors.map(actor => actor.x)).toEqual([5, 5])
    session.stop()
    session.stop()
    expect(session.frame).toBe(initial)
    expect(source).toEqual(before)
  })

  it('sweeps to a thin wall and does not emit a sensor event through it', () => {
    const session = new GameSession(level(player(), wall('wall', 13.5), trigger('behind', 20)))
    session.input.press('KeyD')
    expect(session.step()).toMatchObject({ events: [], actors: [{ x: 12, y: 10, velocity: { x: 420, y: 0 } }, {}, {}] })
    expect(session.step().actors[0]).toMatchObject({ x: 12, y: 10, velocity: { x: 0, y: 0 } })
    session.input.release('KeyD')
    session.input.press('KeyA')
    expect(session.step().actors[0].x).toBe(1)
  })

  it('slides tangentially without granting additional diagonal speed', () => {
    const session = new GameSession(level(player(), wall('wall', 13.5)))
    session.input.press('KeyD')
    session.input.press('KeyS')
    const actor = session.step().actors[0]
    expect(actor.x).toBe(12)
    expect(actor.y).toBeCloseTo(10 + Math.sqrt(200), 9)
    expect(session.step().actors[0].x).toBe(12)
  })

  it('emits enter and exit for a complete sensor crossing in a single tick', () => {
    const session = new GameSession(level(player(), trigger('thin', 13.5)))
    session.input.press('KeyD')
    expect(session.step().events).toEqual([
      { type: 'enter', tick: 1, actorId: 'player', targetId: 'thin' },
      { type: 'exit', tick: 1, actorId: 'player', targetId: 'thin' },
    ])
    expect(session.frame.targetId).toBeUndefined()
  })

  it('keeps a pressed and released interaction edge and chooses a stable final target', () => {
    const session = new GameSession(level(player(), trigger('q', 5, 10), trigger('z', 5), trigger('a', 5, 10)))
    session.input.press('KeyE')
    session.input.press('KeyE')
    session.input.release('KeyE')
    expect(session.step().events.map(event => [event.type, event.targetId])).toEqual([
      ['enter', 'a'], ['enter', 'q'], ['enter', 'z'], ['interact', 'a'],
    ])
    expect(session.step().events).toEqual([])
    expect(session.frame.targetId).toBe('a')
  })

  it('rejects a blocked start or a rotated collision box', () => {
    expect(() => new GameSession(level(player(), wall('wall', 5)))).toThrow(/inside a solid/)
    const rotatedWall = wall('wall', 20)
    rotatedWall.transform.rotation = 15
    expect(() => new GameSession(level(player(), rotatedWall))).toThrow(/rotated boxes/i)
  })
})
