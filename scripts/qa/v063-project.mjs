import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { chooseCommand, openGraphicsCanvas, smoke } from '../../packages/desktop/smoke.mjs'

const output = await mkdtemp(join(process.cwd(), 'build/qa-v063-project-'))
const project = 'Project operations'
const button = (root, name) => root.getByRole('button', { name, exact: true })
console.log('Evidence', output)

/** Use two deterministic PNG inputs with different dimensions and pixel colors. */
async function bitmap(page, width, color) {
  return page.evaluate(({ width, color }) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = 64
    const context = canvas.getContext('2d')
    context.fillStyle = color
    context.fillRect(0, 0, width, 64)
    return canvas.toDataURL().split(',')[1]
  }, { width, color })
}

/** Decode MCP's PNG in the packaged browser, checking actual paint rather than
 * relying on asset metadata or screen placement. Compare solid pixels only. */
async function verifyPaint(page, call, name) {
  const preview = await call('render_preview', { timeMs: 0, width: 640 })
  const samples = await page.evaluate(async data => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')
    context.drawImage(img, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let previous = 0, current = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] !== 255) continue
      if (pixels[i] === 17 && pixels[i + 1] === 51 && pixels[i + 2] === 187) previous++
      if (pixels[i] === 204 && pixels[i + 1] === 102 && pixels[i + 2] === 51) current++
    }
    return { previous, current }
  }, preview.data)
  await writeFile(join(output, name + '.png'), Buffer.from(preview.data, 'base64'))
  assert.ok(samples.current > 0 && samples.previous === 0, JSON.stringify(samples))
  console.log('Paint', name, samples)
}

/** Keep every grant in its original session. No profile files, tokens or
 * absolute source paths appear in the report. */
async function paired(ctx, work) {
  await exerciseDesktopMCP(ctx.page, ctx.profile, output, ctx.port, async call => {
    const read = () => call('get_scene', {})
    const list = () => call('list_project_documents', {})
    const write = async (name, args) => {
      const { revision, readToken } = await read()
      return call(name, { ...args, expectedRevision: revision, readToken })
    }
    const edit = edit => write('edit_project_2d_scene', { edit })
    const select = (kind, id) => write('select_project_document', { kind, id })
    await work({ read, list, call, write, edit, select })
  })
  // The shared helper disconnects and leaves its modal open for inspection.
  const dialog = ctx.page.getByRole('dialog', { name: 'Agent connections' })
  await button(dialog, 'Close').click()
  await dialog.waitFor({ state: 'hidden' })
}

await smoke(async ctx => {
  const { page } = ctx
  const file = await beginFolder(ctx, project)
  await openGraphicsCanvas(page)
  const original = await bitmap(page, 128, '#1133bb')
  const replacement = await bitmap(page, 256, '#cc6633')
  const label = 'Same name'
  const ids = {}
  await paired(ctx, async ({ read, list, call, write, edit, select }) => {
    const initial = await read()
    ids.main = (await list()).active2DId
    assert.ok(ids.main)
    assert.equal((await list()).readToken, undefined)
    assert.equal((await read()).currentTimeMs, initial.currentTimeMs)
    await edit({ operation: 'rename', id: ids.main, name: label })
    const imported = await write('import_asset', { name: 'blue.png', mimeType: 'image/png', data: original })
    const scene = (await read()).scene
    ids.asset = scene.layers.find(row => row.id === imported.addedLayerIds[0]).image.assetId
    const glb = await readFile('examples/3d/chorono-door-material-study.glb')
    const model = await write('import_asset', { projectSceneName: label, name: 'door.glb', mimeType: 'model/gltf-binary', data: glb.toString('base64') })
    ids.model = model.addedProjectModelSceneIds[0]
    assert.equal((await list()).documents.filter(row => row.name === label).length, 2)
    await assert.rejects(select('image', ids.model), /Unknown project document/)
    const modelData = async () => (await read()).scene.projectModelScenes.find(row => row.id === ids.model).model3d
    const firstModel = await modelData()
    const modelId = firstModel.assetId
    const reviewModel = await call('get_project_asset_usage', { assetId: modelId })
    assert.deepEqual(reviewModel.models3D, [ids.model])
    const modelBytes = await readFile('examples/3d/chorono-robot.glb')
    const changed = await write('reimport_asset', { assetId: modelId, sourceRevision: reviewModel.sourceRevision,
      name: 'robot.glb', mimeType: 'model/gltf-binary', data: modelBytes.toString('base64') })
    assert.notEqual(changed.sourceRevision, reviewModel.sourceRevision)
    const updatedModel = await modelData()
    assert.equal(updatedModel.assetId, modelId)
    assert.notEqual(updatedModel.content.instances.primary.revision, firstModel.content.instances.primary.revision)
    await write('undo')
    assert.deepEqual(await modelData(), firstModel)
    console.log('PASS native GLB reimport, model inventory revision and undo')
    const old = await read()
    await call('select_project_document', { kind: '3d', id: ids.model, expectedRevision: old.revision, readToken: old.readToken })
    const nav = page.getByRole('navigation', { name: '3D workspace · Beta', exact: true })
    await nav.waitFor()
    assert.ok((await list()).documents.find(row => row.id === ids.model).draft)
    assert.equal((await read()).writeBlocked, 'SOURCE_DRAFT_ACTIVE')
    await assert.rejects(call('edit_project_2d_scene', { edit: { operation: 'duplicate', id: ids.main },
      expectedRevision: old.revision, readToken: old.readToken }), /SOURCE_DRAFT_ACTIVE|separate editor draft/)
    await button(page, 'Apply & return').click()
    await nav.waitFor({ state: 'hidden' })
    await select('2d', ids.main)
    console.log('PASS document identity, navigation and draft protection')

    ids.second = (await edit({ operation: 'create', name: 'Second' })).id
    assert.equal((await list()).active2DId, ids.second)
    await write('create_layer', { kind: 'rect' })
    const target = (await read()).scene.layers.at(-1).id
    await write('assign_layer_image', { layerId: target, assetId: ids.asset })
    ids.copy = (await edit({ operation: 'duplicate', id: ids.main })).id
    await edit({ operation: 'rename', id: ids.copy, name: 'Copy' })
    await edit({ operation: 'remove', id: ids.copy })
    assert.ok(!(await list()).documents.some(row => row.id === ids.copy))
    await edit({ operation: 'restore', id: ids.copy })
    assert.equal((await list()).documents.find(row => row.id === ids.copy).name, 'Copy')
    await assert.rejects(edit({ operation: 'restore', id: ids.copy }), /expired/)
    await select('2d', ids.copy)
    await write('undo')
    assert.notEqual((await read()).scene.composition.id, 'Copy')
    await write('redo')
    assert.equal((await read()).scene.composition.id, 'Copy')
    console.log('PASS create, switch, duplicate, rename, removal, restore, private undo and redo')

    const usage = () => call('get_project_asset_usage', { assetId: ids.asset })
    const review = await usage()
    assert.deepEqual(review.scenes2D.map(row => row.id).sort(), [ids.main, ids.second, ids.copy].sort())
    const replace = data => write('reimport_asset', { assetId: ids.asset, sourceRevision: review.sourceRevision,
      name: 'orange.png', mimeType: 'image/png', data })
    const before = await read()
    await assert.rejects(replace('AQIDBA=='))
    assert.equal((await read()).revision, before.revision)
    assert.deepEqual(await usage(), review)
    const result = await replace(replacement)
    assert.notEqual(result.sourceRevision, review.sourceRevision)
    await assert.rejects(replace(original), /Asset changed/)
    const width = async () => (await read()).scene.assets.find(asset => asset.id === ids.asset).width
    assert.equal(await width(), 256)
    await write('undo')
    assert.equal(await width(), 128)
    await write('redo')
    assert.equal(await width(), 256)
    for (const id of [ids.second, ids.main]) {
      await select('2d', id)
      assert.equal(await width(), 256)
      await verifyPaint(page, call, id)
    }
    console.log('PASS native PNG refresh, corrupt bytes, stale replacement, undo/redo and cross-canvas reads')
  })
  await chooseCommand(page, 'File', 'Save Project')
  for (let i = 0; i < 50; ++i) {
    if (JSON.parse(await readFile(file, 'utf8')).editorSession?.workspace2D?.scenes.length === 3) break
    await delay(100)
  }
  const saved = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(saved.editorSession.workspace2D.scenes.length, 3)
  assert.equal(saved.assets.find(asset => asset.id === ids.asset).width, 256)
  await ctx.restart()
  const home = ctx.page.getByRole('region', { name: 'Chorono Home', exact: true })
  await button(home, 'Recent projects').click()
  await home.locator('.desktop-project-card').filter({ hasText: project }).click()
  await button(home, 'Open Project').click()
  await openGraphicsCanvas(ctx.page)
  await paired(ctx, async ({ read, list, select, call }) => {
    assert.equal((await list()).documents.length, 4)
    for (const id of [ids.copy, ids.second, ids.main]) {
      await select('2d', id)
      assert.equal((await read()).scene.assets.find(asset => asset.id === ids.asset).width, 256)
      await verifyPaint(ctx.page, call, 'reopened-' + id)
    }
  })
  console.log('PASS real folder save, restart and reopening all three consumers')

  const reopened = ctx.page
  const mode = name => button(reopened.getByRole('navigation', { name: 'Editor mode' }), name)
  const image = reopened.getByRole('region', { name: 'Texture Mode editor' })
  await mode('Image Editor').click()
  await button(reopened, 'New image').click()
  await reopened.getByLabel('Document name', { exact: true }).fill('Paint')
  await button(reopened, 'Create image').click()
  const title = image.getByLabel('Image document name', { exact: true })
  await title.fill(label)
  await title.press('Tab')
  await button(image, 'Save').click()
  await image.getByText('Saved locally', { exact: true }).waitFor()
  await button(image, 'Back to library').click()
  await mode('2D Graphics & Animation').click()
  await openGraphicsCanvas(reopened)
  await paired(ctx, async ({ read, list, select }) => {
    const matches = (await list()).documents.filter(row => row.name === label)
    assert.deepEqual(matches.map(row => row.kind).sort(), ['2d', '3d', 'image'])
    const { id } = matches.find(row => row.kind === 'image')
    await select('image', id)
    await title.waitFor()
    assert.equal(await title.inputValue(), label)
    assert.equal((await read()).writeBlocked, 'SOURCE_DRAFT_ACTIVE')
    assert.ok((await list()).documents.find(row => row.kind === 'image' && row.id === id).draft)
    await button(image, 'Back to library').click()
    await image.waitFor({ state: 'hidden' })
    await select('2d', ids.main)
  })
  console.log('PASS three matching names, real image draft, read-only inspection and return')
})
