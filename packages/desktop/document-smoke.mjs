import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, readFile, realpath, readdir, rename, writeFile } from 'node:fs/promises'

/** Select a real directory in the disposable profile. The lifecycle test also
 * moves its empty destination between selection and submit to force a retry. */
export async function finishSetup({ application, page, profile }, name, action = 'Create Project', retry = false) {
  const parent = join(profile, 'document-tests')
  await mkdir(parent, { recursive: true })
  const destination = await realpath(parent)
  const setup = page.getByRole('region', { name: action === 'Create Project' ? 'New Project' : 'Save as Folder Project', exact: true })
  await setup.getByRole('textbox', { name: 'Project name', exact: true }).fill(name)
  await application.evaluate(({ dialog }, folder) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async (_window, options) => {
      dialog.showOpenDialog = original
      if (!options.properties.includes('openDirectory')) throw new Error('Expected a folder picker')
      return { canceled: false, filePaths: [folder] }
    }
  }, destination)
  await setup.getByRole('button', { name: 'Choose Folder…' }).click()
  await setup.getByText(destination, { exact: true }).waitFor()
  const submit = setup.getByRole('button', { name: action, exact: true })
  if (retry) {
    await rename(destination, destination + '-moved')
    await submit.click()
    await setup.getByRole('alert').waitFor()
    assert.deepEqual(await readdir(destination + '-moved'), [])
    assert.equal(await setup.getByRole('textbox', { name: 'Project name' }).inputValue(), name)
    await rename(destination + '-moved', destination)
    // Two submissions in one event loop turn must still create one project.
    await submit.evaluate(button => { button.click(); button.click() })
  } else await submit.click()
  await setup.waitFor({ state: 'hidden' })
  if (retry) assert.deepEqual(await readdir(destination), [name])
  return join(destination, name, 'content', 'main.chorono.json')
}

/** Follow the Home disclosure, leaving no project in the user's default folder. */
export async function beginFolder(ctx, name = 'Smoke folder', mode = '2D Graphics & Animation') {
  const home = ctx.page.getByRole('region', { name: 'Chorono Home', exact: true })
  await home.getByRole('button', { name: 'New Project', exact: true }).click()
  await home.getByRole('group', { name: 'New Project workspaces' }).getByRole('button', { name: mode, exact: true }).click()
  return finishSetup(ctx, name)
}

/** Exercise the same publication through the split button, File menu and
 * mode change. Verify actual persisted source independently of UI messages. */
export async function exerciseDocuments(ctx, output, resize) {
  const { page, application } = ctx
  const nav = page.getByRole('navigation', { name: 'Editor mode' })
  const mode = name => nav.getByRole('button', { name, exact: true })
  const button = (root, name) => root.getByRole('button', { name, exact: true })
  const image = page.getByRole('region', { name: 'Texture Mode editor' })
  const title = image.getByLabel('Image document name', { exact: true })
  const edit = async value => { await title.fill(value); await title.press('Tab') }
  const read = async file => JSON.parse(await readFile(file, 'utf8'))
  await mode('2D Graphics & Animation').click()
  await button(page, 'New 2D Viewport').click()
  const file = await finishSetup(ctx, 'One project', 'Create Project', true)
  const initial = await read(file)
  assert.equal(initial.choronoSource.start.kind, '2d')
  assert.equal(await page.getByRole('tab', { name: 'Scene Explorer', exact: true }).getAttribute('aria-selected'), 'true')
  await mode('2D Graphics & Animation').click()
  await button(page, 'New 2D Viewport').click()
  await page.getByLabel('Scene name', { exact: true }).fill('Second')
  await button(page, 'Create scene').click()
  await mode('3D Modeling & Animation').click()
  await button(page, 'New 3D viewport').click()
  await button(page, 'Apply & return').click()
  for (const [width, height] of [[820, 560], [1440, 900], [1280, 800]]) {
    await resize(application, page, width, height)
    for (const entry of ['2D Graphics & Animation', '3D Modeling & Animation', 'Image Editor']) {
      await mode(entry).click()
      const gallery = page.locator('.desktop-document-gallery')
      await gallery.waitFor()
      assert.ok(await gallery.evaluate(el => [...el.querySelectorAll('header button')].every(btn => {
        const box = btn.getBoundingClientRect()
        return box.left >= 0 && box.right <= innerWidth && box.height > 0
      })))
      if (output && width === 1280) await page.screenshot({ path: join(output, 'gallery-' + entry.split(' ')[0] + '.png') })
    }
  }
  await button(page, 'New image').click()
  await page.getByLabel('Document name', { exact: true }).fill('Paint')
  await button(page, 'Create image').click()
  for (const item of ['Sprite', 'Texture', 'Image']) {
    await button(image, item).press('Enter')
    const group = image.getByRole('group', { name: 'Image editor views' })
    assert.equal(await group.locator('button[aria-pressed=true]').count(), 1)
    assert.match(await button(group, item).innerText(), /✓/)
  }
  let id
  for (let i = 0; i < 5; ++i) {
    await edit('Paint ' + i)
    if (i === 1) {
      await button(page.getByRole('navigation', { name: 'Application menu' }), 'File').click()
      await page.getByRole('menuitem', { name: 'Save', exact: true }).click()
    } else if (i === 2) await title.press('Meta+s')
    else await button(image, 'Save').click()
    await image.getByText('Saved locally', { exact: true }).waitFor()
    const data = await read(file)
    const images = data.assets.filter(asset => asset.editableImage)
    assert.equal(images.length, 1)
    id ??= images[0].id
    assert.equal(images[0].id, id)
    assert.equal(images[0].name, 'Paint ' + i)
    assert.equal(data.editorSession.workspace2D.scenes.length, 2)
    assert.equal(data.projectModelScenes.length, 1)
  }
  await title.press('Meta+Shift+s')
  const copy = page.getByRole('dialog', { name: 'Save image as' })
  await copy.getByLabel('Image name').fill('Independent')
  await button(copy, 'Save As').click()
  await copy.waitFor({ state: 'hidden' })
  await edit('Autosaved')
  await mode('2D Graphics & Animation').click()
  await page.getByRole('region', { name: '2D Viewports' }).waitFor()
  const saved = await read(file)
  assert.equal(saved.assets.filter(a => a.editableImage).length, 2)
  assert.equal(saved.assets.find(a => a.id === id).name, 'Paint 4')
  assert.notEqual(saved.assets.find(a => a.name === 'Autosaved').id, id)
  assert.equal((await readdir(join(file, '../../..'))).length, 1)
  await mode('Image Editor').click()
  await button(page, 'Open texture Autosaved').click()
  await edit('Do not persist')
  await button(image, 'Back to library').click()
  await button(page, 'Discard draft').click()
  await button(page, 'Open texture Autosaved').click()
  assert.equal(await title.inputValue(), 'Autosaved')
  await edit('Conflict')
  await writeFile(file, JSON.stringify(saved) + '\n')
  await mode('Home').click()
  await image.getByRole('alert').first().waitFor()
  assert.equal(await title.inputValue(), 'Conflict')
  assert.deepEqual(await read(file), saved)
  await button(image, 'Back to library').click()
  await button(page, 'Discard draft').click()
  await ctx.restart()
  const home = ctx.page.getByRole('region', { name: 'Chorono Home', exact: true })
  await button(home, 'Recent projects').click()
  await home.locator('.desktop-project-card').filter({ hasText: 'One project' }).click()
  await button(home, 'Open Project').click()
  const reopened = ctx.page.getByLabel('Image document name', { exact: true })
  await reopened.waitFor()
  assert.equal(await reopened.inputValue(), 'Autosaved')
  assert.deepEqual(await read(file), saved)
  console.log('Two canvases, model, gallery breakpoints, image identity, copy, autosave, discard and disk conflict verified.')
}
