const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { basename, join } = require('node:path')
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
    await store.save(first.project.key, first.scene, true)
    const entries = await store.tree(first.project.key)
    const version = entries.find(item => item.name === 'versions').children[0]
    assert.equal(await store.readVersion(first.project.key, version.path), first.scene)
    await assert.rejects(store.save(second.project.key, second.scene, false), /Open this project/)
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
    const { project, scene: saved } = await store.create({ name: 'Backups', scene, custom: false })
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
    await store.save(key, saved, true)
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
    await store.save(key, JSON.stringify(source), true)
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
    await store.save(key, JSON.stringify(source), false)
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

    await store.save(copy.project.key, copy.scene, true)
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
    const { project } = await store.create({ name: 'Sequence', scene: JSON.stringify(scene), custom: false })
    store.activate(project.key)
    const source = JSON.parse(await fs.readFile(join(project.folder, 'content/main.chorono.json'), 'utf8'))
    const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64')
    assert.equal(webp.readUInt32LE(4), webp.length - 8)
    const data = 'data:image/webp;base64,' + webp.toString('base64')
    await store.save(project.key, JSON.stringify(source), true, { '2d': { main: data }, '3d': { studio: 'data:image/png;base64,AAAA' } })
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
