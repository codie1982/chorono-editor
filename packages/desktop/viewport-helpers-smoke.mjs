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
  assert.equal(await panel.getByRole('group', { name: 'Helper tools', exact: true }).getByRole('button', { pressed: false }).count(), 7)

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
  await panel.getByRole('button', { name: 'Distance', exact: true }).click()
  await page.keyboard.press('Escape')
  assert.equal(await panel.getByRole('button', { name: 'Distance', exact: true }).getAttribute('aria-pressed'), 'false')
  await panel.getByRole('button', { name: 'Distance', exact: true }).click()
  const canvas = page.getByTestId('canvas-viewport').locator('canvas').first()
  await canvas.click({ position: { x: 200, y: 200 } })
  await canvas.click({ position: { x: 300, y: 200 } })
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
  console.log('Viewport Helpers dock, responsive layout, placement, history, native Escape and portable reload verified.')
}
