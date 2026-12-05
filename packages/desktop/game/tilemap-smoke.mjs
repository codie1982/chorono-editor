import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'
import { importTileAtlas, reimportTileAtlas } from './tile-atlas-smoke.mjs'

const mapName = 'Courtyard tiles', tilesetName = 'Courtyard atlas'
const original = [[212, 38, 47, 255], [39, 162, 89, 255]]
const replacement = [[115, 60, 208, 255], [229, 181, 45, 255]]
const button = (scope, name) => scope.getByRole('button', { name, exact: true })

/** Read the rendered center of a known tile after the decoded image has drawn. */
async function paintedColor(page, grid, expected) {
  await grid.waitFor()
  await page.waitForFunction(color => {
    const canvas = document.querySelector('[data-game-tile-map-canvas]')
    const pixels = canvas?.getContext('2d').getImageData(16, 16, 1, 1).data
    return pixels && color.every((channel, index) => pixels[index] === channel)
  }, expected)
  return Array.from(await grid.evaluate(canvas => canvas.getContext('2d').getImageData(16, 16, 1, 1).data))
}

/** Exercise the actual fixed-step editor player. A solid tile at world x=128
 * stops the 16 du player at x=120. Without the cell, the player passes x=155. */
async function driveEditorPlayer(page, enter, expectedSolid) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const transport = viewport.getByRole('group', { name: 'Game preview controls' })
  const input = viewport.getByRole('group', { name: 'Game input viewport' })
  await enter(button(transport, 'Play'))
  await button(transport, 'Stop').waitFor()
  await input.focus()
  let position
  try {
    await page.keyboard.down('d')
    await page.waitForFunction(threshold => {
      const el = document.querySelector('[data-game-player-x]')
      return el && Number(el.dataset.gamePlayerX) >= threshold
    }, expectedSolid ? 119.99 : 155)
    const tick = Number(await input.getAttribute('data-game-tick'))
    await page.waitForFunction(target => Number(document.querySelector('[data-game-tick]')?.dataset.gameTick) >= target, tick + 7)
    position = Number(await input.getAttribute('data-game-player-x'))
    if (expectedSolid) assert.ok(Math.abs(position - 120) < 0.02, `Expected the solid to stop the player at x=120, got ${position}.`)
    else assert.ok(position >= 155)
  } finally {
    await page.keyboard.up('d')
    await enter(button(transport, 'Stop'))
  }
  return position
}

/** Use the signed editor's real importers, workbench controls, Undo stack,
 * portable save and Game Preview before cooking the same authored project. */
export async function verifyEditorTileMap({ application, page, fixture, directory, enter, chooseCommand, editField, saveProject, capture,
  dismissToasts }) {
  const bundle = join(fixture, 'tilemap-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/tilemap-fixture.ts'],
    outfile: bundle, logOverride: { 'empty-import-meta': 'silent' } })
  const { makeTileMapEditorFixture, makeTextureTileMapFixture, tileAtlasPng } = createRequire(import.meta.url)(bundle)
  const sourcePath = join(fixture, 'tilemap-source.chorono.json')
  const textureSourcePath = join(fixture, 'texture-tilemap-source.chorono.json')
  const atlasPath = join(fixture, 'courtyard.png'), refreshPath = join(fixture, 'courtyard-updated.png')
  await Promise.all([writeFile(sourcePath, JSON.stringify(makeTileMapEditorFixture())),
    makeTextureTileMapFixture(original).then(source => writeFile(textureSourcePath, JSON.stringify(source))),
    tileAtlasPng(1, original).then(bytes => writeFile(atlasPath, bytes)),
    tileAtlasPng(2, replacement).then(bytes => writeFile(refreshPath, bytes))])
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1440, 900))
  const notes = button(page, 'Close release notes')
  await page.addLocatorHandler(notes, () => notes.press('Enter'))
  await enter(button(page, 'Open editor'))
  const game = button(page.getByRole('navigation', { name: 'Editor mode', exact: true }), 'Game')
  const openFixture = async path => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
    await picker.setFiles(path)
    await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
    await dismissToasts(page)
    await enter(game)
  }
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const actions = library.getByRole('group', { name: 'Selected asset actions', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const undo = button(explorer, 'Undo'), redo = button(explorer, 'Redo')
  const card = kind => library.getByRole('list', { name: 'Folder contents' }).getByRole('button', {
    name: new RegExp(`^${kind === 'tileset' ? tilesetName : mapName}\\s+`, 'i'),
  })
  const read = async (label, folder = fixture) => {
    const saved = await saveProject(application, page, join(folder, `${label}.chorono.json`))
    await dismissToasts(page)
    return saved.editorSession.gameWorkspace
  }
  const show = async (label, check, action) => {
    const workbench = page.getByRole('dialog', { name: 'TileMap editor', exact: true })
    const grid = workbench.getByRole('application', { name: 'TileMap grid', exact: true })
    if (!await workbench.isVisible()) await enter(button(inspector, mapName))
    await grid.waitFor()
    await page.waitForFunction(() => document.querySelector('[data-game-tile-map-canvas]')?.dataset.gameTileMapReady === 'true')
    const stamp = async (column, row) => {
      const bounds = await grid.boundingBox()
      assert.ok(bounds)
      await page.mouse.click(bounds.x + (column + 0.5) * bounds.width / 4, bounds.y + (row + 0.5) * bounds.height / 3)
    }
    if (action) await action(workbench, grid, stamp)
    const shown = check ? await paintedColor(page, grid, check) : undefined
    if (label) await capture(application, page, directory, label)
    await enter(button(workbench, 'Close'))
    return shown
  }

  const createMap = async () => {
    await enter(button(actions, 'Create TileMap'))
    const settings = page.getByRole('dialog', { name: 'Create TileMap', exact: true })
    await settings.getByRole('textbox', { name: 'TileMap name', exact: true }).fill(mapName)
    for (const [field, value] of [['Columns',4], ['Rows',3], ['Cell width',32], ['Cell height',32], ['Origin X',128], ['Origin Y',64]]) {
      await editField(settings, field, value)
    }
    await enter(button(settings, 'Create TileMap'))
  }
  const hideOverlay = async workbench => workbench.getByRole('checkbox', { name: 'Show collision' }).uncheck()
  const sources = library.getByRole('navigation', { name: 'Content Library sources' })

  // Use the same editable Texture output in both roles, then update the
  // original through Texture Edit and explicitly refresh the Game revision.
  await openFixture(textureSourcePath)
  const textureSource = library.locator('button[data-library-item="asset/garden-sheet"]')
  const textureAtlas = kind => library.getByRole('button', { name: new RegExp(`^Garden sheet ${kind} `) })
  for (const kind of ['Sprite Sheet', 'Tileset']) {
    await button(sources, 'Assets').click()
    await library.getByRole('searchbox', { name: 'Search library assets' }).fill('Garden sheet')
    await textureSource.click()
    await button(actions, `Use as ${kind}`).click()
    await textureAtlas(kind).waitFor()
  }
  await textureAtlas('Tileset').click()
  await createMap()
  await show(undefined, original[0], async (workbench, grid, stamp) => {
    await stamp(0, 0)
    await button(workbench, 'Collision').click()
    await stamp(0, 0)
    await hideOverlay(workbench)
  })
  const beforeTexture = (await read('before-texture-refresh')).present
  assert.equal(beforeTexture.tileAtlases.length, 2)
  for (const atlas of beforeTexture.tileAtlases) {
    assert.equal(atlas.texture.assetId, 'garden-sheet')
    assert.deepEqual([atlas.columns, atlas.rows, atlas.frameCount, atlas.fps], [2, 1, 2, 18])
  }
  const textureMap = beforeTexture.levels[0].tileMaps[0]
  assert.equal(textureMap.collision[0], true)
  const revealTextureTileset = async () => {
    if (!await textureAtlas('Tileset').isVisible()) await button(sources, 'Textures').click()
    await textureAtlas('Tileset').click()
  }
  await revealTextureTileset()
  await button(actions, 'Open Texture Source').click()
  const texture = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  await texture.getByRole('spinbutton', { name: 'Sprite FPS' }).fill('24')
  const painting = texture.getByLabel('Image painting canvas', { exact: true })
  const brushColor = [217, 115, 71, 255]
  await painting.click()
  await page.waitForFunction(color => {
    const canvas = document.querySelector('canvas[aria-label="Image painting canvas"]')
    const pixels = canvas?.getContext('2d').getImageData(16, 16, 1, 1).data
    return pixels && color.every((channel, index) => pixels[index] === channel)
  }, brushColor)
  await button(texture, 'Update linked texture').click()
  await texture.waitFor({ state: 'hidden' })
  await enter(game)
  await revealTextureTileset()
  await button(actions, 'Refresh from Texture').click()
  await library.getByRole('status').filter({ hasText: 'The Game atlas was refreshed from Texture Edit.' }).waitFor()
  const texturePixels = await show('06-texture-source-tilemap.png', brushColor, hideOverlay)
  const textureStopX = await driveEditorPlayer(page, enter, true)
  const afterTexture = (await read('after-texture-refresh', directory)).present
  assert.deepEqual(afterTexture.levels[0].tileMaps[0], textureMap)
  const textureRevision = afterTexture.tileAtlases.find(atlas => atlas.id === textureMap.atlasId)
  assert.deepEqual([textureRevision.revision, textureRevision.fps], [2, 24])
  await enter(undo)
  await show(undefined, original[0], hideOverlay)
  assert.deepEqual((await read('undo-texture-refresh')).present, beforeTexture)

  await openFixture(sourcePath)
  const sheet = await importTileAtlas(page, { kind: 'sprite-sheet', name: 'Two-frame strip', path: atlasPath,
    capturePreview: () => capture(application, page, directory, '00-sprite-sheet.png') })
  const tileset = await importTileAtlas(page, { kind: 'tileset', name: tilesetName, path: atlasPath })
  await card('tileset').click()
  await createMap()
  await show('01-tile-map-collision.png', undefined, async (workbench, grid, stamp) => {
    await stamp(0, 0)
    await button(workbench, 'Tile 2').click()
    await button(workbench, 'Fill').click()
    await stamp(1, 0)
    await button(workbench, 'Collision').click()
    await button(workbench, 'Paint').click()
    await stamp(0, 0)
    await workbench.locator('[data-game-tile-map-cell]').filter({ hasText: /Solid/ }).waitFor()
    await button(workbench, 'Undo').click()
    await workbench.locator('[data-game-tile-map-cell]').filter({ hasText: /Passable/ }).waitFor()
    await button(workbench, 'Redo').click()
    await workbench.locator('[data-game-tile-map-cell]').filter({ hasText: /Solid/ }).waitFor()
    await grid.focus()
  })
  const painted = await read('painted-tilemap')
  const initial = painted.present.levels[0].tileMaps[0]
  assert.deepEqual(initial.tiles, [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  assert.deepEqual(initial.collision, [true, ...new Array(11).fill(false)])
  await show(undefined, undefined, async (workbench, grid, stamp) => {
    await button(workbench, 'Visual').click()
    await button(workbench, 'Erase').click()
    await stamp(0, 0)
    await workbench.locator('[data-game-tile-map-cell]').filter({ hasText: /Empty.*Passable/ }).waitFor()
  })
  const through = await driveEditorPlayer(page, enter, false)
  await enter(undo)
  const restored = await driveEditorPlayer(page, enter, true)
  assert.deepEqual((await read('undo-tilemap-erase')).present.levels[0].tileMaps[0], initial)

  const revealAtlas = async () => {
    if (!await card('tileset').isVisible()) await sources.getByRole('button', { name: 'Textures', exact: true }).click()
    await card('tileset').click()
  }
  await revealAtlas()
  const reimport = await reimportTileAtlas(page, { name: tilesetName, path: refreshPath })
  const newPixels = await show('02-reimported-tilemap.png', replacement[0], hideOverlay)
  const newStop = await driveEditorPlayer(page, enter, true)
  await enter(undo)
  const previousPixels = await show('03-undo-reimport.png', original[0], hideOverlay)
  const oldStop = await driveEditorPlayer(page, enter, true)
  await enter(redo)
  const saved = await read('tilemap-acceptance', directory)
  assert.deepEqual(saved.present.levels[0].tileMaps[0], initial)
  assert.equal(saved.present.tileAtlases.find(item => item.id === initial.atlasId).revision, 2)
  assert.equal(saved.present.tileAtlases.find(item => item.id === initial.atlasId).asset.width, 128)
  return { map: initial, sheet, tileset, reimport, newPixels, previousPixels, through, restored, newStop, oldStop,
    texture: { assetId: textureRevision.texture.assetId, fps: textureRevision.fps, pixels: texturePixels, stopX: textureStopX } }
}

/** Sample the expected rendered crops, then hold movement into the wall for
 * seven more ticks after reaching the independently known stop position. */
export async function verifyTileMapPlayer(page, screenshot) {
  await button(page, 'Start').click()
  const viewport = page.locator('#viewport')
  const pixels = await page.waitForFunction(colors => {
    const canvas = document.querySelector('#viewport')
    if (!canvas?.width || !canvas.height) return false
    const context = canvas.getContext('2d')
    const scale = Math.min(canvas.width / 384, canvas.height / 288)
    const xInset = (canvas.width - 384 * scale) / 2, yInset = (canvas.height - 288 * scale) / 2
    const samples = [144, 176].map(x => Array.from(context.getImageData(Math.round(xInset + x * scale),
      Math.round(yInset + 80 * scale), 1, 1).data))
    return samples.every((sample, index) => sample.every((channel, c) => channel === colors[index][c])) && samples
  }, replacement)
  const swatches = await pixels.jsonValue()
  await viewport.focus()
  let stopX
  try {
    await page.keyboard.down('d')
    await page.waitForFunction(() => Number(document.querySelector('#viewport')?.dataset.gamePlayerX) >= 119.99)
    const tick = Number(await viewport.getAttribute('data-game-tick'))
    await page.waitForFunction(target => Number(document.querySelector('#viewport')?.dataset.gameTick) >= target, tick + 7)
    stopX = Number(await viewport.getAttribute('data-game-player-x'))
    assert.ok(Math.abs(stopX - 120) < 0.02, `Expected the exported TileMap to stop the player at x=120, got ${stopX}.`)
  } finally {
    await page.keyboard.up('d')
  }
  await page.screenshot({ path: screenshot })
  return { swatches, stopX }
}
