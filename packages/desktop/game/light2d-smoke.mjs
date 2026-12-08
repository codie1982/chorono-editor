import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'
import { usePortraitPreview } from './camera-follow-smoke.mjs'

const lightName = 'Point Light 2D'
const radius = 80
const intensity = 0.8
const lightX = 440
const lightY = 270
const design = { width: 640, height: 360 }
const world = { width: 960, height: 540 }
const designPoints = [[280, 180], [320, 180], [360, 180], [280, 220]]
const worldPoints = designPoints.map(([x, y]) => [x + 160, y + 90])
// A white light screens over #282828. The expected gutter, midpoint and
// centre values follow 40 + (255 - 40) × 0.8 × max(0, 1 - distance / 80).
const expected = [212, 126, 40, 126]
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const check = (scope, name) => scope.getByRole('checkbox', { name, exact: true })
const field = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const lit = (scope, id) => scope.locator(`[data-game-light2d="${id}"]`)

/** Load a portable fixture through the signed editor's normal file chooser. */
async function openFixture(page, path, chooseCommand, enter) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await chooser.setFiles(path)
  await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
  const game = button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game')
  if (await game.getAttribute('aria-pressed') !== 'true') await enter(game)
}

/** Compare RGB against independently derived linear attenuation. Pixel
 * rounding costs more world units per sample on a small preview device. */
function verifyPixels(pixels, tolerance, view) {
  assert.equal(pixels.length, expected.length)
  for (const [index, pixel] of pixels.entries()) {
    assert.ok(pixel[3] === 255 && pixel.slice(0, 3).every(value => Math.abs(value - expected[index]) <= tolerance),
      `${view} sample ${index} produced ${pixel.join(',')} with expected RGB ${expected[index]} ± ${tolerance}`)
  }
  return pixels
}

/** Measure the browser's actual composited editor pixels. The geometry
 * element covers either the authored world or the exported design frame. */
async function editorLightPixels(page, element, size, positions) {
  const bounds = await element.boundingBox()
  assert.ok(bounds?.width && bounds.height, 'The light sample surface is visible.')
  const points = positions.map(([x, y]) => [Math.floor(bounds.x + x * bounds.width / size.width),
    Math.floor(bounds.y + y * bounds.height / size.height)])
  const screenshot = await page.screenshot({ scale: 'css' })
  return page.evaluate(async ({ image, points }) => {
    const bytes = Uint8Array.from(atob(image), value => value.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none' })
    try {
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      context.drawImage(bitmap, 0, 0)
      return points.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data))
    } finally { bitmap.close() }
  }, { image: screenshot.toString('base64'), points })
}

/** Drive independent Scene layer preferences and their selection targets.
 * Visibility affects editor hit areas only. The saved light paints the same
 * material while its gizmo is hidden. */
async function verifySceneLayers({ page, viewport, inspector, explorer, ids, lightId, enter }) {
  const light = button(viewport, `Select light ${lightName}`)
  const actor = button(viewport, 'Select actor Matte backdrop')
  const spawn = button(viewport, 'Select spawn Reopen marker')
  const camera = button(viewport, 'Select Camera2D')
  const collider = button(viewport, 'Select collider Test wall')
  const trigger = button(viewport, 'Select trigger Test sensor')
  const cameraFrame = viewport.locator('[data-game-camera-frame]')
  const guide = viewport.locator(`[data-game-light-guide="${lightId}"]`)
  await enter(light)
  await guide.waitFor()
  assert.equal(Number(await guide.getAttribute('r')), radius)
  await enter(collider)
  assert.equal(Number(await field(inspector, 'Collider width').inputValue()), 72)
  await enter(trigger)
  assert.equal(Number(await field(inspector, 'Trigger width').inputValue()), 64)
  await enter(spawn)
  await inspector.locator(`[data-game-spawn-fields="${ids.spawn}"]`).waitFor()
  assert.equal(await field(inspector, 'Spawn name').inputValue(), 'Reopen marker')
  assert.equal(Number(await field(inspector, 'Spawn X').inputValue()), 220)
  assert.equal(await button(explorer, 'Spawn Reopen marker').getAttribute('aria-pressed'), 'true')
  await enter(camera)
  assert.equal(Number(await field(inspector, 'Camera center X').inputValue()), 480)
  await enter(actor)
  assert.equal(await field(inspector, 'Object name').inputValue(), 'Matte backdrop')
  const settings = page.getByRole('dialog', { name: 'Viewport Settings', exact: true })
  const openSettings = () => enter(button(viewport, 'Viewport Settings'))
  const closeSettings = () => enter(button(settings, 'Done'))
  await openSettings()
  await check(settings, 'Show game camera frame').uncheck()
  await closeSettings()
  await cameraFrame.waitFor({ state: 'hidden' })
  await camera.waitFor()
  await openSettings()
  await check(settings, 'Show game camera frame').check()
  await check(settings, 'Camera Gizmos').uncheck()
  await check(settings, 'Light Gizmos').uncheck()
  await closeSettings()
  await cameraFrame.waitFor()
  await Promise.all([camera, light, guide].map(control => control.waitFor({ state: 'hidden' })))
  await Promise.all([collider, trigger, actor, spawn].map(control => control.waitFor()))
  await openSettings()
  await check(settings, 'Actor Gizmos').uncheck()
  await check(settings, 'Show colliders').uncheck()
  await closeSettings()
  await Promise.all([collider, trigger, actor, spawn, viewport.locator('[data-game-collision-edge]')].map(control =>
    control.first().waitFor({ state: 'hidden' })))
  await enter(button(explorer, lightName))
  assert.equal(await field(inspector, 'Object name').inputValue(), lightName)
  assert.equal(await light.count(), 0)
  const backdrop = viewport.locator(`[data-game-actor="${ids.backdrop}"] [data-game-shape="rectangle"]`)
  const pixels = await editorLightPixels(page, backdrop, world, worldPoints)
  return verifyPixels(pixels, 5, 'Scene without gizmos')
}

/** Author a light at 200% zoom, verify Scene selection, export source, reopen
 * it, then sample lit world art on two real editor device previews. */
export async function authorLight2D({ application, page, fixture, directory, enter, chooseCommand, tabTo, compact,
  capture, saveProject, dismissToasts, openProfileMenu, sceneMenuItem, chooseProfileMenuItem, editField }) {
  const module = join(fixture, 'light2d-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/light2d-fixture.ts'],
    outfile: module, logOverride: { 'empty-import-meta': 'silent' } })
  const { portable, ids } = createRequire(import.meta.url)(module).makeLight2DFixture()
  const sourcePath = join(fixture, 'light2d-unplaced.chorono.json')
  const savedPath = join(fixture, 'light2d-placed.chorono.json')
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
  await openFixture(page, sourcePath, chooseCommand, enter)
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await dismissToasts(page)
  await compact(application, page)
  const create = await openProfileMenu(page, viewport, 'Create', true)
  await chooseProfileMenuItem(page, sceneMenuItem(create, lightName))
  await inspector.waitFor()
  const component = button(inspector, `Select ${lightName}`)
  await page.waitForFunction(node => node.getAttribute('aria-pressed') === 'true', await component.elementHandle())
  await component.focus()
  const radiusInput = field(inspector, 'Radius')
  await tabTo(page, radiusInput)
  assert.equal(Number(await radiusInput.inputValue()), 120)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(String(radius))
  await page.keyboard.press('Enter')
  assert.equal(Number(await radiusInput.inputValue()), radius)
  await capture(application, page, directory, '01-light-inspector-200.png')
  await wide()
  const color = inspector.getByLabel('Light color', { exact: true })
  await color.fill('#ffffff')
  await field(inspector, 'Intensity').waitFor()
  assert.equal(Number(await field(inspector, 'Intensity').inputValue()), intensity)
  await editField(inspector, 'X', lightX)
  await editField(inspector, 'Y', lightY)
  await editField(inspector, 'X', lightX + 64)
  const x = field(inspector, 'X')
  assert.equal(Number(await x.inputValue()), lightX + 64)
  await enter(button(explorer, 'Undo'))
  await page.waitForFunction(({ input, value }) => Number(input.value) === value, { input: await x.elementHandle(), value: lightX })
  await capture(application, page, directory, '02-light-scene.png')

  const saved = await saveProject(application, page, savedPath)
  const state = saved.editorSession.gameWorkspace
  const level = state.present.levels.find(level => level.id === ids.level)
  const light = level.entities.find(entity => entity.name === lightName)
  assert.deepEqual(light.transform, { x: lightX, y: lightY, rotation: 0, scaleX: 1, scaleY: 1 })
  const [source] = light.components
  assert.deepEqual(source, { id: source.id, type: 'light2d', color: '#ffffff', intensity, radius })
  assert.equal(await lit(viewport, light.id).count(), 1)
  await openFixture(page, savedPath, chooseCommand, enter)
  const scene = await verifySceneLayers({ page, viewport, inspector, explorer, ids, lightId: light.id, enter })
  await capture(application, page, directory, '03-light-gizmos-off.png')

  await enter(button(viewport, 'Play'))
  const preview = viewport.locator('[data-game-viewport-view="preview"]')
  const artwork = lit(preview, light.id)
  await artwork.waitFor()
  const landscape = verifyPixels(await editorLightPixels(page, artwork, design, designPoints), 4, 'Editor landscape Preview')
  await capture(application, page, directory, '04-light-preview-landscape.png')
  await usePortraitPreview(page, enter)
  const portrait = verifyPixels(await editorLightPixels(page, artwork, design, designPoints), 6, 'Editor portrait Preview')
  assert.equal(await viewport.getByRole('button', { name: `Select light ${lightName}`, exact: true }).count(), 0)
  await capture(application, page, directory, '05-light-preview-portrait.png')
  await enter(button(viewport, 'Stop'))
  const roundtrip = await saveProject(application, page, join(fixture, 'light2d-roundtrip.chorono.json'))
  assert.deepEqual(roundtrip.editorSession.gameWorkspace, state)
  return { ids, lightId: light.id, state, expected, observed: { scene, landscape, portrait } }
}

/** Read the actual standalone Game canvas after the host's centre-fit
 * transform. CSS pixels and backing-store pixels may scale differently. */
function packagedSamples(node, { design, points }) {
  const scale = Math.min(node.clientWidth / design.width, node.clientHeight / design.height)
  const xScale = scale * node.width / node.clientWidth
  const yScale = scale * node.height / node.clientHeight
  const left = (node.width - design.width * xScale) / 2
  const top = (node.height - design.height * yScale) / 2
  const context = node.getContext('2d')
  return points.map(([x, y]) => Array.from(context.getImageData(Math.floor(left + x * xScale), Math.floor(top + y * yScale), 1, 1).data))
}

/** Verify the exact same authored light through static Chromium or the
 * packaged macOS player. Also verify resize without reauthoring the light. */
export async function verifyLight2DPlayer(page, directory, host) {
  await page.getByText('Ready. Select Start to play.', { exact: true }).waitFor()
  await button(page, 'Start').click()
  const canvas = page.locator('#viewport')
  await canvas.waitFor()
  const sample = async (name, tolerance) => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const pixels = await canvas.evaluate(packagedSamples, { design, points: designPoints })
    await page.screenshot({ path: join(directory, `06-light-${host}-${name}.png`) })
    return verifyPixels(pixels, tolerance, `${host} ${name}`)
  }
  const landscape = await sample('landscape', 3)
  if (host !== 'web') return { landscape }
  await page.setViewportSize({ width: 480, height: 820 })
  return { landscape, portrait: await sample('portrait', 4) }
}
