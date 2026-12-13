import assert from 'node:assert/strict'
import { chooseCommand, dots, fixture, keys, open, showCurve, snapshot } from './project.mjs'

/** Compare the same stable layer across edits and the actual Edit > Undo path. */
async function toggle(ctx, name, field) {
  const row = await open(ctx, fixture(2, 6))
  const flag = row.getByRole('button', { name, exact: true })
  const original = await snapshot(ctx)
  const before = await flag.getAttribute('aria-pressed')
  await flag.click()
  assert.notEqual(await flag.getAttribute('aria-pressed'), before)
  const edited = await snapshot(ctx)
  assert.equal(edited.layers[0][field], true)
  assert.deepEqual(edited.layers[1], original.layers[1])
  await chooseCommand(ctx.page, 'Edit', 'Undo')
  assert.equal(await flag.getAttribute('aria-pressed'), before)
  assert.equal(Boolean((await snapshot(ctx)).layers[0][field]), false)
}

/** Select an interior point and expose the secondary row even in a small dock. */
async function keyTools(ctx) {
  const { page } = ctx
  await showCurve(page, await open(ctx))
  await dots(page).nth(1).click()
  const extra = page.locator('[title="Show easing, tangent and delete controls for selected keys"]')
  if (await extra.isVisible()) await extra.click()
  return page.getByRole('toolbar', { name: 'Keyframe actions' })
}

export const editing = {
  '09': async function renameAndCancel(ctx) {
    const row = await open(ctx)
    const box = ctx.page.getByRole('textbox', { name: 'Rename layer' })
    await row.dblclick()
    await box.fill('Cancelled')
    await box.press('Escape')
    await row.waitFor()
    await row.dblclick()
    await box.fill('Gece • Ay')
    await box.press('Enter')
    assert.equal((await snapshot(ctx)).layers[0].name, 'Gece • Ay')
    await chooseCommand(ctx.page, 'Edit', 'Undo')
    await row.waitFor()
  },
  '10': async function duplicateLayer(ctx) {
    await (await open(ctx)).click()
    await chooseCommand(ctx.page, 'Edit', 'Duplicate')
    const scene = await snapshot(ctx)
    assert.equal(new Set(scene.layers.map(l => l.id)).size, 2)
    assert.equal(scene.layers[0].shape, scene.layers[1].shape)
    await chooseCommand(ctx.page, 'Edit', 'Undo')
    assert.equal((await snapshot(ctx)).layers.length, 1)
  },
  '11': async function deleteWithTracks(ctx) {
    await (await open(ctx, fixture(2, 6))).click()
    const original = await snapshot(ctx)
    await chooseCommand(ctx.page, 'Edit', 'Delete')
    const edited = await snapshot(ctx)
    assert.deepEqual(edited.layers, [original.layers[1]])
    assert.deepEqual(edited.timelines[0].tracks, [original.timelines[0].tracks[1]])
    await chooseCommand(ctx.page, 'Edit', 'Undo')
    assert.deepEqual((await snapshot(ctx)).timelines, original.timelines)
  },
  '12': async function copyPaste(ctx) {
    await (await open(ctx)).click()
    await chooseCommand(ctx.page, 'Edit', 'Copy')
    await chooseCommand(ctx.page, 'Edit', 'Paste')
    const scene = await snapshot(ctx)
    assert.equal(scene.layers.length, 2)
    assert.notEqual(scene.layers[0].id, scene.layers[1].id)
    assert.deepEqual(scene.layers[1].style, scene.layers[0].style)
  },
  '13': async function hideLayer(ctx) { await toggle(ctx, 'Visible', 'hidden') },
  '14': async function lockLayer(ctx) { await toggle(ctx, 'Locked', 'locked') },
  '15': async function soloLayer(ctx) { await toggle(ctx, 'Solo', 'solo') },
  '16': async function holdStep(ctx) {
    const bar = await keyTools(ctx)
    await bar.getByRole('button', { name: 'Hold', exact: true }).click()
    assert.deepEqual(keys(await snapshot(ctx)).map(k => k.easing.type), ['linear','hold','linear'])
    await chooseCommand(ctx.page, 'Edit', 'Undo')
    assert.equal(keys(await snapshot(ctx))[1].easing.type, 'linear')
  },
  '17': async function deleteSingleKey(ctx) {
    const bar = await keyTools(ctx)
    const original = keys(await snapshot(ctx))
    await bar.locator('[title="Delete 1 selected keyframe"]').click()
    assert.deepEqual(keys(await snapshot(ctx)), [original[0],original[2]])
    await chooseCommand(ctx.page, 'Edit', 'Undo')
    assert.deepEqual(keys(await snapshot(ctx)), original)
  },
  '18': async function bezierTangent(ctx) {
    const bar = await keyTools(ctx)
    await bar.getByRole('button', { name: 'Bezier', exact: true }).click()
    await bar.getByRole('button', { name: 'Aligned', exact: true }).click()
    const [a,b,c] = keys(await snapshot(ctx))
    assert.equal(b.tangentMode, 'aligned')
    assert.equal(b.easing.type, 'customBezier')
    assert.equal(a.easing.type, 'linear')
    assert.equal(c.easing.type, 'linear')
  },
}
