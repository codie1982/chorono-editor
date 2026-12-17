import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { chooseCommand, openGraphicsCanvas, resizeWindow, smoke } from '../../packages/desktop/smoke.mjs'

const output = await mkdtemp(join(process.cwd(), 'build/qa-v063-organizer-'))
const name = 'Organizer checks'
console.log('Evidence', output)
const button = (root, name) => root.getByRole('button', { name, exact: true })

/** Use the packaged server in the smoke profile, including a fresh source
 * read for each write. Never inspect or connect to the user's own project. */
async function paired(ctx, run) {
  await exerciseDesktopMCP(ctx.page, ctx.profile, output, ctx.port, async call => {
    const write = async (tool, args) => {
      const { revision, readToken } = await call('get_scene')
      return call(tool, { ...args, expectedRevision: revision, readToken })
    }
    await run(call, write)
  })
  await button(ctx.page.getByRole('dialog', { name: 'Agent connections' }), 'Close').click()
}

/** Import a distinctive bitmap with one native layer. */
async function image(page, call, write, name, color) {
  const data = await page.evaluate(color => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = color
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL().split(',')[1]
  }, color)
  const { addedLayerIds: [layerId] } = await write('import_asset', { name, mimeType: 'image/png', data })
  const layer = (await call('get_scene')).scene.layers.find(item => item.id === layerId)
  return { layerId, id: layer.image.assetId }
}

/** Exercise native menu shortcuts, scrolling and focus restoration with real
 * window sizes. The isolated profile and folder are owned by smoke(). */
await smoke(async ctx => {
  const { page, application } = ctx
  const file = await beginFolder(ctx, name)
  await openGraphicsCanvas(page)
  let target, loose, model
  await paired(ctx, async (call, write) => {
    target = await image(page, call, write, 'Cobalt.png', '#1133bb')
    loose = await image(page, call, write, 'Unused.png', '#cc6633')
    await write('delete_layer', { layerId: loose.layerId })
    const glb = await readFile('examples/3d/chorono-door-material-study.glb')
    const imported = await write('import_asset', { projectSceneName: 'Room', name: 'door.glb',
      mimeType: 'model/gltf-binary', data: glb.toString('base64') })
    model = imported.addedProjectModelSceneIds[0]
    const change = edit => write('edit_project_3d_scene', { edit: { id: model, ...edit } })
    await change({ operation: 'rename', name: 'Studio' })
    await change({ operation: 'link', group: 'textures', assetId: target.id })
    const { addedProjectModelSceneIds: [copy] } = await change({ operation: 'duplicate' })
    assert.ok(copy && copy !== model)
    await change({ operation: 'remove', id: copy })
    const usage = await call('get_project_dependencies', { assetId: target.id })
    assert.deepEqual(usage.consumers.map(row => row.kind), ['layer', '3d'])
    assert.equal((await call('query_scene_explorer', { search: 'type:image' })).nodes[0].id, target.layerId)
    await assert.rejects(write('edit_project_assets', { edit: { operation: 'remove', assetIds: [target.id] } }), /used/)
    assert.deepEqual((await call('get_project_dependencies', { unusedOnly: true })).assets.map(row => row.id), [loose.id])
    console.log('PASS 3D library, filtered Explorer, deletion preflight')
  })

  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  const tree = page.getByRole('region', { name: 'Project tree' })
  const filter = tree.getByLabel('Filter project assets')
  await filter.fill('Cobalt')
  const trigger = tree.locator('[data-project-asset="' + target.id + '"]').first()
  const menu = name => page.getByRole('menuitem', { name, exact: true })
  await trigger.press('Shift+F10')
  await menu('Find References').press('Enter')
  const modal = page.getByRole('dialog', { name: 'Find References' })
  await expect(modal).toBeVisible()
  await expect(modal.getByRole('region', { name: 'References' })).toContainText('Studio')
  await expect(button(modal, 'Remove unused…')).toBeDisabled()
  await modal.getByLabel('Collection name').fill('Set dressing')
  await button(modal, 'Apply to 1').click()
  await expect(modal.getByRole('status')).toContainText('updated')
  for (const [width, height] of [[1440, 900], [820, 560], [1280, 800]]) {
    await resizeWindow(application, page, width, height)
    await expect(modal).toBeInViewport({ ratio: 0.99 })
    assert.ok(await modal.evaluate(element => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight))
    await page.screenshot({ path: join(output, 'references-' + width + '.png') })
  }
  const details = modal.getByRole('region', { name: 'References' })
  await button(details, 'door.glb').click()
  await expect(details.locator('h3')).toHaveText('door.glb')
  await button(details, 'Cobalt.png').click()
  await expect(details.locator('h3')).toHaveText('Cobalt.png')
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()
  await expect(trigger).toBeFocused()
  await filter.fill('')
  await button(tree, 'Project actions').click()
  await menu('Select Unused Assets').click()
  const viewer = page.getByRole('dialog', { name: 'Dependency Viewer' })
  await expect(viewer.getByRole('status')).toContainText('1 selected')
  await expect(button(viewer, 'Remove unused…')).toBeEnabled()
  await viewer.getByLabel('Search assets').fill('missing')
  await expect(viewer).toContainText('No matching assets')
  await expect(viewer.getByRole('status')).toContainText('1 hidden by filter')
  await expect(button(viewer, 'Remove unused…')).toBeDisabled()
  await button(viewer, 'Show all').click()
  await expect(button(viewer, 'Remove unused…')).toBeEnabled()
  await button(viewer, 'Clear').click()
  await expect(button(viewer, 'Remove unused…')).toBeDisabled()
  await button(viewer, 'Close').click()
  console.log('PASS keyboard, focus, three sizes, collection and multi-selection')

  await chooseCommand(page, 'File', 'Save Project')
  await expect.poll(async () => JSON.parse(await readFile(file, 'utf8')).assetCollections?.[0]?.name).toBe('Set dressing')
  await ctx.restart()
  const home = ctx.page.getByRole('region', { name: 'Chorono Home', exact: true })
  await button(home, 'Recent projects').click()
  await home.locator('.desktop-project-card').filter({ hasText: name }).click()
  await button(home, 'Open Project').click()
  await openGraphicsCanvas(ctx.page)
  await paired(ctx, async (call, write) => {
    const { collections } = await call('get_project_dependencies')
    assert.deepEqual(collections[0].assetIds, [target.id])
    const { modelUsage } = await call('list_project_documents', { modelId: model })
    assert.deepEqual(modelUsage.folders.textures, [target.id])
    await write('edit_project_assets', { edit: { operation: 'remove', assetIds: [loose.id] } })
    assert.equal((await call('get_project_dependencies', { unusedOnly: true })).total, 0)
    await write('undo')
    assert.equal((await call('get_project_dependencies', { unusedOnly: true })).assets[0].id, loose.id)
  })
  console.log('PASS save, restart, reopen, identity and undo')
})
