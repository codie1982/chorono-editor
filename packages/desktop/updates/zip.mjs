import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('This artifact requires macOS ARM64.')
const output = resolve(process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? join(root, 'build', 'desktop'))
const app = join(output, 'mac-arm64', 'Chorono Editor.app')
const appVersion = run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(app, 'Contents', 'Info.plist')]).trim()
if (version !== appVersion) throw new Error('Build the current app version before creating a release ZIP.')
run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '-R',
  'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and identifier "com.chorono.editor"', app])
run('/usr/bin/xcrun', ['stapler', 'validate', app])

const staging = await mkdtemp(join(output, '.update-zip-'))
const name = 'Chorono-Editor-' + version + '-mac-arm64.zip'
const path = join(output, name)
try {
  const archive = join(staging, name)
  run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, archive])
  const digest = createHash('sha512')
  for await (const chunk of createReadStream(archive)) digest.update(chunk)
  const { size } = await stat(archive)
  await link(archive, path)
  console.log(JSON.stringify({ version, target: 'mac-arm64', path, size, sha512: digest.digest('base64') }, null, 2))
} finally { await rm(staging, { recursive: true, force: true }) }

/** Stop immediately if the platform rejects the signature or archive. */
function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || command + ' failed.')
  return result.stdout
}
