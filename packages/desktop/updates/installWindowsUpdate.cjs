const { execFile } = require('node:child_process')
// The staged app.asar is a physical file. Electron's patched fs treats it as
// an archive directory, which also interferes with removing failed stages.
const nativeFs = process.versions.electron ? require('original-fs') : require('node:fs')
const { createWriteStream } = nativeFs
const { lstat, mkdir, mkdtemp, readdir, rename, rm } = nativeFs.promises
const { dirname, join, resolve } = require('node:path')
const { pipeline } = require('node:stream/promises')
const { promisify } = require('node:util')
const { readBounded, writeAtomic } = require('../project/files.cjs')
const { readArtifact } = require('./artifact.cjs')

const run = promisify(execFile)
const receiptLimit = 96 * 1024
const versionDirectory = /^[0-9a-f]{32}$/

/** Extract the signed release ZIP into an empty owned directory with Windows'
 * ZIP-capable system tar. The caller owns the input handle and staging folder. */
async function unpackWindowsZip(input, directory, signal) {
  const systemRoot = process.env.SystemRoot
  if (!systemRoot) throw new Error('The Windows system archive tool is unavailable.')
  const download = await mkdtemp(join(dirname(directory), 'archive-'))
  try {
    const archive = join(download, 'release.zip')
    await pipeline(input, createWriteStream(archive, { flags: 'wx', mode: 0o600 }), { signal })
    // Read the central directory through a seekable file, including for large ZIPs.
    await run(join(systemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', directory], { signal, windowsHide: true })
  } catch (error) {
    if (error.code === 'ENOSPC') throw new Error('Free disk space before installing the Windows update.')
    throw new Error('Windows could not extract the verified update ZIP.', { cause: error })
  } finally { await rm(download, { recursive: true, force: true }).catch(() => undefined) }
}

/** Manage per-profile versions of the portable Windows app. The user's original
 * extraction stays in place as an entry point. Only an installed version that
 * reached editor startup is activated. A failed attempt leaves the last app
 * usable and is not retried on every launch. All release receipts are signed. */
class WindowsUpdateStore {
  constructor(root, verifyOffer, unpack = unpackWindowsZip) {
    this.root = root
    this.verifyOffer = verifyOffer
    this.unpack = unpack
  }

  /** Resolve a confirmed newer app without requiring network on subsequent starts. */
  async activatedExecutable(installed) {
    try {
      const release = await this.readReceipt('active', installed)
      return release ? await this.executable(this.directory(release), release.version) : undefined
    } catch { return undefined }
  }

  /** Stage a complete app and return its executable for relaunch. The confirmed
   * receipt is unchanged until the new instance successfully opens. */
  async prepare(file, release, signal) {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    const attempted = await this.readReceipt('attempted')
    if (attempted?.artifact.sha512 === release.artifact.sha512) {
      throw new Error('The previous attempt to open this Windows update did not finish.')
    }
    const destination = this.directory(release)
    const staging = await mkdtemp(join(this.root, 'stage-'))
    try {
      let exe
      try { exe = await this.executable(destination, release.version) } catch (error) {
        if (error.code !== 'ENOENT') throw error
        await this.unpack(readArtifact(file, signal), staging, signal)
        await this.executable(staging, release.version)
        signal.throwIfAborted()
        await rename(staging, destination)
        exe = await this.executable(destination, release.version)
      }
      signal.throwIfAborted()
      await writeAtomic(join(this.root, 'attempted.json'), JSON.stringify(release.envelope))
      return exe
    } finally { await rm(staging, { recursive: true, force: true }).catch(() => undefined) }
  }

  /** Confirm a launch only when the actual executable and app version match the
   * attempted trusted package. Keep the prior version for recovery. */
  async confirmStartup(exe, version) {
    const attempted = await this.readReceipt('attempted')
    if (!attempted || attempted.version !== version) return
    const current = this.directory(attempted)
    const expected = await this.executable(current, version)
    if (resolve(exe).toLowerCase() !== resolve(expected).toLowerCase()) return
    const previous = await this.readReceipt('active')
    await writeAtomic(join(this.root, 'active.json'), JSON.stringify(attempted.envelope))
    await rm(join(this.root, 'attempted.json'), { force: true })
    const keep = new Set([current, previous && this.directory(previous)])
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      const owned = versionDirectory.test(entry.name) || /^(?:archive|stage)-[A-Za-z0-9]{6}$/.test(entry.name)
      const directory = join(this.root, entry.name)
      if (owned && entry.isDirectory() && !keep.has(directory)) {
        await rm(directory, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  }

  /** Derive a short cache path from the verified digest, never from an archive name. */
  directory(release) {
    return join(this.root, Buffer.from(release.artifact.sha512, 'base64').subarray(0, 16).toString('hex'))
  }

  /** Read an atomic receipt and reapply the installed build's trust and channel. */
  async readReceipt(name, installed = '0.0.0') {
    try {
      const bytes = await readBounded(join(this.root, name + '.json'), receiptLimit)
      return this.verifyOffer(JSON.parse(bytes.toString('utf8')), installed)
    } catch { return undefined }
  }

  /** Check the native archive's fixed layout and embedded version before launch. */
  async executable(directory, version) {
    const resources = join(directory, 'resources')
    const metadata = join(resources, 'update-assets')
    const exe = join(directory, 'Chorono Editor.exe')
    for (const path of [directory, resources, metadata]) {
      if (!(await lstat(path)).isDirectory()) throw new Error('Invalid Windows update directory.')
    }
    for (const path of [exe, join(resources, 'app.asar'), join(metadata, 'windows-release.json')]) {
      if (!(await lstat(path)).isFile()) throw new Error('Incomplete Windows update ZIP.')
    }
    const marker = JSON.parse((await readBounded(join(metadata, 'windows-release.json'), 1024)).toString('utf8'))
    if (marker.target !== 'windows-x64' || marker.version !== version) throw new Error('The Windows update version does not match its package.')
    return exe
  }
}

module.exports = { WindowsUpdateStore }
