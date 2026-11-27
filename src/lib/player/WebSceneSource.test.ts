import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyScene } from '../defaults'
import { clipAcceptanceScene } from '../model3d/__tests__/clipAcceptanceScene'
import { fetchPlaybackScene } from './WebSceneSource'

afterEach(() => vi.unstubAllGlobals())

describe('hosted portable scene input', () => {
  it('loads the versioned runtime package and resolves its relative dependencies', async () => {
    const runtime = emptyScene()
    runtime.assets.push({ id: 'still', name: 'Still', type: 'image', url: 'still.png' })
    const response = new Response(JSON.stringify({ version: '1.0', runtime, warnings: [] }))
    Object.defineProperty(response, 'url', { value: 'https://example.com/project/runtime.json' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))

    const scene = await fetchPlaybackScene('https://example.com/runtime.json')

    expect(scene.assets[0].url).toBe('https://example.com/project/still.png')
    expect(scene.composition).toEqual(runtime.composition)
  })

  it('explains an unrecognized package version', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ version: '2.0', runtime: emptyScene() }))))
    await expect(fetchPlaybackScene('https://example.com/runtime.json')).rejects.toThrow('Unsupported runtime package version')
  })

  it('keeps embedded GLB and private clips, resolving relative assets from the final response', async () => {
    const source = clipAcceptanceScene()
    source.assets.push({ id: 'relative-image', name: 'Image', type: 'image', url: '../still.png' })
    const response = new Response(JSON.stringify(source))
    Object.defineProperty(response, 'url', { value: 'https://example.com/moved/projects/scene.json' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))

    const loaded = await fetchPlaybackScene('https://example.com/scene.json')

    expect(loaded.layers).toEqual(source.layers)
    expect(loaded.assets[0]).toEqual(source.assets[0])
    expect(loaded.assets[1].url).toBe('https://example.com/moved/still.png')
  })

  it('rejects oversized responses before parsing', async () => {
    const response = new Response(JSON.stringify(emptyScene()), { headers: { 'content-length': String(64 * 1024 ** 2 + 1) } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    await expect(fetchPlaybackScene('https://example.com/scene.json')).rejects.toThrow(/byte limit/)
  })

  it.each([
    [{ version: 9, features: ['web-player-json'] }, /playback contract/],
    [{ version: 1, features: ['future-renderer'] }, /0\.2\.0 does not support: future-renderer/],
  ])('rejects a future playback requirement %j', async (playbackRequirements, error) => {
    const response = new Response(JSON.stringify({ ...emptyScene(), playbackRequirements }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    await expect(fetchPlaybackScene('https://example.com/scene.json')).rejects.toThrow(error)
  })
})
