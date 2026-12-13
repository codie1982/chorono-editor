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
