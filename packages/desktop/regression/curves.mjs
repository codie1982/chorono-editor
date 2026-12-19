import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chooseCommand, dots, fixture, keys, open, showCurve, snapshot } from './project.mjs'

/** Move the middle key by half a segment, compensating for native pointer quantization. */
async function drag(page, finish) {
  // A timeline switch can resize the graph between two independent measurements.
  // Wait for the handle to settle and sample both centers in the same SVG frame.
  const handles = dots(page)
  await handles.nth(1).hover()
  const [a, b] = await handles.evaluateAll(nodes => nodes.slice(0, 2).map(node => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return { x, y, width, height }
  }))
  assert.ok(b.x > a.x, 'Expected consecutive keys on the same track')
  const x = b.x + b.width / 2, y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + (b.x-a.x)/2, y, { steps: 6 })
  if (finish === 'pending') return
  if (finish === 'cancel') await page.keyboard.press('Escape')
  await page.mouse.up()
}

export const cases = {
  '01': async function legacyHover(ctx) {
    const { page } = ctx
    const source = fixture()
    const row = await open(ctx, source)
    await showCurve(page, row)
    assert.equal(await dots(page).count(), 3)
    await dots(page).nth(1).hover()
    const values = keys(await snapshot(ctx))
    assert.equal(new Set(values.map(k => k.id)).size, 3)
    assert(values.every(k => typeof k.id === 'string' && k.id.trim()))
    assert.deepEqual(values.map(k => k.timeMs), [0, 100, 200])
    await page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name: 'Edit', exact: true }).click()
    assert.equal(await page.getByRole('menuitem', { name: 'Undo', exact: true }).isDisabled(), true)
    await page.keyboard.press('Escape')
    assert.equal(await readFile(join(ctx.profile, 'source.chorono.json'), 'utf8'), JSON.stringify(source))
  },
  '02': async function dragCancelUndo(ctx) {
    const { page } = ctx
    await showCurve(page, await open(ctx))
    const original = keys(await snapshot(ctx))
    await drag(page, 'cancel')
    assert.deepEqual(keys(await snapshot(ctx)), original)
    await drag(page, 'commit')
    const moved = keys(await snapshot(ctx))
    assert.equal(Math.round(moved[1].timeMs), 150)
    assert.deepEqual(moved.map((k,i) => i === 1 ? { ...k, timeMs: 100 } : k), original)
    await chooseCommand(page, 'Edit', 'Undo')
    assert.deepEqual(keys(await snapshot(ctx)), original)
    await chooseCommand(page, 'Edit', 'Redo')
    assert.deepEqual(keys(await snapshot(ctx)), moved)
  },
  '03': async function denseSelection(ctx) {
    const { page, result } = ctx
    const scene = fixture(174, 1924)
    for (const child of scene.layers.slice(1)) child.parentId = scene.layers[0].id
    const start = performance.now()
    await showCurve(page, await open(ctx, scene))
    await page.locator('[title="Select all visible keyframes"]').click()
    assert.equal(await page.locator('circle[data-curve-key-selected=true]').count(), 1924)
    const points = await dots(page).evaluateAll(nodes => nodes.map(n => [n.dataset.curveKeyId, n.cx.baseVal.value, n.cy.baseVal.value]))
    assert.equal(new Set(points.map(p => p[0])).size, 1924)
    assert(points.every(([, x, y]) => Number.isFinite(x) && Number.isFinite(y)))
    result.drawMs = Math.round(performance.now() - start)
    result.rendererKB = await ctx.application.evaluate(({ app }) => app.getAppMetrics().filter(m => m.type === 'Tab').map(m => m.memory.workingSetSize))
    await page.getByRole('tab', { name: 'Timeline', exact: true }).click()
    await page.keyboard.press('ArrowRight')
    assert.equal((await snapshot(ctx)).layers.length, 174)
  },
  '04': async function secondTimeline(ctx) {
    const { page } = ctx
    const scene = fixture()
    scene.timelines.push({ ...structuredClone(scene.timelines[0]), id: 'Secondary' })
    const row = await open(ctx, scene)
    await page.getByRole('button', { name: 'Secondary', exact: true }).click()
    await showCurve(page, row)
    await drag(page, 'commit')
    const saved = await snapshot(ctx)
    assert.equal(keys(saved)[1].timeMs, 100)
    assert.equal(Math.round(saved.timelines[1].tracks[0].keyframes[1].timeMs), 150)
    await page.getByRole('tab', { name: 'Timeline', exact: true }).click()
    await chooseCommand(page, 'Edit', 'Undo')
    await open(ctx, saved, 'reloaded')
    await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
    assert.deepEqual((await snapshot(ctx)).timelines, saved.timelines)
  },
  '05': async function restartDuringPreview(ctx) {
    const { page } = ctx
    await showCurve(page, await open(ctx))
    await drag(page, 'commit')
    const saved = await snapshot(ctx)
    await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
    await drag(page, 'pending')
    await page.reload()
    await page.mouse.up()
    await page.locator('[aria-label="Local recovery"]').filter({ hasText: 'Saved locally' }).waitFor({ state: 'attached' })
    const enter = page.getByRole('button', { name: 'Open editor', exact: true })
    if (await enter.isVisible()) await enter.click()
    assert.deepEqual(keys(await snapshot(ctx)), keys(saved))
    await chooseCommand(page, 'Edit', 'Undo')
    assert.equal(keys(await snapshot(ctx))[1].timeMs, 100)
  },
}
