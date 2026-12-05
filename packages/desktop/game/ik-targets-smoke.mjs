import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Author all three target kinds in the desktop UI and connect an additional
 * world-space command in Visual Code. The input fixture owns both original rigs. */
export async function authorIKTargets({ application, page, fixture, directory, enter, chooseCommand, editField, capture }) {
  const module = join(fixture, 'ik-targets.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', outfile: module,
    entryPoints: ['packages/desktop/game/ik-targets-fixture.ts'], logOverride: { 'empty-import-meta': 'silent' } })
  const fixturePath = join(fixture, 'IK Targets.chorono.json')
  const factory = createRequire(import.meta.url)(module)
  await writeFile(fixturePath, JSON.stringify(factory.makeIKTargetsEditorFixture()))
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const select = (scope, name, value) => scope.getByRole('combobox', { name, exact: true }).selectOption(value)
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 940))
  const release = button(page, 'Close release notes')
  await page.addLocatorHandler(release, () => release.click())
  await enter(button(page, 'Open editor'))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(fixturePath)
  await page.getByText('Loaded scene from IK Targets.chorono.json', { exact: true }).waitFor()
  await enter(button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game'))
  const explorer = page.getByRole('complementary', { name: 'Game explorer' })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const ik = page.getByRole('dialog', { name: 'IK Editor', exact: true })
  const open = async name => {
    await enter(button(explorer, name))
    await enter(button(inspector, 'Edit IK'))
    await ik.waitFor()
  }
  await open('Reaching Actor')
  await select(ik, 'Target Type', 'world')
  await editField(ik, 'World X', 140)
  await editField(ik, 'World Y', 104)
  await ik.getByText(/reached.*0\.00 du/).waitFor()
  await capture(application, page, directory, 'editor-ik-world.png')
  await enter(button(ik, 'Apply'))
  await open('Reaching Actor')
  assert.equal(await ik.getByRole('combobox', { name: 'Target Type' }).inputValue(), 'world')
  await select(ik, 'Target Type', 'actor')
  await select(ik, 'Target Actor', 'book')
  await ik.getByText(/reached.*0\.00 du/).waitFor()
  await capture(application, page, directory, 'editor-ik-actor.png')
  await enter(button(ik, 'Apply'))
  await open('Planting Actor')
  assert.equal(await ik.getByRole('combobox', { name: 'Attachment Point' }).inputValue(), 'tread')
  await editField(ik, 'Target Offset X', -2)
  await ik.getByText(/reached.*0\.00 du/).waitFor()
  await capture(application, page, directory, 'editor-ik-attachment.png')
  await enter(button(ik, 'Apply'))

  await enter(button(explorer, 'Station sensor'))
  await enter(button(inspector, 'Open Visual Code'))
  const code = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  await enter(button(code, 'Add Set IK Target'))
  await select(code, 'Rig Actor', 'leg')
  await select(code, 'Target Type', 'world')
  await editField(code, 'World X', 127)
  await editField(code, 'World Y', 130)
  await enter(button(code, 'Connect On Interact'))
  await enter(button(code, 'Connect to Set IK Target 3'))
  await enter(button(code, 'Add Clear IK Target'))
  await select(code, 'Rig Actor', 'leg')
  await enter(button(code, 'Validate'))
  await capture(application, page, directory, 'editor-ik-visual-code.png')
  await enter(button(code, 'Close Visual Code'))
}

/** Confirm the two independent rigs reach the predicted world coordinates in
 * the pinned browser or native player. Sample colored tips from real pixels. */
export async function verifyIKTargetsPlayer(page, screenshot, multiChain = false) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.filter({ hasText: /^Library$/ }).waitFor()
  const canvas = page.getByLabel('Game viewport', { exact: true })
  const node = await canvas.elementHandle()
  const read = async (palm, toe) => {
    await page.waitForFunction(({ node, palm, toe }) => {
      const context = node.getContext('2d')
      const scale = Math.min(node.width / 960, node.height / 540) * 540 / 100
      // The fixture artwork is a rotated square with its pivot on a corner.
      // Anti-aliased pixels at that mathematical corner may be transparent.
      const near = ([x, y], rgb) => {
        const radius = Math.ceil(scale * 2)
        const left = Math.floor(node.width / 2 + (x - 150) * scale) - radius
        const top = Math.floor(node.height / 2 + (y - 110) * scale) - radius
        const { data } = context.getImageData(left, top, radius * 2 + 1, radius * 2 + 1)
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 255 && rgb.every((value, c) => data[i + c] === value)) return true
        }
        return false
      }
      return near(palm, [253, 167, 74]) && near(toe, [60, 202, 214])
    }, { node, palm, toe })
  }
  await read([140, 104], [134, 132])
  await page.keyboard.press('e')
  if (multiChain) await read([158, 103], [134, 132])
  else await read([140, 104], [127, 130])
  await page.screenshot({ path: screenshot })
  await page.keyboard.down('d')
  try { await read([158, 103], [130, 140]) }
  finally { await page.keyboard.up('d') }
}
