const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { basename, dirname, join } = require('node:path')
const { createHash } = require('node:crypto')
const { tmpdir } = require('node:os')
const { test } = require('node:test')
const { ProjectStore } = require('../store.cjs')

/** Query the broker's physical scene category, as the Asset Tree does. */
async function sceneFolders(store, key, kind) {
  const files = await store.tree(key)
  return files.find(item => item.path === 'assets').children.find(item => item.path === 'assets/scenes')
    .children.find(item => item.name === kind).children
}

/** Check real folder operations under a temporary, user-authorized root. */
test('folder projects isolate names, keep media and versions, and reject linked paths', async () => {
  const root = await fs.mkdtemp(join(tmpdir(), 'chorono-project-store-'))
  try {
    const profile = await fs.realpath(root)
    const store = new ProjectStore(profile, profile)
    const scene = JSON.stringify({ composition: { id: 'scene' }, layers: [], timelines: [],
      assets: [{ id: 'hero', name: 'hero.png', type: 'image', url: 'data:image/png;base64,aGVybw==' }] })
    const first = await store.create({ name: '', scene, custom: false })
    const second = await store.create({ name: '', scene, custom: false })
    assert.match(first.project.name, /^.+ [A-Z][0-9][A-Z][0-9]$/)
    assert.match(second.project.name, /^.+ [A-Z][0-9][A-Z][0-9]$/)
    assert.notEqual(first.project.folder, second.project.folder)
    assert.equal(JSON.parse(first.scene).composition.id, first.project.name)
    assert.equal((await store.cards())[0].id, second.project.id)
    const copied = await store.create({ name: '', scene, custom: false, preserveComposition: true })
    assert.equal(JSON.parse(copied.scene).composition.id, 'scene')
    store.activate(first.project.key)
    const folder = first.project.folder
    const names = await fs.readdir(join(folder, 'assets/images'))
    assert.equal(names.length, 1)
    assert.equal(await fs.readFile(join(folder, 'assets/images', names[0]), 'utf8'), 'hero')
    assert.deepEqual(await store.save(first.project.key, first.scene, first.diskRevision, true),
      { ok: true, diskRevision: first.diskRevision, checkpointSaved: true })
    const entries = await store.tree(first.project.key)
    const version = entries.find(item => item.name === 'versions').children[0]
    assert.equal(await store.readVersion(first.project.key, version.path), first.scene)
    await assert.rejects(store.save(second.project.key, second.scene, second.diskRevision, false), /Open this project/)
    await fs.symlink(join(profile, 'recent-projects.json'), join(folder, 'assets/images/link.json'))
    await assert.rejects(store.readAsset(first.project.key, 'assets/images/link.json'), /links outside/)
    const runtime = store.reserveDownload('Scene.web-player__session_0123a.json')
    assert.match(runtime, /\/runtime\/.*\.json$/)
    assert.notEqual(store.reserveDownload('Scene.web-player__session_0123a.json'), runtime)
    assert.match(store.reserveDownload('frame.png'), /\/output\/render\/frame\.png$/)
    const restart = new ProjectStore(profile, profile)
    const opened = await restart.openRecent(first.project.key)
    assert.equal(opened.scene, first.scene)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('automatic backups preserve the saved source and rotate only managed copies', async () => {
  const directory = await fs.mkdtemp(join(tmpdir(), 'chorono-automatic-backup-'))
  try {
    const profile = await fs.realpath(directory)
    const store = new ProjectStore(profile, profile)
    const scene = JSON.stringify({ composition: { id: 'Main' }, layers: [], timelines: [], assets: [],
      editorSession: { version: 2, workspace2D: { activeId: 'main', scenes: [{ id: 'main' }, {
        id: 'second', present: { composition: { id: 'Second' }, layers: [], assets: [], timelines: [] },
      }] } }, projectModelScenes: [{ id: 'stage', name: 'Stage' }] })
    const { project, scene: saved, diskRevision } = await store.create({ name: 'Backups', scene, custom: false })
    const { key, folder } = project
    const automatic = join(folder, 'versions', 'automatic')
    store.activate(key)
    assert.deepEqual(await store.backups.preferences(), { enabled: false, intervalMinutes: 15, retainedCopies: 10 })
    assert.equal(await store.saveAutomaticBackup(key, saved), null)
    await assert.rejects(fs.stat(automatic), { code: 'ENOENT' })
    await assert.rejects(store.backups.setPreferences({ enabled: true, intervalMinutes: 0, retainedCopies: 1 }), /preferences/)
    const preferences = { enabled: true, intervalMinutes: 4, retainedCopies: 1 }
    await Promise.all([
      store.run(() => store.backups.setPreferences({ enabled: true })),
      store.run(() => store.backups.setPreferences({ intervalMinutes: 4 })),
      store.run(() => store.backups.setPreferences({ retainedCopies: 1 })),
    ])
    assert.deepEqual(await new ProjectStore(profile, profile).backups.preferences(), preferences)
    assert.equal((await store.save(key, saved, diskRevision, true)).ok, true)
    const manual = (await fs.readdir(join(folder, 'versions')))[0]
    const changed = JSON.parse(saved)
    changed.composition.id = 'Recovered edit'
    changed.projectModelScenes[0].name = 'Updated Stage'
    changed.editorSession.workspace2D.scenes[1].present.composition.id = 'Updated Second'
    const expected = JSON.stringify(changed)
    const first = await store.saveAutomaticBackup(key, expected)
    assert.ok(Number.isFinite(Date.parse(first.savedAt)))
    const old = (await store.backups.list(folder))[0].name
    await fs.writeFile(join(automatic, 'Keep.txt'), 'unrelated')
    const link = 'auto-2000-01-01T00-00-00-000Z-99999999.chorono.json'
    const foreign = 'auto-2000-01-01T00-00-00-000Z-88888888.chorono.json'
    await fs.symlink(join(folder, 'versions', manual), join(automatic, link))
    await fs.writeFile(join(automatic, foreign), saved)
    const environment = Buffer.from('inactive scene HDR bytes')
    const hash = createHash('sha256').update(environment).digest('hex')
    await store.renderEnvironments.add(environment, hash)
    const second = await store.saveAutomaticBackup(key, expected, [hash])
    assert.deepEqual(await fs.readFile(join(folder, 'assets', 'other', `chorono-hdr-${hash}.hdr`)), environment)
    const backup = (await store.backups.list(folder))[0].name
    const contents = await fs.readdir(automatic)
    assert.deepEqual(contents.sort(), [backup, foreign, link, 'Keep.txt', 'index.json'].sort())
    assert.notEqual(old, backup)
    assert.equal(await store.readVersion(key, 'versions/automatic/' + backup), expected)
    const reopened = new ProjectStore(profile, profile)
    await reopened.openRecent(key)
    reopened.activate(key)
    assert.deepEqual(await reopened.latestAutomaticBackup(key), { savedAt: second.savedAt })
    const versions = (await reopened.tree(key)).find(item => item.path === 'versions')
    assert.deepEqual(versions.children.find(item => item.path === 'versions/automatic').children.map(item => item.name), [backup])
    await assert.rejects(store.readVersion(key, 'versions/automatic/' + link), /Invalid version/)
    await assert.rejects(store.readVersion(key, 'versions/automatic/' + foreign), /Invalid version/)
    await assert.rejects(store.readVersion(key, 'versions/automatic/Keep.txt'), /Invalid version/)
    assert.equal(await store.readVersion(key, 'versions/' + manual), saved)
    assert.equal(await fs.readFile(join(folder, 'content', 'main.chorono.json'), 'utf8'), saved)
    assert.equal((await store.inspectRecent(key))['3d'][0].name, 'Stage')
    await assert.rejects(store.saveAutomaticBackup(key, expected, ['0'.repeat(64)]), /HDR environment.*missing/)
    assert.deepEqual((await fs.readdir(automatic)).sort(), contents.sort())
    assert.equal(await store.readVersion(key, 'versions/automatic/' + backup), expected)
    await fs.rename(join(automatic, 'index.json'), join(automatic, 'saved-index.json'))
    await fs.writeFile(join(automatic, 'index.json'), 'User file')
    await assert.rejects(store.saveAutomaticBackup(key, expected), /Invalid automatic backup index/)
    assert.equal(await fs.readFile(join(automatic, 'index.json'), 'utf8'), 'User file')
    await assert.rejects(store.saveAutomaticBackup(key, scene), /different project/)
    store.activate(null)
    await assert.rejects(store.saveAutomaticBackup(key, expected), /Open this project/)
  } finally { await fs.rm(directory, { recursive: true, force: true }) }
})


test('scene organizers mirror files and keep the same paths on rename and version restore', async () => {
  const root = await fs.mkdtemp(join(tmpdir(), 'chorono-organizer-store-'))
  try {
    const profile = await fs.realpath(root)
    const store = new ProjectStore(profile, profile)
    const source = { composition: { id: 'Project' }, layers: [], timelines: [],
      assets: [
        { id: 'model', name: 'study.glb', type: 'model3d', url: 'data:model/gltf-binary;base64,bW9kZWw=' },
        { id: 'texture', name: 'paint.png', type: 'image', url: 'data:image/png;base64,cGFpbnQ=' },
      ],
      projectModelScenes: [
        { id: 'studio', name: 'Studio', model3d: { assetId: 'model' }, assetGroups: { textures: ['texture'] } },
        { id: 'patio', name: 'Patio', model3d: { assetId: 'model' } },
      ] }
    const opened = await store.create({ name: 'Sketches', scene: JSON.stringify(source), custom: false })
    const key = opened.project.key
    store.activate(key)
    const models = await sceneFolders(store, key, '3d')
    const original = models.find(folder => folder.sceneId === 'studio')
    assert.equal(models.length, 2)
    assert.notEqual(models[0].sceneSource.path, models[1].sceneSource.path)
    assert.match(original.sceneSource.path, /^assets\/scenes\/3d\/[0-9a-f]{24}\/scene\.chorono\.json$/)
    assert.deepEqual(original.children.filter(node => node.children).map(node => node.name), ['images', 'models', 'textures'])
    const texture = original.sceneFiles.find(entry => entry.id === 'texture')
    const file = original.path + '/textures/' + texture.file
    assert.equal(Buffer.from(await store.readAsset(key, file)).toString(), 'paint')
    await fs.symlink(join(opened.project.folder, 'project.chorono.json'), join(opened.project.folder, original.path, 'images', 'outside.png'))
    await assert.rejects(store.readAsset(key, original.path + '/images/outside.png'), /links outside/)
    await assert.rejects(store.readAsset(key, original.path + '/textures/../scene.chorono.json'), /Invalid project path/)

    source.projectModelScenes[0].name = 'Studio Renamed'
    const saved = await store.save(key, JSON.stringify(source), opened.diskRevision, true)
    assert.equal(saved.ok, true)
    const renamed = (await sceneFolders(store, key, '3d')).find(folder => folder.sceneId === 'studio')
    assert.equal(renamed.path, original.path)
    const descriptor = JSON.parse(await fs.readFile(join(opened.project.folder, renamed.path, 'scene.chorono.json'), 'utf8'))
    assert.equal(descriptor.name, 'Studio Renamed')
    assert.equal(descriptor.kind, '3d')
    assert.deepEqual(descriptor.model3d, source.projectModelScenes[0].model3d)

    const legacy = join(opened.project.folder, 'scenes', basename(original.path))
    await fs.mkdir(join(legacy, 'images'), { recursive: true })
    await fs.writeFile(join(legacy, 'scene.chorono.json'), JSON.stringify({ version: 1, id: 'studio', name: 'Studio', files: [] }))
    await fs.writeFile(join(legacy, 'images', 'manual.png'), 'legacy image')
    source.projectModelScenes[0].assetGroups.textures = []
    assert.equal((await store.save(key, JSON.stringify(source), saved.diskRevision, false)).ok, true)
    const removed = (await sceneFolders(store, key, '3d')).find(folder => folder.sceneId === 'studio')
    assert.equal(removed.sceneFiles.some(entry => entry.id === 'texture'), false)
    assert.equal(Buffer.from(await store.readAsset(key, file)).toString(), 'paint')
    const legacyFolder = (await store.tree(key)).find(item => item.path === 'scenes').children[0]
    assert.equal(legacyFolder.sceneId, 'studio')
    assert.equal(Buffer.from(await store.readAsset(key, legacyFolder.path + '/images/manual.png')).toString(), 'legacy image')
    const version = (await store.tree(key)).find(item => item.path === 'versions').children[0]
    assert.deepEqual(JSON.parse(await store.readVersion(key, version.path)).projectModelScenes[0].assetGroups.textures, ['texture'])
    assert.deepEqual((await fs.readdir(join(opened.project.folder, 'assets', 'textures'))).length, 1)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('folder save, copy and versions keep inactive 2D scenes with shared and private media', async () => {
  const root = await fs.mkdtemp(join(tmpdir(), 'chorono-2d-scenes-'))
  try {
    const profile = await fs.realpath(root)
    const store = new ProjectStore(profile, profile)
    const asset = { id: 'shared', name: 'shared.png', type: 'image', url: 'data:image/png;base64,c2hhcmVk' }
    const source = { composition: { id: 'Ending' }, layers: [], timelines: [], assets: [asset],
      editorSession: { version: 2, sessionId: 'old', media: [
        { key: 'chorono-session-media:0', presentAssetIndex: 0 },
        { key: 'chorono-session-media:1', dataUrl: 'data:image/png;base64,cHJpdmF0ZQ==' },
      ], workspace2D: { activeId: 'ending', scenes: [
        { id: 'main', playhead: { timeMs: 375 }, present: { composition: { id: 'Opening' }, layers: [{ id: 'opening-text' }], timelines: [], assets: [
          { ...asset, url: 'chorono-session-media:0' },
          { ...asset, id: 'private', name: 'private.png', url: 'chorono-session-media:1' },
        ] }, history: { version: 1, past: ['key'], future: [] } },
        { id: 'ending' },
      ] } } }
    const copy = await store.create({ name: 'Film', scene: JSON.stringify(source), custom: false, preserveComposition: true })
    assert.equal(JSON.parse(copy.scene).editorSession.sessionId, copy.project.id)
    store.activate(copy.project.key)
    const images = join(copy.project.folder, 'assets/images')
    const files = await fs.readdir(images)
    assert.equal(files.length, 2)
    assert.deepEqual((await Promise.all(files.map(file => fs.readFile(join(images, file), 'utf8')))).sort(), ['private', 'shared'])
    const folders = await sceneFolders(store, copy.project.key, '2d')
    assert.equal(folders.length, 2)
    const opening = folders.find(folder => folder.sceneId === 'main')
    const ending = folders.find(folder => folder.sceneId === 'ending')
    assert.match(opening.sceneSource.path, /^assets\/scenes\/2d\/[0-9a-f]{24}\/scene\.chorono\.json$/)
    assert.notEqual(opening.sceneSource.path, ending.sceneSource.path)
    const snapshot = JSON.parse(await fs.readFile(join(copy.project.folder, opening.sceneSource.path), 'utf8'))
    assert.equal(snapshot.name, 'Opening')
    assert.equal(snapshot.source.layers[0].id, 'opening-text')
    assert.equal(snapshot.playhead.timeMs, 375)
    const privateAsset = snapshot.source.assets.find(asset => asset.id === 'private')
    assert.match(privateAsset.url, /^assets\/images\/private-/)
    assert.equal((await fs.readFile(join(copy.project.folder, privateAsset.url), 'utf8')), 'private')

    assert.equal((await store.save(copy.project.key, copy.scene, copy.diskRevision, true)).ok, true)
    assert.equal((await store.openFolder(copy.project.folder)).scene, copy.scene)
    const version = (await store.tree(copy.project.key)).find(item => item.path === 'versions').children[0]
    assert.equal(await store.readVersion(copy.project.key, version.path), copy.scene)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

/** Broker-side management keeps scene IDs stable but gives a folder copy its
 * own project identity. Simulate the OS move inside the isolated fixture. */
test('renaming, duplicating and trashing recent projects preserves ownership and preview files', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-project-management-')))
  try {
    const store = new ProjectStore(root, root)
    const scene = { composition: { id: 'Opening' }, layers: [], timelines: [], assets: [],
      editorSession: { version: 1 }, projectModelScenes: [{ id: 'studio', name: 'Studio' }] }
    const { project, diskRevision } = await store.create({ name: 'Sequence', scene: JSON.stringify(scene), custom: false })
    store.activate(project.key)
    const source = JSON.parse(await fs.readFile(join(project.folder, 'content/main.chorono.json'), 'utf8'))
    const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64')
    assert.equal(webp.readUInt32LE(4), webp.length - 8)
    const data = 'data:image/webp;base64,' + webp.toString('base64')
    assert.equal((await store.save(project.key, JSON.stringify(source), diskRevision, true,
      { '2d': { main: data }, '3d': { studio: 'data:image/png;base64,AAAA' } })).ok, true)
    const [folder] = await sceneFolders(store, project.key, '2d')
    assert.equal(folder.scenePreview, folder.path + '/preview.webp')
    assert.deepEqual(Buffer.from(await store.readAsset(project.key, folder.scenePreview)), webp)
    const browse = new ProjectStore(root, root)
    const overview = await browse.inspectRecent(project.key)
    assert.equal(overview['2d'][0].name, 'Opening')
    assert.equal(overview['3d'][0].name, 'Studio')
    assert.deepEqual(Buffer.from(await browse.readRecentPreview(project.key, overview['2d'][0].preview)), webp)
    await assert.rejects(browse.readRecentPreview(project.key, 'content/main.chorono.json'), /managed scene preview/)
    await assert.rejects(browse.tree(project.key), /Open this project/)
    assert.equal((await sceneFolders(store, project.key, '3d'))[0].scenePreview, undefined)
    await fs.symlink(root, join(project.folder, 'assets/other/external'))

    const renamed = await store.rename(project.key, 'Episode one')
    assert.equal(renamed.folder, project.folder)
    assert.equal(renamed.id, project.id)
    assert.equal((await store.cards())[0].name, 'Episode one')
    await assert.rejects(store.rename('unknown', 'Episode two'), /no longer in Recent/)
    const copy = await store.duplicate(project.key)
    assert.notEqual(copy.id, project.id)
    assert.notEqual(copy.folder, project.folder)
    assert.deepEqual(await fs.readFile(join(copy.folder, folder.scenePreview)), webp)
    assert.equal((await fs.readdir(join(copy.folder, 'versions'))).length, 1)
    await assert.rejects(fs.lstat(join(copy.folder, 'assets/other/external')), { code: 'ENOENT' })
    const copySource = JSON.parse(await fs.readFile(join(copy.folder, 'content/main.chorono.json'), 'utf8'))
    assert.equal(copySource.editorSession.sessionId, copy.id)
    assert.equal(copySource.composition.id, 'Opening')

    assert.equal(await store.trash(copy.key, () => false, () => assert.fail('Cancelled Trash must never move a project.')), false)
    assert.equal(await store.trash(copy.key, () => true, path => fs.rename(path, join(root, 'mock-trash'))), true)
    assert.deepEqual((await store.cards()).map(item => item.key), [project.key])
    assert.equal((await store.tree(project.key)).find(item => item.path === 'assets').name, 'assets')
    assert.equal((await fs.stat(project.folder)).isDirectory(), true)
    assert.equal(await store.trash(project.key, () => true, path => fs.rename(path, join(root, 'mock-active-trash'))), true)
    await assert.rejects(store.tree(project.key), /Open this project/)
    assert.deepEqual(await store.cards(), [])
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('mode lists and folder operations preserve portable references and prevent overwrites', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-mode-assets-')))
  try {
    const store = new ProjectStore(root, root)
    const scene = { composition: { id: 'Sketch', width: 800, height: 600 }, layers: [], timelines: [],
      assets: [
        { id: 'graphics-image', name: 'graphics.png', type: 'image', url: 'data:image/png;base64,Z3JhcGhpY3M=' },
        { id: 'model-image', name: 'model.png', type: 'image', url: 'data:image/png;base64,bW9kZWw=' },
      ],
      projectModelScenes: [{ id: 'studio', name: 'Studio', model3d: {}, assetGroups: { images: ['model-image'] } }] }
    const { project } = await store.create({ name: 'Modes', scene: JSON.stringify(scene), custom: false })
    store.activate(project.key)
    const assets = (await store.tree(project.key)).find(item => item.name === 'assets')
    assert.deepEqual(assets.children.find(item => item.name === '2d').assetMembers.map(item => item.id), ['graphics-image'])
    assert.deepEqual(assets.children.find(item => item.name === '3d').assetMembers.map(item => item.id), ['model-image'])
    const operation = value => store.changeAssetFolder(project.key, value)
    await operation({ kind: 'create', destination: 'assets/2d/images', name: 'Sketches' })
    await operation({ kind: 'create', destination: 'assets/3d/images', name: 'Library' })
    await fs.writeFile(join(project.folder, 'assets/2d/images/Sketches/example.png'), 'two')
    await operation({ kind: 'move', source: 'assets/2d/images/Sketches', destination: 'assets/3d/images' })
    const source = 'assets/3d/images/Sketches', destination = 'assets/3d/images/Library'
    await fs.writeFile(join(project.folder, destination, 'example.png'), 'three')
    await assert.rejects(operation({ kind: 'merge', source, destination }), /already exists/)
    assert.equal(await fs.readFile(join(project.folder, source, 'example.png'), 'utf8'), 'two')
    assert.equal(await fs.readFile(join(project.folder, destination, 'example.png'), 'utf8'), 'three')
    await fs.rename(join(project.folder, source, 'example.png'), join(project.folder, source, 'reference.png'))
    await operation({ kind: 'merge', source, destination })
    assert.equal(await fs.readFile(join(project.folder, destination, 'reference.png'), 'utf8'), 'two')
    await assert.rejects(fs.stat(join(project.folder, source)), { code: 'ENOENT' })
    await assert.rejects(operation({ kind: 'move', source: 'assets/3d/images', destination: 'assets/2d' }), /custom asset/)
    await assert.rejects(operation({ kind: 'create', destination: 'assets/scenes/2d', name: 'outside' }), /inside a project mode/)
    await store.removeRecent(project.key)
    assert.deepEqual(await store.cards(), [])
    assert.ok((await store.tree(project.key)).length > 0)
    await assert.rejects(store.openRecent(project.key), /no longer in Recent Projects/)
    assert.equal((await fs.stat(project.folder)).isDirectory(), true)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('Raw folders allow safe file copy, rename, import and move without breaking mirrors', async () => {
  const root = await fs.mkdtemp(join(tmpdir(), 'chorono-raw-assets-'))
  try {
    const profile = await fs.realpath(root)
    const store = new ProjectStore(profile, profile)
    const source = { composition: { id: 'Raw' }, layers: [], timelines: [],
      assets: [{ id: 'saved', type: 'image', name: 'saved.png', url: 'data:image/png;base64,c2F2ZWQ=' }] }
    const { project } = await store.create({ name: 'Raw', scene: JSON.stringify(source), custom: false })
    let key = project.key
    store.activate(key)
    const folder = project.folder
    const listRaw = async () => (await store.tree(key)).find(file => file.name === 'assets').children.find(file => file.name === 'raw')
    assert.equal((await listRaw()).assetLocation, 'root')
    await fs.rmdir(join(folder, 'assets/raw'))
    const reopened = await store.openFolder(folder)
    key = reopened.project.key
    store.activate(key)
    assert.equal((await listRaw()).assetLocation, 'root')

    const external = join(profile, 'reference.png')
    await fs.writeFile(external, 'art')
    await store.importAssetFiles(key, 'assets/raw', [external])
    assert.deepEqual((await listRaw()).children.map(file => file.assetLocation), ['entry'])
    assert.equal(await fs.readFile(external, 'utf8'), 'art')
    const run = operation => store.changeAssetFolder(key, operation)
    await run({ kind: 'copy', source: 'assets/raw/reference.png', destination: 'assets/raw' })
    await run({ kind: 'rename', source: 'assets/raw/reference copy.png', name: 'REFERENCE copy.png' })
    assert.ok((await fs.readdir(join(folder, 'assets/raw'))).includes('REFERENCE copy.png'))
    await run({ kind: 'create', destination: 'assets/raw', name: 'Source' })
    await run({ kind: 'move', source: 'assets/raw/reference.png', destination: 'assets/raw/Source' })
    await run({ kind: 'copy', source: 'assets/raw/Source', destination: 'assets/2d/images' })
    assert.equal(Buffer.from(await store.readAsset(key, 'assets/2d/images/Source/reference.png')).toString(), 'art')
    await assert.rejects(run({ kind: 'rename', source: 'assets/raw/REFERENCE copy.png', name: 'Source' }), { code: 'EEXIST' })
    const mirror = (await fs.readdir(join(folder, 'assets/images')))[0]
    await assert.rejects(run({ kind: 'move', source: 'assets/images/' + mirror, destination: 'assets/raw' }), /custom asset/)
    assert.equal(await fs.readFile(join(folder, 'assets/images', mirror), 'utf8'), 'saved')
    await fs.symlink(external, join(folder, 'assets/raw/Source/linked.png'))
    await assert.rejects(run({ kind: 'copy', source: 'assets/raw/Source', destination: 'assets/3d/images' }), /regular files/)
    assert.deepEqual(await fs.readdir(join(folder, 'assets/3d/images')), [])
    const nativeFolder = join(profile, 'Raw bundle')
    await fs.mkdir(nativeFolder)
    await fs.writeFile(join(nativeFolder, 'notes.txt'), 'notes')
    await assert.rejects(store.importAssetFiles(key, 'assets/raw', [nativeFolder, nativeFolder]), /already exists/)
    assert.ok(!(await fs.readdir(join(folder, 'assets/raw'))).includes('Raw bundle'))
    await store.importAssetFiles(key, 'assets/raw', [nativeFolder])
    assert.equal(await fs.readFile(join(folder, 'assets/raw/Raw bundle/notes.txt'), 'utf8'), 'notes')
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('settings default folder survives a new store and controls folder creation', async () => {
  const root = await fs.mkdtemp(join(tmpdir(), 'chorono-folder-setting-'))
  try {
    const profile = await fs.realpath(root)
    const destination = join(profile, 'picked')
    await fs.mkdir(destination)
    const first = new ProjectStore(profile, profile)
    await first.setDefaultFolder(destination)
    const reopened = new ProjectStore(profile, profile)
    assert.equal(await reopened.configuredDefaultFolder(), destination)
    const scene = JSON.stringify({ composition: { id: 'scene' }, layers: [], timelines: [], assets: [] })
    const created = await reopened.create({ name: 'Settings Project', scene, custom: false })
    assert.equal(created.project.folder, join(destination, 'Settings Project'))
    await reopened.setDefaultFolder(null)
    assert.equal(await first.configuredDefaultFolder(), join(profile, 'Chorono Projects'))
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('two brokers saving the same opened revision produce one source and one checkpoint', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-project-revision-')))
  try {
    const profile = await fs.mkdtemp(join(root, 'profile-'))
    const a = new ProjectStore(root, root), b = new ProjectStore(profile, root)
    const source = { composition: { id: 'Initial' }, layers: [], timelines: [], assets: [] }
    const first = await a.create({ name: 'Revision', scene: JSON.stringify(source), custom: false })
    const stale = await b.openFolder(first.project.folder)
    assert.equal(stale.diskRevision, first.diskRevision)
    const { key, folder } = first.project
    a.activate(key)
    b.activate(key)

    const left = JSON.stringify({ ...source, composition: { id: 'Left' } })
    const right = JSON.stringify({ ...source, composition: { id: 'Right' } })
    const results = await Promise.all([
      a.save(key, left, first.diskRevision, true),
      b.save(key, right, stale.diskRevision, true),
    ])
    const saved = results.find(result => result.ok)
    assert.equal(results.filter(result => result.ok).length, 1)
    assert.equal(saved.checkpointSaved, true)
    assert.deepEqual(results.find(result => !result.ok), { ok: false, code: 'REVISION_CONFLICT' })

    const latest = await b.openRecent(key)
    assert.equal(latest.diskRevision, saved.diskRevision)
    assert.equal(latest.scene, results[0].ok ? left : right)
    const [checkpoint, ...others] = await fs.readdir(join(folder, 'versions'))
    assert.equal(others.length, 0)
    assert.equal(await b.readVersion(key, 'versions/' + checkpoint), latest.scene)

    const restored = await b.save(key, first.scene, latest.diskRevision, false)
    assert.deepEqual(restored, { ok: true, diskRevision: first.diskRevision })
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('external source changes reject a stale save before and during preparation', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-project-external-revision-')))
  try {
    const store = new ProjectStore(root, root)
    const source = { composition: { id: 'Initial' }, layers: [], timelines: [], assets: [] }
    const { project, diskRevision } = await store.create({ name: 'External Revision', scene: JSON.stringify(source), custom: false })
    store.activate(project.key)
    const filename = join(project.folder, 'content/main.chorono.json')
    const [view] = await sceneFolders(store, project.key, '2d')
    const mirror = join(project.folder, view.sceneSource.path)
    const savedMirror = await fs.readFile(mirror, 'utf8')
    const external = JSON.stringify({ ...source, composition: { id: 'Changed outside' } })
    let prepareCount = 0
    store.renderEnvironments.mirror = async () => {
      prepareCount++
      await fs.writeFile(filename, external + '\n')
    }
    await fs.writeFile(filename, external)
    const candidate = JSON.stringify({ ...source, composition: { id: 'Draft' } })
    assert.deepEqual(await store.save(project.key, candidate, diskRevision, true), { ok: false, code: 'REVISION_CONFLICT' })
    assert.equal(prepareCount, 0)

    const reloaded = await store.openRecent(project.key)
    assert.deepEqual(await store.save(project.key, candidate, reloaded.diskRevision, true), { ok: false, code: 'REVISION_CONFLICT' })
    assert.equal(prepareCount, 1)
    assert.equal(await fs.readFile(filename, 'utf8'), external + '\n')
    assert.equal(await fs.readFile(mirror, 'utf8'), savedMirror)
    assert.deepEqual(await fs.readdir(join(project.folder, 'versions')), [])
    assert.deepEqual((await fs.readdir(join(project.folder, 'content'))).sort(), ['.chorono-save.lock', 'main.chorono.json'])
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('an interrupted Game source commit preserves the last revision, scene mirror and checkpoint', async context => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-game-save-interruption-')))
  try {
    const store = new ProjectStore(root, root)
    const source = {
      composition: { id: 'Opening' }, assets: [], layers: [], timelines: [],
      editorSession: {
        version: 3, sessionId: 'original',
        history: { version: 1, nodes: [], past: [], future: [], droppedSteps: 0 },
        workspace2D: { activeId: 'main', scenes: [{ id: 'main' }] },
        gameWorkspace: {
          past: [null], future: [], activeLevelId: 'court',
          present: {
            version: 1, games: [{ id: 'game', name: 'Game', entryLevelId: 'court', levelIds: ['court'] }],
            levels: [{ id: 'court', name: 'Courtyard', width: 640, height: 480, entities: [], spawns: [], exits: [] }],
            definitions: [],
          },
        },
      },
    }
    const opened = await store.create({ name: 'Interrupted Game Save', scene: JSON.stringify(source), custom: false, preserveComposition: true })
    const { key, folder } = opened.project
    const contentDirectory = join(folder, 'content')
    const authoritativeFile = join(contentDirectory, 'main.chorono.json')
    const versionsDirectory = join(folder, 'versions')
    store.activate(key)
    const committed = await store.save(key, opened.scene, opened.diskRevision, true)
    assert.deepEqual(committed, { ok: true, diskRevision: opened.diskRevision, checkpointSaved: true })
    const [view] = await sceneFolders(store, key, '2d')
    const mirrorFile = join(folder, view.sceneSource.path)
    const beforeMirror = await fs.readFile(mirrorFile, 'utf8')
    const versions = await fs.readdir(versionsDirectory)
    assert.equal(versions.length, 1)

    const edited = JSON.parse(opened.scene)
    edited.composition.id = 'Revised Opening'
    edited.editorSession.gameWorkspace.present.levels[0].name = 'Revised Courtyard'
    const draft = JSON.stringify(edited)
    const writeFile = fs.writeFile
    const rename = fs.rename
    const injections = [
      {
        label: 'disk full after a partial temporary write', method: 'writeFile', original: writeFile, code: 'ENOSPC',
        matches: ([file, text]) => dirname(file) === contentDirectory && basename(file).startsWith('.chorono-') && text === draft,
        stage: async ([file, , options]) => writeFile(file, draft.slice(0, 24), options),
      },
      {
        label: 'rename fails after the full temporary write', method: 'rename', original: rename, code: 'EIO',
        matches: ([, destination]) => destination === authoritativeFile,
        stage: async ([temporary]) => assert.equal(await fs.readFile(temporary, 'utf8'), draft),
      },
    ]
    for (const injection of injections) await context.test(injection.label, async testContext => {
      let interrupted = 0
      testContext.mock.method(fs, injection.method, async (...args) => {
        if (!injection.matches(args)) return injection.original(...args)
        await injection.stage(args)
        interrupted++
        throw Object.assign(new Error(injection.label), { code: injection.code })
      })
      await assert.rejects(store.save(key, draft, committed.diskRevision, true), { code: injection.code })
      assert.equal(interrupted, 1)
      assert.deepEqual((await fs.readdir(contentDirectory)).sort(), ['.chorono-save.lock', 'main.chorono.json'])
      assert.equal(await fs.readFile(mirrorFile, 'utf8'), beforeMirror)
      assert.deepEqual(await fs.readdir(versionsDirectory), versions)
      const readerProfile = await fs.mkdtemp(join(root, 'fresh-reader-'))
      const reader = new ProjectStore(readerProfile, root)
      const reopened = await reader.openFolder(folder)
      reader.activate(reopened.project.key)
      assert.equal(reopened.scene, opened.scene)
      assert.equal(reopened.diskRevision, committed.diskRevision)
      assert.equal(await reader.readVersion(key, 'versions/' + versions[0]), opened.scene)
    })

    const retry = await store.save(key, draft, committed.diskRevision, true)
    assert.equal(retry.ok, true)
    assert.equal(retry.checkpointSaved, true)
    assert.notEqual(retry.diskRevision, committed.diskRevision)
    const reopened = await store.openFolder(folder)
    assert.equal(reopened.scene, draft)
    assert.equal(reopened.diskRevision, retry.diskRevision)
    assert.equal(JSON.parse(await fs.readFile(mirrorFile, 'utf8')).source.composition.id, 'Revised Opening')
    const afterVersions = await fs.readdir(versionsDirectory)
    assert.equal(afterVersions.length, 2)
    assert.equal(await store.readVersion(key, 'versions/' + versions[0]), opened.scene)
    assert.equal(await store.readVersion(key, 'versions/' + afterVersions.find(name => name !== versions[0])), draft)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('a checkpoint failure returns the successfully published project revision', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-project-checkpoint-failure-')))
  try {
    const store = new ProjectStore(root, root)
    const source = { composition: { id: 'Initial' }, layers: [], timelines: [], assets: [] }
    const opened = await store.create({ name: 'Failed Checkpoint', scene: JSON.stringify(source), custom: false })
    const { key, folder } = opened.project
    store.activate(key)
    await fs.rmdir(join(folder, 'versions'))
    const draft = JSON.stringify({ ...source, composition: { id: 'Saved' } })
    const result = await store.save(key, draft, opened.diskRevision, true)
    assert.equal(result.ok, true)
    assert.equal(result.checkpointSaved, false)
    assert.notEqual(result.diskRevision, opened.diskRevision)
    assert.equal((await store.openRecent(key)).scene, draft)
    assert.equal((await store.save(key, opened.scene, result.diskRevision, false)).ok, true)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('a save failure reports whether the source was actually published', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-project-views-failure-')))
  try {
    const store = new ProjectStore(root, root)
    const source = { composition: { id: 'Initial' }, layers: [], timelines: [], assets: [] }
    const opened = await store.create({ name: 'Views Failure', scene: JSON.stringify(source), custom: false })
    const { key, folder } = opened.project
    store.activate(key)
    const views = join(folder, 'assets/scenes/2d')
    await fs.rename(views, views + '.old')
    await fs.writeFile(views, 'occupied')
    const invalid = JSON.stringify({ ...source, projectModelScenes: [{ id: 'bad-model', name: 'Invalid', assetGroups: { models: 'invalid' } }] })
    await assert.rejects(store.save(key, invalid, opened.diskRevision, false), /Invalid 3D scene asset links/)
    assert.equal((await store.openRecent(key)).diskRevision, opened.diskRevision)

    const draft = JSON.stringify({ ...source, composition: { id: 'Saved' } })
    const published = await store.save(key, draft, opened.diskRevision, true)
    assert.equal(published.ok, true)
    assert.equal(published.mirrorsSaved, false)
    assert.equal(published.checkpointSaved, true)
    assert.equal((await store.openRecent(key)).scene, draft)

    await fs.unlink(views)
    await fs.rename(views + '.old', views)
    assert.deepEqual(await store.save(key, draft, published.diskRevision, false), { ok: true, diskRevision: published.diskRevision })
    const [view] = await sceneFolders(store, key, '2d')
    assert.equal(JSON.parse(await fs.readFile(join(folder, view.sceneSource.path), 'utf8')).source.composition.id, 'Saved')
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('a first Game adds canonical folders inside the existing project and preserves legacy scenes', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-game-folders-')))
  try {
    const store = new ProjectStore(root, root)
    const canvas = { composition: { id: 'Illustrations' }, layers: [], timelines: [], assets: [] }
    const workspace2D = { activeId: 'active', scenes: [{ id: 'menu', present: canvas }, { id: 'active' }] }
    const opened = await store.create({ name: 'Game Folders', custom: false,
      scene: JSON.stringify({ ...canvas, editorSession: { version: 2, workspace2D } }) })
    const { key, folder, id } = opened.project
    store.activate(key)
    assert.equal((await store.tree(key)).some(item => item.path === 'game'), false)
    const before = await sceneFolders(store, key, '2d')
    const snapshotPaths = before.map(item => item.sceneSource.path)
    const beforeSnapshots = await Promise.all(snapshotPaths.map(path => fs.readFile(join(folder, path), 'utf8')))

    const game = { version: 1, games: [{ id: 'valley', name: 'Valley', levelIds: ['court'], entryLevelId: 'court' }],
      levels: [{ id: 'court', name: 'Courtyard', width: 960, height: 540, entities: [], spawns: [], exits: [] }],
      definitions: [], libraryFolders: { 'level/court': 'game/levels/Outdoor' } }
    const gameWorkspace = { present: game, past: [null], future: [], activeLevelId: 'court' }
    const savedSource = JSON.stringify({ ...canvas, editorSession: { version: 3, sessionId: id, workspace2D, gameWorkspace } })
    const saved = await store.save(key, savedSource, opened.diskRevision, true)
    assert.equal(saved.ok, true)
    assert.equal(saved.checkpointSaved, true)
    assert.equal(saved.mirrorsSaved, undefined)
    assert.match(saved.diskRevision, /^[a-f0-9]{64}$/)
    assert.notEqual(saved.diskRevision, opened.diskRevision)
    const folders = ['ai', 'components', 'config', 'core', 'data', 'game-flow', 'game-objects', 'gameplay',
      'input', 'levels', 'physics', 'prefabs', 'scripts', 'settings', 'ui']
    assert.deepEqual((await fs.readdir(join(folder, 'game'))).sort(), folders)
    const list = await store.tree(key)
    const library = list.find(item => item.path === 'game')
    assert.ok(list.find(item => item.path === 'assets'))
    assert.equal(library.assetLocation, 'root')
    assert.deepEqual(library.children.map(item => item.path).sort(), folders.map(name => 'game/' + name))
    assert.equal(library.children.find(item => item.name === 'levels').assetLocation, 'root')
    assert.equal(library.children.find(item => item.name === 'config').assetLocation, undefined)
    assert.equal(library.children.find(item => item.name === 'settings').assetLocation, undefined)
    assert.deepEqual((await sceneFolders(store, key, '2d')).map(item => item.sceneSource.path), snapshotPaths)
    assert.deepEqual(await Promise.all(snapshotPaths.map(path => fs.readFile(join(folder, path), 'utf8'))), beforeSnapshots)

    const notes = join(root, 'scene-notes.txt')
    await fs.writeFile(notes, 'Courtyard blockout')
    await store.changeAssetFolder(key, { kind: 'create', destination: 'game/levels', name: 'Outdoor' })
    await store.importAssetFiles(key, 'game/levels/Outdoor', [notes])
    assert.equal(await fs.readFile(notes, 'utf8'), 'Courtyard blockout')
    await assert.rejects(store.importAssetFiles(key, 'game/settings', [notes]), /Choose a folder/)
    await assert.rejects(store.changeAssetFolder(key, { kind: 'create', destination: 'game/config', name: 'Unsafe' }), /Choose a folder/)
    await assert.rejects(store.changeAssetFolder(key, { kind: 'rename', source: 'game/levels', name: 'Unsafe' }), /custom asset/)
    await assert.rejects(store.readAsset(key, 'game/levels/../settings/scene-notes.txt'), /Invalid project path/)

    const restart = new ProjectStore(root, root)
    const reopened = await restart.openRecent(key)
    restart.activate(reopened.project.key)
    assert.equal(reopened.project.id, id)
    assert.equal(reopened.diskRevision, saved.diskRevision)
    assert.equal(reopened.scene, savedSource)
    assert.equal(Buffer.from(await restart.readAsset(key, 'game/levels/Outdoor/scene-notes.txt')).toString(), 'Courtyard blockout')
    await assert.rejects(restart.readAsset(key, 'game/levels/Outdoor/scene-notes.txt', 4), /file is too large/)
    const gameRoot = (await restart.tree(key)).find(item => item.path === 'game')
    const [outdoor] = gameRoot.children.find(item => item.name === 'levels').children
    assert.equal(outdoor.assetLocation, 'entry')
    assert.equal(outdoor.children[0].assetLocation, 'entry')
    const version = (await restart.tree(key)).find(item => item.name === 'versions').children[0]
    assert.equal(await restart.readVersion(key, version.path), savedSource)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('Game session v3 survives native copy, save, checkpoint and reopen with its 2D entries', async () => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-game-workspace-')))
  try {
    const store = new ProjectStore(root, root)
    const layers = [], timelines = [], assets = []
    const game = { version: 1, games: [{ id: 'valley', name: 'Valley', levelIds: ['court'], entryLevelId: 'court' }],
      levels: [{ id: 'court', name: 'Courtyard', width: 640, height: 480, entities: [], spawns: [], exits: [] }], definitions: [] }
    const gameWorkspace = { present: game, past: [null], future: [], activeLevelId: 'court' }
    const history = { version: 1, nodes: [], past: [], future: [], droppedSteps: 0 }
    const workspace2D = { activeId: 'active', scenes: [{ id: 'menu', present: { composition: { id: 'Menu' }, layers, timelines, assets }, history }, { id: 'active' }] }
    const scene = { composition: { id: 'Opening' }, layers, timelines, assets,
      editorSession: { version: 3, sessionId: 'original', history, workspace2D, gameWorkspace } }
    const opened = await store.create({ name: 'Valley', scene: JSON.stringify(scene), custom: false, preserveComposition: true })
    const { key, id } = opened.project
    store.activate(key)
    const expected = { ...scene.editorSession, sessionId: id }
    assert.deepEqual(JSON.parse(opened.scene).editorSession, expected)
    assert.equal((await fs.stat(join(opened.project.folder, 'game/levels'))).isDirectory(), true)
    assert.deepEqual((await sceneFolders(store, key, '2d')).map(folder => folder.sceneId).sort(), ['active', 'menu'])
    assert.equal((await store.save(key, opened.scene, opened.diskRevision, true)).ok, true)
    const version = (await store.tree(key)).find(item => item.name === 'versions').children[0]
    assert.deepEqual(JSON.parse(await store.readVersion(key, version.path)).editorSession, expected)

    const copied = await store.duplicate(key)
    const reopened = await store.openRecent(copied.key)
    assert.deepEqual(JSON.parse(reopened.scene).editorSession, { ...expected, sessionId: copied.id })
    assert.notEqual(reopened.diskRevision, opened.diskRevision)

    const draft = JSON.parse(opened.scene)
    draft.editorSession.gameWorkspace.present.levels[0].name = 'Unsaved courtyard'
    const otherProfile = await fs.mkdtemp(join(root, 'game-editor-'))
    const secondEditor = new ProjectStore(otherProfile, root)
    const secondOpen = await secondEditor.openFolder(opened.project.folder)
    secondEditor.activate(key)
    const winner = JSON.parse(secondOpen.scene)
    winner.editorSession.gameWorkspace.present.levels[0].name = 'Saved courtyard'
    assert.equal((await secondEditor.save(key, JSON.stringify(winner), secondOpen.diskRevision, false)).ok, true)
    assert.deepEqual(await store.save(key, JSON.stringify(draft), opened.diskRevision, false), { ok: false, code: 'REVISION_CONFLICT' })

    const draftCopy = await store.create({ name: 'Valley Draft', scene: JSON.stringify(draft), custom: false, preserveComposition: true })
    const restoredCopy = await store.openRecent(draftCopy.project.key)
    assert.deepEqual(JSON.parse(restoredCopy.scene).editorSession, { ...draft.editorSession, sessionId: draftCopy.project.id })
    assert.deepEqual(JSON.parse((await store.openRecent(key)).scene).editorSession, winner.editorSession)
  } finally { await fs.rm(root, { recursive: true, force: true }) }
})

test('project frames persist across reopen and reject wrong keys, damaged bytes and links',async t=>{
  const root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'sequence-test-')))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  const store=new ProjectStore(root,root)
  const scene=JSON.stringify({composition:{id:'scene'},assets:[],layers:[],timelines:[]})
  const {project:{key,folder}}=await store.create({name:'Film',scene,custom:false})
  store.activate(key)
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ8kAAAAASUVORK5CYII=','base64')
  const digest=createHash('sha256').update(png).digest('hex')
  assert.throws(()=>store.writeSequenceFrame('different',digest,png))
  await store.writeSequenceFrame(key,digest,png)
  await store.writeSequenceFrame(key,digest,png)
  store.activate(null)
  await store.openRecent(key)
  store.activate(key)
  assert.deepEqual(await store.readSequenceFrame(digest),png)
  await assert.rejects(store.readSequenceFrame('../source'))
  const file=join(folder,'assets/render-sequences',digest+'.png')
  await fs.writeFile(file,'broken')
  await assert.rejects(store.readSequenceFrame(digest))
  await assert.rejects(store.writeSequenceFrame(key,digest,png))
  await fs.unlink(file)
  await fs.symlink(join(folder,'content/main.chorono.json'),file)
  await assert.rejects(store.readSequenceFrame(digest))
})

test('only the active project can resolve a local GLB by its verified digest', async t => {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'chorono-project-model-')))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, root)
  const scene = JSON.stringify({ composition: { id: 'model' }, layers: [], assets: [], timelines: [] })
  const { project } = await store.create({ name: 'Hero', scene, custom: false })
  const glb = Buffer.alloc(20)
  glb.write('glTF')
  glb.writeUInt32LE(2, 4)
  glb.writeUInt32LE(glb.length, 8)
  const digest = createHash('sha256').update(glb).digest('hex')
  const file = join(project.folder, 'assets/models', digest + '.glb')
  await assert.rejects(store.readProjectModel(digest))
  store.activate(project.key)
  await assert.rejects(store.writeProjectModel('stale-key', digest, glb))
  await store.writeProjectModel(project.key, digest, glb)
  await store.writeProjectModel(project.key, digest, glb)
  await assert.rejects(store.writeProjectModel(project.key, '0'.repeat(64), glb), /damaged/)
  await assert.rejects(store.readProjectModel('../' + digest))
  assert.deepEqual(await store.readProjectModel(digest), new Uint8Array(glb))
  await fs.appendFile(file, 'different')
  await assert.rejects(store.readProjectModel(digest), /damaged/)
  await assert.rejects(store.writeProjectModel(project.key, digest, glb), /damaged/)
  const other = join(root, 'other.glb')
  await fs.writeFile(other, glb)
  await fs.unlink(file)
  await fs.symlink(other, file)
  await assert.rejects(store.readProjectModel(digest))
  store.activate(null)
  await assert.rejects(store.readProjectModel(digest))
})
