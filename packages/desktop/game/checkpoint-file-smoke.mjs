import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

/** Write the previous Player's IndexedDB representation in this test profile. */
async function seedLegacyCheckpoint(page, key, record) {
  await page.evaluate(({ key, record }) => new Promise((resolve, reject) => {
    const request = indexedDB.open('chorono-game-checkpoints-v1', 1)
    request.onerror = () => reject(request.error)
    request.onupgradeneeded = () => request.result.createObjectStore('slots')
    request.onsuccess = () => {
      const database = request.result
      const tx = database.transaction('slots', 'readwrite')
      tx.objectStore('slots').put(record, key)
      tx.oncomplete = () => { database.close(); resolve() }
      tx.onabort = () => { database.close(); reject(tx.error) }
    }
  }), { key, record })
}

/** Verify the signed Player's native checkpoint bridge with a fresh profile.
 * The test only damages its own slot after checking exact published bytes. */
async function verifyCheckpointFiles(bundle) {
  const resources = join(bundle, 'Contents', 'Resources', 'game')
  const { id, project } = JSON.parse(await readFile(join(resources, 'game.json'), 'utf8'))
  const { runtimeVersion } = JSON.parse(await readFile(join(resources, 'manifest.json'), 'utf8'))
  const { name } = project.games.find(game => game.id === id)
  const level = project.levels.find(candidate => candidate.spawns.length > 0)
  assert.ok(level, 'Choose a packaged fixture with a named spawn.')
  const executablePath = join(bundle, 'Contents', 'MacOS', (await readdir(join(bundle, 'Contents', 'MacOS')))[0])
  const profile = await mkdtemp(join(tmpdir(), 'chorono-checkpoint-profile-'))
  const key = `player:${id}:${id}:main`
  const path = join(profile, 'Game Checkpoints', `${createHash('sha256').update(key).digest('hex')}.json`)
  let app

  /** Relaunch on the same isolated userData directory to prove disk persistence. */
  async function openPlayer() {
    app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`] })
    const page = await app.firstWindow()
    await page.waitForFunction(() => typeof window.choronoGameCheckpoints?.read === 'function')
    assert.match(page.url(), /^chorono-game:\/\/player\//)
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
    return page
  }

  /** Compute checkpoint bytes independently of the production renderer code. */
  const envelope = (generation, tick) => {
    const payload = JSON.stringify({ version: 1, gameId: id, levelId: level.id, spawnId: level.spawns[0].id, tick, progress: {}, consumed: [] })
    return { version: 1, generation, bytes: Buffer.byteLength(payload), payload,
      checksum: createHash('sha256').update(JSON.stringify([key, generation, payload])).digest('hex') }
  }
  const read = (page, requested = key) => page.evaluate(value => window.choronoGameCheckpoints.read(value), requested)
  const write = (page, revision, next) => page.evaluate(args => window.choronoGameCheckpoints.compareAndSwap(...args), [key, revision, next])

  try {
    const page = await openPlayer()
    await assert.rejects(read(page, `preview:${id}:${id}:main`), /scope is unavailable/)
    assert.deepEqual(await read(page), { revision: null, record: undefined })
    const first = envelope(1, 60)
    const initial = { issuedGeneration: 1, committedGeneration: 1, current: first }
    if (runtimeVersion >= 23) {
      await seedLegacyCheckpoint(page, key, initial)
      await page.reload()
      await page.waitForFunction(async key => (await window.choronoGameCheckpoints.read(key)).record?.committedGeneration === 1, key)
      assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), initial)
    } else {
      assert.equal(await write(page, null, { issuedGeneration: 1, committedGeneration: 0 }), true)
      const reserved = await read(page)
      assert.equal(await write(page, reserved.revision, initial), true)
    }
    const committed = await read(page)
    assert.equal(await write(page, committed.revision, { ...initial, issuedGeneration: 2 }), true)
    const admitted = await read(page)
    const second = envelope(2, 120)
    const expected = { issuedGeneration: 2, committedGeneration: 2, current: second, backup: first }
    assert.equal(await write(page, admitted.revision, expected), true)
    assert.equal(await write(page, committed.revision, initial), false)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), expected)
    assert.equal((await stat(path)).mode & 0o777, 0o600)

    await app.close()
    const reopened = await openPlayer()
    assert.deepEqual((await read(reopened)).record, expected)
    const damaged = '{"committedGeneration":'
    await writeFile(path, damaged)
    const recovered = await read(reopened)
    assert.deepEqual(recovered.record, { issuedGeneration: 2, committedGeneration: 2, backup: first })
    assert.equal(await write(reopened, recovered.revision, { ...recovered.record, issuedGeneration: 3 }), true)
    assert.equal(await readFile(path, 'utf8'), damaged)
    const restore = { issuedGeneration: 3, committedGeneration: 3, current: envelope(3, 60), backup: first }
    assert.equal(await write(reopened, (await read(reopened)).revision, restore), true)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), restore)

    const output = 'build/desktop/game-qa'
    await mkdir(output, { recursive: true })
    const evidence = await mkdtemp(join(output, 'native-checkpoint-'))
    await writeFile(join(evidence, 'evidence.json'), JSON.stringify({ game: name, platform: process.platform, arch: process.arch, runtimeVersion,
      exactPublishedSlot: true, staleWriteRejected: true, privatePermissions: '0600', reopenedGeneration: 2,
      truncatedHeadRecoveredGeneration: 1, promotedGeneration: 3, damagedHeadPreservedBeforePublish: true,
      legacyIndexedDbMigrated: runtimeVersion >= 23, unauthorizedScopeRejected: true }, null, 2) + '\n')
    console.log(`Native checkpoint bridge and persisted recovery verified. ${evidence}/evidence.json`)
  } finally {
    await app?.close()
    await rm(profile, { recursive: true, force: true })
  }
}

const [bundle, ...extra] = process.argv.slice(2)
assert.ok(bundle && extra.length === 0, 'Usage: node packages/desktop/game/checkpoint-file-smoke.mjs <signed-player.app>')
await verifyCheckpointFiles(resolve(bundle))
