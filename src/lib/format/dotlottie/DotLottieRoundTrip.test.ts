import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { acquireDotLottieDownload } from '../../export/dotlottie/DotLottieOutput'
import { acquirePortableScene } from '../../export/portable'
import { ZipWriter } from '../../export/sequence/ZipWriter'
import { resolveLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { importManager, initImportPipeline } from '../../import/initImportPipeline'
import { releaseImportSources } from '../../import/resources/importSources'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import type { ChronoScene } from '../../types'
import { DotLottieArchive } from './DotLottieArchive'

const archive = new DotLottieArchive()
const cases = [
  { version: 1, initial: 'cobalt', selection: 'copper', codec: 'jpeg', extension: 'jpg', fps: 24 },
  { version: 2, initial: 'copper', selection: 'cobalt', codec: 'webp', extension: 'webp', fps: 30 },
] as const

/** Use fixture ZIP bytes through the same File entrypoint as the editor. */
async function fixture(version: number) {
  const name = `linked-images-v${version}.lottie`
  const path = new URL(`../../../../examples/lottie/${name}`, import.meta.url)
  return new File([Uint8Array.from(await readFile(path))], name)
}

/** Sample the moving image's full hierarchy, including its static anchor. */
function position(scene: ChronoScene, timeMs: number) {
  const layer = scene.layers.find(item => item.type === 'image' && item.name.endsWith('moving image'))!
  return resolveLayerWorldMatrix(layer, scene, timeMs, evaluateSceneFrame(scene, timeMs).overrides)
}

beforeAll(initImportPipeline)

describe('editable dotLottie packages', () => {
  it.each(cases)('selects v$version, saves its media and makes an editable v2 round trip', async ({ version, initial, selection, codec, extension, fps }) => {
    const file = await fixture(version)
    const preview = await importManager.preflight(file)
    expect(preview.animationSelection).toMatchObject({ animations: [{ id: 'copper' }, { id: 'cobalt' }], defaultId: initial })
    const defaultImport = await importManager.importFile(file)
    try { expect(defaultImport.layers[0].name).toBe(initial) } finally { releaseImportSources(defaultImport) }

    const imported = await importManager.importFile(file, { dotLottieAnimationId: selection })
    try {
      expect(imported.warnings).toEqual([])
      expect(imported.layers[0].name).toBe(selection)
      expect(imported.timelines[0].lottieSource).toMatchObject({ width: 96, height: 64, frameRate: fps })
      expect(imported.assets).toHaveLength(1)
      const [asset] = imported.assets
      expect(asset).toMatchObject({ name: `${selection}.${extension}`, type: 'image', width: 16, height: 12 })
      expect(imported.layers.filter(layer => layer.image?.assetId === asset.id)).toHaveLength(2)
      const sourceBytes = await (await fetch(asset.url)).arrayBuffer()

      const base = emptyScene(), [command] = imported.commands
      const scene = command.execute(base)
      expect(imported.commands).toHaveLength(1)
      expect(command.undo(scene)).toEqual(base)
      expect(position(scene, 0).e).toBe(17)
      expect(position(scene, 7 / fps * 1000).e).toBe(17)
      expect(position(scene, 14 / fps * 1000).e).toBeCloseTo(45, 6)
      const [timeline] = imported.timelines
      const moving = scene.layers.find(layer => layer.type === 'image' && layer.name.endsWith('moving image'))!
      scene.timelines = scene.timelines.map(item => item.id !== timeline.id ? item : { ...item,
        tracks: item.tracks.map(track => track.target !== `layers.${moving.parentId}.transform.x` ? track : { ...track,
          keyframes: track.keyframes.map((key, index) => index ? key : { ...key, value: 22 }) }) })
      expect(position(scene, 0).e).toBe(22)

      const portable = await acquirePortableScene(scene)
      try {
        expect(portable.value.assets[0].url).toMatch(new RegExp(`^data:image/${codec};base64,`))
        expect(await (await fetch(portable.value.assets[0].url)).arrayBuffer()).toEqual(sourceBytes)
      } finally { portable.release() }

      const download = await acquireDotLottieDownload(scene, { timelineId: timeline.id })
      try {
        expect(download.value.blob.type).toBe('application/zip+dotlottie')
        const exported = new File([download.value.blob], download.value.filename)
        await archive.withContents(exported, async ({ manifest, entries, withEntry }) => {
          expect(manifest).toMatchObject({ version: '2', defaultId: selection, animations: [{ id: selection }] })
          expect([...Array.from(entries.keys())].sort()).toEqual([`a/${selection}.json`, `i/image-1.${extension}`, 'manifest.json'])
          expect(Array.from(entries.values()).every(entry => entry.method === 8)).toBe(true)
          await withEntry(entries.get(`i/image-1.${extension}`)!, bytes => expect(bytes).toEqual(new Uint8Array(sourceBytes)))
        })
        const roundTrip = await importManager.importFile(exported)
        try {
          expect(roundTrip.warnings).toEqual([])
          expect(roundTrip.assets).toHaveLength(1)
          const replay = roundTrip.commands[0].execute(base)
          for (const frame of [0, 7, 8, 14, 20, 23]) {
            const timeMs = frame / fps * 1000
            expect(position(replay, timeMs).e).toBeCloseTo(position(scene, timeMs).e, 6)
            expect(position(replay, timeMs).f).toBeCloseTo(position(scene, timeMs).f, 6)
          }
        } finally { releaseImportSources(roundTrip) }
      } finally { download.release() }
    } finally { releaseImportSources(imported) }
  })

  it('refuses unknown selections, missing media and remote image references without an import command', async () => {
    const original = await fixture(2)
    await expect(importManager.importFile(original, { dotLottieAnimationId: 'missing' })).rejects.toThrow('Unknown dotLottie animation')
    const brokenFile = (path: string, bytes?: Uint8Array) => archive.withContents(original,
      contents => contents.withAnimation(contents.manifest.animations[0], animation => {
        const [image] = animation.assets as { p: string }[]
        image.p = path
        const zip = new ZipWriter()
        try {
          const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
          zip.add('manifest.json', encode({ version: '2', animations: [{ id: 'copper' }] }))
          zip.add('a/copper.json', encode(animation))
          if (bytes) zip.add('i/copper.png', bytes)
          return new File([zip.finish()], 'broken.lottie')
        } finally { zip.dispose() }
      }))
    await expect(importManager.importFile(await brokenFile('i/copper.png'))).rejects.toThrow('Missing dotLottie image file')
    await expect(importManager.importFile(await brokenFile('https://example.invalid/image.png'))).rejects.toThrow('relative package paths')
    await expect(importManager.importFile(await brokenFile('i/copper.png', new Uint8Array([1, 2, 3])))).rejects.toThrow('PNG, JPEG or WebP')
    const controller = new AbortController()
    await expect(importManager.importFile(original, {}, progress => {
      if (progress.stage === 'converting') controller.abort()
    }, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
})
