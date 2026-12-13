import { execFileSync } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

const bundlePath = join('mac-arm64', 'Chorono Editor.app')

/** Resolve the retention directory shared by the checkout and its local worktrees. */
function retentionDirectory(root) {
  const parent = dirname(root)
  if (basename(parent) === '.worktrees') return join(dirname(parent), 'build', '.desktop-builds')
  const gitDirectory = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()
  return join(dirname(gitDirectory), 'build', '.desktop-builds')
}

/** Read file identity without following a symlink, allowing absent paths. */
async function fileInfo(path) {
  return lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
}

/** Ensure that an existing app is a real directory. */
async function bundleInfo(path) {
  const info = await fileInfo(path)
  if (info && !info.isDirectory()) throw new Error(`Expected a real desktop app directory: ${path}`)
  return info
}

/** Read the list of packages produced by this build workflow. */
async function readBuilds(path) {
  const data = await readFile(path, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '[]'
    throw error
  })
  const records = JSON.parse(data)
  if (!Array.isArray(records) || !records.every(record => record && typeof record.path === 'string'
    && isAbsolute(record.path) && record.path === resolve(record.path) && record.path.endsWith(`/${bundlePath}`)
    && typeof record.id === 'string')) throw new Error(`Invalid desktop build history: ${path}`)
  return records
}

/** Replace build history atomically while holding the shared build lock. */
async function saveBuilds(path, records) {
  const temporary = `${path}.tmp`
  await writeFile(temporary, JSON.stringify(records), { mode: 0o600 })
  await rename(temporary, path)
}

/** Verify ownership and the resource seal before removing a recorded bundle. */
async function verifyOldBuild(record, info) {
  if (!record || record.id !== `${info.dev}:${info.ino}` || await realpath(record.path) !== record.path) {
    throw new Error('The app is not a recorded build or its location changed.')
  }
  try {
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', '-R=identifier "com.chorono.editor"', record.path], { stdio: 'ignore' })
  } catch {
    throw new Error('The app has changed since signing.')
  }
}

/** Package in a private directory and retain the latest successful macOS app.
 * The lock covers packaging and publication across worktrees. A failed build
 * retains the previous app. Only recorded app bundles with intact signatures
 * are removed. Output siblings such as projects, smoke profiles and reports
 * stay in place, including when a custom output directory is used. Smoke builds
 * with preserveOthers refresh their own destination and skip pruning older apps.
 */
export async function retainLatestDesktopBuild(root, output, buildBundle, prepare = async () => {}, { preserveOthers = false } = {}) {
  const state = retentionDirectory(await realpath(root))
  await mkdir(state, { recursive: true, mode: 0o700 })
  const lock = join(state, 'build.lock')
  try {
    execFileSync('/usr/bin/shlock', ['-p', String(process.pid), '-f', lock], { stdio: 'ignore' })
  } catch (error) {
    throw new Error('Could not acquire the Chorono desktop build lock. Check for another running desktop build.', { cause: error })
  }
  try {
    await mkdir(output, { recursive: true })
    const outputDirectory = await realpath(output)
    const destination = join(outputDirectory, bundlePath)
    await mkdir(dirname(destination), { recursive: true })
    if (await realpath(dirname(destination)) !== dirname(destination)) throw new Error(`Refusing to package through a symlink: ${dirname(destination)}`)
    const history = join(state, 'builds.json')
    const records = await readBuilds(history)
    const existing = await bundleInfo(destination)
    if (existing) await verifyOldBuild(records.find(record => record.path === destination), existing)

    const staging = await mkdtemp(join(outputDirectory, '.chorono-package-'))
    const backup = join(staging, 'previous.app')
    let retainStaging = false
    try {
      await prepare()
      await buildBundle(staging)
      const staged = join(staging, bundlePath)
      const built = await bundleInfo(staged)
      if (!built || !(await fileInfo(join(staged, 'Contents', 'Resources', 'app.asar')))?.isFile()) {
        throw new Error('Electron did not produce a complete macOS app.')
      }

      if (existing) await rename(destination, backup)
      let published = false
      const current = { path: destination, id: `${built.dev}:${built.ino}` }
      const older = records.filter(record => record.path !== destination)
      try {
        await rename(staged, destination)
        published = true
        await saveBuilds(history, [current, ...older])
      } catch (error) {
        retainStaging = true
        if (published) await rename(destination, staged)
        if (existing) await rename(backup, destination)
        retainStaging = false
        throw error
      }

      const retained = []
      for (const previous of older) {
        if (preserveOthers) { retained.push(previous); continue }
        try {
          const info = await bundleInfo(previous.path)
          if (!info) continue
          await verifyOldBuild(previous, info)
          await rm(previous.path, { recursive: true, force: true })
        } catch (error) {
          retained.push(previous)
          console.warn(`Kept previous Chorono app at ${previous.path}: ${error.message}`)
        }
      }
      if (retained.length !== older.length) await saveBuilds(history, [current, ...retained])
      console.log(`Chorono desktop app: ${destination}`)
      return destination
    } finally {
      if (!retainStaging) await rm(staging, { recursive: true, force: true })
    }
  } finally {
    await rm(lock, { force: true })
  }
}
