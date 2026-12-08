import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Import a real file through the native editor's Content Library, verify
 * pixels on both Actors, and compare portable source before and after refresh. */
export async function verifyCompositionImport({ application, page, fixture, screenshots, setupGame, editField, chooseCommand, saveProject }) {
  const modulePath = join(fixture, 'composition-import-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', outfile: modulePath,
    entryPoints: ['packages/desktop/game/animation-controller-fixture.ts'], logOverride: { 'empty-import-meta': 'silent' } })
  const { makeAnimationControllerEditorFixture } = createRequire(import.meta.url)(modulePath)
  const { project: { editorSession: _session, ...original }, ids } = makeAnimationControllerEditorFixture()
  const title = original.composition.id
  const version = { ...original, layers: original.layers.map(layer => layer.id === 'marker' ? {
    ...layer, style: { ...layer.style, fill: { type: 'solid', color: '#2457da' } },
  } : layer), timelines: original.timelines.map(timeline => ({ ...timeline, durationMs: timeline.durationMs + 20 })) }
  const oldFile = join(fixture, 'Motion.chorono.json')
  const newFile = join(fixture, 'Motion updated.chorono.json')
  const badFile = join(fixture, 'Motion missing machine.chorono.json')
  await Promise.all([
    writeFile(oldFile, JSON.stringify(original)), writeFile(newFile, JSON.stringify(version)),
    writeFile(badFile, JSON.stringify({ ...version, stateMachines: [version.stateMachines[0]] })),
  ])

  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const releaseNotes = button(page, 'Close release notes')
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.click())
  await button(page, 'Open editor').click()
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 920))
  const game = button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game')
  await game.click()
  await setupGame(page, 'External composition acceptance', { landscapeProfile: true })

  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const cards = library.getByRole('list', { name: 'Folder contents' })
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  const chooseFile = async (trigger, path) => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), trigger()])
    await picker.setFiles(path)
  }
  await button(library, 'Add').click()
  await page.getByRole('menuitem', { name: 'Get content', exact: true }).click()
  await chooseFile(() => page.getByRole('menuitem', { name: 'Import 2D Composition…', exact: true }).click(), oldFile)
  await page.getByText('2D Composition imported', { exact: true }).waitFor()
  const card = cards.getByRole('button', { name: new RegExp('^' + title + ' ') })
  await card.click()

  const names = ['Left composition', 'Right composition']
  for (const [index, name] of names.entries()) {
    await button(library, 'Place in level').click()
    await editField(inspector, 'Object name', name)
    await editField(inspector, 'X', 260 + index * 420)
    await editField(inspector, 'Y', 330)
    await button(inspector, 'Edit Collision').click()
    const collision = page.getByRole('dialog', { name: 'Collision Editor', exact: true })
    await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('boxCollider2d')
    await editField(collision, 'Width', 70 + index)
    await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('trigger2d')
    await editField(collision, 'Priority', 3 + index)
    await button(collision, 'Apply').click()
    await collision.waitFor({ state: 'hidden' })
    await inspector.getByRole('combobox', { name: 'State Machine', exact: true }).selectOption(ids.machine)
    await inspector.getByRole('combobox', { name: 'Physics Speed parameter', exact: true }).selectOption(ids.speed)
    await button(inspector, 'Apply binding').click()
  }

  const actors = saved => saved.editorSession.gameWorkspace.present.levels[0].entities
  const before = await saveProject(application, page, join(fixture, 'composition-before.chorono.json'))
  const authored = actors(before)
  assert.equal(authored.length, 2)
  const compositionId = authored[0].components.find(component => component.type === 'visual2d').compositionId
  assert.equal(authored[1].components.find(component => component.type === 'visual2d').compositionId, compositionId)
  assert.notEqual(compositionId, ids.composition)
  for (const actor of authored) {
    const controller = actor.components.find(component => component.type === 'animationController2d')
    assert.ok(controller && controller.stateMachineId === ids.machine && controller.speedParameterId === ids.speed)
  }
  const checkColor = async rgb => {
    for (const actor of authored) {
      const canvas = viewport.locator(`[data-game-actor="${actor.id}"] canvas`)
      await page.waitForFunction(({ node, rgb }) => {
        const pixels = node.getContext('2d').getImageData(0, 0, node.width, node.height).data
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (pixels[offset + 3] === 255 && rgb.every((value, channel) => pixels[offset + channel] === value)) return true
        }
        return false
      }, { node: await canvas.elementHandle(), rgb })
    }
  }
  await checkColor([237, 121, 23])
  await card.click()
  await chooseFile(() => button(library, 'Reimport…').click(), newFile)
  await page.getByText('2D Composition reimported', { exact: true }).waitFor()
  await checkColor([36, 87, 218])
  await chooseFile(() => button(library, 'Reimport…').click(), badFile)
  await page.getByText('The replacement file is missing State Machine "locomotion".', { exact: true }).waitFor()
  await checkColor([36, 87, 218])

  const savedPath = join(fixture, 'composition-after.chorono.json')
  const updated = await saveProject(application, page, savedPath)
  assert.deepEqual(actors(updated), authored)
  const source = updated.editorSession.workspace2D.scenes.find(entry => entry.id === compositionId)
  assert.equal(source.externalFileName, 'Motion updated.chorono.json')
  assert.deepEqual(source.present.timelines, version.timelines)
  assert.deepEqual(source.present.stateMachines, version.stateMachines)
  await chooseFile(() => chooseCommand(page, 'File', 'Open Scene JSON…'), savedPath)
  await page.getByText('Loaded scene from composition-after.chorono.json', { exact: true }).waitFor()
  await game.click()
  await checkColor([36, 87, 218])
  await button(explorer, names[0]).click()
  assert.equal(await inspector.getByRole('combobox', { name: 'State Machine', exact: true }).inputValue(), ids.machine)
  await button(inspector, 'Open Animation Controller').click()
  const controller = page.getByRole('dialog', { name: 'Animation Controller', exact: true })
  const state = controller.locator('[data-game-animation-state]')
  await page.waitForFunction(node => node.textContent === 'Idle', await state.elementHandle())
  await editField(controller, 'Preview Speed', 12)
  await button(controller, 'Step').click()
  await page.waitForFunction(node => node.textContent === 'Run', await state.elementHandle())
  await button(controller, 'Close').click()
  await button(library.getByRole('navigation', { name: 'Content Library sources' }), 'GameObjects').click()
  await card.click()
  await button(library, 'Reimport…').waitFor()
  await page.screenshot({ path: join(screenshots, 'editor-composition-reimport.png') })
  console.log('Native composition import and reimport verified: two Actors, refreshed pixels, exact Game records, rejected broken revision and portable reopen.')
}
