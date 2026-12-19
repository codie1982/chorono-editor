import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chooseCommand, saveProject } from '../smoke.mjs'

const template = JSON.parse(await readFile(new URL('../../../examples/first-animation/first-animation.chorono.json', import.meta.url)))

/** Generate independent editable rectangle tracks, intentionally omitting legacy key IDs. */
export function fixture(count = 1, total = 3) {
  const scene = structuredClone(template)
  scene.composition.durationMs = 400
  scene.composition.frameRate = 20
  scene.layers = Array.from({ length: count }, (_, i) => ({ ...structuredClone(template.layers[0]),
    id: 'tile' + i, name: 'Tile ' + i, locked: false, visible: true,
    transform: { ...template.layers[0].transform, x: 60 + i, y: 90, anchorX: 40, anchorY: 25 },
    size: { width: 80, height: 50 } }))
  const tracks = scene.layers.map(({ id }, i) => ({ target: 'layers.' + id + '.transform.x',
    keyframes: Array.from({ length: Math.floor(total/count) + Number(i < total%count) },
      (_, n) => ({ timeMs: n * (count === 1 ? 100 : 25), value: 60 + i + n * 50, easing: { type: 'linear' } })) }))
  scene.timelines = [{ id: 'Primary', layerIds: scene.layers.map(l => l.id), tracks, durationMs: 400, autoplay: false, loop: false }]
  return scene
}

/** Open a disposable portable copy via the native renderer file input. */
export async function open(ctx, scene = fixture(), name = 'source') {
  const { page, profile } = ctx
  const path = join(profile, name + '.chorono.json')
  const bytes = JSON.stringify(scene)
  await writeFile(path, bytes)
  const start = page.getByRole('button', { name: 'Open editor', exact: true })
  if (name === 'source') await start.click()
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  if (name === 'reloaded') page.once('dialog', async dialog => {
    assert.equal(dialog.type(), 'confirm')
    assert.match(dialog.message(), /Replace the current workspace/)
    await dialog.accept()
  })
  await picker.setFiles(path)
  if (name === 'reloaded') await page.getByText('Loaded scene from ' + name + '.chorono.json', { exact: true }).waitFor()
  const row = page.getByRole('tree', { name: 'Timeline layer hierarchy' }).getByRole('treeitem', { name: scene.layers[0].name, exact: true })
  await row.waitFor()
  assert.equal(await readFile(path, 'utf8'), bytes)
  return row
}

/** Save the current committed source via the UI to a disposable path. */
export const snapshot = ({ application, page, profile }, name = 'output') =>
  saveProject(application, page, join(profile, name + '.chorono.json'))

export const keys = scene => scene.timelines[0].tracks[0].keyframes
export const dots = page => page.locator('circle[data-curve-key-id]')

/** Open curves with the requested selection and wait for the real SVG. */
export async function showCurve(page, row) {
  if (row) await row.click()
  await page.getByRole('tab', { name: 'Curve Editor', exact: true }).click()
  await dots(page).first().waitFor()
}
export { chooseCommand }
