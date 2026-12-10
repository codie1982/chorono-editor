import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { access, appendFile, mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const previous = {
  'mac-arm64': ['mac-arm64.zip', 501321611, '03180792f154354eee27ad70dce8aaac101a95ff3234d20c62d9bfe6a2ce56bd'],
  'mac-x64': ['mac-x64.zip', 492031244, '46a87f6e6964f911e0a0e06f6eea7aff4cca88990ca992e9562506dcdccdf872'],
  'windows-x64': ['windows-x64.zip', 604861941, 'c23808615755faca7d45025b497e731a11f3571bb06ae6577bf35f25508264c6'],
  'linux-x64': ['ubuntu-x64.deb', 658732232, 'ffd8c55f907dd026f0289ad8342e8e9584a330244f349015aafd24ab18f5b803'],
}
const [target, mode = 'signed'] = process.argv.slice(2)
if (!Object.hasOwn(previous, target) || !['review', 'signed'].includes(mode) || !process.env.RUNNER_TEMP || !process.env.GITHUB_ENV)
  throw new Error('Choose the release target on a native GitHub runner.')

const [suffix, size, checksum] = previous[target]
const name = 'Chorono-Editor-0.6.0-' + suffix
const directory = join(process.env.RUNNER_TEMP, 'chorono-release-tools')
const archive = join(directory, name)
const extracted = join(directory, 'extracted')
await mkdir(directory)
try {
  const response = await fetch('https://cdn.chorono.com/releases/0.6.0/' + name, {
    signal: AbortSignal.timeout(10 * 60_000), redirect: 'error',
  })
  if (!response.ok || !response.body) throw new Error('Could not fetch the pinned release tools.')
  const hash = createHash('sha256')
  let received = 0
  await pipeline(response.body, async function* (source) {
    for await (const chunk of source) {
      received += chunk.byteLength
      if (received > size) throw new Error('The pinned release tools package size changed.')
      hash.update(chunk)
      yield chunk
    }
  }, createWriteStream(archive, { flags: 'wx' }))
  if (received !== size || hash.digest('hex') !== checksum)
    throw new Error('The pinned release package size or checksum changed.')
  await configureTools(archive, extracted)
} finally { await rm(archive, { force: true }) }

/** Reuse the pinned converters and encoder from each platform's published
 * package. Review builds and signed Windows/Ubuntu builds use the shipped
 * runtime after checking the full archive and its Render revision. Developer ID
 * macOS builds compile the pinned source. */
async function configureTools(archive, extracted) {
  let resources
  if (process.platform === 'darwin') {
    execFileSync('ditto', ['-x', '-k', archive, extracted])
    resources = join(extracted, 'Chorono Editor.app', 'Contents', 'Resources')
  } else if (process.platform === 'win32') {
    await mkdir(extracted)
    const systemRoot = process.env.SystemRoot
    if (!systemRoot) throw new Error('Windows system directory is unavailable.')
    // Git Bash's GNU tar treats the drive prefix as a remote host and cannot read ZIP.
    execFileSync(join(systemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', extracted])
    resources = join(extracted, 'resources')
  } else {
    execFileSync('dpkg-deb', ['-x', archive, extracted])
    resources = join(extracted, 'opt', 'Chorono Editor', 'resources')
  }
  const root = join(resources, 'chorono-render')
  const extension = process.platform === 'win32' ? '.exe' : ''
  const paths = {
    CHORONO_PORTABLE_ASSIMP: join(root, 'native', 'assimp' + extension),
    CHORONO_PORTABLE_FFMPEG: join(root, 'native', 'ffmpeg' + extension),
    CHORONO_BLENDER_APP: join(root, 'converters', process.platform === 'darwin' ? 'Blender.app' : 'Blender'),
  }
  await Promise.all(Object.values(paths).map(path => access(path)))
  if (mode === 'review' || !target.startsWith('mac-')) {
    const revision = (await readFile(join(root, 'revision.txt'), 'utf8')).trim()
    if (revision !== 'a0730fd4b269c17f4dd5240821e43a95452e1305')
      throw new Error('The previous package does not contain the pinned Render revision.')
    const runtimeVariable = mode === 'review' ? 'CHORONO_REVIEW_RENDER_RUNTIME' : 'CHORONO_PACKAGED_RENDER_RUNTIME'
    await appendFile(process.env.GITHUB_ENV, runtimeVariable + '=' + root + '\n')
  } else {
    await appendFile(process.env.GITHUB_ENV, Object.entries(paths).map(([key, path]) => key + '=' + path + '\n').join(''))
  }
}
