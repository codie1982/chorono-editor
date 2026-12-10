import { generateKeyPairSync, createHash, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { once, EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { normalizeUpdateTrust, readUpdateManifest } from '../../../packages/desktop/updates/manifest'

const require = createRequire(import.meta.url)
const { UpdateArtifact } = require('../../../packages/desktop/updates/artifact.cjs')
const { UpdateController } = require('../../../packages/desktop/updates/controller.cjs')
const { installMacUpdate } = require('../../../packages/desktop/updates/installMacUpdate.cjs')
const { WindowsUpdateStore } = require('../../../packages/desktop/updates/installWindowsUpdate.cjs')

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const trust = normalizeUpdateTrust({
  channel: 'stable', target: 'mac-arm64',
  publicKeys: [publicKey.export({ type: 'spki', format: 'der' }).toString('base64')],
  artifactBases: ['https://cdn.example.test/releases/'],
})
const zip = Buffer.from('test ZIP bytes')
const artifact = {
  url: 'https://cdn.example.test/releases/0.6.2/editor.zip', size: zip.length,
  sha512: createHash('sha512').update(zip).digest('base64'),
}
const release = { version: '0.6.2', artifact, notes: 'Editor update' }
const signal = new AbortController().signal

function signed(change = {}) {
  const payload = JSON.stringify({ schema: 1, product: 'chorono-editor', channel: 'stable', target: 'mac-arm64', ...release, ...change })
  return { payload, signature: sign(null, Buffer.from(payload), privateKey).toString('base64') }
}

describe('Server editor release contract', () => {
  it('authenticates the exact payload and skips intermediate versions', () => {
    expect(readUpdateManifest(signed(), trust, '0.6.0')).toMatchObject({ ...release, envelope: signed() })
    expect(readUpdateManifest(signed(), trust, '0.6.2')).toBeNull()
    expect(readUpdateManifest(signed(), trust, '0.6.3')).toBeNull()
    const envelope = signed()
    expect(() => readUpdateManifest({ ...envelope, payload: envelope.payload + ' ' }, trust, '0.6.0')).toThrow('signature')
  })

  it('rejects cross-channel, cross-target, and out-of-scope artifact offers', () => {
    expect(() => readUpdateManifest(signed({ channel: 'beta' }), trust, '0.6.0')).toThrow()
    expect(() => readUpdateManifest(signed({ target: 'mac-x64' }), trust, '0.6.0')).toThrow()
    expect(() => readUpdateManifest(signed({ version: '0.6.2-beta.1' }), trust, '0.6.0')).toThrow()
    for (const url of ['https://cdn.example.test/release-assets/editor.zip', 'https://cdn.example.test/releases/%2feditor.zip',
      'https://other.example.test/releases/editor.zip', artifact.url + '?redirect=1'])
      expect(() => readUpdateManifest(signed({ artifact: { ...artifact, url } }), trust, '0.6.0')).toThrow()
  })
  it.each([['windows-x64', 'zip', 'deb'], ['linux-x64', 'deb', 'zip']] as const)(
    'matches %s offers to the signed native package format', (target, extension, wrongExtension) => {
      const platformTrust = normalizeUpdateTrust({ ...trust, target })
      const url = 'https://cdn.example.test/releases/0.6.2/editor.' + extension
      const offer = signed({ target, artifact: { ...artifact, url } })
      expect(readUpdateManifest(offer, platformTrust, '0.6.1')).toMatchObject({ version: '0.6.2', artifact: { url } })
      expect(readUpdateManifest(offer, platformTrust, '0.6.2')).toBeNull()
      expect(() => readUpdateManifest(
        signed({ target, artifact: { ...artifact, url: url.replace(extension, wrongExtension) } }), platformTrust, '0.6.1',
      )).toThrow('format')
      expect(() => readUpdateManifest(signed(), platformTrust, '0.6.1')).toThrow('match')
    })
})

/** Generate an inert flat Windows package with the same layout as the release ZIP. */
function portablePackage(version: string) {
  const bytes = Buffer.from(zipSync({
    'Chorono Editor.exe': strToU8('test executable'),
    'resources/app.asar': strToU8('test bundle'),
    'resources/update-assets/windows-release.json': strToU8(JSON.stringify({ target: 'windows-x64', version })),
  }))
  const envelope = signed({ target: 'windows-x64', version, artifact: {
    ...artifact, sha512: createHash('sha512').update(bytes).digest('base64'), size: bytes.length,
  } })
  const platformTrust = normalizeUpdateTrust({ ...trust, target: 'windows-x64' })
  const verify = (candidate: unknown, installed: string) => readUpdateManifest(candidate, platformTrust, installed)
  const offer = verify(envelope, '0.6.1')!
  const file = { read: async (buffer: Buffer, offset: number, length: number, position: number) =>
    ({ bytesRead: bytes.copy(buffer, offset, position, Math.min(position + length, bytes.length)) }) }
  return { offer, file, verify }
}

/** Use Windows system tar on its native runner. Other hosts exercise the real
 * cache and activation with the same small ZIP through an in-process extractor. */
function portableStore(root: string, verify: ReturnType<typeof portablePackage>['verify']) {
  if (process.platform === 'win32') return new WindowsUpdateStore(root, verify)
  return new WindowsUpdateStore(root, verify, async (chunks: AsyncIterable<Buffer>, folder: string) => {
    const parts = []
    for await (const chunk of chunks) parts.push(chunk)
    for (const [name, bytes] of Object.entries(unzipSync(Buffer.concat(parts)))) {
      const path = join(folder, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, bytes)
    }
  })
}

describe('Windows portable update activation', () => {
  it('keeps the original entry point and forwards only after a matching successful launch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chorono-portable-'))
    const currentExe = join(root, 'original', 'Chorono Editor.exe')
    const directory = join(root, 'versions')
    const { offer, file, verify } = portablePackage('0.6.2')
    try {
      await mkdir(dirname(currentExe))
      await writeFile(currentExe, 'original')
      const store = portableStore(directory, verify)
      const next = await store.prepare(file, offer, signal)
      expect(await store.activatedExecutable('0.6.1')).toBeUndefined()
      await store.confirmStartup(currentExe, '0.6.2')
      await store.confirmStartup(next, '0.6.1')
      expect(await store.activatedExecutable('0.6.1')).toBeUndefined()
      await store.confirmStartup(next, '0.6.2')
      const reopened = portableStore(directory, verify)
      expect(await reopened.activatedExecutable('0.6.1')).toBe(next)
      expect(await reopened.activatedExecutable('0.6.2')).toBeUndefined()
      expect((await stat(currentExe)).isFile()).toBe(true)
      await rm(next)
      expect(await reopened.activatedExecutable('0.6.1')).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('keeps the last working version after an unsuccessful later launch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chorono-portable-'))
    const first = portablePackage('0.6.2'), second = portablePackage('0.6.3')
    try {
      const store = portableStore(root, first.verify)
      const previous = await store.prepare(first.file, first.offer, signal)
      await store.confirmStartup(previous, '0.6.2')
      await store.prepare(second.file, second.offer, signal)
      expect(await store.activatedExecutable('0.6.1')).toBe(previous)
      await expect(store.prepare(second.file, second.offer, signal)).rejects.toThrow('previous attempt')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('update package lifetime', () => {
  it('resumes a truncated CDN transfer, verifies it and reuses the pending package after reopening', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'chorono-update-test-'))
    const ranges: Array<string | undefined> = []
    const server = createServer((request, response) => {
      ranges.push(request.headers.range)
      if (request.headers.range) {
        response.writeHead(206, { ETag: '"zip"', 'Content-Range': `bytes 4-${zip.length - 1}/${zip.length}` })
        response.end(zip.subarray(4))
      } else {
        response.writeHead(200, { ETag: '"zip"' })
        response.end(zip.subarray(0, 4))
      }
    })
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Missing test address.')
      const local = { ...artifact, url: `http://127.0.0.1:${address.port}/update.zip` }
      const store = new UpdateArtifact(directory)
      await expect(store.prepare(local, signal, vi.fn())).rejects.toThrow('interrupted')
      await store.prepare(local, signal, vi.fn())
      const reopened = new UpdateArtifact(directory)
      await reopened.prepare(local, signal, vi.fn())
      expect(ranges).toEqual([undefined, 'bytes=4-'])
      await reopened.clear()
      await expect(stat(join(directory, 'pending.zip'))).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('coalesces checks and installs only the confirmed current release', async () => {
    const close = vi.fn(async () => undefined)
    const file = { close }
    const feed = vi.fn(async () => release)
    const store = { prepare: vi.fn(async () => undefined), verified: vi.fn(async () => file), clear: vi.fn(async () => undefined) }
    const install = vi.fn(async () => undefined)
    const controller = new UpdateController({ version: '0.6.0', feed, artifact: store, install, guard: vi.fn(), notify: vi.fn() })
    try {
      await Promise.all([controller.check(), controller.check()])
      expect(feed).toHaveBeenCalledTimes(1)
      expect(controller.status.phase).toBe('ready')
      expect(install).not.toHaveBeenCalled()
      await expect(controller.install('0.6.1')).rejects.toThrow()
      await controller.install('0.6.2')
      expect(feed).toHaveBeenCalledTimes(2)
      expect(install).toHaveBeenCalledWith(file, release, expect.any(AbortSignal))
      expect(close).toHaveBeenCalledOnce()
    } finally { controller.dispose() }
  })

  it('discards a withdrawn candidate even after it finished downloading', async () => {
    const feed = vi.fn().mockResolvedValueOnce(release).mockResolvedValueOnce(null)
    const store = { prepare: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) }
    const install = vi.fn()
    const controller = new UpdateController({ version: '0.6.0', feed, artifact: store, install, guard: vi.fn(), notify: vi.fn() })
    try {
      await controller.check()
      await controller.install('0.6.2')
      expect(controller.status).toMatchObject({ phase: 'error', message: 'This update is no longer offered. Check for updates again.' })
      expect(store.clear).toHaveBeenCalledOnce()
      expect(install).not.toHaveBeenCalled()
    } finally { controller.dispose() }
  })

  it('automatically installs a prepared release at launch without downloading inside startup', async () => {
    const file = { close: vi.fn(async () => undefined) }
    const artifact = { hasPending: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true),
      verified: vi.fn(async () => file), prepare: vi.fn() }
    const feed = vi.fn(async () => release)
    const install = vi.fn(async () => undefined)
    const controller = new UpdateController({ version: '0.6.0', feed, artifact, install, guard: vi.fn(), notify: vi.fn() })
    try {
      await expect(controller.installPendingOnLaunch()).resolves.toBe(false)
      expect(feed).not.toHaveBeenCalled()
      await expect(controller.installPendingOnLaunch()).resolves.toBe(true)
      expect(install).toHaveBeenCalledWith(file, release, expect.any(AbortSignal))
      expect(artifact.prepare).not.toHaveBeenCalled()
      expect(file.close).toHaveBeenCalledTimes(2)
    } finally { controller.dispose() }
  })

  it('hands the native updater only local ZIP bytes and restarts after the native staging event', async () => {
    let feed: string
    let bytes: string | undefined
    const updater = Object.assign(new EventEmitter(), {
      setFeedURL: ({ url }: { url: string }) => { feed = url },
      checkForUpdates: () => void (async () => {
        const response = await fetch(feed)
        const { url } = await response.json()
        bytes = await (await fetch(url)).text()
        updater.emit('update-downloaded')
      })().catch(error => updater.emit('error', error)),
      quitAndInstall: vi.fn(),
    })
    const file = { read: async (buffer: Buffer, offset: number, length: number, position: number) =>
      ({ bytesRead: zip.copy(buffer, offset, position, Math.min(position + length, zip.length)) }) }
    await installMacUpdate(updater, file, release, signal)
    expect(bytes).toBe(zip.toString())
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
  })
})
