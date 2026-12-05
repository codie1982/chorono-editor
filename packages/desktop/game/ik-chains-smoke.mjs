import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Author both bindings before Apply, exercise undo and reopen, then assign
 * every Set and Clear node to its chain using the packaged workbench. */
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
  await enter(button(code, 'Validate'))
  await code.getByText(/Graph and 1 binding validated/).waitFor()
  await capture(application, page, directory, 'editor-ik-commands.png')
  await enter(button(code, 'Close Visual Code'))
}
