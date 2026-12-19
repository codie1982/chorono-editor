import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { smoke, chooseCommand, resizeWindow, saveProject, openGraphicsCanvas } from './smoke.mjs'
import { beginFolder } from './document-smoke.mjs'

const output = process.env.CHORONO_DESKTOP_OUTPUT_ROOT
assert.ok(output, 'Set an isolated desktop test output root.')
const button = (root, name) => root.getByRole('button', { name, exact: true })
const menu = page => page.getByRole('navigation', { name: 'Application menu' })

/** Exercise the actual Home history, the persisted icon picker and the first
 * outside viewport click. Reopen only a project in the smoke profile. */
async function navigation(ctx) {
  const { page, application, profile } = ctx
  const home = page.getByRole('region', { name: 'Chorono Home' })
  const nav = home.getByRole('navigation', { name: 'Project center' })
  await button(nav, 'News & guides').click()
  await button(home.getByRole('group', { name: 'Update category' }), 'Guides').click()
  const trail = home.getByRole('navigation', { name: 'Page path' })
  await trail.getByText('Guides', { exact: true }).waitFor()
  await page.screenshot({ path: join(output, 'round3-home.png') })
  await button(trail, 'Back').click()
  await trail.getByText('News', { exact: true }).waitFor()
  await button(trail, 'Back').click()
  await trail.waitFor({ state: 'hidden' })
  const source = await beginFolder(ctx, 'Round three')
  await openGraphicsCanvas(page)
  const before = await readFile(source, 'utf8')
  await chooseCommand(page, 'Window', 'Settings…')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Menu icons' }).click()
  await settings.getByPlaceholder('Find a menu or command').fill('Clone Tool')
  await settings.locator('input[type=radio][value=star]').check()
  for (const [width, height] of [[1440, 900], [820, 560], [1280, 800]]) {
    await resizeWindow(application, page, width, height)
    const size = await settings.boundingBox()
    assert.ok(size.x >= 0 && size.y >= 0 && size.width + size.x <= width + 1 && size.height + size.y <= height + 1)
    assert.ok(await settings.getByRole('tabpanel').evaluate(element => element.scrollWidth <= element.clientWidth + 1))
    await page.screenshot({ path: join(output, 'round3-icons-' + width + '.png') })
  }
  await button(settings, 'Close').click()
  await checkToolIcon(page)
  await chooseCommand(page, 'Tools', 'Move')
  await chooseCommand(page, 'Create', 'Rounded Rect')
  const view = button(page, 'View options')
  await view.click()
  await page.getByLabel('Show ruler', { exact: true }).waitFor()
  const viewport = page.getByTestId('canvas-viewport')
  const area = await viewport.boundingBox()
  await page.mouse.click(area.x + area.width * .7, area.y + area.height * .6)
  assert.equal(await view.getAttribute('aria-expanded'), 'false')
  await page.keyboard.press('Escape')
  const snapshot = await saveProject(application, page, join(profile, 'after-menu.json'))
  assert.equal(snapshot.layers.length, 0)
  assert.equal(await readFile(source, 'utf8'), before)
  await ctx.restart()
  const fresh = ctx.page.getByRole('region', { name: 'Chorono Home' })
  await button(fresh, 'Recent projects').click()
  await fresh.locator('.desktop-project-card').filter({ hasText: 'Round three' }).click()
  await button(fresh, 'Open Project').click()
  await openGraphicsCanvas(ctx.page)
  await checkToolIcon(ctx.page)
  assert.equal(await readFile(source, 'utf8'), before)
  console.log('E2 Home history, icon override after restart, menu placement safety and native scene copy passed.')
}

/** The icon preference must not rename or enable the underlying action. */
async function checkToolIcon(page) {
  await button(menu(page), 'Tools').click()
  const clone = page.getByRole('menuitem', { name: 'Clone Tool…', exact: true })
  await clone.locator('[data-menu-icon=star]').waitFor()
  assert.equal(await clone.isEnabled(), false)
  await page.keyboard.press('Escape')
}

/** Draw a legacy-compatible contour through the unified Path command, leave
 * it in the local checkpoint, then explicitly resume and save to the same
 * folder. No conflict prompt should appear for a matching disk revision. */
async function pathRecovery(ctx, source) {
  const { page, application, profile } = ctx
  const before = await readFile(source, 'utf8')
  await chooseCommand(page, 'Create', 'Path')
  await page.locator('select').filter({ has: page.locator('option[value="pen"]') }).selectOption('custom')
  const pen = page.getByRole('group', { name: 'Path point tools' })
  await button(pen, 'Draw').click()
  const box = await page.getByTestId('canvas-viewport').boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.click(x - 100, y)
  assert.equal(await button(page, 'Close appearance panel').isVisible(), false, 'Appearance must leave the next point clear')
  await page.mouse.move(x, y - 40)
  await page.mouse.down()
  await page.mouse.move(x + 30, y - 32, { steps: 5 })
  await page.mouse.up()
  await page.mouse.click(x + 100, y)
  await button(pen, 'Done').click()
  await pen.waitFor({ state: 'hidden' })
  const input = page.getByRole('textbox', { name: 'Custom SVG path', exact: true })
  const value = await input.inputValue()
  assert.match(value, /C/i)
  await input.fill('M10 10 L')
  assert.equal(await input.getAttribute('aria-invalid'), 'true')
  await input.press('Escape')
  assert.equal(await input.inputValue(), value)
  await page.screenshot({ path: join(output, 'round3-path.png') })
  const { layers } = await saveProject(application, page, join(profile, 'path.json'))
  assert.equal(layers.length, 1)
  assert.equal(layers[0].pathStroke.path.customPath, value)
  await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
  assert.equal(await readFile(source, 'utf8'), before)
  await ctx.restart()
  await button(ctx.page, 'Resume last session').click()
  await openGraphicsCanvas(ctx.page)
  await ctx.page.getByRole('tree', { name: 'Timeline layer hierarchy' }).getByRole('treeitem', { name: layers[0].name, exact: true }).waitFor()
  await chooseCommand(ctx.page, 'File', 'Save Project')
  for (let i = 0; i < 80 && await readFile(source, 'utf8') === before; ++i) await delay(100)
  const saved = JSON.parse(await readFile(source, 'utf8'))
  assert.equal(saved.layers.length, 1)
  assert.equal(saved.layers[0].pathStroke.path.customPath, value)
  console.log('E1/E3 Custom contour, invalid SVG, dirty resume and guarded save to original folder passed.')
}

const scenario = process.argv[2] ?? 'navigation'
await smoke(async ctx => {
  try {
    if (scenario === 'navigation') return await navigation(ctx)
    const source = await beginFolder(ctx, 'Round three ' + scenario)
    await openGraphicsCanvas(ctx.page)
    if (scenario === 'path') return await pathRecovery(ctx, source)
    if (scenario === 'mesh') return await (await import('./round3-mesh-smoke.mjs')).exerciseMesh(ctx.page, chooseCommand, output)
    if (scenario === 'preview') return await (await import('./round3-preview-smoke.mjs')).exercisePreview(ctx.page, chooseCommand, output)
    throw new Error('Unknown smoke scenario')
  } catch (error) {
    await ctx.page.screenshot({ path: join(output, 'round3-' + scenario + '-failure.png') }).catch(() => undefined)
    throw error
  }
})
