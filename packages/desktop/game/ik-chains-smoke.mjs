import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Author, undo and reopen multiple IK bindings. Wire typed reads into
 * guarded runtime branches and inspect their captured values in the editor. */
export async function authorIKChains({ application, page, fixture, directory, enter, chooseCommand, editField, capture }) {
  const module = join(fixture, 'ik-chains.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', outfile: module,
    entryPoints: ['packages/desktop/game/ik-targets-fixture.ts'], logOverride: { 'empty-import-meta': 'silent' } })
  const portable = createRequire(import.meta.url)(module).makeMultiIKEditorFixture()
  const path = join(fixture, 'IK Chains.chorono.json')
  await writeFile(path, JSON.stringify(portable))
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const select = (scope, name, value) => scope.getByRole('combobox', { name, exact: true }).selectOption(value)
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 940))
  const release = button(page, 'Close release notes')
  await page.addLocatorHandler(release, () => release.click())
  await enter(button(page, 'Open editor'))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(path)
  await page.getByText('Loaded scene from IK Chains.chorono.json', { exact: true }).waitFor()
  await enter(button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game'))
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const editor = page.getByRole('dialog', { name: 'IK Editor', exact: true })
  await enter(button(explorer, 'Courier'))
  await enter(button(inspector, 'Edit IK'))
  const arm = editor.getByRole('radio', { name: /Upper arm/ })
  const leg = editor.getByRole('radio', { name: /Thigh/ })
  await arm.check()
  await select(editor, 'Target Type', 'actor')
  await select(editor, 'Target Actor', 'book')
  await leg.check()
  await select(editor, 'Attachment Point', 'tread')
  await editField(editor, 'Target Offset X', -2)
  await editor.getByText(/reached.*0\.00 du/).waitFor()
  await arm.check()
  assert.equal(await editor.getByRole('combobox', { name: 'Target Actor' }).inputValue(), 'book')
  assert.equal(await editor.locator('[data-ik-preview-chain]').count(), 2)
  await capture(application, page, directory, 'editor-ik-chains.png')
  await enter(button(editor, 'Apply'))
  const summary = inspector.getByText('2 bound chains', { exact: true })
  await summary.waitFor()
  await enter(button(explorer, 'Undo'))
  await summary.waitFor({ state: 'hidden' })
  await enter(button(explorer, 'Redo'))
  await summary.waitFor()

  await enter(button(inspector, 'Edit IK'))
  await leg.check()
  assert.equal(await editor.getByRole('combobox', { name: 'Attachment Point' }).inputValue(), 'tread')
  await enter(button(editor, 'Cancel'))
  await enter(button(explorer, 'Station sensor'))
  await enter(button(inspector, 'Open Visual Code'))
  const code = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  for (const [id, chain] of [['reach', 'arm-upper'], ['plant', 'leg-upper'],
    ['release-hand', 'arm-upper'], ['release-foot', 'leg-upper']]) {
    await enter(code.locator(`[data-behavior-node-heading="${id}"]`))
    await select(code, 'IK Chain', chain)
    assert.equal(await code.getByRole('combobox', { name: 'IK Chain', exact: true }).inputValue(), chain)
  }
  for (const [node, chain] of [['IK Tip Position', 'leg-upper'], ['IK Target Distance', 'arm-upper'],
    ['IK Target Active', 'arm-upper']]) {
    await enter(button(code, `Add ${node}`))
    await select(code, 'Rig Actor', 'courier')
    await select(code, 'IK Chain', chain)
  }
  for (const name of ['Distance 2D', 'At most', 'Branch', 'Branch']) await enter(button(code, `Add ${name}`))
  await enter(button(code, 'Branch 1'))
  await select(code, 'Condition mode', 'true')
  for (const [output, input] of [
    ['Connect While Overlapping', 'Connect to Branch 1'],
    ['Connect IK Target Active Active output', 'Connect to Branch 1 Condition input'],
    ['Connect Branch 1 True', 'Connect to Branch 2'],
    ['Connect IK Tip Position World tip output', 'Connect to Distance 2D From input'],
    ['Connect IK Tip Position World tip output', 'Connect to Distance 2D To input'],
    ['Connect IK Target Distance Distance output', 'Connect to At most Value input'],
    ['Connect Distance 2D Distance output', 'Connect to At most Limit input'],
    ['Connect At most Result output', 'Connect to Branch 2 Condition input'],
  ]) {
    await enter(button(code, output))
    await enter(button(code, input))
  }
  await enter(button(code, 'Validate'))
  await code.getByText(/Graph and 1 binding validated/).waitFor()
  await enter(button(code, 'Fit Graph'))
  await capture(application, page, directory, 'editor-ik-commands.png')
  const trace = code.getByRole('tab', { name: 'Trace', exact: true })
  await enter(trace)
  await enter(button(code, 'Capture Trace'))
  await enter(button(code, 'Close Visual Code'))
  await code.waitFor({ state: 'hidden' })

  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const controls = viewport.getByRole('group', { name: 'Game preview controls', exact: true })
  await enter(button(controls, 'Play'))
  const status = viewport.getByLabel('Game preview status')
  // The first enter activates both goals on tick 1. Give the authored
  // 120 ms blend-in time to complete at the fixed 60 Hz simulation rate.
  await page.waitForFunction(node => Number(node.textContent.match(/Tick (\d+)/)?.[1]) >= 12, await status.elementHandle())
  await enter(button(controls, 'Pause'))
  await enter(button(inspector, 'Open Visual Code'))
  await enter(trace)
  const rows = code.getByRole('list', { name: 'Captured instructions', exact: true }).getByRole('listitem')
  const sample = (node, type) => rows.filter({ has: page.getByRole('button', {
    name: new RegExp(`^Focus ${node} at tick `),
  }) }).last().locator(`[data-game-behavior-sample="${type}"]`)
  const solved = sample('IK Tip Position', 'point2d')
  assert.match(await solved.innerText(), /\(134, 132\)/)
  assert.match(await sample('IK Target Distance', 'distance').innerText(), /\b0 du\b/)
  assert.match(await sample('IK Target Active', 'boolean').innerText(), /True/)
  await solved.scrollIntoViewIfNeeded()
  // Give the native window a full paint after the trace panel scrolls.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await capture(application, page, directory, 'editor-ik-point-reads.png')
  await enter(button(code.getByRole('group', { name: 'Runtime controls', exact: true }), 'Stop'))
  await enter(button(code, 'Close Visual Code'))
}
