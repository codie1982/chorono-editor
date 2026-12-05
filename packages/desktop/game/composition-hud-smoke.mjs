import assert from 'node:assert/strict'
import { join } from 'node:path'
import { openHudEditor, openHudFile } from './hud-smoke.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const artwork = 'Health card artwork'

/** Link the existing editable 2D artwork from Game Settings using one source
 * edit. Reopen the project, then follow the link to the original 2D mode. */
export async function authorCompositionHud(api) {
  const { application, page, fixture, directory, chooseCommand, enter, tabTo, compact, capture, saveProject, dismissToasts } = api
  const { ids, window } = await openHudEditor(api, true)
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  const showGameplay = async () => { await chooseCommand(page, 'Game', 'Game Settings…'); await enter(button(settings, 'Gameplay')) }
  const read = name => saveProject(application, page, join(fixture, `${name}.chorono.json`))
  const before = await read('motion-hud-before')
  await showGameplay()
  await compact(application, page)
  const picker = settings.getByRole('combobox', { name: 'HUD screen', exact: true })
  await tabTo(page, picker)
  await picker.selectOption({ label: artwork })
  const parameter = settings.getByRole('combobox', { name: 'HUD health parameter', exact: true })
  await tabTo(page, parameter)
  await parameter.selectOption('linked-opacity')
  await capture(application, page, directory, '01-composition-hud-settings.png')
  await enter(button(settings, 'Apply'))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
  await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth >= 1400)
  const saved = await read('motion-hud-linked')
  const state = saved.editorSession.gameWorkspace
  assert.equal(state.present.uiScreens, undefined)
  assert.equal(state.past.length, before.editorSession.gameWorkspace.past.length + 1)
  assert.deepEqual(state.present.games[0].settings.hudComposition, { compositionId: ids.composition,
    parameterBinding: { source: 'player.health.ratio', parameterId: 'linked-opacity' } })
  assert.deepEqual(saved.layers, before.layers)
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(button(explorer, 'Undo'))
  assert.deepEqual((await read('motion-hud-undone')).editorSession.gameWorkspace.present, before.editorSession.gameWorkspace.present)
  await enter(button(explorer, 'Redo'))
  await openHudFile(page, join(fixture, 'motion-hud-linked.chorono.json'), { chooseCommand, enter })
  await dismissToasts(page)
  await showGameplay()
  assert.equal(await picker.locator('option:checked').innerText(), artwork)
  assert.equal(await parameter.inputValue(), 'linked-opacity')
  await enter(button(settings, 'Open 2D Source'))
  await settings.waitFor({ state: 'hidden' })
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await page.waitForFunction(node => node.getAttribute('aria-pressed') === 'true', await button(modes, '2D Graphics').elementHandle())
  const opened = await read('motion-hud-source-opened')
  assert.equal(opened.editorSession.workspace2D.activeId, ids.composition)
  assert.deepEqual(opened.layers, before.layers)
  await enter(button(modes, 'Game'))
  return { ids, state }
}

/** Sample the original 360×104 composition at (180, 74) using independent
 * Fit math. The stripe animation never covers that point. The baked alpha
 * math is opaque berry over matte at health ratio .85 and at 1. */
async function measureCompositionHud(page, canvas, health, pixel) {
  const sample = await page.waitForFunction(({ node, health, pixel }) => {
    if (Number(node.dataset.gameUiHealth) !== health) return false
    const scale = Math.min(node.clientWidth / 360, node.clientHeight / 104)
    const x = Math.floor(node.width / 2)
    const y = Math.floor(node.height / 2 + 22 * scale * node.height / node.clientHeight)
    const rendered = [...node.getContext('2d').getImageData(x, y, 1, 1).data]
    return pixel.every((channel, index) => channel === rendered[index]) && {
      health, rgba: rendered, x, y, width: node.width, height: node.height,
    }
  }, { node: await canvas.elementHandle(), health, pixel })
  return sample.jsonValue()
}

/** Drive the same world sensor and composition in the editor and player. */
export async function verifyCompositionHud(page, host, screenshot, enter) {
  const editor = host === 'editor'
  const scope = editor ? page.getByRole('region', { name: 'Game viewport', exact: true }) : page
  if (editor) {
    const play = button(scope, 'Play')
    await page.waitForFunction(node => !node.disabled, await play.elementHandle())
    await enter(play)
  } else {
    await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
    await button(scope, 'Start').click()
  }
  const canvas = scope.locator('canvas[data-game-ui-screen]')
  const input = editor ? scope.getByRole('group', { name: 'Game input viewport', exact: true }) : canvas
  const before = await measureCompositionHud(page, canvas, 85, [181, 71, 143, 255])
  await input.focus()
  await page.keyboard.down('ArrowRight')
  try {
    await page.waitForFunction(node => Number(node.dataset.gamePlayerX) >= 1060, await input.elementHandle())
  } finally { await page.keyboard.up('ArrowRight') }
  const after = await measureCompositionHud(page, canvas, 100, [209, 77, 158, 255])
  // Opening the gameplay trace can resize the editor's device frame. Compare
  // normalized positions with one backing-pixel allowance per sample.
  for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
    assert.ok(Math.abs(before[axis] / before[size] - after[axis] / after[size]) <= 1 / before[size] + 1 / after[size])
  }
  if (editor) {
    const camera = scope.getByLabel('Runtime Camera2D', { exact: true })
    assert.ok(Number(await camera.getAttribute('data-game-camera-x')) > 640)
  }
  await page.screenshot({ path: screenshot })
  if (editor) await enter(button(scope, 'Stop'))
  return { before, after }
}
