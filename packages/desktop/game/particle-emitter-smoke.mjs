import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

const origins = [{ x: 200, y: 110 }, { x: 375, y: 245 }]
const names = ['Emitter A', 'Emitter B']
const expected = [
  { tick: 24, center: { x: 140, y: 60 } },
  { tick: 60, center: { x: 170, y: 60 } },
  { tick: 96, center: { x: 200, y: 60 } },
  { tick: 97, center: null },
]
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const combobox = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const actorCanvas = (scope, id) => scope.locator(`[data-game-actor="${id}"] canvas`)

/** Reopen composition and Game state in the real editor through its portable file picker. */
async function openParticleFixture(page, path, chooseCommand, enter) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await chooser.setFiles(path)
  await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
  const game = button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game')
  if (await game.getAttribute('aria-pressed') !== 'true') await enter(game)
}

/** Author linked sources in the normal Scene and library controls, then read
 * actual particle pixels on paused ticks after reopening the saved project. */
export async function authorParticleEmitters({ application, page, fixture, directory, enter, chooseCommand, tabTo, compact,
  showPanel, capture, saveProject, dismissToasts, openProfileMenu, sceneMenuItem, chooseProfileMenuItem, editField }) {
  const module = join(fixture, 'particle-emitter-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/particle-emitter-fixture.ts'],
    outfile: module, logOverride: { 'empty-import-meta': 'silent' } })
  const { portable, ids, name } = createRequire(import.meta.url)(module).makeParticleEmitterFixture()
  const sourcePath = join(fixture, 'particle-unplaced.chorono.json')
  const savedPath = join(fixture, 'particle-placed.chorono.json')
  await writeFile(sourcePath, JSON.stringify(portable))
  const release = button(page, 'Close release notes')
  await page.addLocatorHandler(release, () => release.press('Enter'))
  await enter(button(page, 'Open editor'))
  const native = await application.browserWindow(page)
  const wide = async () => {
    await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
    await page.waitForFunction(() => innerWidth >= 1400)
  }
  await wide()
  await openParticleFixture(page, sourcePath, chooseCommand, enter)
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await dismissToasts(page)
  await compact(application, page)
  const create = await openProfileMenu(page, viewport, 'Create', true)
  await chooseProfileMenuItem(page, sceneMenuItem(create, 'Particle Emitter'))
  const picker = page.getByRole('dialog', { name: 'Place Particle Emitter', exact: true })
  const source = combobox(picker, '2D composition')
  await source.waitFor()
  assert.equal(await source.inputValue(), ids.composition)
  const layer = combobox(picker, 'Emitter layer')
  await tabTo(page, layer)
  assert.ok((await layer.locator('option').evaluateAll(options => options.map(option => option.value))).includes(ids.companionLayer))
  await layer.selectOption(ids.layer)
  assert.equal(await layer.inputValue(), ids.layer)
  await capture(application, page, directory, '01-emitter-picker-200.png')
  await tabTo(page, button(picker, 'Place Emitter'))
  await page.keyboard.press('Enter')
  await picker.waitFor({ state: 'hidden' })
  await wide()

  const editActor = async (name, { x, y }) => {
    await showPanel(page, 'Game Inspector', inspector)
    await editField(inspector, 'Object name', name)
    await editField(inspector, 'X', x)
    await editField(inspector, 'Y', y)
  }
  await editActor(names[0], origins[0])
  const y = inspector.getByRole('textbox', { name: 'Y', exact: true })
  await editField(inspector, 'Y', origins[0].y + 17)
  await enter(button(explorer, 'Undo'))
  await page.waitForFunction(({ node, expected }) => Number(node.value) === expected, { node: await y.elementHandle(), expected: origins[0].y })
  await capture(application, page, directory, '02-emitter-scene-guides.png')

  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const libraryTab = page.getByRole('tab', { name: 'Content Library', exact: true })
  await enter(libraryTab)
  await enter(button(library.getByRole('navigation', { name: 'Content Library sources', exact: true }), 'Assets'))
  await library.getByRole('searchbox', { name: 'Search library assets', exact: true }).fill(name)
  const card = library.locator(`[data-library-item="composition/${ids.composition}"]`)
  await card.waitFor()
  assert.equal(await card.getAttribute('draggable'), 'true')
  const stage = viewport.locator('[data-panning]')
  await stage.waitFor()
  assert.equal(await stage.count(), 1)
  await card.dragTo(stage)
  await editActor(names[1], origins[1])

  const data = await saveProject(application, page, savedPath)
  const state = data.editorSession.gameWorkspace
  const actors = state.present.levels[0].entities
  assert.equal(actors.length, 2)
  assert.equal(new Set(actors.map(actor => actor.id)).size, 2)
  assert.deepEqual(actors.map(actor => [actor.name, actor.transform.x, actor.transform.y]), names.map((name, index) =>
    [name, origins[index].x, origins[index].y]))
  assert.deepEqual(actors.map(actor => actor.components.filter(component => component.type === 'visual2d')
    .map(({ compositionId, emitterLayerId }) => [compositionId, emitterLayerId])), names.map(() => [[ids.composition, ids.layer]]))

  await openParticleFixture(page, savedPath, chooseCommand, enter)
  const markers = names.map(name => button(viewport, `Select emitter ${name}`))
  await Promise.all(markers.map(marker => marker.waitFor()))
  await enter(markers[0])
  await viewport.locator(`[data-game-emitter-guide="${actors[0].id}"]`).waitFor()
  const emitter = inspector.getByRole('group', { name: 'Particle Emitter', exact: true })
  await emitter.getByText('Cyan analytical burst', { exact: true }).waitFor()
  await enter(button(emitter, 'Open Source'))
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await page.waitForFunction(node => node.getAttribute('aria-pressed') === 'true', await button(modes, '2D Graphics').elementHandle())
  await page.getByText(ids.layer, { exact: true }).waitFor()
  await enter(button(modes, 'Game'))
  await enter(button(viewport, 'Viewport Settings'))
  const settings = page.getByRole('dialog', { name: 'Viewport Settings', exact: true })
  await settings.getByRole('checkbox', { name: 'Emitter Gizmos', exact: true }).uncheck()
  await settings.getByRole('checkbox', { name: 'Realtime editing', exact: true }).uncheck()
  await enter(button(settings, 'Done'))
  // Re-enter Scene so the frozen edit preview returns to its first frame.
  await enter(button(modes, '2D Graphics'))
  await enter(button(modes, 'Game'))
  await Promise.all(markers.map(marker => marker.waitFor({ state: 'hidden' })))
  const canvases = actors.map(actor => actorCanvas(viewport, actor.id))
  await Promise.all(canvases.map(canvas => canvas.waitFor()))
  for (const name of names) await button(explorer, name).waitFor()
  const artwork = await Promise.all(canvases.map(canvas => canvas.evaluate(readCompositionPixels)))
  assert.ok(artwork.every(sample => sample.count > 100 && sample.amberCount > 100), 'Hiding emitter gizmos must keep the authored artwork visible.')
  await capture(application, page, directory, '03-emitter-gizmos-off.png')

  const observed = await verifyEditorParticles({ page, viewport, canvases, enter, application, capture, directory })
  const afterPlay = await saveProject(application, page, join(fixture, 'particle-after-play.chorono.json'))
  assert.deepEqual(afterPlay.editorSession.gameWorkspace, state)
  return { ids, actorIds: actors.map(actor => actor.id), state, expected, observed }
}

/** Measure the two distinguishing colors directly in the rendered source
 * canvas. Only solid interior samples count, independent of antialiasing. */
function readCompositionPixels(canvas) {
  const { width, height } = canvas
  const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data
  let count = 0, amberCount = 0, x = 0, y = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
    if (rgba[i + 3] < 244) continue
    if (Math.abs(r - 42) <= 10 && Math.abs(g - 245) <= 10 && Math.abs(b - 180) <= 10) {
      x += (i / 4) % width + 0.5
      y += Math.floor(i / (4 * width)) + 0.5
      count++
    }
    if (Math.abs(r - 247) <= 10 && Math.abs(g - 103) <= 10 && Math.abs(b - 28) <= 10) amberCount++
  }
  return { center: count ? { x: x / count, y: y / count } : null, count, amberCount }
}

/** Pause native Play, step the real session to independently calculated
 * times, and compare both mounted source canvases with those references. */
async function verifyEditorParticles({ page, viewport, canvases, enter, application, capture, directory }) {
  const status = viewport.getByLabel('Game preview status', { exact: true })
  const tick = status.getByText(/^Tick \d+$/)
  await enter(button(viewport, 'Play'))
  await enter(button(viewport, 'Pause'))
  await button(viewport, 'Resume').waitFor()
  let current = Number((await tick.textContent()).slice(5))
  assert.ok(current <= expected[0].tick, `First pause was too late to sample tick ${expected[0].tick}: ${current}.`)
  const observed = []
  const step = button(viewport, 'Step')
  for (const reference of expected) {
    while (current < reference.tick) {
      await enter(step)
      current++
      await status.getByText(`Tick ${current}`, { exact: true }).waitFor()
    }
    const samples = await Promise.all(canvases.map(canvas => canvas.evaluate(readCompositionPixels)))
    for (const sample of samples) {
      if (reference.center) {
        assert.ok(sample.count > 100 && sample.amberCount > 100, 'The actor draws both authored emitters from its linked composition.')
        assert.ok(Math.abs(sample.center.x - reference.center.x) <= 1 && Math.abs(sample.center.y - reference.center.y) <= 1,
          `Tick ${reference.tick}: ${JSON.stringify(sample.center)} differs from ${JSON.stringify(reference.center)}.`)
      } else {
        assert.equal(sample.count, 0, 'The burst disappears when its lifetime is exceeded.')
        assert.equal(sample.amberCount, 0)
      }
    }
    observed.push({ tick: reference.tick, samples })
    await capture(application, page, directory, `04-editor-particle-tick-${reference.tick}.png`)
  }
  await enter(button(viewport, 'Stop'))
  return observed
}

/** Inspect the real world canvas, undoing the independent device and backing
 * scaling. The two strips bracket the known trajectories for both Actors.
 * Flight ranges make the native/Chromium check independent of wall scheduling. */
function packagedParticlePositions({ canvas, origins, minTravel, maxTravel, absent = false }) {
  if (!canvas.clientWidth || !canvas.clientHeight) return false
  const designWidth = 640, designHeight = 360
  const scale = Math.min(canvas.clientWidth / designWidth, canvas.clientHeight / designHeight)
  const scaleX = scale * canvas.width / canvas.clientWidth
  const scaleY = scale * canvas.height / canvas.clientHeight
  const left = (canvas.width - designWidth * scaleX) / 2
  const top = (canvas.height - designHeight * scaleY) / 2
  const context = canvas.getContext('2d')
  const result = origins.map(({ x, y }) => {
    const l = Math.max(0, Math.floor(left + (x - 18) * scaleX))
    const r = Math.min(canvas.width, Math.ceil(left + (x + 98) * scaleX))
    const t = Math.max(0, Math.floor(top + (y - 18) * scaleY))
    const b = Math.min(canvas.height, Math.ceil(top + (y + 18) * scaleY))
    const width = r - l
    const pixels = context.getImageData(l, t, width, b - t).data
    let count = 0, sumX = 0, sumY = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i] - 42) > 10 || Math.abs(pixels[i + 1] - 245) > 10 || Math.abs(pixels[i + 2] - 180) > 10
        || pixels[i + 3] < 244) continue
      count++
      sumX += (i / 4) % width + l + 0.5
      sumY += Math.floor(i / 4 / width) + t + 0.5
    }
    if (!count) return null
    return { x: (sumX / count - left) / scaleX, y: (sumY / count - top) / scaleY, count }
  })
  if (absent) return result.every(value => value === null) ? { absent: true } : false
  return result.every((value, index) => value && Math.abs(value.y - origins[index].y) <= 1.5
    && value.x >= origins[index].x + minTravel && value.x <= origins[index].x + maxTravel) ? result : false
}

/** Probe real pixels for two separate emitter placements in a cooked Game.
 * Pause freezes the in-flight artwork, then resumed Play completes expiration. */
export async function verifyParticlePlayer(page, directory, host) {
  await page.getByText('Ready. Select Start to play.', { exact: true }).waitFor()
  await button(page, 'Start').click()
  const viewport = page.locator('#viewport')
  await viewport.waitFor()
  const canvas = await viewport.elementHandle()
  const sample = async (minTravel, maxTravel, absent = false) => {
    const read = await page.waitForFunction(packagedParticlePositions, { canvas, origins, minTravel, maxTravel, absent }, { timeout: 10_000 })
      .catch(cause => { throw new Error(`Particle pixels missing during ${absent ? 'expiration' : `travel ${minTravel}–${maxTravel}`}`, { cause }) })
    try { return await read.jsonValue() }
    finally { await read.dispose() }
  }
  const first = await sample(0, 28)
  const second = await sample(34, 56)
  assert.ok(second[0].x - first[0].x >= 6 && second[1].x - first[1].x >= 6)
  await button(page, 'Pause').click()
  await button(page, 'Resume').waitFor()
  const paused = await sample(0, 80.5)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
  assert.deepEqual(await sample(0, 80.5), paused)
  assert.ok((await viewport.evaluate(readCompositionPixels)).amberCount > 100, 'The cooked renderer retains companion composition artwork.')
  await page.screenshot({ path: join(directory, `05-${host}-particles-paused.png`) })
  await button(page, 'Resume').click()
  assert.deepEqual(await sample(0, 0, true), { absent: true })
  assert.deepEqual(await viewport.evaluate(readCompositionPixels), { center: null, count: 0, amberCount: 0 })
  await page.screenshot({ path: join(directory, `06-${host}-particles-expired.png`) })
  return { first, second, paused, expired: true }
}
