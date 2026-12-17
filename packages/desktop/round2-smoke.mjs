import assert from 'node:assert/strict'
import { join } from 'node:path'

/** Exercise the real menu, native child window and return to the parent
 * on an empty disposable 2D project. Keep sources intact on graph reopen. */
export async function exerciseRoundTwo(application, page, chooseCommand, output) {
  const button = (host, name) => host.getByRole('button', { name, exact: true })
  const tab = id => page.locator('[data-dock-tab="' + id + '"]')
  await tab('properties').waitFor()
  await chooseCommand(page, 'Window', 'Hide Properties')
  await tab('properties').waitFor({ state: 'detached' })
  await chooseCommand(page, 'Window', 'Show Properties')
  await tab('properties').waitFor()
  await chooseCommand(page, 'Create', 'Particle Emitter')
  await tab('particles').waitFor()
  const open = button(page, 'Open Particle Graph')
  await open.waitFor()
  const [child] = await Promise.all([application.waitForEvent('window'), open.click()])
  child.setDefaultTimeout(12000)
  const activate = button(child, 'Create and activate graph')
  await activate.waitFor()
  await open.click()
  assert.equal(application.windows().filter(win => win !== page).length, 1)
  await activate.click()
  await button(child, 'Validate graph').click()
  await child.getByText('Graph valid', { exact: true }).waitFor()
  if (output) await child.screenshot({ path: join(output, 'particle-graph-window.png') })
  await button(child, 'Use analytical emitter').click()
  await button(child, 'Activate saved graph').click()
  await button(child, 'Validate graph').waitFor()
  await Promise.all([child.waitForEvent('close'), button(child, 'Dock panel').press('Enter').catch(error => {
    if (!child.isClosed()) throw error
  })])
  await button(page, 'Validate graph').waitFor()
  await chooseCommand(page, 'Window', 'Hide Particle Graph')
  await tab('particleGraph').waitFor({ state: 'detached' })
  await chooseCommand(page, 'Create', 'Empty 3D Scene')
  await page.getByRole('tree', { name: 'Timeline layer hierarchy' }).getByRole('treeitem', { name: /Empty 3D Scene/ }).waitFor()
  await page.getByTestId('canvas-viewport').waitFor()
  if (output) await page.screenshot({ path: join(output, 'embedded-viewport.png') })
  console.log('Panel toggles, detached graph, saved graph, docking and embedded 3D viewport verified.')
}
