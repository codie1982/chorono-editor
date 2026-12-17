import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { modelAssetService as service } from './ModelAssetService'
import { triangleDocument } from '../__tests__/fixtures'
import { VisualMediaSession } from '../../render/media/VisualMediaSession'
import { publishAssetReimport } from '../../editor/publishAssetReimport'
import { ModelHandler } from '../../import/handlers/asset/ModelHandler'
import { emptyScene } from '../../defaults'
import type { Asset } from '../../types'
import type { ImportResult } from '../../import/types'

/** A real triangle plus an unreferenced zero-initialized accessor. The admission policy
 * charges 727k rows × 128 bytes without allocating a 90 MiB test mesh. */
function fixture(id: string): Asset {
  const doc = triangleDocument()
  doc.accessors.push({ componentType: 5126, type: 'SCALAR', count: 727000 })
  doc.asset.generator = id
  return { type: 'model3d', id, name: id, url: 'data:model/gltf+json;base64,' + btoa(JSON.stringify(doc)) }
}
const old = fixture('old'), next = fixture('next')
const demand = (asset: Asset) => [{ asset, key: asset.url, required: true }]
beforeEach(() => {
  vi.stubGlobal('ProgressEvent', class extends Event { constructor(type: string, init: object) { super(type); Object.assign(this, init) } })
})
afterEach(() => { service.clearIdle(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('retries once after the last pin leaves and preserves other consumers', async () => {
  const first = await service.acquire(old)
  const second = first.retain()
  const incoming = service.acquire(next)
  void incoming.catch(() => {}) // observe early rejection while checking the waiting state
  try {
    await vi.waitFor(() => expect(service.getSnapshot().admission?.retry).toBe('waiting'), { interval: 5 })
    first.release()
    expect(service.getSnapshot().residency.protectedBytes).toBeGreaterThan(90_000_000)
    second.release()
    const ready = await incoming
    try {
      expect(service.getSnapshot().admission).toMatchObject({ retry: 'accepted', reason: 'model-budget' })
      expect(service.getSnapshot().residency.chargedBytes).toBe(ready.value.bytes)
    } finally { ready.release() }
  } finally { first.release(); second.release(); await incoming.then(pin => pin.release(), () => {}) }
})

it('aborts a pending retry without disposing a protected model or admitting stale work', async () => {
  const pin = await service.acquire(old)
  const stop = new AbortController()
  const incoming = service.acquire(next, { signal: stop.signal })
  const result = incoming.catch(error => error)
  try {
    await vi.waitFor(() => expect(service.getSnapshot().admission?.retry).toBe('waiting'), { interval: 5 })
    stop.abort()
    expect(await result).toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(service.getSnapshot().preparation.active).toBe(0))
    expect(service.getSnapshot().admission?.retry).toBe('cancelled')
    expect(service.getSnapshot().residency.chargedBytes).toBe(pin.value.bytes)
  } finally { pin.release() }
})

it('stops at one retry when the other model stays in use, including across unrelated demand changes', async () => {
  const live = await service.acquire(old)
  const media = new VisualMediaSession()
  media.start()
  const calls = vi.spyOn(service, 'acquire')
  try {
    media.setDemand(demand(next))
    await expect(media.ready()).rejects.toThrow(/lower-resolution/)
    expect(service.getSnapshot().admission).toMatchObject({ retry: 'refused', protectedBytes: live.value.bytes })
    media.setDemand([...demand(next), ...demand(old)])
    await expect(media.ready()).rejects.toThrow()
    expect(calls.mock.calls.filter(([a]) => a === next)).toHaveLength(1)
    expect(service.getSnapshot().residency.chargedBytes).toBe(live.value.bytes)
  } finally { live.release(); media.stop() }
})

it('releases one viewport during a switch and only restores the current demand on resume', async () => {
  const viewport = new VisualMediaSession()
  viewport.start()
  try {
    viewport.setDemand(demand(old)); await viewport.ready()
    const oldView = viewport.elements()
    const resume = viewport.suspendModels()
    const other = viewport.suspendModels()
    expect(oldView.modelForAsset?.(old.id)).toBeUndefined()
    viewport.setDemand(demand(next))
    resume(); resume()
    expect(service.getSnapshot().residency.protectedBytes).toBe(0)
    other(); await viewport.ready()
    expect(viewport.elements().modelForAsset?.(next.id)).toBeTruthy()
    const stale = viewport.suspendModels()
    viewport.stop(); viewport.start(); stale()
    expect(service.getSnapshot().residency.protectedBytes).toBe(0)
  } finally { viewport.stop() }
})

it('publishes a validated replacement without overlapping the two source inventories', async () => {
  const scene = { ...emptyScene(), assets: [old] }
  const imported = { assets: [next], errors: [] } as unknown as ImportResult
  const viewport = new VisualMediaSession()
  viewport.start()
  try {
    viewport.setDemand(demand(old)); await viewport.ready()
    const result = await publishAssetReimport(scene, old, async () => {
      expect(service.getSnapshot().residency.protectedBytes).toBe(0)
      return imported
    }, undefined, command => command.execute(scene), viewport)
    expect(result.assets[0]).toMatchObject({ id: old.id, url: next.url })
    expect(service.getSnapshot().residency.protectedBytes).toBe(0)
    expect(viewport.elements().modelForAsset?.(old.id)).toBeUndefined()
  } finally { viewport.stop() }
})

it('restores the old viewport on cancellation after staging without publishing the late result', async () => {
  const viewport = new VisualMediaSession()
  const stop = new AbortController(), commit = vi.fn()
  viewport.start()
  try {
    viewport.setDemand(demand(old)); await viewport.ready()
    const source = { ...emptyScene(), assets: [old] }
    await expect(publishAssetReimport(source, old, async () => {
      stop.abort()
      return { assets: [next], errors: [] } as unknown as ImportResult
    }, stop.signal, commit, viewport)).rejects.toMatchObject({ name: 'AbortError' })
    await viewport.ready()
    expect(commit).not.toHaveBeenCalled()
    expect(viewport.elements().modelForAsset?.(old.id)).toBeTruthy()
    expect(source.assets).toEqual([old])
  } finally { viewport.stop() }
})

it('rejects the raw large input by file size before stream or decoder work', async () => {
  const file = new File([], 'raw.glb')
  Object.defineProperty(file, 'size', { value: 40_185_024 })
  const stream = vi.spyOn(file, 'stream')
  const acquire = vi.spyOn(service, 'acquire')
  const importer = new ModelHandler()
  await expect(importer.preflight(file)).rejects.toThrow(/16 MiB.*smaller/)
  await expect(importer.handle(file)).rejects.toThrow(/16 MiB.*smaller/)
  expect(stream).not.toHaveBeenCalled()
  expect(acquire).not.toHaveBeenCalled()
})
