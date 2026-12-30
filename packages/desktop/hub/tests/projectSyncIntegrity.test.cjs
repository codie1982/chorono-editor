const assert = require('node:assert/strict')
const { test } = require('node:test')
const { mkdir, mkdtemp, readFile, realpath, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { assetPath, hash, installRemote, readLocal, snapshot } = require('../sync-files.cjs')

const files = ['assets/images/image.png','assets/audio/audio.wav','assets/videos/movie.mp4',
  'assets/textures/tile.png','assets/raw/çeşme.svg','assets/fonts/type.woff','assets/models/object.glb']

/** A physical directory per case. No signed-in account or network request is used. */
async function temporaryRoot(t) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'chorono-hub-qa-')))
  t.after(() => rm(folder, { recursive: true, force: true }))
  await mkdir(join(folder, 'assets'))
  return folder
}

test('Hub HDR addresses round trip to an empty profile and reject unrelated payloads', async t => {
  const root = await temporaryRoot(t), data = Buffer.from('hdr fixture'), other = Buffer.from('changed')
  const path = 'assets/other/chorono-hdr-' + hash(data) + '.hdr'
  await assert.rejects(installRemote(root,path,other,null,hash(other),()=>{}),/immutable/)
  await installRemote(root,path,data,null,hash(data),()=>{})
  assert.deepEqual(await readLocal(root,path),data)
  assert.equal((await snapshot(root)).files.get(path).hash,hash(data))
  await writeFile(join(root,path), other)
  assert.ok((await snapshot(root)).ignored.includes(path))
  await assert.rejects(readLocal(root,path),/changed/)
})

for (const path of files) {
  const initial = Buffer.from('original'), revised = Buffer.from('revision')
  for (const action of ['first download','update','local edit','hash mismatch','account change']) {
    test(path + ' | ' + action, async t => {
      const root = await temporaryRoot(t)
      const put = (bytes, prior, expected, check = () => {}) => installRemote(root, path, bytes, prior, expected, check)
      const saved = await put(initial, null, hash(initial))
      assert.equal(saved, hash(initial))
      const file = join(root, path)
      if (action === 'first download') {
        assert.deepEqual(await readLocal(root, path, saved), initial)
        const inventory = await snapshot(root)
        assert.deepEqual([...inventory.files.keys()], [path])
        assert.equal(inventory.files.get(path).hash, saved)
        assert.equal(inventory.files.get(path).size, initial.length)
      } else if (action === 'update') {
        assert.equal(await put(revised, saved, hash(revised)), hash(revised))
        assert.deepEqual(await readFile(file), revised)
        await assert.rejects(readLocal(root, path, saved), /changed/)
      } else if (action === 'local edit') {
        await writeFile(file, 'manual')
        await assert.rejects(put(revised, saved, hash(revised)), /changed/)
        assert.equal(await readFile(file, 'utf8'), 'manual')
      } else {
        const failure = action === 'hash mismatch'
          ? put(revised, saved, saved)
          : put(revised, saved, hash(revised), () => { throw Error('signed out') })
        await assert.rejects(failure, action === 'hash mismatch' ? /verification/ : /signed out/)
        assert.deepEqual(await readFile(file), initial)
      }
    })
  }
}

for (const path of ['content/main.chorono.json','project.chorono.json','assets/asset-modes.chorono.json',
  'game/config/world.json','game/settings/input.json','assets/images/.draft','assets/models/part.',
  'assets/fonts/leading ','assets/raw/CON.png','assets/raw/' + 'x'.repeat(121),'assets/raw/e\u0301.png']) {
  test('does not synchronize reserved or nonportable entry ' + path, () => assert.equal(assetPath(path), false))
}

for (const mode of ['2d', '3d', 'image']) {
  test(mode + ' | import a library source twice, preserve edits and dependencies', async t => {
    const root = await temporaryRoot(t)
    const { createProjectSync } = require('../project-sync.cjs')
    const { randomUUID } = require('node:crypto')
    const owner = randomUUID()
    const card = { key: 'a'.repeat(64), id: randomUUID(), available: true }
    const service = createProjectSync({
      profile: root, projects: { cards: async () => [card], revealProject: async () => root },
      account: { state: () => ({ profile: { id: owner } }), request: async () => { throw Error('Offline') } },
    })
    t.after(() => service.stop())
    const payload = Buffer.from(JSON.stringify({ assets: [{ id: 'logo', url: 'data:image/png;base64,QQ==' }] }))
    const copy = () => service.importBytes(card.key, 'assets/' + mode + '/other', 'test.chorono.json', payload, owner, true)
    const path = await copy()
    assert.equal(await copy(), path)
    assert.equal((await snapshot(root)).files.size, 1)
    assert.deepEqual(await readLocal(root, path), payload)
    await writeFile(join(root, path), 'edited')
    await assert.rejects(copy(), /changed/)
    assert.equal((await readLocal(root, path)).toString(), 'edited')
  })
}
