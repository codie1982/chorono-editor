import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chooseCommand, saveProject } from './smoke.mjs'

/** Verify the measurement panel through packaged menus, canvas input, history,
 * tab lifetime and native-window ownership. Uses an isolated smoke profile. */
export async function exerciseViewportHelpers(application, page, profile, output, screenshot) {
  const panel = page.getByRole('region', { name: 'Viewport Helpers', exact: true })
  const tab = page.getByRole('tab', { name: 'Viewport Helpers', exact: true })
  await chooseCommand(page, 'Tools', 'Select')
  await chooseCommand(page, 'Tools', 'Viewport Helpers…')
  await panel.waitFor()
  assert.equal(await tab.getAttribute('aria-selected'), 'true')
  assert.equal(await page.locator('[data-workbench-window="viewport-helpers"]').count(), 0)
  assert.equal(await panel.getByRole('group', { name: 'Helper tools', exact: true }).getByRole('button', { pressed: false }).count(), 9)

  for (const [width, height] of [[1440, 900], [1280, 800], [820, 560]]) {
    await application.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height])
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
    const bounds = await panel.boundingBox()
    const canvas = await page.getByTestId('canvas-viewport').boundingBox()
    assert.ok(bounds.x >= canvas.x + canvas.width - 1, 'Helpers must dock beside the viewport')
    assert.ok(bounds.width < width / 2, 'Helpers must not cover the workspace')
    assert.ok(await panel.evaluate(element => element.scrollWidth <= element.clientWidth), 'Panel must reflow without horizontal overflow')
    if (screenshot) await page.screenshot({ path: join(output, `viewport-helpers-${width}.png`) })
  }
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
  const viewport = page.getByTestId('canvas-viewport'), canvas = viewport.locator('canvas').first()
  await viewport.getByTitle('View / fit options', { exact: true }).click()
  await viewport.getByRole('button', { name: /^Actual size \(100%\)/ }).click()
  assert.equal(await canvas.evaluate(element => element.getBoundingClientRect().width), await canvas.getAttribute('width').then(Number))
  await viewport.getByTitle('Snap settings', { exact: true }).click()
  for (const target of await viewport.locator('input[data-snap-target]').all()) {
    if (await target.isEnabled() && await target.isChecked()) await target.uncheck()
  }
  await viewport.getByRole('button', { name: 'Close Snap settings', exact: true }).click()
  await panel.getByRole('button', { name: 'Distance', exact: true }).click()
  await page.keyboard.press('Escape')
  assert.equal(await panel.getByRole('button', { name: 'Distance', exact: true }).getAttribute('aria-pressed'), 'false')
  await panel.getByRole('button', { name: 'Distance', exact: true }).click()
  const area = await viewport.boundingBox()
  const x = Math.round(area.x + area.width / 2), y = Math.round(area.y + area.height / 2)
  await page.mouse.click(x - 50, y)
  await page.mouse.click(x + 50, y)
  await panel.getByRole('group', { name: 'Distance 1', exact: true }).waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await panel.getByText('No helpers yet.', { exact: false }).waitFor()
  await chooseCommand(page, 'Edit', 'Redo')
  await panel.getByRole('group', { name: 'Distance 1', exact: true }).waitFor()
  await panel.getByRole('textbox', { name: 'Helper 1 X', exact: true }).fill('123')
  await panel.getByRole('textbox', { name: 'Helper 1 X', exact: true }).press('Enter')
  const saved = await saveProject(application, page, join(profile, 'viewport-helpers.chorono.json'))
  assert.equal(saved.editorGuides.helpers.length, 1)
  assert.equal(saved.editorGuides.helpers[0].points[0].x, 123)
  const [start, end] = saved.editorGuides.helpers[0].points
  assert.equal(end.x - start.x, 100)
  assert.equal(end.y - start.y, 0)

  await panel.getByRole('button', { name: 'Box', exact: true }).click()
  await chooseCommand(page, 'Window', 'Hide Viewport Helpers')
  await chooseCommand(page, 'Tools', 'Viewport Helpers…')
  assert.equal(await panel.getByRole('button', { name: 'Box', exact: true }).getAttribute('aria-pressed'), 'false')
  await panel.getByRole('group', { name: 'Distance 1', exact: true }).waitFor()

  const [child] = await Promise.all([application.waitForEvent('window'), chooseCommand(page, 'Window', 'Open Viewport Helpers in Window')])
  const childPanel = child.getByRole('region', { name: 'Viewport Helpers', exact: true }).last()
  await childPanel.getByRole('group', { name: 'Distance 1', exact: true }).waitFor()
  await childPanel.getByRole('button', { name: 'Angle', exact: true }).click()
  await child.keyboard.press('Escape')
  assert.equal(await childPanel.getByRole('button', { name: 'Angle', exact: true }).getAttribute('aria-pressed'), 'false')
  await Promise.all([child.waitForEvent('close'), child.getByRole('button', { name: 'Dock panel', exact: true }).click().catch(error => {
    if (!child.isClosed()) throw error
  })])
  await panel.getByRole('group', { name: 'Distance 1', exact: true }).waitFor()
  if (screenshot) await page.screenshot({ path: join(output, 'viewport-helpers-measurement.png') })

  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(join(profile, 'viewport-helpers.chorono.json'))
  await page.getByText('Loaded scene from viewport-helpers.chorono.json', { exact: true }).waitFor()
  await panel.getByRole('textbox', { name: 'Helper 1 X', exact: true }).waitFor()
  assert.equal(await panel.getByRole('textbox', { name: 'Helper 1 X', exact: true }).inputValue(), '123')
  await exerciseTextSelection(page, panel)
  await exerciseAddHelpers(application, page, profile, panel)
  console.log('Viewport Helpers dock, Add menu, click and drag placement, history, native Escape and portable reload verified.')
}

/** Create a Point through the shared Timeline Add menu and two geometric
 * helpers with native viewport gestures. Preserve the existing Distance ID. */
async function exerciseAddHelpers(application, page, profile, panel) {
  const viewport = page.getByTestId('canvas-viewport')
  await viewport.getByTitle('View / fit options', { exact: true }).click()
  await viewport.getByRole('button', { name: /^Actual size \(100%\)/ }).click()
  const area = await viewport.boundingBox()
  const x = Math.round(area.x + area.width / 2), y = Math.round(area.y + area.height / 2)
  await page.getByRole('button', { name: 'Add Layer', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Helpers', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Point', exact: true }).click()
  await panel.getByRole('status').filter({ hasText: 'Click a position.' }).waitFor()
  await page.mouse.click(x - 40, y - 40)
  await panel.getByRole('group', { name: 'Point 2', exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Circle', exact: true }).click()
  await page.mouse.move(x + 20, y)
  await page.mouse.down()
  await page.mouse.move(x + 50, y + 40, { steps: 8 })
  await viewport.locator('[data-helper-preview="true"] circle[fill="none"]').waitFor()
  await page.mouse.up()
  const circle = panel.getByRole('group', { name: 'Circle 3', exact: true })
  await circle.waitFor()
  assert.equal(await circle.getByRole('textbox', { name: 'Helper 3 radius' }).inputValue(), '50')
  const color = circle.getByRole('textbox', { name: 'Helper 3 color' })
  await color.fill('#00AAFF')
  await color.press('Enter')
  await circle.getByRole('checkbox', { name: 'Lock', exact: true }).check()
  assert.equal(await circle.getByRole('textbox', { name: 'Helper 3 radius' }).isDisabled(), true)
  await circle.getByRole('checkbox', { name: 'Hide', exact: true }).check()
  await chooseCommand(page, 'Create', 'Guide Line')
  await panel.getByRole('status').filter({ hasText: 'Drag the line or click both endpoints.' }).waitFor()
  await page.mouse.click(x - 40, y + 40)
  await page.mouse.click(x + 40, y + 80)
  await panel.getByRole('group', { name: 'Guide Line 4', exact: true }).waitFor()
  const saved = await saveProject(application, page, join(profile, 'viewport-helpers-add.chorono.json'))
  const [distance, point, ring, line] = saved.editorGuides.helpers
  assert.deepEqual([distance.kind, point.kind, ring.kind, line.kind], ['distance', 'point', 'circle', 'guideLine'])
  assert.equal(new Set(saved.editorGuides.helpers.map(helper => helper.id)).size, 4)
  assert.equal(ring.color, '#00AAFF')
  assert.equal(ring.locked && ring.hidden, true)
  for (const [a, b, dx, dy] of [[...ring.points, 30, 40], [...line.points, 80, 40]]) {
    assert.equal(b.x - a.x, dx)
    assert.equal(b.y - a.y, dy)
  }
}

/** Exercise actual pointer selection on desktop chrome and copyable output. */
async function exerciseTextSelection(page, panel) {
  const measure = await panel.getByText('Measurement settings', { exact: true }).boundingBox()
  assert.ok(measure)
  await page.mouse.move(measure.x + 1, measure.y + measure.height / 2)
  await page.mouse.down()
  await page.mouse.move(measure.x + 115, measure.y + measure.height / 2, { steps: 8 })
  await page.mouse.up()
  assert.equal(await page.evaluate(() => getSelection().toString()), '')

  const coordinate = panel.getByRole('textbox', { name: 'Helper 1 X', exact: true })
  await coordinate.press('End')
  await coordinate.press('Shift+ArrowLeft')
  assert.equal(await coordinate.evaluate(input => input.selectionEnd - input.selectionStart), 1)

  await chooseCommand(page, 'File', 'Inspect Scene JSON…')
  const json = page.getByRole('dialog', { name: 'Project JSON', exact: true })
  const preview = json.locator('pre')
  await preview.getByText(/composition/).waitFor()
  const bounds = await preview.boundingBox()
  assert.ok(bounds)
  await page.mouse.move(bounds.x + 17, bounds.y + 21)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 174, bounds.y + 41, { steps: 6 })
  await page.mouse.up()
  const selection = await page.evaluate(() => getSelection().toString())
  assert.ok(selection.trim().length > 2 && (await preview.textContent()).includes(selection))
  await json.getByRole('button', { name: 'Close JSON', exact: true }).click()
}
