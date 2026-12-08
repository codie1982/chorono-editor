import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Use the native editor and real 2D rig to verify an Actor-local binding,
 * its rendered pose, history and portable file refresh. */
export async function verifyIKEditor({ application, page, fixture, screenshots, editField, chooseCommand, saveProject }) {
  const modulePath = join(fixture, 'ik-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', outfile: modulePath,
    entryPoints: ['packages/desktop/game/typed-grip-fixture.ts'], logOverride: { 'empty-import-meta': 'silent' } })
  const { makeTypedGripEditorFixture } = createRequire(import.meta.url)(modulePath)
  const portable = makeTypedGripEditorFixture()
  const { editorSession: _session, ...scene } = portable
  const original = { ...scene, composition: { ...scene.composition, id: 'Courier rig' } }
  const initial = join(fixture, 'IK Game.chorono.json')
  const sourceFile = join(fixture, 'Courier.chorono.json')
  const revisedFile = join(fixture, 'Courier revised.chorono.json')
  const brokenFile = join(fixture, 'Courier missing chain.chorono.json')
  await Promise.all([
    writeFile(initial, JSON.stringify(portable)),
    writeFile(sourceFile, JSON.stringify(original)),
    writeFile(revisedFile, JSON.stringify({ ...original, layers: original.layers.map(layer => layer.id === 'upper'
      ? { ...layer, name: 'Upper arm revised' } : layer) })),
    writeFile(brokenFile, JSON.stringify({ ...original, layers: original.layers.map(layer => layer.id === 'upper'
      ? { ...layer, twoBoneIK2d: undefined } : layer) })),
  ])
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const chooseFile = async (trigger, path) => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), trigger()])
    await picker.setFiles(path)
  }
  const openFile = path => chooseFile(() => chooseCommand(page, 'File', 'Open Scene JSON…'), path)
  const releaseNotes = button(page, 'Close release notes')
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.click())
  await button(page, 'Open editor').click()
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 920))
  await openFile(initial)
  await page.getByText('Loaded scene from IK Game.chorono.json', { exact: true }).waitFor()
  const game = button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game')
  await game.click()
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const cards = library.getByRole('list', { name: 'Folder contents' })
  await button(library, 'Add').click()
  await page.getByRole('menuitem', { name: 'Get content', exact: true }).click()
  await chooseFile(() => page.getByRole('menuitem', { name: 'Import 2D Composition…', exact: true }).click(), sourceFile)
  await page.getByText('2D Composition imported', { exact: true }).waitFor()
  const card = cards.getByRole('button', { name: /^Courier rig / })
  await card.click()
  await button(library, 'Place in level').click()
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await editField(inspector, 'Object name', 'Courier')
  await editField(inspector, 'X', 150)
  await editField(inspector, 'Y', 110)
  const opener = button(inspector, 'Edit IK')
  await opener.press('Enter')
  const ik = page.getByRole('dialog', { name: 'IK Editor', exact: true })
  await ik.waitFor()
  await ik.getByRole('combobox', { name: 'Attachment Point' }).selectOption({ label: 'first / Handle' })
  await ik.getByText(/extended.*24\.00 du/).waitFor()
  await editField(ik, 'Target Offset X', -31)
  await ik.getByText(/reached.*0\.00 du/).waitFor()
  await ik.getByRole('combobox', { name: 'Preview Clip' }).selectOption('reach')
  await button(ik, 'Step').click()
  await ik.getByText('17 ms', { exact: true }).waitFor()
  const reachStatus = ik.getByText(/reached.*0\.00 du/)
  assert.ok(await reachStatus.evaluate(node =>
    node.getBoundingClientRect().bottom <= node.closest('dialog').querySelector('footer').getBoundingClientRect().top + 2))
  const hasActualPose = await ik.locator('canvas:not([data-game-shape])').evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) return true
    return false
  })
  assert.ok(hasActualPose, 'IK preview must draw the actual 2D source')
  await page.screenshot({ path: join(screenshots, 'editor-ik-binding.png') })
  await button(ik, 'Apply').click()
  await ik.waitFor({ state: 'hidden' })
  await page.waitForFunction(node => node === node.ownerDocument.activeElement, await opener.elementHandle())
  await button(explorer, 'Undo').click()
  await inspector.getByText('Bind a 2D rig chain to a level target.', { exact: true }).waitFor()
  await button(explorer, 'Redo').click()
  await inspector.getByText('Bound chain · upper', { exact: true }).waitFor()
  const beforePath = join(fixture, 'IK before.chorono.json')
  const before = await saveProject(application, page, beforePath)
  const actor = saved => saved.editorSession.gameWorkspace.present.levels[0].entities.find(item => item.name === 'Courier')
  const binding = actor(before).components.find(item => item.type === 'ikController2d').binding
  assert.deepEqual(binding.target, { rootId: 'first', memberId: 'handle', offset: { x: -31, y: 0 } })
  assert.deepEqual(binding.chain, { upperId: 'upper', lowerId: 'lower', targetId: 'target' })

  await card.click()
  await chooseFile(() => button(library, 'Reimport…').click(), revisedFile)
  await page.getByText('2D Composition reimported', { exact: true }).waitFor()
  await inspector.getByText('Bound chain · Upper arm revised', { exact: true }).waitFor()
  await chooseFile(() => button(library, 'Reimport…').click(), brokenFile)
  await page.getByText(/Courier.*IK Controller.*chain.*missing/).waitFor()
  const afterPath = join(fixture, 'IK after.chorono.json')
  const after = await saveProject(application, page, afterPath)
  assert.deepEqual(actor(after), actor(before))
  const entry = after.editorSession.workspace2D.scenes.find(item => item.id === binding.compositionId)
  assert.equal(entry.externalFileName, 'Courier revised.chorono.json')
  await openFile(afterPath)
  await page.getByText('Loaded scene from IK after.chorono.json', { exact: true }).waitFor()
  await game.click()
  await button(explorer, 'Courier').click()
  await opener.click()
  await ik.getByText(/reached.*0\.00 du/).waitFor()
  await native.evaluate(window => window.webContents.setZoomFactor(2))
  await button(ik, 'Cancel').press('Enter')
  await ik.waitFor({ state: 'hidden' })
  await native.evaluate(window => window.webContents.setZoomFactor(1))
  console.log('Native IK workbench verified: real pose, Assembly goal, Undo/Redo, compatible and invalid Reimport, and portable reopen.')
}
