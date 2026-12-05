import assert from 'node:assert/strict'
import { join } from 'node:path'
import { saveProject } from './smoke.mjs'

const modeNames = ['Home', 'Image Editor', '2D Graphics & Animation', '3D Modeling & Animation']

/** Apply chosen values through the visible setup fields and let validation run. */
async function fillCreationFields(setup, fields) {
  for (const [label, value] of Object.entries(fields)) {
    const input = setup.getByLabel(label, { exact: true })
    if (await input.evaluate(element => element.tagName === 'SELECT')) await input.selectOption(String(value))
    else await input.fill(String(value))
  }
}

/** Check the package's actual navigation, inline setup and source persistence.
 * Each result is authored in the isolated smoke profile. */
export async function exerciseStartupPages(application, page, profile, output, screenshot) {
  const home = page.getByRole('region', { name: 'Chorono Home', exact: true })
  await home.waitFor()
  const navigation = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  const buttons = navigation.getByRole('button')
  const mode = name => navigation.getByRole('button', { name, exact: true })
  assert.equal(await buttons.count(), modeNames.length)
  for (const [index, name] of modeNames.entries()) assert.equal(await buttons.nth(index).and(mode(name)).count(), 1)
  assert.equal(await mode('Home').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByRole('dialog').count(), 0)

  for (const [width, height] of [[1440, 900], [820, 560]]) {
    await application.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height])
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
    assert.ok(await home.evaluate(element => element.scrollWidth <= element.clientWidth))
    const buttons = await Promise.all(modeNames.map(name => mode(name).boundingBox()))
    assert.ok(buttons.every(bounds => bounds.x >= 0 && bounds.x + bounds.width <= width))
    if (screenshot) await page.screenshot({ path: join(output, `startup-home-${width}.png`) })
  }

  await home.getByRole('button', { name: 'Check for Updates', exact: true }).click()
  await home.getByText('Sample version catalog checked.', { exact: true }).waitFor()
  await home.getByRole('button', { name: 'News', exact: true }).click()
  await home.getByText('A unified place to start', { exact: true }).waitFor()
  await home.getByRole('button', { name: 'Blog', exact: true }).click()
  await home.getByText('Choose the right canvas for motion', { exact: true }).waitFor()
  await home.getByRole('button', { name: 'Sign in', exact: true }).click()
  await home.getByRole('button', { name: 'Sign in to demo account', exact: true }).click()
  await home.getByRole('button', { name: 'My Account', exact: true }).waitFor()
  const library = home.getByRole('button', { name: 'My Library', exact: true })
  await library.click()
  await home.getByRole('button', { name: 'Save Motion Starter Kit', exact: true }).click()
  await home.getByRole('button', { name: 'Remove Motion Starter Kit', exact: true }).waitFor()
  await library.click()

  await home.getByRole('button', { name: 'New Project…', exact: true }).click()
  const folderProject = page.getByRole('region', { name: 'New Project', exact: true })
  await folderProject.getByLabel('Project name', { exact: true }).waitFor()
  assert.equal(await page.getByRole('dialog', { name: 'New Project', exact: true }).count(), 0)
  await folderProject.getByRole('button', { name: 'Back', exact: true }).click()
  await home.waitFor()

  await mode('2D Graphics & Animation').press('Enter')
  const graphics = page.getByRole('region', { name: '2D Viewports', exact: true })
  const newMotion = graphics.getByRole('button', { name: 'New 2D Viewport', exact: true })
  await newMotion.click()
  const scene = page.getByRole('region', { name: 'New 2D scene', exact: true })
  await scene.waitFor()
  assert.equal(await page.getByRole('dialog', { name: 'New 2D scene', exact: true }).count(), 0)
  const name = scene.getByLabel('Scene name', { exact: true })
  await name.fill('Discarded startup scene')
  await name.press('Escape')
  await scene.waitFor({ state: 'hidden' })
  assert.equal(await graphics.getByRole('button', { name: 'Discarded startup scene', exact: true }).count(), 0)
  await newMotion.click()
  const createScene = scene.getByRole('button', { name: 'Create scene', exact: true })
  const width = scene.getByLabel('Width (px)', { exact: true })
  await width.fill('0')
  await width.press('Tab')
  await scene.locator('input[aria-label="Width (px)"][aria-invalid="true"]').waitFor()
  await createScene.click()
  await scene.getByText('Correct the highlighted value before creating the scene.', { exact: true }).waitFor()
  assert.ok(await width.evaluate(element => element === document.activeElement))
  const composition = { id: 'Startup motion', width: 960, height: 540, frameRate: 24, durationMs: 2400, backgroundColor: '#214365' }
  await fillCreationFields(scene, {
    'Scene name': composition.id, 'Width (px)': composition.width, 'Height (px)': composition.height, 'Frame rate': composition.frameRate,
    'Duration (seconds)': composition.durationMs / 1000, 'Background color': composition.backgroundColor,
  })
  assert.ok(await scene.evaluate(element => element.scrollWidth <= element.clientWidth))
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  if (screenshot) {
    await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
    await scene.evaluate(element => { element.scrollTop = 0 })
    await page.screenshot({ path: join(output, 'startup-motion-setup.png') })
  }
  await createScene.press('Enter')
  await scene.waitFor({ state: 'hidden' })
  await page.getByTestId('canvas-viewport').waitFor()
  await page.getByRole('tab', { name: 'Timeline', exact: true }).waitFor()
  await page.getByRole('tree', { name: 'Timeline layer hierarchy', exact: true }).waitFor({ state: 'attached' })
  const motion = await saveProject(application, page, join(profile, 'startup-motion.chorono.json'))
  for (const [key, value] of Object.entries(composition)) assert.equal(motion.composition[key], value)
  assert.equal(motion.timelines[0].durationMs, composition.durationMs)

  await mode('3D Modeling & Animation').click()
  const modeling = page.getByRole('region', { name: '3D Viewports', exact: true })
  await modeling.getByRole('button', { name: 'New 3D viewport', exact: true }).click()
  const model = page.getByRole('region', { name: 'New 3D scene', exact: true })
  await model.waitFor()
  assert.equal(await page.getByRole('dialog', { name: 'New 3D scene', exact: true }).count(), 0)
  await fillCreationFields(model, { 'Scene name': 'Startup model', 'Width (px)': 640, 'Height (px)': 480 })
  await model.getByLabel('Height (px)', { exact: true }).press('Tab')
  if (screenshot) await page.screenshot({ path: join(output, 'startup-model-setup.png') })
  await model.getByRole('button', { name: 'Create scene', exact: true }).click()
  await page.getByRole('region', { name: '3D viewport 1', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await modeling.getByRole('list', { name: 'Project 3D scenes', exact: true })
    .getByRole('button', { name: 'Startup model', exact: true }).waitFor()
  const models = await saveProject(application, page, join(profile, 'startup-model.chorono.json'))
  const render = models.projectModelScenes.find(entry => entry.name === 'Startup model')?.model3d.render
  assert.equal(render?.width, 640)
  assert.equal(render?.height, 480)

  await mode('Image Editor').click()
  const image = page.getByRole('region', { name: 'Image Editor', exact: true })
  await image.waitFor()
  assert.equal(await page.getByRole('dialog', { name: 'Image Editor', exact: true }).count(), 0)
  await fillCreationFields(image, { 'Document name': 'Startup image', 'Width (px)': 320, 'Height (px)': 192 })
  await image.getByLabel('Height (px)', { exact: true }).press('Tab')
  if (screenshot) await page.screenshot({ path: join(output, 'startup-image-setup.png') })
  await image.getByRole('button', { name: 'Create image', exact: true }).click()
  const painting = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const canvas = painting.getByLabel('Image painting canvas', { exact: true })
  await canvas.waitFor()
  assert.equal(await painting.getByLabel('Image document name', { exact: true }).inputValue(), 'Startup image')
  assert.equal(await canvas.getAttribute('width'), '320')
  assert.equal(await canvas.getAttribute('height'), '192')
  await canvas.click()
  await painting.getByRole('button', { name: 'Save as Asset', exact: true }).click()
  await image.getByRole('button', { name: 'Open texture Startup image', exact: true }).waitFor()
  await image.getByRole('combobox', { name: /^Document type/ }).selectOption('sprite')
  await fillCreationFields(image, { 'Document name': 'Startup sprite', Frames: 3, 'Frame rate (fps)': 18 })
  await image.getByRole('button', { name: 'Create image', exact: true }).click()
  await canvas.click()
  await painting.getByRole('button', { name: 'Save as Asset', exact: true }).click()
  await image.getByRole('button', { name: 'Open texture Startup sprite', exact: true }).waitFor()
  const document = await saveProject(application, page, join(profile, 'startup-image.chorono.json'))
  const asset = document.assets.find(entry => entry.name === 'Startup image')
  assert.equal(asset?.editableImage?.width, 320)
  assert.equal(asset?.editableImage?.height, 192)
  const sprite = document.assets.find(entry => entry.name === 'Startup sprite')
  assert.equal(sprite?.type, 'spriteSheet')
  assert.equal(sprite?.editableImage?.frames.length, 3)
  assert.equal(sprite?.editableImage?.fps, 18)
  console.log('Desktop Home, mode order and inline 2D, 3D, texture and sprite setup passed.')
}
