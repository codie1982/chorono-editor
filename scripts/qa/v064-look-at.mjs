import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { chooseCommand, createNamedScene, finishNumericPrimitive, openGraphicsCanvas, resizeWindow, smoke } from '../../packages/desktop/smoke.mjs'

/** Check the real dock in a disposable Desktop profile. A supplied Ada P44
 * fixture is read through the normal JSON file picker and never saved. */
const fixture = process.argv[2]
await smoke(async ctx => {
  const { page, application } = ctx
  await resizeWindow(application, page, 1440, 900)
  if (fixture) {
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…'),
    ])
    page.on('dialog', dialog => dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss())
    await picker.setFiles(resolve(fixture))
    await page.getByRole('tree', { name: 'Timeline layer hierarchy' }).getByRole('treeitem', { name: /Ada · Face/ }).first().click()
  } else {
    await beginFolder(ctx, 'Look At')
    await openGraphicsCanvas(page)
  }
  await page.getByRole('navigation', { name: 'Editor mode' })
    .getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const panel = page.getByRole('group', { name: 'Look At', exact: true })
  const button = (name, scope = panel) => scope.getByRole('button', { name, exact: true }).first()
  const history = name => button(name, page).click()
  if (fixture) {
    await button('Ada · Face 64-03', page).click()
    await page.getByRole('button', { name: /Link · Look At/ }).first().click({ timeout: 30000 })
    await panel.getByLabel('Source', { exact: true }).selectOption('eyes:primary')
    const space = panel.getByLabel('Point space')
    assert.deepEqual(JSON.parse(await space.inputValue()), ['primary', 'n2'])
    const yaw = panel.getByRole('textbox', { name: 'Yaw ± (deg)' })
    const pitch = panel.getByRole('textbox', { name: 'Pitch ± (deg)' })
    assert.equal(Number(await yaw.inputValue()), 7)
    assert.equal(Number(await pitch.inputValue()), 8)
    await yaw.press('ArrowUp')
    await yaw.press('Enter')
    await button('Update Look At').click()
    for (const [action, value] of [['Undo', 7], ['Redo', 8]]) {
      await history(action)
      assert.equal(Number(await yaw.inputValue()), value)
      assert.equal(Number(await pitch.inputValue()), 8)
      assert.equal(await panel.getByRole('button', { name: 'Wire Parameter for Weight' }).count(), 2)
    }
    // The fixture animates Point XYZ. Changing their coordinate system
    // would reinterpret all keys, so this edit must fail atomically.
    await space.selectOption('')
    assert.match(await panel.getByRole('alert').innerText(), /Point position keys/)
    assert.deepEqual(JSON.parse(await space.inputValue()), ['primary', 'n2'])
    await history('Undo')
    assert.equal(Number(await yaw.inputValue()), 7)
    console.log('Ada shared Point, limits, protected space and draft history verified.')
    return
  }

  await createNamedScene(page, 'Look At primitives')
  await chooseCommand(page, 'Create', 'Box')
  await finishNumericPrimitive(page)
  await chooseCommand(page, 'Graph Editors', 'Look At')
  await button('+ Point').click()
  await panel.getByLabel('Rotation limits').check()
  await button('Link Look At').click()
  const links = panel.getByRole('list', { name: 'Active Look At links' })
  await links.waitFor()
  await history('Undo')
  await links.waitFor({ state: 'hidden' })
  await history('Redo')
  await links.waitFor()
  const weight = links.getByRole('textbox')
  await weight.dblclick()
  await weight.fill('0.4')
  await weight.press('Enter')
  await weight.blur()
  assert.equal(Number(await weight.inputValue()), .4)
  await history('Undo')
  assert.equal(Number(await weight.inputValue()), 1)
  await history('Redo')
  const target = panel.getByLabel('Target', { exact: true })
  const axis = panel.getByLabel('Local forward')
  const original = await target.inputValue()
  await button('+ Point').click()
  const replacement = await target.inputValue()
  assert.notEqual(original, replacement)
  await axis.selectOption('-X')
  await button('Update Look At').click()
  for (const [action, savedAxis, savedTarget] of [['Undo', '+Z', original], ['Redo', '-X', replacement]]) {
    await history(action)
    assert.equal(await axis.inputValue(), savedAxis)
    assert.equal(await target.inputValue(), savedTarget)
    assert.equal(Number(await weight.inputValue()), .4)
  }
  console.log('Primitive link, Weight, retarget, forward axis and draft history verified.')
})
