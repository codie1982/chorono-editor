import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { motionGamePortAddress } from '../../animation/gameInterface'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { GameHudInput } from '../runtime/GameHudInput'
import { resolveGameHudForRun } from './hudComposition'
import { resolveGameLevelHud } from './hudComposition'
import { resolveGameUiScreenButtons } from './interaction'
import { DEFAULT_GAME_SETTINGS } from '../setup/gameSettings'
import { createGameUiScreen } from './authoring'
import type { GameHudCompositionLink } from './types'

it('selects the Level override ahead of direct Game artwork and diagnoses a missing override', () => {
  const screen = createGameUiScreen('level-hud', 'Level HUD', 'hud')
  const settings = { ...DEFAULT_GAME_SETTINGS, hudComposition: { compositionId: 'art' } }
  const sources = new Map([['art', emptyScene()]])
  expect(resolveGameLevelHud({ id: 'vault', hudScreenId: screen.id }, settings, [screen], sources))
    .toMatchObject({ screen, authoredScreenId: screen.id })
  expect(resolveGameLevelHud({ id: 'bridge' }, settings, [screen], sources).screen?.id).toBe('linked-hud')
  expect(() => resolveGameLevelHud({ id: 'vault', hudScreenId: 'missing' }, settings, [screen], sources))
    .toThrow(/Level vault · HUD: .*missing/)
})

it('reopens published Motion ports by identity and clips HUD command bounds using the same device fit', () => {
  const scene = emptyScene()
  const display = { width: 640, height: 360, scaling: 'fit' } as const
  scene.composition = { ...scene.composition, ...display }
  scene.parameters = [{ id: 'text', name: 'Old label', type: 'string', defaultValue: 'Ready' }]
  scene.gameInterface = { version: 1, values: [{ id: 'text', type: 'string' }], events: [],
    commands: [{ id: 'open', name: 'Status', x: -32, y: 32, width: 96, height: 48 }] }
  const opened = parseSceneJson(JSON.stringify(scene), true)
  opened.parameters[0].name = 'New label'
  const link: GameHudCompositionLink = { compositionId: 'art',
    dataBindings: [{ fieldId: 'status', parameterId: 'text', publishedType: 'string' }],
    commandBindings: [{ portId: 'open', action: 'hudCommand' }],
  }
  const settings = { display, data: [{ id: 'status', name: 'Status', type: 'string', defaultValue: 'Ready' }] as const,
    hudComposition: link }
  const sources = new Map([['art', opened]])
  const hud = resolveGameHudForRun(settings, undefined, sources)!
  expect(resolveGameUiScreenButtons(hud, { width: 320, height: 500 })).toMatchObject([
    { element: { hudCommandId: motionGamePortAddress('art', 'open'), accessibleName: 'Status' }, bounds: { x: 0, y: 176, width: 32, height: 24 } },
  ])
  opened.gameInterface = { ...opened.gameInterface!, values: [] }
  expect(() => resolveGameHudForRun(settings, undefined, sources)).toThrow(/Published value input text is missing/)
})

it('keeps distinct HUD pulses ordered, rejects replay of cleared inputs and suppresses unchanged-value notifications', () => {
  const input = new GameHudInput()
  const select = motionGamePortAddress('art', 'select')
  const rollback = motionGamePortAddress('art', 'replay')
  expect(input.enqueue(motionGamePortAddress('art', 'pause'), 0)).toBe(true)
  expect(input.take(1)).toEqual([])
  expect(input.enqueue(select, 1)).toBe(true)
  expect(input.take(1)).toEqual([select])
  expect(input.take(1, [rollback])).toEqual([rollback])
  const first = { kind: 'hudSignal', tick: 2, entityId: 'player', portId: motionGamePortAddress('art', 'notice') } as const
  const updated = { kind: 'gameData', tick: 2, entityId: 'player', fieldId: 'label', value: 'New' } as const
  const second = { ...first }
  input.publish([{ ...updated, value: 'Old' }, first, updated, updated, second], 0, { label: 'Old' })
  expect(input.snapshot).toEqual([first, updated, second])
  expect(input.snapshot?.[0]).not.toBe(input.snapshot?.[2])
  input.clear()
  expect(input.snapshot).toBeUndefined()
})
