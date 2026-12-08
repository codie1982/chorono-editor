import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

/** Open a portable test scene with real Assembly and 2D IK sources. The
 * graph starts empty and every pin is connected through native editor inputs. */
export async function authorTypedGrip({ application, page, fixture, directory, enter, chooseCommand, editField, capture, compact, tabTo }) {
  const fixtureModule = join(fixture, 'typed-grip-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/typed-grip-fixture.ts'],
    outfile: fixtureModule, logOverride: { 'empty-import-meta': 'silent' } })
  const { makeTypedGripEditorFixture } = createRequire(import.meta.url)(fixtureModule)
  const sourcePath = join(fixture, 'typed-grip.chorono.json')
  const project = makeTypedGripEditorFixture()
  const [level] = project.editorSession.gameWorkspace.present.levels
  const leaf = rootId => level.entities.find(actor => actor.assemblyMember?.rootId === rootId && actor.assemblyMember?.memberId === 'leaf').id
  await writeFile(sourcePath, JSON.stringify(project))
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 900))
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(sourcePath)
  await page.getByText(`Loaded scene from ${basename(sourcePath)}`, { exact: true }).waitFor()
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  const button = (name, scope = dialog) => scope.getByRole('button', { name, exact: true })
  const tab = name => dialog.getByRole('tab', { name, exact: true })
  const close = () => enter(button('Close Visual Code'))
  const add = name => enter(button(`Add ${name}`))
  const select = (name, value) => dialog.getByRole('combobox', { name, exact: true }).selectOption(value)
  const wire = async (output, input) => { await enter(button(output)); await enter(button(input)) }
  /** Wait until the measured control is visible in the native window. */
  const shown = async locator => {
    await page.waitForFunction(node => {
      const bounds = node.getBoundingClientRect()
      return node.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2))
    }, await locator.elementHandle())
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  const reveal = async locator => {
    await locator.evaluate(node => node.scrollIntoView({ block: 'center' }))
    await shown(locator)
  }

  await enter(button('first', explorer))
  await enter(button('New Behavior', inspector))
  await dialog.waitFor()
  await add('Hand point')
  await select('Player composition', 'player-rig')
  await select('Hand layer', 'hand')
  await add('Grip point')
  await select('Grip member', 'handle')
  await add('Distance 2D')
  await add('Distance constant')
  await editField(dialog, 'Threshold', 24)
  await add('At most')
  await add('Branch')
  await select('Condition mode', 'rising')
  await add('Move hinge')
  await editField(dialog, 'Duration', 48)
  await wire('Connect Hand point Point output', 'Connect to Distance 2D From input')
  await wire('Connect Grip point Point output', 'Connect to Distance 2D To input')
  await wire('Connect Distance 2D Distance output', 'Connect to At most Value input')
  await wire('Connect Distance constant Distance output', 'Connect to At most Limit input')
  const dialogElement = await dialog.elementHandle()
  await compact(application, page)
  assert.equal(await dialog.evaluate((node, before) => node === before, dialogElement), true)
  const output = button('Connect At most Result output')
  const input = button('Connect to Branch Condition input')
  await dialog.getByRole('group', { name: 'Behavior graph canvas', exact: true }).focus()
  await tabTo(page, output)
  await page.keyboard.press('Enter')
  await tabTo(page, input, 'Shift+Tab')
  await page.keyboard.press('Enter')
  await shown(input)
  await capture(application, page, directory, '00-data-wire-at-200-percent.png')
  await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
  await wire('Connect While Overlapping', 'Connect to Branch')
  await wire('Connect Branch True', 'Connect to Move hinge')
  await enter(button('Validate'))
  await dialog.getByText('IR v2 · 2 instructions · 1 connected event', { exact: true }).waitFor()
  await dialog.getByText('Graph and 1 binding validated.', { exact: true }).waitFor()
  await enter(button('Fit Graph'))
  const zoom = dialog.getByLabel('Graph zoom', { exact: true })
  await page.waitForFunction(output => Number.parseInt(output.textContent, 10) < 100, await zoom.elementHandle())
  assert.equal(await dialog.locator('[data-game-behavior-wire]').count(), 2)
  assert.equal(await dialog.locator('[data-game-behavior-data-wire]').count(), 5)
  await capture(application, page, directory, '01-typed-graph.png')

  await enter(tab('Trace'))
  await enter(button('Capture Trace'))
  await enter(button('Move hinge'))
  await enter(tab('Breakpoints'))
  await select('Breakpoint target', 'first')
  await enter(button('Add Breakpoint'))
  await close()
  await enter(button('Play Game', viewport))
  const hit = viewport.getByLabel('Breakpoint hit', { exact: true })
  await hit.waitFor()
  assert.equal(Number((await hit.innerText()).match(/Breakpoint · tick (\d+)/)?.[1]), 2)
  await enter(button('Inspect breakpoint', viewport))
  await enter(tab('Trace'))
  const rows = dialog.getByRole('list', { name: 'Captured instructions', exact: true })
  const distance = tick => rows.getByRole('listitem').filter({ has: button(`Focus Distance 2D at tick ${tick}`, page) })
  assert.match(await distance(1).innerText(), /32 du/)
  assert.match(await distance(2).innerText(), /24 du/)
  await reveal(distance(2).locator('[data-game-behavior-sample="distance"]'))
  await capture(application, page, directory, '02-live-distance-trace.png')

  await enter(tab('Watch'))
  const controls = dialog.getByRole('group', { name: 'Runtime controls', exact: true })
  for (let tick = 3; tick <= 50; tick++) {
    await enter(button('Step', controls))
    await dialog.getByLabel(`Simulation tick ${tick}`, { exact: true }).waitFor()
    if (tick === 26) assert.match(await dialog.getByRole('row', { name: /Hinge angle/ }).innerText(), /45/)
  }
  const angle = dialog.getByRole('row', { name: /Hinge angle/ })
  assert.match(await angle.innerText(), /90/)
  assert.equal(await page.locator(`[data-game-actor="${leaf('first')}"]`).getAttribute('data-game-actor-rotation'), '90')
  assert.equal(await page.locator(`[data-game-actor="${leaf('second')}"]`).getAttribute('data-game-actor-rotation'), '0')
  await reveal(angle.getByRole('cell').first())
  await capture(application, page, directory, '03-watch-90-degrees.png')
  await close()
  await capture(application, page, directory, '04-preview-open-hinge.png')
  await enter(button('Stop', viewport))
  return { threshold: 24, initialDistance: 32, startedAtTick: 2, halfAtTick: 26, finishedAtTick: 50,
    finalAngle: 90, secondHingeAngle: 0, wires: 7, typedWireKeyboardZoom: 2 }
}

/** Inspect actual rendered pixels after the shared package's opening sweep. */
export async function verifyTypedGripPlayer(page, screenshot) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.filter({ hasText: /^Hinge acceptance$/ }).waitFor()
  const canvas = page.getByLabel('Game viewport', { exact: true })
  await canvas.waitFor()
  const measured = await page.waitForFunction(node => {
    const context = node.getContext('2d')
    const scale = Math.min(node.width / 960, node.height / 540) * 3
    const px = x => Math.floor(node.width / 2 + (x - 240) * scale)
    const py = y => Math.floor(node.height / 2 + (y - 125) * scale)
    const centers = [[180, 146], [346, 110], [216, 110]].map(([x, y]) => Array.from(context.getImageData(
      px(x), py(y), 1, 1).data))
    const isGold = pixel => pixel[0] === 249 && pixel[1] === 195 && pixel[2] === 109 && pixel[3] === 255
    if (!isGold(centers[0]) || !isGold(centers[1]) || isGold(centers[2])) return false
    // A settled 90° leaf has the same scanline edges at two different heights.
    const leafEdges = [120, 138].map(y => {
      const row = context.getImageData(px(170), py(y), px(191) - px(170), 1).data
      const blue = []
      for (let offset = 0; offset < row.length; offset += 4) {
        if (row[offset] === 101 && row[offset + 1] === 180 && row[offset + 2] === 255) blue.push(offset / 4)
      }
      return [blue[0], blue.at(-1)]
    })
    return leafEdges[0].every((edge, i) => edge !== undefined && edge === leafEdges[1][i]) && centers
  }, await canvas.elementHandle())
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.screenshot({ path: screenshot })
  return measured.jsonValue()
}
