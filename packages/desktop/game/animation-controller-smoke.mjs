import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

/** Read the two fixture marker colors directly from one Canvas scanline per
 * color. Ordinary solid pixels avoid edge antialiasing. Actor order comes from
 * left-to-right runs on each row, independent of the visual layer names. */
function measurePose({ node, projection, expected }) {
  const context = node.getContext('2d')
  const scale = projection ? Math.min(node.width / 960, node.height / 540) * (540 / projection.viewHeight) : 1
  const left = projection ? node.width / 2 - projection.x * scale : 0
  const top = projection ? node.height / 2 - projection.y * scale : 0
  const row = (y, rgb) => {
    const pixels = context.getImageData(0, Math.floor(top + y * scale), node.width, 1).data
    const centers = []
    let count = 0, sum = 0
    for (let x = 0; x <= node.width; x++) {
      if (rgb.every((channel, index) => pixels[x * 4 + index] === channel) && pixels[x * 4 + 3] === 255) {
        count++
        sum += x + .5
      } else if (count) {
        if (count >= 4) centers.push((sum / count - left) / scale)
        count = 0
        sum = 0
      }
    }
    return centers
  }
  const anchors = row(33, [41, 191, 232])
  // The fixture's wall ends at Y=57. Read below it so the last Idle pose
  // remains measurable even when the wall occludes part of the Actor.
  const marks = row(58, [237, 121, 23])
  if (anchors.length !== expected.length || marks.length !== expected.length) return false
  const localX = marks.map((mark, index) => mark - anchors[index])
  const tolerance = projection ? .3 : 1
  if (!localX.every((x, index) => Math.abs(x - expected[index]) <= tolerance)) return false
  return { anchors, marks, localX }
}

/** Verify the real native editor through its import, binding, preview and
 * linked source navigation controls. The fixture has no Player binding yet. */
export async function authorAnimationController({ application, page, fixture, directory, enter, chooseCommand,
  editField, capture, compact, tabTo, saveProject }) {
  const fixtureModule = join(fixture, 'animation-controller-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/animation-controller-fixture.ts'],
    outfile: fixtureModule, logOverride: { 'empty-import-meta': 'silent' } })
  const { makeAnimationControllerEditorFixture } = createRequire(import.meta.url)(fixtureModule)
  const { project, ids } = makeAnimationControllerEditorFixture()
  const sourcePath = join(fixture, 'animation-controller.chorono.json')
  await writeFile(sourcePath, JSON.stringify(project))
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 900))
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(sourcePath)
  await page.getByText(`Loaded scene from ${basename(sourcePath)}`, { exact: true }).waitFor()
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Animation Controller', exact: true })
  const machine = inspector.getByRole('combobox', { name: 'State Machine', exact: true })
  const speed = inspector.getByRole('combobox', { name: 'Physics Speed parameter', exact: true })
  await enter(button(modes, 'Game'))
  await enter(button(explorer, 'Player'))
  assert.equal(await machine.inputValue(), '')
  const authoring = await verifyAnimationAuthoring({ application, page, fixture, directory, ids, modes, explorer,
    inspector, dialog, machine, native, enter, chooseCommand, editField, capture, compact, tabTo, saveProject })
  await machine.selectOption(ids.machine)
  await speed.selectOption(ids.speed)
  await enter(button(inspector, 'Apply binding'))
  await enter(button(inspector, 'Open Animation Controller'))
  await dialog.waitFor()
  assert.ok((await dialog.boundingBox()).width >= 1200, 'The native workbench must leave space for all three columns.')
  const tick = dialog.locator('[data-game-animation-tick]')
  const state = dialog.locator('[data-game-animation-state]')
  const target = dialog.locator('[data-game-animation-weight="to"]')
  const pose = dialog.getByRole('img', { name: /^Player, .* pose$/ }).locator('canvas')
  const poseRead = async expected => (await page.waitForFunction(measurePose, { node: await pose.elementHandle(), expected })).jsonValue()
  const readTick = async value => page.waitForFunction(({ node, value }) => node.textContent === String(value),
    { node: await tick.elementHandle(), value })
  const reveal = async locator => {
    await locator.evaluate(node => node.scrollIntoView({ block: 'center' }))
    await page.waitForFunction(node => {
      const bounds = node.getBoundingClientRect()
      return node.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2))
    }, await locator.elementHandle())
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }

  await readTick(0)
  assert.equal(await state.textContent(), 'Idle')
  const idlePose = await poseRead([0])
  await editField(dialog, 'Preview Speed', 12)
  for (let index = 1; index <= 4; index++) {
    await enter(button(dialog, 'Step'))
    await readTick(index)
  }
  assert.equal(await state.textContent(), 'Run')
  const weight = Number(await target.getAttribute('data-weight'))
  assert.ok(Math.abs(weight - 50 / 120) < 1e-9)
  assert.equal(await target.textContent(), '41.667%')
  const blendedPose = await poseRead([20 * 50 / 120])
  await capture(application, page, directory, '01-animation-workbench.png')
  await reveal(target)
  await capture(application, page, directory, '02-blend-41-667-percent.png')
  await enter(button(dialog, 'State Trace'))
  const transitionRow = dialog.getByRole('row', { name: /1 Idle → Run 12 du\/s/ })
  await transitionRow.waitFor()

  const openDocument = await dialog.elementHandle()
  await compact(application, page)
  assert.equal(await dialog.evaluate((node, before) => node === before, openDocument), true)
  const graph = dialog.getByRole('region', { name: 'Animation state graph', exact: true })
  const transition = button(graph, 'Select Move speed ≥ 10 transition')
  await dialog.getByLabel('State graph board', { exact: true }).focus()
  await tabTo(page, transition)
  await page.keyboard.press('Enter')
  assert.equal(await transition.getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(node => {
    const bounds = node.getBoundingClientRect()
    return node === node.ownerDocument.activeElement
      && node.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2))
  }, await transition.elementHandle())
  await capture(application, page, directory, '03-animation-transition-at-200-percent.png')
  await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)

  await enter(button(dialog, 'Open 2D Source'))
  await dialog.waitFor({ state: 'hidden' })
  const sourceMachine = page.getByRole('combobox', { name: 'State Machine', exact: true })
  await page.waitForFunction(({ node, id }) => node.value === id && node.options[0]?.value === 'other',
    { node: await sourceMachine.elementHandle(), id: ids.machine })
  await capture(application, page, directory, '04-linked-2d-state-machine.png')
  await enter(button(modes, 'Game'))
  await enter(button(explorer, 'Player'))
  assert.equal(await machine.inputValue(), ids.machine)
  assert.equal(await speed.inputValue(), ids.speed)
  await button(inspector, 'Open Animation Controller').waitFor()
  const library = await verifyLibraryAnimation({ application, page, fixture, directory, ids, modes, explorer, inspector,
    dialog, native, enter, chooseCommand, editField, capture, compact, tabTo, saveProject })
  const live = await verifyLiveAnimationController({ application, page, directory, inspector, dialog, ids, enter, capture,
    openController: library.openBound })
  const savedPath = join(fixture, 'bound-controller.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const level = saved.editorSession.gameWorkspace.present.levels.find(item => item.id === ids.level)
  const savedBinding = level.entities.find(actor => actor.id === ids.player).components.find(item => item.type === 'animationController2d')
  assert.equal(savedBinding.stateMachineId, ids.machine)
  assert.equal(savedBinding.speedParameterId, ids.speed)
  const [reopen] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await reopen.setFiles(savedPath)
  await page.getByText(`Loaded scene from ${basename(savedPath)}`, { exact: true }).waitFor()
  await enter(button(modes, 'Game'))
  await enter(button(explorer, 'Player'))
  assert.equal(await machine.inputValue(), ids.machine)
  assert.equal(await speed.inputValue(), ids.speed)
  return { ids, previewTick: 4, speed: 12, weight, idlePose, blendedPose, keyboardZoom: 2, linkedMachine: ids.machine,
    reopenedBinding: savedBinding, live, authoring, library: library.evidence }
}

/** Browse two same-name and same-ID machines in different 2D compositions.
 * The Library sees both owners and authoring touches only the chosen source. */
async function verifyLibraryAnimation({ application, page, fixture, directory, ids, modes, explorer, inspector,
  dialog, native, enter, chooseCommand, editField, capture, compact, tabTo, saveProject }) {
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const tree = library.getByRole('navigation', { name: 'Content Library sources', exact: true })
  const address = library.getByRole('navigation', { name: 'Content Library location', exact: true })
  const cards = library.getByRole('list', { name: 'Folder contents', exact: true })
  const actions = library.getByRole('group', { name: 'Selected asset actions', exact: true })
  const filter = library.getByRole('combobox', { name: 'Asset type filter', exact: true })
  const search = library.getByRole('searchbox', { name: 'Search library assets', exact: true })
  const original = button(cards, 'Locomotion Animation Controller Locomotion source')
  const alternate = button(cards, `Locomotion Animation Controller ${ids.alternateName}`)
  const graph = dialog.getByRole('region', { name: 'Animation state graph', exact: true })
  const player = button(explorer, 'Player')
  const tick = dialog.locator('[data-game-animation-tick]')
  const weight = dialog.locator('[data-game-animation-weight="to"]')
  const close = async () => { await enter(button(dialog, 'Close')); await dialog.waitFor({ state: 'hidden' }) }
  const dismissSavingMessages = () => page.evaluate(() => document.querySelectorAll('button[title="Dismiss"]').forEach(button => button.click()))
  const showFolder = async () => {
    await enter(page.getByRole('tab', { name: 'Content Library', exact: true }))
    if (await address.locator('button[aria-current="location"]').textContent() !== 'Animation') {
      await enter(button(tree, 'Scripts'))
      await enter(button(cards, 'Animation Folder'))
    }
    await filter.selectOption('animation')
  }
  const expectedBlend = async expected => {
    for (let index = 1; index <= 4; index++) {
      await enter(button(dialog, 'Step'))
      await page.waitForFunction(({ node, index }) => node.textContent === String(index),
        { node: await tick.elementHandle(), index })
    }
    assert.ok(Math.abs(Number(await weight.getAttribute('data-weight')) - expected) < 1e-9)
  }
  const stateAt = (project, sceneId) => project.editorSession.workspace2D.activeId === sceneId ? project
    : project.editorSession.workspace2D.scenes.find(item => item.id === sceneId).present
  const duration = (project, sceneId) => stateAt(project, sceneId).stateMachines.find(machine => machine.id === ids.machine).transitions[0].blendMs
  const historyPath = join(fixture, 'controller-library.chorono.json')
  const baseline = await saveProject(application, page, historyPath)
  await showFolder()
  await original.waitFor()
  await alternate.waitFor()
  assert.notEqual(await original.getAttribute('data-library-item'), await alternate.getAttribute('data-library-item'))
  await original.click()
  await dismissSavingMessages()
  const settings = library.getByText('Library settings', { exact: true })
  const thumbnails = library.getByRole('combobox', { name: 'Thumbnail size', exact: true })
  const view = library.getByRole('combobox', { name: 'View', exact: true })
  await settings.click()
  await thumbnails.selectOption('large')
  await settings.click()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await capture(application, page, directory, '07-library-controller-cards.png')
  await settings.click()
  await view.selectOption('columns')
  await settings.click()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await capture(application, page, directory, '07a-library-controller-columns.png')
  await settings.click()
  await view.selectOption('tiles')
  await thumbnails.selectOption('medium')
  await settings.click()

  await compact(application, page)
  await search.focus()
  await tabTo(page, original)
  await page.waitForFunction(card => {
    const bounds = card.getBoundingClientRect()
    const clip = card.closest('section[aria-label="Content Library"]').getBoundingClientRect()
    const top = Math.max(bounds.top, clip.top), bottom = Math.min(bounds.bottom, clip.bottom)
    return bottom > top && card.contains(document.elementFromPoint(bounds.left + bounds.width / 2, (top + bottom) / 2))
  }, await original.elementHandle())
  await page.keyboard.press('Space')
  assert.equal(await original.getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  const speed = dialog.getByRole('combobox', { name: 'Preview Speed parameter', exact: true })
  assert.equal(await speed.inputValue(), ids.speed)
  await enter(button(graph, 'Select Move speed ≥ 10 transition'))
  await editField(dialog, 'Blend Duration', 240)
  await close()
  await page.waitForFunction(card => card === card.ownerDocument.activeElement, await original.elementHandle())
  await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
  assert.equal(await player.getAttribute('aria-pressed'), 'true')
  await enter(button(inspector, 'Open Animation Controller'))
  await editField(dialog, 'Preview Speed', 12)
  await expectedBlend(50 / 240)
  await close()
  await chooseCommand(page, 'Edit', 'Undo')
  assert.equal(duration(await saveProject(application, page, historyPath), ids.composition), 120)

  await alternate.click()
  await enter(button(actions, 'Open Controller'))
  await dialog.getByText('Using 2D defaults', { exact: true }).waitFor()
  await enter(button(graph, 'Select Run by default = true transition'))
  await editField(dialog, 'Blend Duration', 180)
  await expectedBlend(50 / 180)
  await capture(application, page, directory, '08-library-controller-unbound.png')
  await close()
  assert.equal(await player.getAttribute('aria-pressed'), 'true')
  await chooseCommand(page, 'Edit', 'Undo')
  assert.equal(duration(await saveProject(application, page, historyPath), ids.alternateId), 120)
  await chooseCommand(page, 'Edit', 'Redo')
  const edited = await saveProject(application, page, historyPath)
  assert.equal(duration(edited, ids.alternateId), 180)
  assert.equal(duration(edited, ids.composition), 120)
  assert.deepEqual(edited.editorSession.gameWorkspace.present, baseline.editorSession.gameWorkspace.present)

  const createdName = 'Library locomotion'
  const createdCard = button(cards, `${createdName} Animation Controller ${ids.alternateName}`)
  const add = button(library.getByRole('group', { name: 'Content Library actions', exact: true }), 'Add')
  await dismissSavingMessages()
  await enter(add)
  const menu = page.getByRole('menu', { name: 'Add library content', exact: true })
  await enter(menu.getByRole('menuitem', { name: 'Logic & Animation', exact: true }))
  await enter(page.getByRole('menuitem', { name: 'Animation Controller', exact: true }))
  const create = page.getByRole('dialog', { name: 'Create Animation Controller', exact: true })
  const targetComposition = create.getByRole('combobox', { name: '2D composition', exact: true })
  assert.equal(await targetComposition.inputValue(), ids.alternateId)
  await create.getByRole('textbox', { name: 'Controller name', exact: true }).fill(createdName)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await capture(application, page, directory, '09-library-create-controller.png')
  await enter(button(create, 'Create Controller'))
  await dialog.waitFor()
  await close()
  await page.waitForFunction(card => card === card.ownerDocument.activeElement, await createdCard.elementHandle())
  const createdProject = await saveProject(application, page, historyPath)
  const createdScene = stateAt(createdProject, ids.alternateId)
  const created = createdScene.stateMachines.find(machine => machine.name === createdName)
  const newClips = createdScene.timelines.filter(timeline => !stateAt(edited, ids.alternateId).timelines.some(old => old.id === timeline.id))
  assert.deepEqual(created.states.map(state => state.timelineId), newClips.map(timeline => timeline.id))
  assert.equal(newClips.length, 2)
  assert.equal(createdScene.parameters.find(parameter => parameter.id === created.transitions[0].guard.param).defaultValue, 0)
  assert.deepEqual(createdProject.editorSession.gameWorkspace.present, baseline.editorSession.gameWorkspace.present)
  await chooseCommand(page, 'Edit', 'Undo')
  await createdCard.waitFor({ state: 'detached' })
  const undoneCreation = stateAt(await saveProject(application, page, historyPath), ids.alternateId)
  assert.deepEqual(undoneCreation.timelines.map(timeline => timeline.id), stateAt(edited, ids.alternateId).timelines.map(timeline => timeline.id))
  await chooseCommand(page, 'Edit', 'Redo')
  await createdCard.waitFor()
  const saved = await saveProject(application, page, historyPath)
  assert.equal(stateAt(saved, ids.alternateId).stateMachines.find(machine => machine.name === createdName).id, created.id)

  const [reopen] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await reopen.setFiles(historyPath)
  await page.getByText(`Loaded scene from ${basename(historyPath)}`, { exact: true }).waitFor()
  await enter(button(modes, 'Game'))
  await enter(player)
  await showFolder()
  await enter(alternate)
  await enter(button(dialog, 'Open 2D Source'))
  const source = page.getByRole('combobox', { name: 'State Machine', exact: true })
  await source.waitFor()
  await page.waitForFunction(({ node, originalId, createdId }) => node.value === originalId && node.options[1]?.value === createdId,
    { node: await source.elementHandle(), originalId: ids.machine, createdId: created.id })
  const active = await saveProject(application, page, join(fixture, 'alternate-controller-active.chorono.json'))
  assert.equal(active.composition.id, ids.alternateName)
  assert.equal(active.editorSession.workspace2D.activeId, ids.alternateId)
  assert.equal(duration(active, ids.alternateId), 180)
  await enter(button(modes, 'Game'))
  await enter(player)
  await showFolder()
  return { openBound: () => enter(original), evidence: { compositionIds: [ids.composition, ids.alternateId], selfContainedPreview: true,
    unboundBlendMs: 180, unboundRunWeight: 50 / 180, sharedActorBlendMs: 240, restoredFocusAtZoom: 2,
    actorBindingsUnchanged: true, sourceOnlyUndoRedo: true, portableReopen: true,
    createdMachineId: created.id, createdClipIds: newClips.map(timeline => timeline.id), creationRestoredFocus: true } }
}

/** Create and edit a real Controller through Game, reopen its portable source,
 * and exercise both paired commands through the ordinary Game menu history. */
async function verifyAnimationAuthoring({ application, page, fixture, directory, ids, modes, explorer, inspector,
  dialog, machine, native, enter, chooseCommand, editField, capture, compact, tabTo, saveProject }) {
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const bound = value => machine.locator(`option:checked[value=${JSON.stringify(value)}]`).waitFor({ state: 'attached' })
  const name = 'Authored locomotion'
  const create = button(inspector, 'Create Animation Controller…')
  await enter(create)
  const setup = page.getByRole('dialog', { name: 'Create Animation Controller', exact: true })
  await setup.getByRole('textbox', { name: 'Controller name', exact: true }).fill(name)
  await setup.getByRole('combobox', { name: 'Idle clip', exact: true }).selectOption(ids.idleClip)
  await setup.getByRole('combobox', { name: 'Run clip', exact: true }).selectOption(ids.runClip)
  await setup.getByRole('combobox', { name: 'Physics Speed parameter', exact: true }).selectOption(ids.speed)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await capture(application, page, directory, '00-create-animation-controller.png')
  await enter(button(setup, 'Create Controller'))
  await dialog.waitFor()
  const graph = dialog.getByRole('region', { name: 'Animation state graph', exact: true })
  const transition = button(graph, 'Select Move speed ≥ 10 transition')
  await compact(application, page)
  await dialog.getByLabel('State graph board', { exact: true }).focus()
  await tabTo(page, transition)
  await page.keyboard.press('Enter')
  await editField(dialog, 'Blend Duration', 240)
  await dialog.getByRole('textbox', { name: 'Blend Duration', exact: true })
    .evaluate(field => field.scrollIntoView({ block: 'center' }))
  await capture(application, page, directory, '00b-edit-animation-at-200-percent.png')
  await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
  await editField(dialog, 'Preview Speed', 12)
  const tick = dialog.locator('[data-game-animation-tick]')
  for (let index = 1; index <= 4; index++) {
    await enter(button(dialog, 'Step'))
    await page.waitForFunction(({ node, index }) => node.textContent === String(index),
      { node: await tick.elementHandle(), index })
  }
  const blend = dialog.locator('[data-game-animation-weight="to"]')
  assert.ok(Math.abs(Number(await blend.getAttribute('data-weight')) - 50 / 240) < 1e-9)
  assert.equal(await blend.textContent(), '20.833%')
  const graphHeader = await graph.getByRole('heading', { name: 'State Machine', exact: true }).boundingBox()
  const blendBounds = await blend.boundingBox()
  const dialogBounds = await dialog.boundingBox()
  assert.ok(graphHeader.y > dialogBounds.y && blendBounds.y + blendBounds.height < dialogBounds.y + dialogBounds.height,
    'The graph header and both blend weights stay in view while editing the Transition Inspector.')
  await capture(application, page, directory, '00c-authored-blend.png')
  await enter(button(dialog, 'Open 2D Source'))
  const shared = page.getByRole('combobox', { name: 'State Machine', exact: true })
  await shared.waitFor()
  await shared.locator('option:checked').filter({ hasText: name }).waitFor({ state: 'attached' })
  const machineId = await shared.inputValue()
  assert.ok(machineId && machineId !== ids.machine && machineId !== 'other')
  assert.equal(await shared.locator('option:checked').textContent(), name)

  const authoredPath = join(fixture, 'authored-controller.chorono.json')
  const authored = await saveProject(application, page, authoredPath)
  const controller = authored.stateMachines.find(item => item.id === machineId)
  const readBlend = project => project.stateMachines.find(item => item.id === machineId)?.transitions[0].blendMs
  const readBinding = project => project.editorSession.gameWorkspace.present.levels.find(item => item.id === ids.level)
    .entities.find(item => item.id === ids.player).components.find(item => item.type === 'animationController2d')
  assert.equal(readBlend(authored), 240)
  assert.equal(controller.states.find(state => state.id === controller.initialStateId).timelineId, ids.idleClip)
  assert.ok(controller.states.some(state => state.timelineId === ids.runClip))
  const binding = readBinding(authored)
  assert.equal(binding.stateMachineId, machineId)
  assert.equal(binding.speedParameterId, ids.speed)

  const [reopen] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await reopen.setFiles(authoredPath)
  await page.getByText(`Loaded scene from ${basename(authoredPath)}`, { exact: true }).waitFor()
  await enter(button(modes, 'Game'))
  await enter(button(explorer, 'Player'))
  await bound(machineId)
  await chooseCommand(page, 'Edit', 'Undo')
  const historyPath = join(fixture, 'controller-history.chorono.json')
  assert.equal(readBlend(await saveProject(application, page, historyPath)), 120)
  await chooseCommand(page, 'Edit', 'Undo')
  await bound('')
  const undone = await saveProject(application, page, historyPath)
  assert.equal(readBlend(undone), undefined)
  assert.equal(readBinding(undone), undefined)
  await chooseCommand(page, 'Edit', 'Redo')
  await bound(machineId)
  const redone = await saveProject(application, page, historyPath)
  assert.equal(readBlend(redone), 120)
  assert.deepEqual(readBinding(redone), binding)
  await chooseCommand(page, 'Edit', 'Redo')
  assert.equal(readBlend(await saveProject(application, page, historyPath)), 240)

  // Restore the original fixture for the compatible existing-source workflow.
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await bound('')
  return { createdMachine: machineId, selectedTimelineIds: [ids.idleClip, ids.runClip], authoredBlendMs: 240,
    previewRunWeight: 50 / 240, shared2DSource: true, sourceAndBindingUndoRedo: true, portableReopen: true,
    graphAndBlendVisibleTogether: true }
}

/** Read the actual Game Play tick and trace from the Animator document.
 * Waiting on realized movement keeps the clip-completion proof independent of
 * how many RAF frames the native window presented while the key was held. */
async function verifyLiveAnimationController({ application, page, directory, inspector, dialog, ids, enter, capture, openController }) {
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const transport = page.getByRole('group', { name: 'Game preview controls', exact: true })
  await enter(button(transport, 'Play Game'))
  const runner = page.locator(`[data-game-viewport-view="preview"] [data-game-actor="${ids.player}"]`)
  await runner.waitFor({ state: 'attached' })
  await page.getByRole('group', { name: 'Game input viewport', exact: true }).focus()
  await page.keyboard.down('d')
  try { await page.waitForFunction(node => Number.parseFloat(node.style.left) > 38.2, await runner.elementHandle()) }
  finally { await page.keyboard.up('d') }
  if (openController) await openController()
  else await enter(button(inspector, 'Open Animation Controller'))
  await dialog.waitFor()
  assert.equal(await button(dialog, 'Add State').isDisabled(), true)
  assert.equal(await button(dialog, 'Add Transition').isDisabled(), true)
  assert.equal(await button(dialog, 'Open 2D Source').isDisabled(), true)
  await enter(button(dialog, 'Pause Play'))
  await button(dialog, 'Resume Play').waitFor()
  const tick = dialog.locator('[data-game-animation-tick]')
  const pausedTick = Number(await tick.textContent())
  assert.ok(Number.isSafeInteger(pausedTick) && pausedTick >= 10)
  await enter(button(dialog, 'Step Play'))
  await page.waitForFunction(({ node, expected }) => node.textContent === String(expected),
    { node: await tick.elementHandle(), expected: pausedTick + 1 })
  await enter(button(dialog, 'State Trace'))
  const trace = dialog.getByRole('table', { name: 'Animation State Trace', exact: true })
  const started = trace.getByRole('row', { name: /Idle → Run/ })
  const finished = trace.getByRole('row', { name: /run-clip finished · activation 2/ })
  await finished.waitFor()
  assert.equal(await finished.count(), 1)
  const eventTick = async row => Number(await row.getByRole('cell').first().textContent())
  const transitionTick = await eventTick(started), clipFinishTick = await eventTick(finished)
  assert.equal(clipFinishTick - transitionTick, 9)
  assert.match(await started.textContent(), /12 du\/s/)
  await finished.scrollIntoViewIfNeeded()
  await capture(application, page, directory, '04b-live-animator.png')
  await enter(button(dialog, 'Close'))
  await dialog.waitFor({ state: 'hidden' })
  await enter(button(transport, 'Stop'))
  await runner.waitFor({ state: 'detached' })
  return { pausedTick, stepTick: pausedTick + 1, transitionTick, clipFinishTick }
}

/** Inspect the same authored pixel markers in static Chromium and the
 * standalone macOS package. Measure animation relative to an unmoving point
 * on each Actor so translation alone cannot satisfy the Run check. */
export async function verifyAnimationControllerPlayer(page, screenshot) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.filter({ hasText: /^Locomotion test$/ }).waitFor()
  const canvas = page.getByLabel('Game viewport', { exact: true })
  await canvas.waitFor()
  const node = await canvas.elementHandle()
  const projection = { x: 70, y: 50, viewHeight: 76 }
  const read = async expected => (await page.waitForFunction(measurePose, { node, projection, expected })).jsonValue()
  const idle = await read([0, 0])
  let running
  await page.keyboard.down('d')
  try {
    running = await read([20, 0])
    const translated = running.anchors[0] - idle.anchors[0]
    assert.ok(translated >= 1 && translated <= 9, `Expected 1–9 design units of Player translation, saw ${translated}.`)
    assert.ok(Math.abs(running.anchors[1] - idle.anchors[1]) < .3)
    await page.screenshot({ path: screenshot })
  } finally { await page.keyboard.up('d') }
  const stopped = await read([0, 0])
  assert.ok(Math.abs(stopped.anchors[1] - idle.anchors[1]) < .3)
  return { idle, running, stopped }
}
