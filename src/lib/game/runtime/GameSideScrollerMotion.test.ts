import { describe, expect, it, vi } from 'vitest'
import type { GameBehaviorGraph } from '../behavior'
import { gameBehaviorReferenceEngine } from '../behavior/engine'
import type { GameComponent, GameProjectSourceV1, Level, SceneEntity } from '../types'
import { createGameLevelSession } from './createGameLevelSession'
import { GameSession } from './GameSession'
import { GameWorldAnimations } from './GameWorldAnimations'

/** Use resolved unit-scale geometry so every expected contact can be computed from its faces. */
function entity(id: string, x: number, y: number, components: readonly GameComponent[]): SceneEntity {
  return { id, name: id, transform: { x, y, rotation: 0, scaleX: 1, scaleY: 1 }, components }
}

/** The default test launch rises 3 units on takeoff and gravity adds 1 unit/tick to speed. */
function player(x = 20, y = 29, settings: Partial<Extract<GameComponent, { type: 'player2d' }>> = {}): SceneEntity {
  return entity('player', x, y, [
    { id: 'body', type: 'boxCollider2d', width: 2, height: 2 },
    { ...settings, id: 'controls', type: 'player2d', speed: settings.speed ?? 60, jumpSpeed: settings.jumpSpeed ?? 180 },
  ])
}

/** Create center-authored static boxes. */
function solid(id: string, x: number, y: number, width: number, height: number): SceneEntity {
  return entity(id, x, y, [{ id: 'solid', type: 'boxCollider2d', width, height }])
}

/** A broad floor has top Y 30. The test player's half-height places its resting center at Y 29. */
function floor(): SceneEntity { return solid('floor', 50, 31, 98, 2) }

/** A 60 Hz level fixture in XY units with configurable controller parameters. */
function level(...entities: SceneEntity[]): Level {
  return { id: 'side-qa', name: 'Side test', width: 100, height: 100, entities, spawns: [], exits: [],
    physics2d: { kind: 'side-scroller', gravityY: 3600, maxFallSpeed: 920 } }
}

describe('Side Scroller GameSession', () => {
  it('seeds the exact ground face, launches once on a keyboard edge, and lands at a full tick endpoint', () => {
    const source = level(player(), floor())
    const saved = structuredClone(source)
    const session = new GameSession(source)
    const initial = session.frame
    expect(initial.actors[0]).toMatchObject({ y: 29, grounded: true, velocity: { x: 0, y: 0 } })
    expect(initial.actors[1]).not.toHaveProperty('grounded')
    session.input.press('Space')
    expect(Array.from({ length: 8 }, () => {
      session.input.press('Space', true)
      const motion = session.step().actors[0]
      return [motion.y, motion.grounded, motion.velocity?.y]
    })).toEqual([
      [26, false, -180], [24, false, -120], [23, false, -60], [23, false, 0],
      [24, false, 60], [26, false, 120], [29, true, 180], [29, true, 0],
    ])
    session.stop()
    expect(session.frame).toBe(initial)
    expect(source).toEqual(saved)
  })

  it.each([180, 18000])('clears upward speed when a jump at %d units/s meets a ceiling', jumpSpeed => {
    const session = new GameSession(level(player(20, 29, { jumpSpeed }), floor(), solid('ceiling', 20, 24.5, 8, 1)))
    session.input.pressJump()
    expect(session.step().actors[0]).toMatchObject({ y: 26, grounded: false, velocity: { y: -180 } })
    expect(session.step().actors[0]).toMatchObject({ y: 27, grounded: false, velocity: { y: 60 } })
  })

  it('stays grounded when a ceiling blocks takeoff before any motion', () => {
    const session = new GameSession(level(player(), floor(), solid('ceiling', 20, 27.5, 8, 1)))
    session.input.pressJump()
    expect(session.step().actors[0]).toMatchObject({ y: 29, grounded: true, velocity: { y: 0 } })
  })

  it('slides vertically while jumping into a thin wall and reports only realized horizontal speed', () => {
    const session = new GameSession(level(player(20, 29, { speed: 240 }), floor(), solid('wall', 23.5, 20, 1, 20)))
    session.input.press('ArrowRight')
    session.input.press('ArrowUp')
    session.input.pressJump()
    expect(session.step().actors[0]).toMatchObject({ x: 22, y: 26, grounded: false, velocity: { x: 120, y: -180 } })
    expect(session.step().actors[0]).toMatchObject({ x: 22, y: 24, grounded: false, velocity: { x: 0, y: -120 } })
  })

  it('sweeps a fast fall to a thin floor and samples only the realized path through sensors', () => {
    const source = level(player(20, 26), solid('thin-floor', 20, 30.125, 8, .25),
      entity('before', 20, 27.5, [{ id: 'sense', type: 'trigger2d', width: 8, height: .25, priority: 0 }]),
      entity('behind', 20, 34, [{ id: 'sense', type: 'trigger2d', width: 8, height: .25, priority: 0 }]))
    const session = new GameSession({ ...source, physics2d: { kind: 'side-scroller', gravityY: 32768, maxFallSpeed: 920 } })
    const frame = session.step()
    expect(frame.actors[0]).toMatchObject({ y: 29, grounded: true })
    expect(frame.events.map(event => [event.type, event.targetId])).toEqual([['enter', 'before'], ['exit', 'before']])
  })

  it('clamps acceleration to the authored maximum fall speed', () => {
    const session = new GameSession({ ...level(player(20, 5)), physics2d: { kind: 'side-scroller', gravityY: 32768, maxFallSpeed: 120 } })
    expect(session.step().actors[0]).toMatchObject({ y: 7, grounded: false, velocity: { y: 120 } })
    expect(session.step().actors[0]).toMatchObject({ y: 9, grounded: false, velocity: { y: 120 } })
  })

  it('does not seed ground for a near-miss or for a sensor touching the feet', () => {
    const near = new GameSession(level(player(20, 28.999), floor()))
    expect(near.frame.actors[0].grounded).toBe(false)
    expect(near.step().actors[0]).toMatchObject({ y: 29, grounded: true })
    const sensor = entity('sensor', 50, 31, [{ id: 'sense', type: 'trigger2d', width: 98, height: 2, priority: 0 }])
    const ignored = new GameSession(level(player(), sensor))
    expect(ignored.frame.actors[0].grounded).toBe(false)
    expect(ignored.step().actors[0]).toMatchObject({ y: 30, grounded: false })
  })

  it.each([{ eligible: true, wait: 0, y: 26 }, { eligible: false, wait: 1, y: 32 }])(
    'applies a one-tick coyote window after zero horizontal overlap ($eligible)', ({ wait, y }) => {
      const session = new GameSession(level(player(13, 29, { speed: 120, coyoteTicks: 1 }), solid('ledge', 10, 31, 8, 2)))
      session.input.press('KeyD')
      expect(session.step().actors[0]).toMatchObject({ x: 15, y: 29, grounded: false })
      session.input.release('KeyD')
      for (let i = 0; i < wait; i++) session.step()
      session.input.pressJump()
      expect(session.step().actors[0]).toMatchObject({ x: 15, y, grounded: false })
    })

  it('consumes the ground lease on launch so a second midair edge cannot jump again', () => {
    const session = new GameSession(level(player(20, 29, { coyoteTicks: 6, jumpBufferTicks: 0 }), floor()))
    session.input.press('Space')
    expect(session.step().actors[0].y).toBe(26)
    session.input.release('Space')
    session.input.press('Space')
    expect(session.step().actors[0].y).toBe(24)
  })

  it.each(['launch', 'blur', 'pause', 'disabled'])('retains a landing-tick buffer only when it is still armed (%s)', mode => {
    const session = new GameSession(level(player(20, 27, { jumpBufferTicks: mode === 'disabled' ? 0 : 1 }), floor()))
    session.input.pressJump()
    expect(session.step().actors[0]).toMatchObject({ y: 28, grounded: false })
    if (mode === 'blur') session.input.clear()
    if (mode === 'pause') { session.play(); session.pause() }
    expect(session.step().actors[0]).toMatchObject({ y: 29, grounded: true })
    expect(session.step().actors[0]).toMatchObject({ y: mode === 'launch' ? 26 : 29, grounded: mode !== 'launch' })
  })

  it('re-evaluates enabled colliders on the next tick after a behavior removes the supporting floor', () => {
    const surface = floor()
    surface.components = [...surface.components, { id: 'switch', type: 'trigger2d', width: 8, height: 10, priority: 0 }]
    const graph: GameBehaviorGraph = { id: 'drop', name: 'Drop', version: 1, entries: { enter: 'disable' },
      nodes: [{ id: 'disable', type: 'setCollider', enabled: false }] }
    const session = new GameSession(level(player(50), surface), { graphs: [graph], bindings: [{ entityId: surface.id, graphId: graph.id }] },
      { engine: gameBehaviorReferenceEngine })
    expect(session.frame.actors[0].grounded).toBe(true)
    const removed = session.step()
    expect(removed.actors[0].grounded).toBe(true)
    expect(removed.actors[1].collider).toBeUndefined()
    expect(session.step().actors[0]).toMatchObject({ y: 30, grounded: false })
  })

  it('resolves the actual spawn support and starts respawn with fresh movement and buffered edges', () => {
    const start = { ...level(player(12, 19), floor()), spawns: [{ id: 'floor-spawn', name: 'Floor spawn', x: 20, y: 29 }] }
    const source: GameProjectSourceV1 = { version: 1, games: [], definitions: [], levels: [start] }
    const before = structuredClone(source)
    const session = createGameLevelSession(source, start.id, { spawnId: 'floor-spawn' })
    expect(session.frame.actors[0]).toMatchObject({ x: 20, y: 29, grounded: true })
    session.input.pressJump()
    session.step()
    session.input.pressJump()
    const respawn = createGameLevelSession(source, start.id, { spawnId: 'floor-spawn' })
    expect(respawn.step().actors[0]).toMatchObject({ x: 20, y: 29, grounded: true, velocity: { x: 0, y: 0 } })
    expect(source).toEqual(before)
    session.stop()
    respawn.stop()
  })

  it.each([30, 60, 120])('resolves equal poses at matching ticks under %d Hz presentation', rate => {
    const animations = new GameWorldAnimations(new Map())
    const samples = vi.spyOn(animations, 'sample')
    const session = new GameSession(level(player(10), floor()), undefined, undefined, { animations })
    session.play()
    session.input.press('KeyD')
    session.input.pressJump()
    for (let i = 0; i < rate; i++) session.advance(1000 / rate)
    const lift = [29, 26, 24, 23, 23, 24, 26]
    expect(samples.mock.calls.map(([tick, [actor]]) => [tick, actor.x, actor.y, actor.grounded]))
      .toEqual(Array.from({ length: 61 }, (_, tick) => [tick, 10 + tick, lift[tick] ?? 29, tick === 0 || tick >= 7]))
    expect(session.frame).toMatchObject({ tick: 60, droppedMs: 0, actors: [{ x: 70, y: 29, grounded: true }, {}] })
  })
})
