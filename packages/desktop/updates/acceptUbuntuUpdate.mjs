import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (process.platform !== 'linux' || process.arch !== 'x64' || process.env.CI !== 'true')
  throw new Error('Run the real DEB install acceptance on its disposable Ubuntu x64 CI runner.')

const packageName = 'chorono-editor'
const systemRoot = '/opt/Chorono Editor'
const helper = join(systemRoot, 'resources', 'update-assets', 'install-deb.py')
const existing = await lstat(systemRoot).catch(error => {
  if (error.code !== 'ENOENT') throw error
})
const query = () => spawnSync('/usr/bin/dpkg-query', ['--show', '--showformat=${Version}', packageName], { encoding: 'utf8' })
if (existing || query().status === 0) throw new Error('Use a runner without an existing Chorono installation.')

const temp = await mkdtemp(join(tmpdir(), 'chorono-native-update-'))
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const trust = { target: 'linux-x64', channel: 'stable', publicKeys: [
  publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
] }

/** Build a small synthetic system package with the production helper and
 * an ephemeral trust key. It carries no executable application or real secrets. */
async function buildFixture(version, name = packageName) {
  const stage = join(temp, name + '-' + version)
  const assets = join(stage, systemRoot.slice(1), 'resources', 'update-assets')
  await mkdir(assets, { recursive: true, mode: 0o755 })
  await mkdir(join(stage, 'DEBIAN'))
  await writeFile(join(stage, 'DEBIAN', 'control'),
    'Package: ' + name + '\nVersion: ' + version + '\nArchitecture: amd64\nMaintainer: Chorono CI <ci@example.org>\nDescription: Isolated desktop updater acceptance fixture\n')
  await copyFile(new URL('./install-deb.py', import.meta.url), join(assets, 'install-deb.py'))
  await chmod(join(assets, 'install-deb.py'), 0o755)
  await writeFile(join(assets, 'trust.json'), JSON.stringify(trust))
  const output = stage + '.deb'
  execFileSync('/usr/bin/dpkg-deb', ['--root-owner-group', '--build', stage, output])
  return output
}

/** Transfer the same newline-framed envelope and bytes as the Electron bridge.
 * sudo in this disposable runner exercises the production root helper with real
 * dpkg. The graphical PolicyKit prompt remains a signed desktop acceptance step. */
function install(bytes, version, { inputBytes = bytes, key = privateKey } = {}) {
  const payload = JSON.stringify({
    schema: 1, product: packageName, channel: 'stable', target: 'linux-x64', version,
    artifact: { url: 'https://cdn.example.org/releases/update.deb', size: bytes.length,
      sha512: createHash('sha512').update(bytes).digest('base64') },
  })
  const envelope = JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), key).toString('base64') })
  return spawnSync('/usr/bin/sudo', ['-n', helper], {
    input: Buffer.concat([Buffer.from(envelope + '\n'), inputBytes]), encoding: 'utf8',
  })
}

let attemptedInstall = false
try {
  const base = await buildFixture('0.6.1')
  const candidate = await readFile(await buildFixture('0.6.2'))
  const unrelated = await readFile(await buildFixture('0.6.2', 'chorono-other-fixture'))
  attemptedInstall = true
  execFileSync('/usr/bin/sudo', ['-n', '/usr/bin/dpkg', '--install', base])
  assert.equal(query().stdout, '0.6.1')
  for (const path of [helper, join(systemRoot, 'resources', 'update-assets', 'trust.json'),
    join(systemRoot, 'resources', 'update-assets'), join(systemRoot, 'resources'), systemRoot, '/opt', '/']) {
    const entry = await lstat(path)
    assert.equal(entry.uid, 0, path + ' must be owned by root.')
    assert.equal(entry.mode & 0o022, 0, path + ' must not be group or world writable.')
  }
  const foreignKey = generateKeyPairSync('ed25519').privateKey
  assert.match(install(candidate, '0.6.2', { key: foreignKey }).stderr, /signature could not be verified/)
  assert.match(install(candidate, '0.6.2', { inputBytes: candidate.subarray(0, -1) }).stderr, /Incomplete/)
  assert.match(install(unrelated, '0.6.2').stderr, /metadata does not match/)
  assert.equal(query().stdout, '0.6.1')
  const success = install(candidate, '0.6.2')
  assert.equal(success.status, 0, success.stderr)
  assert.equal(query().stdout, '0.6.2')
  assert.match(install(await readFile(base), '0.6.1').stderr, /only a newer version/)
  assert.equal(query().stdout, '0.6.2')
  console.log('Ubuntu signed update verified, upgraded with dpkg, and rejected untrusted, partial, cross-package and older offers.')
} finally {
  if (attemptedInstall) execFileSync('/usr/bin/sudo', ['-n', '/usr/bin/dpkg', '--purge', packageName])
  await rm(temp, { recursive: true, force: true })
}
