import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { acquireAePackageDownload } from '../../export/afterEffects/AePackageOutput'
import { resolveLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { importManager, initImportPipeline } from '../../import/initImportPipeline'
import { releaseImportSources } from '../../import/resources/importSources'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import type { ChronoScene } from '../../types'
import { createBridgeHost } from './__tests__/bridgeHost.mjs'
import { readAePackage } from './AePackage'

const fixture = new URL('../../../../examples/after-effects/editable-media.chorono-ae.json', import.meta.url)

/** Match the authoring image layer through the tracked transform hierarchy. */
function imagePosition(scene: ChronoScene, timeMs: number) {
  const layer = scene.layers.find(item => item.type === 'image')!
  return resolveLayerWorldMatrix(layer, scene, timeMs, evaluateSceneFrame(scene, timeMs).overrides)
}

beforeAll(initImportPipeline)

describe('After Effects package v1', () => {
  it('transfers editable artwork, timing and original image bytes through both entrypoints and an AE-style host', async () => {
    const text = await readFile(fixture, 'utf8')
    const expectedImage = (JSON.parse(text).composition.assets[0] as { p: string }).p
    const original = new File([text], 'editable-media.chorono-ae.json', { type: 'application/json' })
    const preview = await importManager.preflight(original)
    expect(preview.format).toBe('application/ae-package')
    expect(preview.summary.detectedFeatures).toEqual(['Bridge example', '96×64 px', '30 fps'])
    expect(preview.summary.estimatedAssets).toBe(1)
    const imported = await importManager.importFile(original)
    const directory = await mkdtemp(join(tmpdir(), 'chorono-ae-test-'))
    try {
      expect(imported.warnings).toEqual([])
      const base = emptyScene()
      const scene = imported.commands[0].execute(base)
      expect(imported.commands[0].undo(scene)).toEqual(base)
      expect(scene.assets[0].type).toBe('image')
      const originalBytes = await (await fetch(expectedImage)).arrayBuffer()
      expect(await (await fetch(scene.assets[0].url)).arrayBuffer()).toEqual(originalBytes)

      const originalPath = scene.layers.find(layer => layer.path)!
      originalPath.path!.anchors[1].x = 14
      const download = await acquireAePackageDownload(scene, { timelineId: imported.timelines[0].id })
      try {
        const filename = join(directory, 'export.chorono-ae__session_local.json')
        const exported = await download.value.blob.text()
        await writeFile(filename, exported)
        const namedDownload = new File([exported], 'export.chorono-ae__session_local.json', { type: 'application/json' })
        expect((await importManager.preflight(namedDownload)).format).toBe('application/ae-package')

        const sandbox = createBridgeHost()
        const { composition } = sandbox.bridge.readPackage(exported)
        const result = sandbox.bridge.writeComposition(sandbox.host, composition, sandbox.file(filename))
        expect(sandbox.undo).toEqual(['Import Chorono composition', 'end'])
        expect(result.comp).toMatchObject({ name: 'Bridge example', width: 96, height: 64, duration: 1, frameRate: 30 })
        const footage = result.comp.stack.find((layer: { name: string; source?: unknown }) => layer.name === 'Linked PNG' && layer.source)
        expect(footage.parent).toBeDefined()
        expect(await readFile(footage.source.file.fsName)).toEqual(Buffer.from(originalBytes))
        const shaped = result.comp.stack.find((layer: { property(name: string): unknown }) => layer.property('ADBE Root Vectors Group'))
        const nativePath = shaped.property('ADBE Root Vectors Group').property(1).property('ADBE Vector Shape')
        expect(nativePath.value.vertices[1][0]).toBe(14)
        nativePath.value.vertices[1][0] = 17

        const fromAfterEffects = sandbox.bridge.readComposition(result.comp)
        const returnedName = join(directory, 'returned.chorono-ae.json')
        sandbox.bridge.savePackage(sandbox.file(returnedName), fromAfterEffects)
        const returnedFile = new File([await readFile(returnedName, 'utf8')], 'returned.chorono-ae.json')
        const returned = await importManager.importFile(returnedFile)
        try {
          expect(returned.warnings).toEqual([])
          const replay = returned.commands[0].execute(base)
          expect(replay.layers.find(layer => layer.path)?.path?.anchors[1].x).toBe(17)
          expect(await (await fetch(replay.assets[0].url)).arrayBuffer()).toEqual(originalBytes)
          for (const frame of [0, 7, 10, 19, 25, 29]) {
            const timeMs = frame * 1000 / 30
            expect(imagePosition(replay, timeMs).e).toBeCloseTo(imagePosition(scene, timeMs).e, 6)
            expect(imagePosition(replay, timeMs).f).toBeCloseTo(imagePosition(scene, timeMs).f, 6)
          }
        } finally { releaseImportSources(returned) }
      } finally { download.release() }
    } finally { releaseImportSources(imported); await rm(directory, { recursive: true, force: true }) }
  })

  it('refuses bad versions, nonembedded images and malformed data without retaining a partial host import', async () => {
    const text = await readFile(fixture, 'utf8')
    const brokenImage = JSON.parse(text)
    brokenImage.composition.assets[0].p = 'https://example.invalid/raster.png'
    await expect(importManager.preflight(new File([JSON.stringify(brokenImage)], 'bad.chorono-ae.json')))
      .rejects.toThrow('image must be embedded')
    expect(() => readAePackage({ format: 'chorono-after-effects', version: 2 })).toThrow('version')
    const sandbox = createBridgeHost()
    expect(() => sandbox.bridge.readPackage('{ "format": ("chorono-after-effects") }')).toThrow('Invalid package JSON')
    const directory = await mkdtemp(join(tmpdir(), 'chorono-ae-rollback-'))
    try {
      const file = join(directory, 'broken.chorono-ae.json')
      await writeFile(file, text)
      const { composition } = sandbox.bridge.readPackage(text)
      composition.layers[1].shapes.push({ ty: 'unsupported' })
      expect(() => sandbox.bridge.writeComposition(sandbox.host, composition, sandbox.file(file))).toThrow('Unsupported package shape operator')
      expect(sandbox.undo).toEqual(['Import Chorono composition', 'end'])
      expect(sandbox.entries).toHaveLength(0)
      expect(await readdir(directory)).toEqual(['broken.chorono-ae.json'])
    } finally { await rm(directory, { recursive: true, force: true }) }
  })
})
