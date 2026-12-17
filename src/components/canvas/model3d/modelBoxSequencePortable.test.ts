import { emptyScene } from '@/lib/defaults'
import type { Asset } from '@/lib/types'
import { acquirePortableScene } from '@/lib/export/portable'
import { it, expect } from 'vitest'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { applyModelBoxSequence } from './modelBoxSequenceCommand'
import type { QuickRenderHost } from './quickModelRender'
import { assetSourcePool } from '@/lib/asset/sources'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { initHistory, pushHistory } from '@/lib/editor/history'
import { acquireTextDownload } from '@/lib/export/text'

/** Exercise the real editor binding and Save Scene JSON with a separately
 * captured private sequence. No scene fixture is shipped. Missing or damaged
 * frames fail before publication. Never overwrite a project or test result. */
const directory = process.env.CHORONO_ADA_CAPTURE
if (directory) it('replays the complete 192-frame native capture through the editor command and portable writer', async () => {
  const capture = join(directory, 'native-png')
  const data = JSON.parse(await readFile(join(capture, 'render.json'), 'utf8'))
  expect([data.state, data.frameCount, data.frames.length]).toEqual(['completed', 192, 192])
  const job = { ...data, completed: data.frames.length }
  const source = parseSceneJson(await readFile(join(directory, 'film/Ada-Source.chorono.json'), 'utf8'))
  let history = initHistory(source)
  const layer = source.layers.find(item => item.id === job.sceneId)!
  const { signal } = new AbortController()
  let lease: { release(): void } | undefined
  const host: QuickRenderHost = {
    scope: [undefined, layer.id], document: signal, timeMs: 0,
    getScene: () => history.present, getRevision: () => history.past.length,
    openEditor: () => { throw Error('Unexpected navigation.') },
    apply: command => {
      history = pushHistory(history, command.execute(history.present))
      lease = assetSourcePool.retainAssets(history.present.assets, { transferCreators: true })
    },
  }
  try {
    await applyModelBoxSequence(host, layer, job, { job, pass: 'alpha' }, {
      list: async () => [job],
      frame: async (_, owner, id, index) => {
        expect([owner, id]).toEqual([layer.id, job.id])
        const png = await readFile(join(capture, 'frame_' + String(index).padStart(6, '0') + '.png'))
        expect(createHash('sha256').update(png).digest('hex')).toBe(job.frames[index].png.sha256)
        return png
      },
    }, signal)
    expect(history.past).toHaveLength(1)
    const output = await acquireTextDownload(history.present, 'editor-json', { session: { sessionId: 'ada-d3', history } })
    try {
      const blob = output.value.blob
      expect(blob.size).toBeLessThanOrEqual(64 * 1024 ** 2)
      const scene = parseSceneJson(await blob.text())
      expect(scene.assets.find(a => a.type === 'modelRenderSequence')?.metadata?.modelSequence?.entries).toHaveLength(192)
      await writeFile(join(directory, 'film/Ada-D3.chorono.json'), new Uint8Array(await blob.arrayBuffer()), { flag: 'wx' })
    } finally { output.release() }
  } finally { lease?.release() }
}, 60000)

/** Synthetic payload for the transport boundary. Image headers and PNG
 * digests are verified separately at capture and decode time. */
function sequenceAsset(url: string, length: number): Asset {
  const entries = [0, length].map(offset => ({ offset, length, sha256: 'a'.repeat(64) }))
  return { id: 'film', type: 'modelRenderSequence', name: 'Two frames', url,
    metadata: { filesize: length * 2, modelSequence: { version: 1, ownerId: 'box', jobId: 'capture',
      sourceHash: 'source', fps: 24, frameCount: 2, startMs: 0, cameraId: 'camera', passes: ['beauty'], entries } } }
}

/** Save through the actual workspace path, including session media tokens. */
function save(asset: Asset) {
  const scene = { ...emptyScene(), assets: [asset] }
  return acquireTextDownload(scene, 'editor-json', { session: { sessionId: 'box', history: initHistory(scene) } })
}

it('embeds a sequence beyond the ordinary media and portable JSON limits only in editor saves', async () => {
  const length = 12 * 1024 ** 2 + 1
  const url = URL.createObjectURL(new Blob([new Uint8Array(2 * length)]))
  try {
    const asset = sequenceAsset(url, length)
    await expect(acquirePortableScene({ ...emptyScene(), assets: [asset] })).rejects.toThrow('byte limit')
    const result = await save(asset)
    try {
      expect(result.value.blob.size).toBeGreaterThan(32 * 1024 ** 2)
      expect(asset.url).toBe(url)
    } finally { result.release() }
  } finally { URL.revokeObjectURL(url) }
}, 30000)

it('rejects oversized and truncated sequences before publishing a file', async () => {
  const url = URL.createObjectURL(new Blob([new Uint8Array(100)]))
  try {
    await expect(save(sequenceAsset(url, 16 * 1024 ** 2 + 1))).rejects.toThrow('32 MiB')
    await expect(save(sequenceAsset(url, 51))).rejects.toThrow('Incomplete sequence bytes')
  } finally { URL.revokeObjectURL(url) }
})
