import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { emptyScene, newTimeline } from '@/lib/defaults'
import { motionGamePortAddress } from '@/lib/animation/gameInterface'
import type { GameFrame } from '@/lib/game/runtime'
import { DEFAULT_GAME_SETTINGS } from '@/lib/game/setup/gameSettings'
import { resolveGameLevelHud } from '@/lib/game/ui-screen/hudComposition'
import { resolveGameUiScreenButtons } from '@/lib/game/ui-screen/interaction'
import type { GameHudCompositionLink } from '@/lib/game/ui-screen/types'
import type { ChronoScene } from '@/lib/types'
import { useLiveGameHud } from './useLiveGameHud'

it('adopts compatible HUD art on the same world, preserves bindings and rejects a broken port until repaired', () => {
  const scene = emptyScene()
  scene.composition = { ...scene.composition, width: 640, height: 360 }
  const timeline = newTimeline()
  scene.timelines = [{ ...timeline, segments: [{ id: 'flash', name: 'Flash', startMs: 0, endMs: 50 }] }]
  scene.parameters = [{ id: 'charge', name: 'Charge', type: 'number', defaultValue: 0 }]
  scene.gameInterface = { version: 1, values: [{ id: 'charge', type: 'number' }],
    events: [{ id: 'pulse', name: 'Pulse', kind: 'segment', timelineId: timeline.id, segmentId: 'flash' }],
    commands: [{ id: 'menu', name: 'Menu', x: 8, y: 8, width: 40, height: 40 }],
  }
  const link: GameHudCompositionLink = { compositionId: 'art',
    dataBindings: [{ parameterId: 'charge', fieldId: 'amount', publishedType: 'number' }],
    eventBindings: [{ portId: 'pulse', source: 'visualCode' }],
    commandBindings: [{ portId: 'menu', action: 'pause' }],
  }
  const settings = { ...DEFAULT_GAME_SETTINGS, hudComposition: link,
    data: [{ id: 'amount', name: 'Amount', type: 'number', defaultValue: 0 }] as const }
  const actorArt = emptyScene()
  const pinned = new Map([['art', scene], ['actor-art', actorArt]])
  const ids = new Set(pinned.keys())
  const resolve = (id: string, sources: ReadonlyMap<string, ChronoScene>) =>
    resolveGameLevelHud({ id }, settings, [], sources)
  const priorSignal = { kind: 'hudSignal', entityId: 'player', portId: motionGamePortAddress('art', 'pulse'), tick: 11 } as const
  const frame: GameFrame = { tick: 12, width: 640, height: 360, profile: '2d', actors: [], previousActors: [],
    alpha: 1, droppedMs: 0, events: [], behaviorEvents: [], data: { amount: 35 }, hudSignals: [priorSignal], hudWorld: {} }
  const candidate: ChronoScene = { ...scene, parameters: [{ ...scene.parameters[0], name: 'New charge' }],
    gameInterface: { ...scene.gameInterface, commands: [{ ...scene.gameInterface.commands[0], x: 96, name: 'Open menu' }] } }
  const bad: ChronoScene = { ...candidate, gameInterface: { ...candidate.gameInterface!, events: [] } }
  const previousSources = new Map([['art', candidate], ['actor-art', emptyScene()]])
  let result: ReturnType<typeof useLiveGameHud>
  let tree: ReactTestRenderer
  function Probe({ live }: { live: ReadonlyMap<string, ChronoScene> }) {
    result = useLiveGameHud({ levelId: 'test-level', frame, resolve, fallback: {}, pinned, live, motionSourceIds: ids })
    return null
  }
  act(() => { tree = create(<Probe live={pinned} />) })
  try {
    expect(result!.sources).toBe(pinned)
    act(() => tree.update(<Probe live={previousSources} />))
    expect(result!.sources.get('art')).toBe(candidate)
    expect(result!.sources.get('actor-art')).toBe(actorArt)
    expect(result!.previousSignals).toBe(frame.hudSignals)
    const working = result!.hud.screen
    expect(working?.elements[0]).toMatchObject(link)
    expect(resolveGameUiScreenButtons(working!)).toMatchObject([{ bounds: { x: 96 },
      element: { action: 'pause', hudCommandId: motionGamePortAddress('art', 'menu') } }])
    act(() => tree.update(<Probe live={new Map([['art', bad]])} />))
    expect(result!.notice).toMatchObject({ error: true, message: expect.stringContaining('Event input pulse') })
    expect(result!.hud.screen).toBe(working)
    expect(result!.sources.get('art')).toBe(candidate)
    act(() => tree.update(<Probe live={pinned} />))
    expect(result!.sources).toBe(pinned)
    expect(result!.notice?.error).toBeUndefined()
    expect(frame.data).toEqual({ amount: 35 })
    expect(frame.tick).toBe(12)
  } finally { act(() => tree.unmount()) }
})
