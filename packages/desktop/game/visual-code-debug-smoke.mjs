import assert from 'node:assert/strict'

/** Exercise paused live graph editing through the same native controls as a
 * designer. The caller supplies a clean, UI-authored level and the saved Actor
 * and node IDs. All runtime observations come from committed editor output. */
export async function verifyVisualCodeDebugger({ application, page, directory, actor, hint, dial, expectedHint,
  enter, capture, compact, editField }) {
  const dialog = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const status = viewport.getByLabel('Game preview status')
  const previewControls = viewport.getByRole('group', { name: 'Game preview controls', exact: true })
  const controls = dialog.getByRole('group', { name: 'Runtime controls', exact: true })
  const heading = nodeId => dialog.locator(`[data-behavior-node-heading="${nodeId}"]`)
  const tab = name => dialog.getByRole('tab', { name, exact: true })
  const close = async () => {
    await enter(dialog.getByRole('button', { name: 'Close Visual Code', exact: true }))
    await dialog.waitFor({ state: 'hidden' })
  }
  /** Native modal teardown restores focus on the owner window's next frame. */
  const closeForResume = async () => {
    await close()
    const hitButton = viewport.getByRole('button', { name: 'Inspect breakpoint', exact: true })
    const opener = await hitButton.count() ? hitButton : inspector.getByRole('button', { name: 'Open Visual Code', exact: true })
    await page.waitForFunction(node => node.ownerDocument.activeElement === node, await opener.elementHandle())
  }
  const selectExact = (label, value) => dialog.getByRole('combobox', { name: label, exact: true }).selectOption(value)

  await enter(explorer.getByRole('button', { name: actor.name, exact: true }))
  await enter(inspector.getByRole('button', { name: 'Open Visual Code', exact: true }))
  await enter(tab('Trace'))
  await enter(dialog.getByRole('button', { name: 'Capture Trace', exact: true }))
  await enter(heading(hint.id))
  await enter(tab('Breakpoints'))
  await selectExact('Breakpoint target', actor.id)
  await enter(dialog.getByRole('button', { name: 'Add Breakpoint', exact: true }))
  await dialog.getByRole('button', { name: `Remove breakpoint for Show hint · ${actor.name}`, exact: true }).waitFor()
  await close()

  /** Capture the current tick and prove the entire invocation ran before the pause. */
  const interact = async text => {
    await status.getByText(`Target ${actor.name}`, { exact: true }).waitFor()
    await viewport.getByRole('group', { name: 'Game input viewport', exact: true }).focus()
    await page.keyboard.press('e')
    const hit = status.getByLabel('Breakpoint hit', { exact: true })
    await hit.waitFor()
    await viewport.getByRole('status').filter({ hasText: text }).waitFor()
    const tick = Number((await hit.innerText()).match(/Breakpoint · tick (\d+)/)?.[1])
    assert.ok(Number.isSafeInteger(tick) && tick > 0)
    await enter(viewport.getByRole('button', { name: 'Inspect breakpoint', exact: true }))
    await dialog.waitFor()
    await page.waitForFunction(node => node.ownerDocument.activeElement === node, await heading(hint.id).elementHandle())
    return tick
  }

  await enter(previewControls.getByRole('button', { name: 'Play Game', exact: true }))
  const firstTick = await interact(expectedHint)
  await enter(tab('Trace'))
  const rows = dialog.getByRole('list', { name: 'Captured instructions', exact: true }).getByRole('listitem')
  assert.equal(await rows.count(), 2)
  for (const [index, node] of ['Show hint', 'Toggle dial'].entries()) {
    await rows.nth(index).getByRole('button', { name: `Focus ${node} at tick ${firstTick}`, exact: true }).waitFor()
    assert.match(await rows.nth(index).innerText(), /Committed/)
  }
  await rows.last().scrollIntoViewIfNeeded()
  await capture(application, page, directory, '07-breakpoint-trace.png')

  // A real dock re-layout must keep this dialog, preview and stopped tick mounted.
  const dialogElement = await dialog.elementHandle()
  await compact(application, page)
  await page.locator('[data-compact="true"]').waitFor()
  await dialog.getByLabel(`Simulation tick ${firstTick}`, { exact: true }).waitFor()
  assert.equal(await dialog.evaluate((node, original) => node === original, dialogElement), true)
  await enter(tab('Watch'))
  await selectExact('Watch Actor', actor.id)
  const worldX = dialog.getByRole('row', { name: /World X/ })
  assert.equal(await worldX.getByRole('cell').first().innerText(), '160')
  await worldX.scrollIntoViewIfNeeded()
  const worldXCell = await worldX.getByRole('cell').first().elementHandle()
  await page.waitForFunction(cell => {
    const bounds = cell.getBoundingClientRect()
    return cell.contains(cell.ownerDocument.elementFromPoint(bounds.left + 3, bounds.top + bounds.height / 2))
  }, worldXCell)
  await capture(application, page, directory, '08-watch-200.png')
  const native = await application.browserWindow(page)
  await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1280, 800) })
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  await page.locator('[data-compact="true"]').waitFor({ state: 'hidden' })
  assert.equal(await dialog.evaluate((node, original) => node === original, dialogElement), true)
  await enter(controls.getByRole('button', { name: 'Step', exact: true }))
  const stepTick = firstTick + 1
  await dialog.getByLabel(`Simulation tick ${stepTick}`, { exact: true }).waitFor()

  const activeRevision = dialog.locator('[title^="Running revision "]')
  const originalRevision = (await activeRevision.getAttribute('title'))?.slice('Running revision '.length)
  assert.ok(originalRevision)
  await enter(dialog.getByRole('button', { name: 'Add Set collider', exact: true }))
  await enter(dialog.getByRole('button', { name: 'Connect Toggle dial Next', exact: true }))
  await enter(dialog.getByRole('button', { name: 'Connect to Set collider', exact: true }))
  await enter(controls.getByRole('button', { name: 'Reload', exact: true }))
  await dialog.getByRole('alert').filter({ hasText: 'has no supported solid collider' }).waitFor()
  assert.equal(await activeRevision.getAttribute('title'), `Running revision ${originalRevision}`)
  await capture(application, page, directory, '09-rejected-reload.png')
  await enter(dialog.getByRole('button', { name: 'Focus reload error', exact: true }))
  await enter(dialog.getByRole('button', { name: 'Remove Node', exact: true }))
  await enter(heading(hint.id))
  const newHint = 'The gate graph reloaded.'
  await editField(dialog, 'Text', newHint)
  await dialog.getByText('Source changes pending', { exact: true }).waitFor()
  await closeForResume()

  // A source edit is independent of the pinned live program until explicit Reload.
  await enter(previewControls.getByRole('button', { name: 'Resume', exact: true }))
  const pinnedTick = await interact(expectedHint)
  assert.ok(pinnedTick > stepTick)
  await enter(controls.getByRole('button', { name: 'Reload', exact: true }))
  await dialog.getByRole('status').filter({ hasText: `Reloaded at tick ${pinnedTick}` }).waitFor()
  const appliedRevision = (await activeRevision.getAttribute('title'))?.slice('Running revision '.length)
  assert.ok(appliedRevision && appliedRevision !== originalRevision)
  await capture(application, page, directory, '10-applied-reload.png')
  await closeForResume()
  await enter(previewControls.getByRole('button', { name: 'Resume', exact: true }))
  const appliedTick = await interact(newHint)
  assert.ok(appliedTick > pinnedTick)
  await enter(controls.getByRole('button', { name: 'Stop', exact: true }))
  await dialog.getByText('Preview stopped', { exact: true }).waitFor()
  await enter(tab('Trace'))
  await dialog.getByText('Waiting for instructions from this graph.', { exact: true }).waitFor()
  await close()
  return { actorId: actor.id, nodeId: hint.id, secondNodeId: dial.id, firstTick, stepTick, pinnedTick,
    appliedTick, originalRevision, appliedRevision, expectedHint, newHint, watcherX: 160, compactZoom: 2,
    rejectedColliderReload: true, sameDialogAcrossDockResize: true, stopReleasedWorldTrace: true }
}
