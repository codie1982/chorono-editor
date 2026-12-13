import assert from 'node:assert/strict'
import { chooseCommand, open, snapshot } from './project.mjs'

export const lifecycle = {
  '28': async function roundTrip3D(ctx) {
    await open(ctx)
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
    await ctx.page.getByRole('button', { name: 'Open editor', exact: true }).click()
    await ctx.page.getByRole('treeitem', { name: 'Tile 0', exact: true }).waitFor()
    const restored = await snapshot(ctx)
    assert.deepEqual(restored.layers, copy.layers)
    assert.deepEqual(restored.timelines, copy.timelines)
    await chooseCommand(ctx.page, 'Edit', 'Undo')
    assert.deepEqual((await snapshot(ctx)).layers, before.layers)
  },
}
