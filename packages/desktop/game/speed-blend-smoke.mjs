import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

/** Author the three speed points in the packaged editor. Compare the committed
 * UI readout against independent clip durations and sample the linked pose. */
export async function authorSpeedBlend({ application, page, fixture, directory, enter, chooseCommand, editField, capture }) {
  const module = join(fixture, 'speed-blend-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/animation-controller-fixture.ts'],
    outfile: module, logOverride: { 'empty-import-meta': 'silent' } })
  const { project, ids } = createRequire(import.meta.url)(module).makeSpeedBlendEditorFixture()
  const source = join(fixture, 'speed-blend.chorono.json')
  await writeFile(source, JSON.stringify(project))
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 960))
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))

  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  await enter(button(page, 'Open editor'))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(source)
  await page.getByText(`Loaded scene from ${basename(source)}`, { exact: true }).waitFor()
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const editor = page.getByRole('dialog', { name: 'Animation Controller', exact: true })
  await enter(button(modes, 'Game'))
  await enter(button(explorer, 'Player'))
  await enter(button(inspector, 'Open Animation Controller'))
  await enter(button(editor, 'Speed Blend'))
  for (const [row, clip] of [[2, 'walk-clip'], [3, ids.runClip]]) {
    await editor.getByRole('combobox', { name: `2D Clip ${row}`, exact: true }).selectOption(clip)
  }
  await enter(button(editor, 'Apply Speed Blend'))
  await editField(editor, 'Preview Speed', 110)
  await enter(button(editor, 'Step'))
  const readout = editor.getByRole('table', { name: 'Speed Blend Weights', exact: true })
  const phase = editor.locator('[data-game-gait-phase]')
  const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-9, `Expected ${expected}, received ${value}.`)
  await page.waitForFunction(node => node.textContent === '110 du/s', await editor.locator('[data-game-committed-speed]').elementHandle())
  near(Number(await phase.getAttribute('data-game-gait-phase')), 1 / 64)
  for (const [clip, label, time] of [['walk-clip', '75%', 18.75], [ids.runClip, '25%', 12.5]]) {
    const row = readout.locator(`[data-speed-blend-clip="${clip}"]`)
    assert.equal(await row.locator('[data-weight]').textContent(), label)
    near(Number(await row.locator('[data-clip-time]').getAttribute('data-clip-time')), time)
  }
  await readout.scrollIntoViewIfNeeded()
  const pose = editor.getByRole('img', { name: /Grounded pose$/ })
  await page.waitForFunction(node => {
    const { left, top, width, height } = node.getBoundingClientRect()
    return node.contains(node.ownerDocument.elementFromPoint(left + width / 2, top + height / 2))
  }, await pose.elementHandle())
  await capture(application, page, directory, 'editor-speed-blend.png')
  await native.evaluate(window => window.webContents.setZoomFactor(2))
  try {
    const runPoint = editor.getByRole('textbox', { name: 'Speed Point 3', exact: true })
    await runPoint.focus()
    await runPoint.press('End')
    assert.equal(await runPoint.inputValue(), '200')
    await readout.scrollIntoViewIfNeeded()
    assert.equal(await readout.getByRole('row', { name: /run-clip/ }).locator('[data-weight]').textContent(), '25%')
  } finally { await native.evaluate(window => window.webContents.setZoomFactor(1)) }
  await enter(button(editor, 'Close'))
  const transport = page.getByRole('group', { name: 'Game preview controls', exact: true })
  await enter(button(transport, 'Play'))
  const runner = page.locator(`[data-game-viewport-view="preview"] [data-game-actor="${ids.player}"]`)
  await runner.waitFor({ state: 'attached' })
  await page.getByRole('group', { name: 'Game input viewport', exact: true }).focus()
  await page.keyboard.down('d')
  try {
    await page.waitForFunction(node => Number.parseFloat(node.style.left) > 39, await runner.elementHandle())
    // Pause on a completed movement tick before shifting the input focus.
    await button(transport, 'Pause').evaluate(node => node.click())
  } finally { await page.keyboard.up('d') }
  await enter(button(inspector, 'Open Animation Controller'))
  await button(editor, 'Resume Play').waitFor()
  await readout.waitFor()
  near(Number(await editor.locator('[data-game-committed-speed]').getAttribute('data-game-committed-speed')), 110)
  assert.equal(await readout.getByRole('row', { name: /walk-clip/ }).locator('[data-weight]').textContent(), '75%')
  assert.equal(await readout.getByRole('row', { name: /run-clip/ }).locator('[data-weight]').textContent(), '25%')
  await capture(application, page, directory, 'editor-live-speed-blend.png')
  await enter(button(editor, 'Close'))
  await enter(button(transport, 'Stop'))
  return ids
}

/** Read local X in the rendered player. Two colors on the same Actor let
 * us verify 20 design units of blended displacement independently of physics. */
export async function verifySpeedBlendPlayer(page, screenshot) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.filter({ hasText: /^Locomotion test$/ }).waitFor()
  const canvas = page.getByLabel('Game viewport', { exact: true })
  const node = await canvas.elementHandle()
  const read = async (expected, minimumAnchor = null) => (await page.waitForFunction(({ node, expected, minimumAnchor }) => {
    const pixels = node.getContext('2d').getImageData(0, 0, node.width, node.height).data
    const scale = Math.min(node.width / 960, node.height / 540) * 540 / 76
    const centers = [{ rgb: [41, 191, 232], x: 0, count: 0 }, { rgb: [237, 121, 23], x: 0, count: 0 }]
    for (let at = 0; at < pixels.length; at += 4) {
      for (const center of centers) if (center.rgb.every((value, i) => value === pixels[at + i]) && pixels[at + 3] === 255) {
        center.count++
        center.x += (at / 4) % node.width + .5
      }
    }
    if (centers.some(center => center.count === 0)) return false
    const [anchor, marker] = centers.map(center => center.x / center.count / scale)
    return Math.abs(marker - anchor - expected) < .35 && (minimumAnchor === null || anchor >= minimumAnchor)
      && { anchor, offset: marker - anchor }
  }, { node, expected, minimumAnchor })).jsonValue()
  const idle = await read(0)
  let gait
  await page.keyboard.down('d')
  try {
    // The pose updates at the committed tick. Presentation interpolates the
    // Actor position, so let the rendered origin advance before measuring.
    gait = await read(20, idle.anchor + 1)
    await page.screenshot({ path: screenshot })
  } finally { await page.keyboard.up('d') }
  await read(0)
  return { idle, gait }
}
