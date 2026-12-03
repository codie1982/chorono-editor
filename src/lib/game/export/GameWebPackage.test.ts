import { expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import type { GameProjectSourceV1, Level } from '../types'
import { acquireGameWebPackage, gameLevelClosure } from './GameWebPackage'
import { DEFAULT_GAME_SETTINGS } from '../setup/gameSettings'

const bridge: Level = {
  id: 'bridge', name: 'Bridge', width: 128, height: 128, spawns: [{ id: 'arrival', name: 'Arrival', x: 40, y: 30 }], exits: [],
  entities: [{ id: 'walker', name: 'Walker', transform: { x: 20, y: 20, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'controller', type: 'player2d', speed: 60 }, { id: 'shape', type: 'boxCollider2d', width: 8, height: 8 }] }],
}
const square: Level = { ...bridge, id: 'square', name: 'Square', exits: [{ id: 'route', entityId: 'walker', levelId: 'bridge', spawnId: 'arrival' }] }
const game: GameProjectSourceV1 = {
  version: 1, games: [{ id: 'valley', name: 'Valley Gate', levelIds: ['square', 'bridge'], entryLevelId: 'square' }],
  levels: [square, bridge], definitions: [],
}

it('pins a closed, relative static package and verifies the exact manifest digests', async () => {
  const code = 'console.log("Export fixture runtime")'
  const fetcher = vi.fn(async () => new Response(code))
  const output = await acquireGameWebPackage(game, 'square', new Map(), { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    expect(Object.keys(files)).toEqual(['index.html', 'manifest.json', 'game.json', 'game.js'])
    expect(output.filename).toBe('Valley-Gate.chorono-game.zip')
    const decoder = new TextDecoder()
    const manifest = JSON.parse(decoder.decode(files['manifest.json']))
    const sri = async (input: Uint8Array) => 'sha256-' + btoa(String.fromCharCode(...Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(input))))))
    expect(manifest.contentIntegrity).toBe(await sri(files['game.json']))
    expect(manifest.runtimeIntegrity).toBe(await sri(files['game.js']))
    expect(decoder.decode(files['index.html'])).toContain(`src="./game.js" integrity="${manifest.runtimeIntegrity}"`)
    const parsed = JSON.parse(decoder.decode(files['game.json']))
    expect(parsed.project.levels.map((level: Level) => level.id)).toEqual(['square', 'bridge'])
  } finally { output.lease.release() }
})

it('rejects a broken spawn ahead of bundle loading and traverses cycles once', async () => {
  const fetcher = vi.fn<typeof fetch>()
  const broken = { ...game, levels: [square, { ...bridge, spawns: [] }] }
  await expect(acquireGameWebPackage(broken, 'square', new Map(), { fetch: fetcher })).rejects.toThrow('missing destination spawn')
  expect(fetcher).not.toHaveBeenCalled()
  const cycle = { ...game, levels: [square, { ...bridge, exits: [{ id: 'return', entityId: 'walker', levelId: 'square', spawnId: 'arrival' }] }] }
  expect(gameLevelClosure(cycle, 'square').map(level => level.id)).toEqual(['square', 'bridge'])
})

it('packages the named game from its saved entry with its authored display', async () => {
  const display = { width: 120, height: 240, scaling: 'integer' } as const
  const configured: GameProjectSourceV1 = {
    ...game,
    games: [...game.games, { ...game.games[0], id: 'second', entryLevelId: 'bridge',
      settings: { ...DEFAULT_GAME_SETTINGS, editorStartupLevelId: 'square', display } }],
  }
  const output = await acquireGameWebPackage(configured, { gameId: 'second' }, new Map(), { fetch: async () => new Response('runtime') })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.id).toBe('second')
    expect(content.entryLevelId).toBe('bridge')
    expect(content.project.levels.map((level: Level) => level.id)).toEqual(['bridge'])
    expect(content.project.games[0].settings.display).toEqual(display)
    expect(configured.games[1].settings?.editorStartupLevelId).toBe('square')
  } finally { output.lease.release() }
})
