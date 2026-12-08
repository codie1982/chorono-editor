import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

const eventName = 'Idle motion beat'
const initialEventName = 'Idle motion cue'
const hintText = 'This hint came from a 2D Timeline event.'
const actorName = 'Stationary Actor'

/** Author at the 2D playhead, route the new source identity in Visual Code,
 * reopen the saved project, and observe the Game action at the crossing tick. */
export async function verifyAnimationEvents({ application, page, fixture, directory, enter, chooseCommand,
  editField, saveProject, capture, dismissToasts }) {
  const fixtureModule = join(fixture, 'animation-events-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/animation-controller-fixture.ts'],
    outfile: fixtureModule, logOverride: { 'empty-import-meta': 'silent' } })
  const { makeAnimationControllerEditorFixture } = createRequire(import.meta.url)(fixtureModule)
  const { project, ids } = makeAnimationControllerEditorFixture()
  const initialPath = join(fixture, 'animation-events.chorono.json')
  await writeFile(initialPath, JSON.stringify(project))
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 900))
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const releaseNotes = button(page, 'Close release notes')
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(button(page, 'Open editor'))

  /** Open an actual portable project through the editor's File command. */
  const openScene = async path => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
    await picker.setFiles(path)
    await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
    await dismissToasts(page)
  }
  await openScene(initialPath)
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const timeline = page.locator('[data-layer-timeline]')
  const addEvent = button(timeline, 'Add timeline event')
  if (!await timeline.isVisible()) await chooseCommand(page, 'Window', 'Show Timeline')
  await enter(button(timeline, ids.idleClip))
  await enter(button(timeline, 'Timeline start (Home)'))
  await enter(button(timeline, 'Next frame (Right)'))
  await enter(addEvent)
  const eventEditor = page.getByRole('dialog', { name: 'Add Timeline Event', exact: true })
  await eventEditor.getByRole('textbox', { name: 'Event name', exact: true }).fill(initialEventName)
  await capture(application, page, directory, '01-add-timeline-event.png')
  await enter(button(eventEditor, 'Add event'))
  await eventEditor.waitFor({ state: 'hidden' })
  const authoredMs = Math.round(1000 / project.composition.frameRate)
  const original = button(timeline, `Rename event ${initialEventName} at ${authoredMs} ms`)
  const renamed = button(timeline, `Rename event ${eventName} at ${authoredMs} ms`)
  const eventId = await original.getAttribute('data-event-id')
  await enter(original)
  const rename = page.getByRole('dialog', { name: 'Rename Timeline Event', exact: true })
  await rename.getByRole('textbox', { name: 'Event name', exact: true }).fill(eventName)
  await enter(button(rename, 'Save name'))
  await renamed.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await original.waitFor()
  await chooseCommand(page, 'Edit', 'Redo')
  assert.equal(await renamed.getAttribute('data-event-id'), eventId)
  const authored2D = await saveProject(application, page, join(fixture, 'authored-timeline-event.chorono.json'))
  const [event] = authored2D.timelines.find(item => item.id === ids.idleClip).events
  assert.ok(eventId)
  assert.deepEqual(event, { id: eventId, name: eventName, timeMs: authoredMs })

  await enter(button(modes, 'Game'))
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await enter(button(explorer, actorName))
  const visualCode = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  await enter(button(inspector, 'New Behavior'))
  await enter(button(visualCode, 'Add Show hint'))
  await editField(visualCode, 'Text', hintText)
  const canvas = visualCode.getByRole('group', { name: 'Behavior graph canvas', exact: true })
  await button(canvas, 'Connect On Interact').waitFor()
  assert.equal(await button(canvas, 'Connect On Timeline Event').count(), 0)
  const animationEvents = visualCode.getByText('Animation Events', { exact: true })
  await animationEvents.click()
  const choose = (name, option) => visualCode.getByRole('combobox', { name, exact: true }).selectOption(option)
  await choose('2D source', ids.composition)
  await choose('Timeline', ids.idleClip)
  await choose('Timeline event', event.id)
  await choose('Game action', { label: 'Show hint' })
  await enter(button(visualCode, 'Bind event'))
  const binding = visualCode.getByRole('list', { name: 'Timeline event bindings' }).getByRole('listitem')
  await binding.filter({ hasText: eventName }).waitFor()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await capture(application, page, directory, '02-visual-code-animation-events.png')
  await enter(button(visualCode, 'Close Visual Code'))

  const savedPath = join(directory, 'animation-events.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const [graph] = saved.editorSession.gameWorkspace.present.behaviorGraphs
  const [node] = graph.nodes
  const [route] = graph.animationEvents
  assert.equal(node.text, hintText)
  assert.deepEqual(route, { compositionId: ids.composition, timelineId: ids.idleClip, eventId: event.id, nodeId: node.id })
  await openScene(savedPath)
  if (await button(modes, 'Game').getAttribute('aria-pressed') !== 'true') await enter(button(modes, 'Game'))

  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const transport = viewport.getByRole('group', { name: 'Game preview controls' })
  const trace = viewport.getByRole('list', { name: 'Recent behavior events' }).getByRole('listitem')
  await enter(button(transport, 'Play'))
  await viewport.getByRole('status').filter({ hasText: hintText }).waitFor()
  await enter(button(transport, 'Pause'))
  await viewport.getByText('Behavior trace', { exact: true }).click()
  const traceRow = trace.filter({ hasText: hintText }).first()
  await traceRow.waitFor()
  const traceText = await traceRow.innerText()
  const firstCrossingTick = Math.ceil(event.timeMs * 60 / 1000 - 1e-8)
  assert.equal(traceText.replace(/\s+/g, ' '), `Tick ${firstCrossingTick} ${actorName} ${hintText}`)
  await capture(application, page, directory, '03-animation-event-game-trace.png')
  await enter(button(transport, 'Stop'))
  return { event, route, actorId: ids.spectator, firstCrossingTick, trace: traceText }
}

/** The exported game starts without input and displays the hint from its
 * embedded source event, proving the ZIP added the authored route and clip. */
export async function verifyAnimationEventPlayer(page, screenshot) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  const hint = status.filter({ hasText: hintText })
  await hint.waitFor()
  assert.equal(await hint.innerText(), hintText)
  await page.screenshot({ path: screenshot })
  return { hint: hintText }
}
