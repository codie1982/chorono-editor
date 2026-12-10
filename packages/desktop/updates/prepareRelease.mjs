import { execFileSync } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const platforms = {
  'mac-arm64': ['darwin', 'arm64', 'mac-arm64.zip', 'mac-arm64'],
  'mac-x64': ['darwin', 'x64', 'mac-x64.zip', 'mac'],
  'windows-x64': ['win32', 'x64', 'windows-x64.zip'],
  'linux-x64': ['linux', 'x64', 'ubuntu-x64.deb'],
}
const [command, channel, version, target] = process.argv.slice(2)
const platform = platforms[target]
const versionPattern = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const prerelease = version?.split(/-(.*)/s)[1]
if (!platform || !['stable', 'beta'].includes(channel) || !version || version.length > 80 || !versionPattern.test(version) ||
    (channel === 'beta') !== Boolean(prerelease) || prerelease?.split('.').some(part => /^0[0-9]+$/.test(part)))
  throw new Error('Provide a supported platform and a stable or beta SemVer matching its channel.')
if (process.platform !== platform[0] || process.arch !== platform[1])
  throw new Error('The workflow must run on the requested platform and architecture.')

const metadataPath = new URL('../package.json', import.meta.url)
const name = 'Chorono-Editor-' + version + '-' + platform[2]

if (command === 'version') {
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'))
  metadata.version = version
  await writeFile(metadataPath, JSON.stringify(metadata, null, 2) + '\n')
} else if (command === 'package' || command === 'manifest') {
  const output = process.env.CHORONO_DESKTOP_OUTPUT_ROOT
  if (!output) throw new Error('Set the release output directory.')
  const filename = join(output, name)
  const { size } = await stat(filename)
  if (size <= 0 || size > 4 * 1024 ** 3) throw new Error('Package size exceeds CMS upload policy.')
  if (command === 'manifest') {
    if (process.env.CHORONO_REVIEW_RENDER_RUNTIME) throw new Error('Review packages cannot be signed for CMS.')
    if (platform[3]) verifyMacBundle(join(output, platform[3], 'Chorono Editor.app'))
    await writeManifest(filename, size)
  } else if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, 'package=' + filename + '\n')
  }
} else throw new Error('Expected version, package or manifest.')

/** Require the expected native version, Developer ID signature and notarization. */
function verifyMacBundle(bundle) {
  const installed = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString',
    join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim()
  if (installed !== version) throw new Error('The app bundle version differs from the requested release.')
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', '-R',
    'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and identifier "com.chorono.editor"', bundle])
  execFileSync('/usr/bin/xcrun', ['stapler', 'validate', bundle])
}

/** Sign the exact hashed archive and export only the archive and its envelope. */
async function writeManifest(filename, size) {
  if (!process.env.CHORONO_UPDATE_SIGNING_KEY) throw new Error('Configure the Ed25519 release signing secret.')
  const key = createPrivateKey(process.env.CHORONO_UPDATE_SIGNING_KEY)
  const publicKey = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')
  if (key.asymmetricKeyType !== 'ed25519' || publicKey !== process.env.CHORONO_UPDATE_PUBLIC_KEYS)
    throw new Error('The configured release and public keys do not match.')
  const digest = createHash('sha512')
  for await (const bytes of createReadStream(filename)) digest.update(bytes)
  const payload = JSON.stringify({ schema: 1, product: 'chorono-editor', channel, target, version, artifact: {
    url: 'https://cdn.chorono.com/releases/' + version + '/' + name, size, sha512: digest.digest('base64'),
  } })
  const envelope = { payload, signature: sign(null, Buffer.from(payload), key).toString('base64') }
  const manifest = filename + '.manifest.json'
  await writeFile(manifest, JSON.stringify(envelope, null, 2) + '\n', { flag: 'wx' })
  if (process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, 'package=' + filename + '\nmanifest=' + manifest + '\n')
}
