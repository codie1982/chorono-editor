import { expect, it, vi } from 'vitest'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptyScene, newRectLayer, newTimeline } from '../../defaults'
import { DotLottieArchive } from '../../format/dotlottie/DotLottieArchive'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { formatExtensions } from './formats'

it('exports desktop formats with loss records, exact sizes, working archives and no overwrite', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chorono-formats-'))
  vi.stubEnv('CHORONO_MCP_PROJECT_DIR', root)
  const app = fakeEditor()
  try {
    const timeline = { ...newTimeline(), id: 'move', durationMs: 1000, workAreaInMs: 250, workAreaOutMs: 750 }
    const scene = { ...emptyScene(), layers: [newRectLayer()], timelines: [newTimeline(), timeline] }
    scene.composition.frameRate = 24
    app.replaceDocument(scene)
    for (const [format, extension] of Object.entries(formatExtensions)) {
      const web = format === 'html' || format === 'web-player-json'
      const args = { format, name: format, ...(!web && { timelineId: 'move', workArea: true }) }
      const review = await app.call('export_2d', { ...args, previewOnly: true })
      expect(review, review.error).toMatchObject({ format, extension, supported: true })
      expect(review.path).toBeUndefined()
      expect(review.data).toBeUndefined()
      expect(review.losses.length).toBeGreaterThan(0)
      const output = await app.call('export_2d', args)
      expect(output).toMatchObject({ bytes: review.bytes, losses: review.losses, revision: 0 })
      expect(output.path.endsWith(extension)).toBe(true)
      const bytes = await readFile(output.path)
      expect(bytes.byteLength).toBe(review.bytes)
      if (format === 'html') expect(bytes.toString()).toContain('@chorono/runtime')
      else if (format === 'dotlottie') {
        await new DotLottieArchive().withContents(new File([new Uint8Array(bytes)], 'move.lottie'), async ({ manifest, entries, withEntry }) => {
          expect(manifest.version).toBe('2')
          await withEntry(entries.get('a/' + manifest.defaultId + '.json')!, data =>
            expect(JSON.parse(new TextDecoder().decode(data))).toMatchObject({ ip: 6, op: 18 }))
        })
      } else {
        const parsed = JSON.parse(bytes.toString())
        if (format === 'lottie') expect(parsed).toMatchObject({ ip: 6, op: 18 })
        if (format === 'after-effects') expect(parsed).toMatchObject({ format: 'chorono-after-effects', composition: { ip: 6, op: 18 } })
        if (format === 'web-player-json') expect(parsed.playbackRequirements).toBeDefined()
      }
      await expect(app.call('export_2d', args)).rejects.toThrow()
    }
    await expect(app.call('export_2d', { format: 'html', timelineId: 'move' })).rejects.toThrow(/whole project/)
    timeline.events = [{ id: 'cue', timeMs: 100, name: 'go' }]
    app.replaceDocument({ ...scene, timelines: [timeline] })
    for (const format of ['lottie', 'dotlottie', 'after-effects']) {
      expect(await app.call('export_2d', { format, previewOnly: true })).toMatchObject({ supported: false, error: expect.stringMatching(/events/) })
      await expect(app.call('export_2d', { format })).rejects.toThrow(/events/)
    }
    expect(await readdir(join(root, 'exports'))).toHaveLength(5)
    expect(app.historyLength()).toBe(0)
  } finally {
    await app.close()
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})
