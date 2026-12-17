import assert from 'node:assert/strict'
import { finishSetup } from '../document-smoke.mjs'
import { resizeWindow } from '../smoke.mjs'
import { chooseCommand, fixture, open, snapshot } from './project.mjs'

/** A long, looping timeline exposes an accidental start even on slower machines. */
function autoplayProject() {
  const scene = fixture()
  scene.composition.durationMs = 9400
  Object.assign(scene.timelines[0], { autoplay: true, loop: true, durationMs: 9400 })
  return scene
}

/** Check the actual transport and displayed clock over successive animation frames. */
async function assertPaused(page) {
  const toolbar = page.locator('[data-timeline-toolbar]').filter({ visible: true }).first()
  const play = toolbar.locator('button[title^="Play / Pause"]')
  await play.waitFor()
  assert.match(await play.innerText(), /Play/)
  const time = toolbar.getByText(/^\d+ \/ \d+ ms$/)
  const text = await time.innerText()
  await page.evaluate(() => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('The editor stopped drawing frames')), 5000)
    let frames = 8
    const sample = () => {
      if (--frames) return requestAnimationFrame(sample)
      clearTimeout(timeout)
      resolve()
    }
    requestAnimationFrame(sample)
  }))
  assert.match(await play.innerText(), /Play/)
  assert.equal(await time.innerText(), text)
  return play
}

export const lifecycle = {
  '28': async function roundTrip3D(ctx) {
    await open(ctx)
    await chooseCommand(ctx.page, 'File', 'Save as Folder Project…')
    await finishSetup(ctx, 'Lifecycle source', 'Save Project Copy')
    const original = await snapshot(ctx)
    const { page } = ctx
    const modes = page.getByRole('navigation', { name: 'Editor mode' })
    await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
    const panel = page.getByRole('region', { name: '3D Viewports', exact: true })
    await panel.getByRole('button', { name: 'New 3D viewport', exact: true }).click()
    await page.getByRole('region', { name: '3D viewport 1', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    await panel.getByRole('list', { name: 'Project 3D scenes', exact: true }).waitFor()
    const scene = await snapshot(ctx)
    assert.equal(scene.projectModelScenes.length, (original.projectModelScenes?.length ?? 0) + 1)
    assert(scene.projectModelScenes.some(entry => entry.model3d.render.width === 1080 && entry.model3d.render.height === 1080))
    assert.deepEqual(scene.layers, original.layers)
    assert.deepEqual(scene.timelines, original.timelines)
  },
  '30': async function coldRestart(ctx) {
    await (await open(ctx)).click()
    const before = await snapshot(ctx)
    await chooseCommand(ctx.page, 'Edit', 'Duplicate')
    const copy = await snapshot(ctx)
    assert.equal(copy.layers.length, 2)
    await ctx.page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
    await ctx.restart()
    await ctx.page.getByRole('button', { name: 'Resume last session', exact: true }).click()
    await ctx.page.getByRole('treeitem', { name: 'Tile 0', exact: true }).waitFor()
    const restored = await snapshot(ctx)
    assert.deepEqual(restored.layers, copy.layers)
    assert.deepEqual(restored.timelines, copy.timelines)
    await chooseCommand(ctx.page, 'Edit', 'Undo')
    assert.deepEqual((await snapshot(ctx)).layers, before.layers)
  },
  '31': async function blankUnlessResumed(ctx) {
    await open(ctx, autoplayProject())
    await assertPaused(ctx.page)
    await ctx.page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
    await ctx.restart()
    const { page } = ctx
    const home = page.getByRole('region', { name: 'Chorono Home', exact: true })
    await home.waitFor()
    const resume = home.getByRole('button', { name: 'Resume last session', exact: true })
    const start = home.getByRole('button', { name: 'Open editor', exact: true })
    for (const [width, height] of [[820, 560], [1280, 800], [1440, 900]]) {
      await resizeWindow(ctx.application, page, width, height)
      await resume.click({ trial: true })
      await start.click({ trial: true })
      assert.ok(await home.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Home fits at ' + width)
    }
    await start.click()
    await assertPaused(page)
    const blank = await snapshot(ctx, 'blank')
    assert.deepEqual(blank.layers, [])
    assert.deepEqual(blank.assets, [])
    assert.equal(blank.composition.id, 'Untitled Project')
    const modes = page.getByRole('navigation', { name: 'Editor mode' })
    const goHome = modes.getByRole('button', { name: 'Home', exact: true })
    await goHome.click()
    await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
    const gallery = page.getByRole('region', { name: '2D Viewports', exact: true })
    await gallery.getByText('No 2D scenes in this project yet.', { exact: true }).waitFor()
    assert.equal(await gallery.getByRole('list', { name: 'Project 2D viewports' }).getByRole('listitem').count(), 0)
    await goHome.click()
    await start.click()
    await assertPaused(page)
    const graphics = await snapshot(ctx, 'graphics')
    assert.deepEqual(graphics.layers, [])
    assert.deepEqual(graphics.assets, [])
    assert.equal(graphics.composition.id, blank.composition.id)
    await goHome.click()
    await resume.press('Enter')
    await page.getByRole('treeitem', { name: 'Tile 0', exact: true }).waitFor()
    await assertPaused(page)
    assert.equal((await snapshot(ctx)).timelines[0].autoplay, true)
  },
  '32': async function reloadAutoplayPaused(ctx) {
    await open(ctx, autoplayProject())
    const { page } = ctx
    await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
    const beforeReload = await assertPaused(page)
    await beforeReload.click()
    await beforeReload.filter({ hasText: 'Pause' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Open editor', exact: true }).click()
    await page.getByRole('treeitem', { name: 'Tile 0', exact: true }).waitFor()
    const play = await assertPaused(page)
    await play.click()
    await play.filter({ hasText: 'Pause' }).waitFor()
    await play.click()
    await assertPaused(page)
    assert.equal((await snapshot(ctx)).timelines[0].autoplay, true)
  },
}
