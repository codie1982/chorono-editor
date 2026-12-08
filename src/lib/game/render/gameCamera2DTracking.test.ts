import { expect, it } from 'vitest'
import type { GameCamera2D, GameCamera2DFollow } from '../types'
import { assertGameProject } from '../validation'
import { createGameCamera2DFollow, gameCamera2DWorldCorners } from './gameCamera2D'
import { GameCamera2DTracker } from './gameCamera2DTracking'

const world = { width: 2400, height: 1200 }
const design = { width: 640, height: 360 }
const camera = { id: 'camera', name: 'Follow Camera', x: 640, y: 400, viewHeight: 360 }

/** Build an admitted tracking fixture without depending on the runtime actor. */
function followed(overrides: Partial<GameCamera2DFollow> = {}): GameCamera2D & { follow: GameCamera2DFollow } {
  return { ...camera, follow: { ...createGameCamera2DFollow('player'), deadZone: { x: 80, y: 40 }, ...overrides } }
}

it('holds the dead zone, reaches x=820 after movement and caps x=2080 at the level border', () => {
  const tracker = new GameCamera2DTracker(world, design, followed())
  const start = tracker.initial({ x: 640, y: 400 })
  expect(start).toEqual(camera)
  expect(tracker.advance(start, { x: 720, y: 360 })).toBe(start)
  const first = tracker.advance(start, { x: 900, y: 400 })
  expect(first).toEqual({ ...camera, x: 820 })
  const edge = tracker.advance(first, { x: 2300, y: 400 })
  expect(edge).toEqual({ ...camera, x: 2080 })
  expect(tracker.advance(edge, { x: 2340, y: 400 })).toBe(edge)
  expect(tracker.advance(edge, { x: 10, y: 400 }).x).toBe(320)
})

it('snaps after a spawn cut and uses the recorded portrait camera width for bounds', () => {
  const designPortrait = { width: 360, height: 640 }
  const tracker = new GameCamera2DTracker(world, designPortrait, followed({ smoothingSeconds: 1 }))
  const cut = tracker.initial({ x: 900, y: 400 })
  expect(cut).toEqual({ ...camera, x: 820 })
  const farCut = tracker.initial({ x: 2395, y: 400 })
  // 360 projected height × 9/16 yields 202.5 width and 101.25 half-width.
  expect(farCut).toEqual({ ...camera, x: 2298.75 })
})

it('centers only the oversized axis of a custom zone and can opt out of all bounds', () => {
  const zone = { kind: 'custom', x: 200, y: 100, width: 1200, height: 240 } as const
  const tracker = new GameCamera2DTracker(world, design, followed({ bounds: zone }))
  const start = tracker.initial({ x: 450, y: 220 })
  expect(start).toEqual({ ...camera, x: 530, y: 220 })
  expect(tracker.advance(start, { x: 1500, y: 600 })).toEqual({ ...camera, x: 1080, y: 220 })
  expect(tracker.advance(start, { x: 10, y: 40 })).toEqual({ ...camera, x: 520, y: 220 })
  const free = new GameCamera2DTracker(world, design, followed({ bounds: { kind: 'unbounded' } }))
  expect(free.initial({ x: -300, y: -120 })).toEqual({ ...camera, x: -220, y: -80 })
})

it('applies a one-second time constant as sixty equal exponential steps and pins authored values', () => {
  const authored = { ...camera, follow: { targetId: 'player', deadZone: { x: 80, y: 40 }, smoothingSeconds: 1,
    bounds: { kind: 'level' as const } } }
  const tracker = new GameCamera2DTracker(world, design, authored)
  authored.x = 1200
  authored.follow.deadZone.x = 0
  authored.follow.smoothingSeconds = 0
  let pose = tracker.initial({ x: 640, y: 400 })
  const target = { x: 900, y: 400 }
  const first = tracker.advance(pose, target)
  expect(first.x).toBeCloseTo(820 - 180 * Math.exp(-1 / 60), 10)
  for (let tick = 0; tick < 60; tick++) {
    const next = tracker.advance(pose, target)
    expect(next.x).toBeGreaterThan(pose.x)
    expect(next.x).toBeLessThan(820)
    pose = next
  }
  expect(pose.x).toBeCloseTo(820 - 180 / Math.E, 10)
  expect(pose.y).toBe(400)
})

it('evaluates dead zone in 2.5D projected units and clamps the inverse camera footprint in XY', () => {
  const iso = { ...world, profile: '2.5d' as const }
  const tracker = new GameCamera2DTracker(iso, design, followed())
  const start = tracker.initial({ x: 640, y: 400 })
  const first = tracker.advance(start, { x: 800, y: 440 })
  // Projected center (240,520) gains (40,60) when the target (360,620)
  // exceeds ±(80,40). Its inverse XY center is (720,440).
  expect(first).toEqual({ ...camera, x: 720, y: 440 })
  const edge = tracker.advance(first, { x: 2350, y: 1190 })
  // Inverse-projected half extents on both axes are 640/4 + 360/2 = 340.
  expect(edge).toEqual({ ...camera, x: 2060, y: 860 })
  expect(gameCamera2DWorldCorners(iso, design, edge)).toEqual([
    { x: 1720, y: 840 }, { x: 2040, y: 520 }, { x: 2400, y: 880 }, { x: 2080, y: 1200 },
  ])
})

/** Supply the portable edit source, including dangling target references. */
function projectWithFollow(follow: unknown): unknown {
  return { version: 1, games: [], definitions: [], levels: [{ id: 'workshop', name: 'Workshop', ...world,
    entities: [], spawns: [], exits: [], camera2d: { ...camera, follow } }] }
}

it('roundtrips follow settings while leaving missing target and custom-zone repair to their owning boundary', () => {
  const settings = followed({ bounds: { kind: 'custom', x: -5, y: -5, width: 320, height: 240 } }).follow
  const reopened: unknown = JSON.parse(JSON.stringify(projectWithFollow(settings)))
  assertGameProject(reopened)
  expect(reopened.levels[0].camera2d?.follow).toEqual(settings)
  expect(() => assertGameProject(projectWithFollow(undefined))).not.toThrow()
})

it.each([
  ['targetId', { targetId: '' }],
  ['deadZone', { deadZone: { x: -1, y: 0 } }],
  ['deadZone', { deadZone: { x: 0, y: 1_000_001 } }],
  ['smoothingSeconds', { smoothingSeconds: 3.01 }],
  ['bounds', { bounds: { kind: 'viewport' } }],
  ['bounds', { bounds: { kind: 'custom', x: 0, y: 0, width: 0, height: 10 } }],
] as const)('reports invalid %s at its camera source path', (path, patch) => {
  const source = projectWithFollow({ ...createGameCamera2DFollow('player'), ...patch })
  expect(() => assertGameProject(source)).toThrow(`Invalid Camera2D follow in level workshop at camera2d.follow.${path}.`)
})
