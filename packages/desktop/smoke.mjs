import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright'
import { beginFolder, exerciseDocuments, finishSetup } from './document-smoke.mjs'
import { exerciseDesktopSettings } from './settings-smoke.mjs'
import { exerciseStartupPages } from './startup-smoke.mjs'
import { verifyRenderBridge } from './render/verifyRuntime.mjs'
import { exerciseViewportHelpers } from './viewport-helpers-smoke.mjs'
import { armLoopGlb } from './fixtures/arm-loop-glb.mjs'
import { liveUnwrapFixture, textureBakeCageFixture, textureGraphFixture, textureNormalBakeFixture, textureSurfaceSeamFixture, uvBrushFixture, uvGroupFixture, uvJoinFixture, uvMipFixture, uvPackFixture, uvQualityFixture, uvTransformFixture, uvUdimFixture, workspaceFixture } from './workspace-fixture.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const desktopOutput = process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? join(root, 'build', 'desktop')
const appContents = join(desktopOutput, 'mac-arm64/Chorono Editor.app/Contents')
const executablePath = join(appContents, 'MacOS/Chorono Editor')
const fixture = join(root, 'examples/first-animation/first-animation.chorono.json')

/** Continue the export and portable-reopen coverage from an isolated project.
 * Each exercise restores the same source file before handing over to the next. */
async function exerciseUvOutputs(application, page, profile, screenshot, previousProject) {
  await exerciseUvUdim(application, page, profile, screenshot, previousProject)
  await exerciseUvGroups(application, page, profile, screenshot, previousProject)
  await exerciseUvMip(application, page, profile, screenshot, previousProject)
  await exerciseUvPackCheckpoint(application, page, profile, screenshot, previousProject)
  await exerciseUvAtlasReference(application, page, profile, screenshot, previousProject)
  await exerciseUvTextureDocument(application, page, profile, screenshot, previousProject)
  await exerciseImportedUvTexture(application, page, profile, previousProject)
  await exerciseTextureOutputs(application, page, profile, screenshot, previousProject)
}

/** Check texture input, assignment, baking and portable output in sequence. */
async function exerciseTextureOutputs(application, page, profile, screenshot, previousProject) {
  await exerciseTextureSetSources(application, page, profile, screenshot, previousProject)
  await exerciseTextureDocument(application, page, profile, screenshot, previousProject)
  await exerciseTextureSurfaceUdim(application, page, profile, screenshot, previousProject)
  await exerciseBakeOutputs(application, page, profile, screenshot, previousProject)
}

/** The bake and reprojection fixtures are independent of preceding UV paint fixtures. */
async function exerciseBakeOutputs(application, page, profile, screenshot, previousProject) {
  await exerciseTextureBakeCage(application, page, profile, screenshot, previousProject)
  await exerciseTextureNormalBake(application, page, profile, screenshot, previousProject)
  await exerciseTextureAoBake(application, page, profile, screenshot, previousProject)
  await exerciseTextureReprojection(application, page, profile, screenshot, previousProject)
}

/** Compact panels remount the inspector with its advanced group collapsed. */
async function expandTextureTools(page) {
  const advanced = page.locator('details').filter({ has: page.getByText('Texture Set and bake tools', { exact: true }) })
  await advanced.waitFor()
  if (await advanced.getAttribute('open') === null) await advanced.locator('summary').first().click()
}

/** Open the workspace and reveal its optional advanced texture controls when needed. */
async function openModelWorkspace(navigation, name) {
  const label = name === 'UV Layout' || name === 'Texture Edit' ? 'UVW Map' : name
  const button = navigation.getByRole('button', { name: label, exact: true })
  const chooser = navigation.getByRole('combobox', { name: '3D workspace', exact: true })
  const page = navigation.page()
  const open = await chooser.isVisible() ? chooser : button
  if (open === chooser) await chooser.selectOption({ label })
  else await button.click()
  if (name === 'Texture Edit') {
    await open.focus()
    await page.keyboard.press('Meta+3')
    await expandTextureTools(page)
    await page.getByRole('button', { name: 'Open Texture Preview', exact: true }).click()
  } else if (name === 'UV Layout') {
    const atlas = page.getByRole('tab', { name: 'UV Layout', exact: true })
    if (await atlas.isVisible()) await atlas.click()
  }
}

/** Addresses the visible window command bar and its anchored command menu. */
function commandMenu(page, name) {
  const trigger = page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name, exact: true })
  return { trigger, menu: page.getByRole('menu', { name: `${name} actions` }) }
}

/** Execute a command through the same user-facing menu as a pointer user. */
export async function chooseCommand(page, name, command) {
  const { trigger, menu } = commandMenu(page, name)
  // A viewport remount briefly exposes a disabled placeholder in this slot.
  await trigger.and(page.locator('button:enabled')).click()
  const toggle = name === 'Window' && /^(Show|Hide) /.test(command)
  const label = toggle ? command.replace(/^(Show|Hide) /, '') : command
  const item = menu.getByRole(toggle ? 'menuitemcheckbox' : 'menuitem', { name: label, exact: true })
  if (!await item.count()) {
    const hiddenItem = menu.getByText(label, { exact: true })
    const group = await hiddenItem.evaluate(element => element.closest('details:not([open])')?.querySelector('summary')?.textContent)
    if (group) await menu.getByRole('menuitem', { name: group, exact: true }).click()
  }
  if (toggle) assert.equal(await item.getAttribute('aria-checked'), String(command.startsWith('Hide ')))
  await item.click()
  if (toggle && await menu.isVisible()) {
    assert.equal(await item.getAttribute('aria-checked'), String(command.startsWith('Show ')))
    await page.keyboard.press('Escape')
  }
}

/** Reopen the active composition from the 2D mode's scene gallery. */
export async function openGraphicsCanvas(page) {
  const gallery = page.getByRole('list', { name: 'Project 2D viewports', exact: true })
  const canvas = page.getByTestId('canvas-viewport').filter({ visible: true })
  await gallery.or(canvas).first().waitFor()
  if (await gallery.isVisible()) await gallery.locator('button.desktop-viewport-open[aria-current="true"]').click()
  await canvas.waitFor()
}

/** Follow the selected object's material from the modeling inspector. */
async function openModelMaterial(page) {
  await page.getByRole('button', { name: 'Edit material', exact: true }).click()
}

/** Select a format in the single File → Export window at either window width. */
export async function openExportFormat(application, page, format) {
  const [child] = await Promise.all([application.waitForEvent('window'),chooseCommand(page, 'File', 'Export…')])
  const dialog = child.getByRole('region', { name: '2D Export', exact: true })
  await dialog.waitFor()
  const navigation = dialog.getByRole('navigation', { name: 'Output formats' })
  if (await navigation.isVisible()) await navigation.getByRole('button', { name: format, exact: true }).click()
  else await dialog.getByLabel('Output format', { exact: true }).selectOption({ label: format })
  return dialog
}

/** A successful export closes its native child. Surface failures while it
 * remains open and leave file validation to the calling format test. */
export async function waitForExportClose(panel, timeout=60000) {
  const child=panel.page()
  const until=Date.now()+timeout
  while(!child.isClosed()&&Date.now()<until){
    const error=await panel.locator('[role="alert"], details').first().textContent({timeout:250}).catch(()=>null)
    if(error)throw Error(error)
    if(!child.isClosed())await new Promise(resolve=>setTimeout(resolve,100))
  }
  assert.ok(child.isClosed(),'Export window remained open.')
}

/** Resize the real Electron window rather than emulating a browser viewport. */
export async function resizeWindow(application, page, width, height) {
  await application.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height])
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height])
}

/** The 2D dock and tools occupy distinct columns, even at the minimum width. */
async function assertLeftRail(page, toolName) {
  const rail = page.getByRole('complementary', { name: 'Viewport tool rail' })
  await rail.getByRole('toolbar', { name: toolName, exact: true }).waitFor()
  const bounds = await rail.boundingBox()
  assert.equal(bounds.width, 44)
  assert.equal(Math.round(bounds.x), 0)
  return rail
}

/** Select a single destination through the Electron picker in an isolated test. */
export async function selectTestOutput(application,filename) {
  await application.evaluate(({dialog},filePath)=>{
    const original=dialog.showSaveDialog
    dialog.showSaveDialog=async()=>{dialog.showSaveDialog=original;return {canceled:false,filePath}}
  },filename)
}

/** Exercise the normal renderer download and redirect its native save dialog
 * to a test file. Playwright's default browser context does not own the app's
 * persistent Electron partition. */
export async function saveProject(application, page, filename) {
  await rm(filename, { force: true })
  await application.evaluate(({ dialog }, path) => {
    const original = dialog.showSaveDialog
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = original
      return { canceled: false, filePath: path }
    }
  }, filename)
  await chooseCommand(page, 'File', 'Save Scene JSON')
  return (await readCompleteJsonDownload(filename)).data
}

/** Wait for Electron to finish writing a JSON download before asserting its
 * contents. An existing destination can still be empty or partially written. */
async function readCompleteJsonDownload(filename) {
  let incomplete
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const bytes = await readFile(filename)
      return { bytes, data: JSON.parse(bytes.toString('utf8')) }
    }
    catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
      incomplete = error
    }
    await delay(100)
  }
  throw new Error(`The packaged editor did not complete its JSON download: ${basename(filename)}`, { cause: incomplete })
}

async function openSceneExport(page) {
  const dialog = page.getByRole('dialog', { name: 'Export 3D file', exact: true })
  if (!await dialog.isVisible()) await chooseCommand(page, 'File', 'Export 3D file…')
  await dialog.waitFor()
  return dialog
}

async function closeSceneExport(page) {
  const dialog = page.getByRole('dialog', { name: 'Export 3D file', exact: true })
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}

/** Read one actual GLB download after its declared binary size is complete. */
export async function saveModelGlb(application, page, path) {
  await openSceneExport(page)
  await rm(path, { force: true })
  await application.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path))
  }, path)
  const exporter = page.getByRole('region', { name: '3D export', exact: true })
  await exporter.getByRole('button', { name: 'Export GLB', exact: true }).click()
  await exporter.getByText('GLB ready to save.', { exact: true }).waitFor()
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const bytes = await readFile(path)
      if (bytes.length >= 20 && bytes.readUInt32LE(8) === bytes.length) {
        assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
        await closeSceneExport(page)
        return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString())
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error }
    await delay(100)
  }
  throw new Error('The GLB download did not complete with its declared byte length.')
}

/** Sample exact embedded GLB texels using the browser's PNG decoder. */
async function readGlbImagePixels(page, path, glb, texture, points) {
  const data = await readFile(path)
  const image = glb.images[glb.textures[texture.index].source]
  const section = glb.bufferViews[image.bufferView], offset = 28 + data.readUInt32LE(12) + (section.byteOffset ?? 0)
  return readEncodedImagePixels(page, data.subarray(offset, offset + section.byteLength), image.mimeType, points)
}

/** Decode a captured image and sample identified pixel coordinates. */
async function readEncodedImagePixels(page, bytes, mimeType, points, colorSpaceConversion = 'none') {
  return page.evaluate(async ({ encoded, mimeType, points, colorSpaceConversion }) => {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }), { colorSpaceConversion, premultiplyAlpha: 'none' })
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      return points.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data))
    } finally { bitmap.close() }
  }, { encoded: bytes.toString('base64'), mimeType, points, colorSpaceConversion })
}

/** Wire two typed ports using the same focus and Enter actions as a user. */
async function connectMaterialGraphPorts(connections, from, to) {
  const source = connections.getByRole('button', { name: `Output ${from}`, exact: true })
  const target = connections.getByRole('button', { name: `Input ${to}`, exact: true })
  await source.press('Enter')
  await target.press('Enter')
  assert.equal(await target.getAttribute('data-linked'), 'true')
}

/** Check the temporary wire and compatible socket before completing a pointer link. */
async function dragMaterialGraphWire(graph, source, target) {
  const page = graph.page()
  const [from, to] = await Promise.all([source.boundingBox(), target.boundingBox()])
  assert.ok(from && to)
  const preview = graph.locator('path[data-wire-preview]')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  try {
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 7 })
    await preview.waitFor()
    assert.equal(await target.getAttribute('data-wire-target'), 'true')
  } finally {
    await page.mouse.up()
  }
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await target.getAttribute('data-linked'), 'true')
}

/** Capture a Final High frame and finish a short real video in the packaged
 * app. The renderer drives the normal menu, preview and download paths. */
async function exerciseIntegratedVideo(application, page, profile) {
  const dialog = await openExportFormat(application, page, 'Render')
  await dialog.getByText(/Chorono Render · Integrated .*FFmpeg/).waitFor()
  await dialog.getByRole('combobox', { name: 'Render quality' }).selectOption('final-high')
  await dialog.getByRole('button', { name: 'Preview final' }).click()
  await dialog.getByRole('img', { name: 'Final output frame' }).waitFor()
  await dialog.getByRole('combobox', { name: 'Render quality' }).selectOption('final-native')
  const fps=dialog.getByRole('spinbutton',{name:'Video frame rate',exact:true})
  await fps.fill('1')
  await fps.press('Tab')
  const output = join(profile, 'integrated-smoke.mp4')
  await selectTestOutput(application,output)
  await dialog.getByRole('button', { name: 'Render MP4' }).click()
  await waitForExportClose(dialog)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const bytes = await readFile(output)
      if (bytes.length > 32) { assert.equal(bytes.toString('ascii', 4, 8), 'ftyp'); return }
    } catch (error) { if (error.code !== 'ENOENT') throw error }
    await delay(100)
  }
  throw new Error('Integrated Render did not download an MP4.')
}

/** Import an editable path and verify the complete downloaded clip before undoing the import. */
async function exerciseLottie(application,page,profile){
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),chooseCommand(page,'File','From File…')])
  await picker.setFiles(join(root,'examples/lottie/editable-path.json'))
  await page.getByRole('heading',{name:'Import editable-path.json',exact:true}).waitFor()
  await page.getByRole('button',{name:'Import',exact:true}).click()
  await page.getByText('Imported editable-path.json',{exact:true}).waitFor()
  const dialog = await openExportFormat(application, page, 'Lottie JSON')
  assert.match(await dialog.getByRole('combobox', { name: 'Timeline' }).inputValue(), /^editable-path-/)
  const output=join(profile,'lottie-smoke.json')
  await application.evaluate(({BrowserWindow},path)=>{
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_event,item)=>item.setSavePath(path))
  },output)
  await dialog.getByRole('button',{name:'Export JSON',exact:true}).click()
  await waitForExportClose(dialog)
  const { data: payload } = await readCompleteJsonDownload(output)
  assert.equal(payload.fr,30)
  assert.equal(payload.w,96)
  assert.ok(payload.layers.some(layer=>layer.shapes?.some(shape=>shape.ty==='sh')))
  await chooseCommand(page,'Edit','Undo')
}

/** Choose an animation in the native File flow and wait for the atomic import. */
async function importDotLottie(page, path, filename, selection, initial) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'From File…')])
  await picker.setFiles(path)
  await page.getByRole('heading', { name: `Import ${filename}`, exact: true }).waitFor()
  const animations = page.getByRole('combobox', { name: 'Animation', exact: true })
  assert.equal(await animations.inputValue(), initial)
  if (selection !== initial) await animations.selectOption(selection)
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByText(`Imported ${filename}`, { exact: true }).waitFor()
}

/** Inspect pixels in the live editor canvas after a linked bitmap decodes. */
async function assertLinkedImagePixels(page, color) {
  await page.waitForFunction(expected => {
    const canvas = document.querySelector('[data-testid="canvas-workspace"] canvas')
    const data = canvas?.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
    if (!data) return false
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 240 && expected.every((value, channel) => Math.abs(data[i + channel] - value) < 12))
        return true
    }
    return false
  }, color)
}

/** Validate v1/v2 selection, rendition, v2 downloads and reimport in packaged
 * Electron. Source files and downloaded packages both go through the real picker. */
async function exerciseDotLottie(application, page, profile, saveArtifacts) {
  await page.getByTitle('View / fit options').click()
  await page.getByRole('button', { name: /^Fit to view/ }).click()
  for (const { version, selection, initial, color, mime } of [
    { version: 1, selection: 'copper', initial: 'cobalt', color: [238, 74, 33], mime: 'jpeg' },
    { version: 2, selection: 'cobalt', initial: 'copper', color: [26, 83, 240], mime: 'webp' },
  ]) {
    const filename = `linked-images-v${version}.lottie`
    await importDotLottie(page, join(root, 'examples/lottie', filename), filename, selection, initial)
    await assertLinkedImagePixels(page, color)
    if (saveArtifacts) await page.screenshot({ path: join(desktopOutput, `dotlottie-v${version}-import.png`) })
    const dialog = await openExportFormat(application, page, 'dotLottie (.lottie)')
    assert.ok((await dialog.getByRole('combobox', { name: 'Timeline' }).inputValue()).startsWith(`${selection}-`))
    const exportedName = `dotlottie-v${version}-reexport.lottie`
    const exportedPath = join(profile, exportedName)
    await application.evaluate(({ BrowserWindow }, path) => {
      BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path))
    }, exportedPath)
    await dialog.getByRole('button', { name: 'Export .lottie', exact: true }).click()
    await waitForExportClose(dialog)
    await page.getByText(/Exported .*\.lottie$/).first().waitFor()
    let bytes
    for (let attempt = 0; attempt < 80; attempt += 1) {
      try { bytes = await readFile(exportedPath); if (bytes.length > 30) break }
      catch (error) { if (error.code !== 'ENOENT') throw error }
      await delay(100)
    }
    assert.equal(bytes?.readUInt32LE(0), 0x04034b50)
    if (saveArtifacts) await writeFile(join(desktopOutput, exportedName), bytes)
    await chooseCommand(page, 'Edit', 'Undo')
    await importDotLottie(page, exportedPath, exportedName, selection, selection)
    await assertLinkedImagePixels(page, color)
    const project = await saveProject(application, page, join(profile, `dotlottie-v${version}-portable.json`))
    const images = project.layers.filter(layer => layer.type === 'image' && layer.name.toLowerCase().startsWith(selection))
    assert.equal(images.length, 2)
    assert.equal(images[0].image.assetId, images[1].image.assetId)
    assert.ok(project.assets.find(asset => asset.id === images[0].image.assetId)?.url.startsWith(`data:image/${mime};base64,`))
    await chooseCommand(page, 'Edit', 'Undo')
  }
}

/** Exercise both packaged-editor menu directions with an actual AE envelope.
 * Live After Effects creates the .aep separately from this editor smoke. */
async function exerciseAfterEffects(application, page, profile, saveArtifacts) {
  const inputName = 'editable-media.chorono-ae.json'
  const outputName = 'after-effects-smoke.chorono-ae.json'
  const output = join(profile, outputName)
  const importPackage = async (path, filename) => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'From File…')])
    await picker.setFiles(path)
    await page.getByRole('heading', { name: `Import ${filename}`, exact: true }).waitFor()
    await page.getByText('96×64 px', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByText(`Imported ${filename}`, { exact: true }).waitFor()
    await assertLinkedImagePixels(page, [238, 74, 33])
  }
  const input = join(root, 'examples/after-effects', inputName)
  const source = JSON.parse(await readFile(input, 'utf8'))
  await importPackage(input, inputName)
  const dialog = await openExportFormat(application, page, 'After Effects Project')
  assert.match(await dialog.getByRole('combobox', { name: 'Timeline' }).inputValue(), /^bridge-example-/)
  const downloadBridge = dialog.getByRole('link', { name: 'Download Chorono Bridge for After Effects' })
  assert.equal(await downloadBridge.evaluate(async link => {
    const response = await fetch(link.href)
    return response.ok && (await response.text()).includes('ChoronoAfterEffectsBridge')
  }), true)
  if (saveArtifacts) await dialog.page().screenshot({ path: join(desktopOutput, 'after-effects-export.png') })
  await application.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path))
  }, output)
  await dialog.getByRole('button', { name: 'Export package', exact: true }).click()
  await waitForExportClose(dialog)
  let payload
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { payload = JSON.parse(await readFile(output, 'utf8')); break }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    await delay(100)
  }
  assert.equal(payload?.format, 'chorono-after-effects')
  assert.equal(payload?.version, 1)
  assert.equal(payload?.composition.fr, 30)
  assert.equal(payload?.composition.assets[0].p, source.composition.assets[0].p)
  assert.ok(payload?.composition.layers.some(layer => layer.shapes?.some(shape => shape.ty === 'sh')))
  if (saveArtifacts) await writeFile(join(desktopOutput, outputName), await readFile(output))
  await chooseCommand(page, 'Edit', 'Undo')
  await importPackage(output, outputName)
  await chooseCommand(page, 'Edit', 'Undo')
}

/** Exercise the actual desktop route, draft guard, project publication and
 * asset double-click. Uses the isolated smoke project and no external files. */
async function exerciseTextureHome(application, page, screenshot) {
  await resizeWindow(application, page, 820, 560)
  const nav = page.getByRole('navigation', { name: 'Editor mode' })
  const texture = nav.getByRole('button', { name: 'Image Editor', exact: true })
  const graphics = nav.getByRole('button', { name: '2D Graphics & Animation', exact: true })
  const home = page.getByRole('region', { name: 'Image Editor', exact: true })
  const setup = page.getByRole('region', { name: 'New image', exact: true })
  const detail = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  await texture.press('Enter')
  await home.getByRole('heading', { name: 'Image Editor', exact: true }).waitFor()
  assert.equal(await texture.getAttribute('aria-pressed'), 'true')
  const bounds = await texture.boundingBox()
  assert.ok(bounds.x + bounds.width <= 820)
  const workspaceBounds = await home.boundingBox()
  assert.ok(bounds.y >= 0 && workspaceBounds.y < 100 && workspaceBounds.height > 400)
  await resizeWindow(application, page, 1280, 800)
  await home.getByRole('button', { name: 'New image', exact: true }).click()
  await setup.getByRole('textbox', { name: 'Document name', exact: true }).fill('Texture setup proof')
  await setup.getByRole('button', { name: 'Create image', exact: true }).click()
  const name = detail.getByRole('textbox', { name: 'Image document name' })
  assert.equal(await name.inputValue(), 'Texture setup proof')
  await name.fill('Texture Home proof')
  await name.press('Tab')
  assert.equal(await graphics.isEnabled(), true)
  const appMenu = page.getByRole('navigation', { name: 'Application menu', exact: true })
  await appMenu.getByRole('button', { name: 'File', exact: true }).waitFor()
  assert.equal(await appMenu.getByRole('button', { name: 'Help', exact: true }).isEnabled(), true)
  await detail.getByRole('button', { name: 'Back to library', exact: true }).click()
  await page.getByRole('alertdialog', { name: 'Unsaved image draft' }).getByRole('button', { name: 'Keep editing' }).click()
  await exerciseTextureWorkspaceLayout(detail)
  await exerciseTextureInteractions(page, detail)
  await exerciseTextureLevels(page, detail)
  await detail.getByRole('button', { name: 'Save', exact: true }).click()
  await detail.getByText('Saved locally', { exact: true }).waitFor()
  await detail.getByRole('button', { name: 'Back to library', exact: true }).click()
  const work = home.getByRole('button', { name: 'Open texture Texture Home proof', exact: true })
  await work.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'texture-home-smoke.png') })
  await work.press('Enter')
  assert.equal(await name.inputValue(), 'Texture Home proof')
  await detail.getByRole('button', { name: 'Back to library', exact: true }).click()
  await work.waitFor()
  await graphics.click()
  await openGraphicsCanvas(page)
  await chooseCommand(page, 'Window', 'Show Assets')
  await page.locator('[data-asset-id]').filter({ has: page.getByText('Texture Home proof', { exact: true }) }).dblclick()
  await detail.waitFor()
  assert.equal(await texture.getAttribute('aria-pressed'), 'true')
  assert.equal(await name.inputValue(), 'Texture Home proof')
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'texture-detail-smoke.png') })
  await detail.getByRole('button', { name: 'Back to library', exact: true }).click()
  await graphics.click()
  await openGraphicsCanvas(page)
  await page.getByRole('treeitem', { name: 'Editable headline', exact: true }).waitFor()
}

/**
 * Reveal the imported layer even if a previous test docked the Inspector
 * behind 3D Preview. Keep the exact filename assertion in both layouts.
 */
async function verifyTextureLayer(editor, name) {
  const inspector = editor.getByRole('tab', { name: 'Inspector', exact: true })
  if (await inspector.isVisible()) await inspector.click()
  await editor.getByRole('button', { name, exact: true }).waitFor()
}

/** Select an actual file through the Texture workspace command strip. */
async function openTextureImport(page, workspace) {
  await workspace.locator('summary').filter({ hasText: /^(Document|File)$/ }).click()
  const [picker] = await Promise.all([page.waitForEvent('filechooser'),
    workspace.getByRole('button', { name: 'Import image', exact: true }).click()])
  return picker
}

/** Check the prototype's component order and verify that the palette,
 * tool-group keyboard controls and the native cel matrix belong to it. */
async function exerciseTextureWorkspaceLayout(detail) {
  const toolbar = detail.locator('header[aria-label="Texture toolbar"]')
  assert.equal(await detail.getByText('Chorono', { exact: true }).count(), 0)
  const commandBar = toolbar.getByRole('navigation', { name: 'Image Editor menu' })
  assert.deepEqual(await commandBar.locator('summary').allTextContents(),
    ['Document', 'Image', 'Layer', 'Select', 'Filter', 'Animation', 'View'])
  const menu = await commandBar.boundingBox()
  const view = await toolbar.getByRole('group', { name: 'Image editor views' }).boundingBox()
  assert.ok(menu.x + menu.width <= view.x && menu.y < view.y + view.height && view.y < menu.y + menu.height)
  const button = name => detail.getByRole('button', { name, exact: true })
  const tools = detail.getByRole('group', { name: 'Image tools', exact: true })
  const paint = detail.getByLabel('Image painting canvas', { exact: true })
  const color = detail.getByRole('group', { name: 'Color views', exact: true })
  const properties = detail.getByRole('group', { name: 'Layer inspector views', exact: true })
  const layers = detail.getByRole('group', { name: 'Layer tabs', exact: true })
  const [rail, art, colorTabs, propertyTabs, layerTabs] = await Promise.all(
    [tools, paint, color, properties, layers].map(locator => locator.boundingBox()))
  assert.ok(rail.x + rail.width < art.x && art.x + art.width < colorTabs.x)
  assert.ok(colorTabs.y < propertyTabs.y && propertyTabs.y < layerTabs.y)

  const hue = detail.getByRole('button', { name: /^Saturation / })
  assert.match(await hue.evaluate(element => getComputedStyle(element).backgroundImage), /linear-gradient/)
  await tools.getByRole('button', { name: 'Select', exact: true }).press('ArrowDown')
  await tools.getByRole('button', { name: 'Ellipse selection', exact: true }).click()
  assert.equal(await tools.getByRole('button', { name: 'Ellipse selection', exact: true }).getAttribute('aria-pressed'), 'true')
  await button('Palette').click()
  await button('Color #A7C4C6').click()
  assert.equal(await tools.getByLabel('Foreground color', { exact: true }).inputValue(), '#a7c4c6')
  await button('Sprite').click()
  const matrix = detail.getByRole('region', { name: 'Sprite timeline', exact: true }).getByRole('table')
  assert.equal(await matrix.getByRole('button', { name: 'Frame 1', exact: true }).getAttribute('aria-pressed'), 'true')
  await matrix.getByRole('button', { name: 'Paint layer · Frame 1 · Empty', exact: true }).click()
  await button('Image').click()
  await tools.getByRole('button', { name: 'Brush', exact: true }).click()
  console.log('Prototype layout, color field, palette, keyboard tool groups and native Sprite cels verified.')
}

/** Verify real canvas coverage, mask editing, stack ordering and menu focus in
 * the packaged Texture workspace. The temporary layer is removed afterward. */
async function exerciseTextureInteractions(page, detail) {
  const canvas = detail.getByLabel('Image painting canvas', { exact: true })
  const stack = detail.getByRole('group', { name: 'Layer stack, bottom to top' })
  const names = () => stack.locator('[data-layer-image]').evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')))
  const add = detail.getByRole('button', { name: 'New layer', exact: true })
  assert.ok((await add.boundingBox()).height >= 44)
  await add.click()
  const layer = stack.getByRole('button', { name: 'Paint layer', exact: true }).last()
  await layer.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  const name = detail.getByRole('textbox', { name: 'Layer name' })
  await name.fill('Interaction test layer')
  await name.press('Enter')
  const row = stack.getByRole('button', { name: 'Interaction test layer', exact: true })
  assert.deepEqual(await names(), ['Paint layer', 'Interaction test layer'])
  await row.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Send backward' }).press('Enter')
  assert.deepEqual(await names(), ['Interaction test layer', 'Paint layer'])
  await detail.getByRole('button', { name: 'Bring forward', exact: true }).click()
  assert.deepEqual(await names(), ['Paint layer', 'Interaction test layer'])

  const check = async (x, y, expected) => {
    const target = await canvas.elementHandle()
    try {
      await page.waitForFunction(({ target, x, y, expected }) => {
        const bytes = target.getContext('2d').getImageData(Math.floor(target.width * x), Math.floor(target.height * y), 1, 1).data
        return expected.every((value, index) => value === null || bytes[index] === value)
      }, { target, x, y, expected })
    } catch (cause) {
      const actual = await target.evaluate((element, [x, y]) => [...element.getContext('2d')
        .getImageData(Math.floor(element.width * x), Math.floor(element.height * y), 1, 1).data], [x, y])
      const status = await detail.getByRole('status').allTextContents()
      throw new Error(`Texture pixel ${x}, ${y}. Expected [${expected}], saw [${actual}]. ${status.join(' ')}`, { cause })
    } finally { await target.dispose() }
  }
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add mask' }).click()
  await detail.getByText('Mask · Interaction test layer', { exact: true }).waitFor()
  assert.ok(await detail.getByRole('checkbox', { name: 'Show mask only' }).isChecked())
  const [maskRow, stackBounds] = await Promise.all([row.boundingBox(), stack.boundingBox()])
  assert.ok(maskRow.y >= stackBounds.y && maskRow.y + maskRow.height <= stackBounds.y + stackBounds.height)
  await check(.5, .5, [255, 255, 255, 255])
  await canvas.click()
  await check(.5, .5, [0, 0, 0, 255])
  await row.click()
  await check(.5, .5, [0, 0, 0, 0])

  const tools = detail.getByRole('group', { name: 'Image tools' })
  await tools.getByRole('button', { name: 'Ellipse selection', exact: true }).click()
  const bounds = await canvas.boundingBox()
  function position(u, v) { return { x: bounds.x + bounds.width * u, y: bounds.y + bounds.height * v } }
  const start = position(.25, .25), end = position(.75, .75)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 12 })
  await page.mouse.up()
  const contour = detail.locator('svg[aria-label="Paint selection"]')
  await contour.locator('path').waitFor()
  assert.equal(await contour.locator('rect').count(), 0)
  await canvas.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Fill selection' }).click()
  await check(.4, .5, [167, 196, 198, 255])
  await check(.26, .26, [0, 0, 0, 0])

  const opacity = detail.getByRole('spinbutton', { name: 'Opacity', exact: true })
  await opacity.fill('50')
  await check(.4, .5, [null, null, null, 128])
  await opacity.press('Escape')
  await check(.4, .5, [167, 196, 198, 255])

  await tools.getByRole('button', { name: 'Transform', exact: true }).click()
  await canvas.press('Enter')
  const transform = detail.getByRole('group', { name: 'Transform selected pixels' })
  await transform.getByLabel('Pixel scale X').fill('50')
  await detail.getByLabel('Scale handle 1').waitFor()
  await transform.getByLabel('Pixel scale X').press('Escape')
  await transform.waitFor({ state: 'hidden' })
  await contour.waitFor()
  await check(.35, .5, [167, 196, 198, 255])
  await canvas.press('Enter')
  await transform.getByLabel('Pixel scale X').fill('50')
  await transform.getByRole('button', { name: 'Apply transform' }).click()
  await transform.waitFor({ state: 'hidden' })
  await check(.35, .5, [0, 0, 0, 0])
  await check(.47, .5, [167, 196, 198, 255])
  await check(.5, .5, [0, 0, 0, 0])
  await canvas.press('Meta+z')
  await check(.35, .5, [167, 196, 198, 255])
  await canvas.press('Shift+F10')
  const viewMenu = page.getByRole('menu', { name: 'Canvas actions' })
  await viewMenu.waitFor()
  await page.keyboard.press('Escape')
  await viewMenu.waitFor({ state: 'hidden' })
  assert.ok(await canvas.evaluate(element => element.ownerDocument.activeElement === element))
  await contour.waitFor()
  await canvas.press('Escape')
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete layer' }).click()
  assert.deepEqual(await names(), ['Paint layer'])
  console.log('Texture interactions: bottom-to-top order, menus, grayscale mask pixels, ellipse coverage, opacity preview, separate transform, Undo and Escape verified.')
}

/** Verify that Levels measures the effect input, edits via the viewport
 * sampler, validates tone boundaries and records one Undo per correction. */
async function exerciseTextureLevels(page, detail) {
  const button = name => detail.getByRole('button', { name, exact: true })
  const input = label => detail.locator(`input[type="number"][aria-label="${label}"]`)
  const expectTone = (label, expected) => page.waitForFunction(({ label, expected }) => {
    const field = document.querySelector(`input[type="number"][aria-label="${label}"]`)
    return field && Math.abs(Number(field.value) - expected) < 1e-6
  }, { label, expected })
  const picker = await openTextureImport(page, detail)
  await picker.setFiles(await textureImageFixture(page, 'levels-input.png', ['#202020', '#606060', '#a0a0a0', '#e0e0e0']))
  await button('levels-input.png').waitFor()
  await button('Effects').click()
  await button('Add effect').click()
  await button('Auto').click()
  await expectTone('Input black', 32 / 255)
  await expectTone('Input white', 224 / 255)
  await input('Input black').fill('0.9')
  await detail.getByRole('alert').filter({ hasText: 'Input black must be below input white.' }).waitFor()
  await input('Input black').press('Escape')
  const canvas = detail.getByRole('img', { name: 'Levels input histogram, visible alpha weighted' })
  assert.equal(await canvas.getAttribute('width'), '256')
  const sample = button('Sample Levels gray point')
  await sample.click()
  const paint = detail.locator('canvas[aria-label="Image painting canvas"]')
  await paint.press('Escape')
  assert.equal(await sample.getAttribute('aria-pressed'), 'false')
  await sample.click()
  const bounds = await paint.boundingBox()
  await paint.click({ position: { x: bounds.width * .75, y: bounds.height * .125 } })
  await expectTone('Gamma', Math.log(1 / 3) / Math.log(.5))
  await page.waitForFunction(element => {
    const pixel = element.getContext('2d').getImageData(element.width * .75, element.height * .125, 1, 1).data
    return pixel[0] === 128 && pixel[1] === 128 && pixel[2] === 128 && pixel[3] === 255
  }, await paint.elementHandle())
  await detail.locator('summary').filter({ hasText: /^Document$/ }).click()
  await detail.getByRole('button', { name: /^Undo(?:\s|$)/ }).click()
  await expectTone('Gamma', 1)
  await expectTone('Input black', 32 / 255)
  console.log('Texture Levels: 256-bin effect input, weighted Auto, validation, Escape, gray sample and single Undo verified.')
}

/** Create directly into Modeling. Name the committed fixture in its gallery
 * and reopen it so acceptance can continue against a stable test label. */
export async function createNamedScene(page, name, create = () => page.getByRole('button', { name: 'New 3D viewport', exact: true }).click()) {
  const gallery = page.getByRole('list', { name: 'Project 3D scenes', exact: true })
  const getNames = () => gallery.locator('li > button.desktop-viewport-open').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label')))
  const existing = new Set(await getNames())
  await create()
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await viewport.waitFor()
  assert.equal(await page.getByRole('region', { name: 'New 3D scene' }).count(), 0)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await gallery.waitFor()
  const added = (await getNames()).filter(candidate => !existing.has(candidate))
  assert.equal(added.length, 1)
  await gallery.getByRole('button', { name: added[0], exact: true }).press('F2')
  const rename = page.getByRole('dialog', { name: 'Rename 3D scene', exact: true })
  await rename.getByRole('textbox', { name: 'Scene name' }).fill(name)
  await rename.getByRole('button', { name: 'Rename scene', exact: true }).click()
  await gallery.getByRole('button', { name, exact: true }).click()
  await viewport.waitFor()
  // Undoing the rename hides the named card, but can leave the original
  // blank viewport. Verify the complete baseline before the next exercise.
  return async () => {
    const remaining = (await getNames()).filter(candidate => !existing.has(candidate))
    if (remaining.length) {
      assert.deepEqual(remaining, added)
      await chooseCommand(page, 'Edit', 'Undo')
      await gallery.getByRole('button', { name: added[0], exact: true }).waitFor({ state: 'hidden' })
    }
    assert.deepEqual(await getNames(), [...existing])
  }
}

/** Verify click-owned creation menus and persist the first render camera from the inspection view. */
async function exerciseModelMenuRender(application, page, profile) {
  await page.getByRole('navigation', { name: 'Editor mode', exact: true }).getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const name = 'Camera from view'
  await createNamedScene(page, name)
  const navigation = page.getByRole('navigation', { name: '3D workspace · Beta', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await navigation.waitFor()
  const chooser = navigation.getByRole('combobox', { name: '3D workspace', exact: true })
  const order = await (await chooser.isVisible() ? chooser.getByRole('option') : navigation.getByRole('button')).allTextContents()
  assert.ok(order.includes('Render') && order.includes('Export') && order.indexOf('Render') < order.indexOf('Export'), order.join(', '))

  await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  const primitive = viewport.getByRole('button', { name: 'Polygon / Primitive', exact: true })
  const camera = viewport.getByRole('button', { name: 'Add camera', exact: true })
  const light = viewport.getByRole('button', { name: 'Add light', exact: true })
  await primitive.hover()
  assert.equal(await primitive.getAttribute('aria-expanded'), 'false')
  await primitive.click()
  const box = viewport.getByRole('button', { name: 'Add box', exact: true })
  await box.waitFor()
  await camera.hover()
  assert.equal(await camera.getAttribute('aria-expanded'), 'false')
  assert.equal(await primitive.getAttribute('aria-expanded'), 'true')
  await camera.click()
  assert.equal(await primitive.getAttribute('aria-expanded'), 'false')
  await light.hover()
  assert.equal(await light.getAttribute('aria-expanded'), 'false')
  assert.equal(await camera.getAttribute('aria-expanded'), 'true')
  await light.click()
  assert.equal(await camera.getAttribute('aria-expanded'), 'false')
  assert.equal(await light.getAttribute('aria-expanded'), 'true')
  await light.click()
  assert.equal(await light.getAttribute('aria-expanded'), 'false')
  await primitive.press('Enter')
  await box.click()
  await finishNumericPrimitive(page)

  const settings = await openViewportSettings(viewport)
  const viewSource = settings.getByRole('combobox', { name: 'View source', exact: true })
  await viewSource.selectOption({ label: 'Orthographic' })
  await viewSource.selectOption({ label: 'Top' })
  await page.keyboard.press('Escape')
  await openModelWorkspace(navigation, 'Render')
  const framing = page.getByRole('region', { name: 'Camera and frame', exact: true })
  const add = framing.getByRole('button', { name: 'Add Camera from View', exact: true })
  await add.click()
  const renderCamera = framing.getByRole('combobox', { name: 'Render camera', exact: true })
  assert.equal(await renderCamera.locator('option:checked').textContent(), 'Camera 1')
  await add.waitFor({ state: 'hidden' })

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const project = await saveProject(application, page, join(profile, 'render-camera-from-view.chorono.json'))
  const authored = project.projectModelScenes.find(scene => scene.name === name).model3d.sceneObjects
  const selected = authored.objects.find(object => object.id === authored.activeCameraId)
  assert.equal(selected.projection, 'orthographic')
  for (const axis of ['x', 'z']) assert.ok(Math.abs(selected.position[axis] - selected.target[axis]) < 1e-6)
  assert.ok(selected.position.y > selected.target.y)
  console.log('Creation menu: click toggles and keyboard activation. Render: first camera uses the Top orthographic view and persists as active.')
}

/** Exercise pointer and keyboard scene card actions on an isolated project fixture. */
async function exerciseSceneCardActions(application, page, profile) {
  await resizeWindow(application, page, 1440, 900)
  await page.getByRole('navigation', { name: 'Editor mode', exact: true }).getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const original = 'Scene card fixture', renamed = 'Renamed scene fixture', copied = `${renamed} Copy`
  await createNamedScene(page, original)
  await chooseCommand(page, 'Create', 'Box')
  await finishNumericPrimitive(page)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()

  const gallery = page.getByRole('list', { name: 'Project 3D scenes', exact: true })
  const card = name => gallery.getByRole('button', { name, exact: true })
  const action = (name, item) => page.getByRole('menu', { name: `${name} actions`, exact: true }).getByRole('menuitem', { name: item, exact: true })
  await card(original).press('Shift+F10')
  await action(original, 'Open').press('Escape')
  assert.ok(await card(original).evaluate(element => element === document.activeElement))
  await card(original).press('Shift+F10')
  await action(original, 'Open').press('ArrowDown')
  await page.keyboard.press('Enter')
  const form = page.getByRole('dialog', { name: 'Rename 3D scene', exact: true })
  await form.getByRole('textbox', { name: 'Scene name' }).fill(renamed)
  await form.getByRole('button', { name: 'Rename scene', exact: true }).click()

  await card(renamed).click({ button: 'right' })
  await action(renamed, 'Duplicate').click()
  await card(copied).click({ button: 'right' })
  await action(copied, 'Open').click()
  await chooseCommand(page, 'Create', 'Sphere')
  await finishNumericPrimitive(page)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const editedFile = join(profile, 'scene-card-copies.chorono.json')
  const edits = await saveProject(application, page, editedFile)
  const source = edits.projectModelScenes.find(model => model.name === renamed)
  const copy = edits.projectModelScenes.find(model => model.name === copied)
  assert.notEqual(source.id, copy.id)
  assert.equal(source.model3d.assetId, copy.model3d.assetId)
  assert.deepEqual(source.model3d.modeling.objects.map(object => object.name), ['Box'])
  assert.deepEqual(copy.model3d.modeling.objects.map(object => object.name), ['Box', 'Sphere'])

  await card(copied).click({ button: 'right' })
  page.once('dialog', dialog => dialog.dismiss())
  await action(copied, 'Remove…').click()
  await card(copied).waitFor()
  await card(copied).click({ button: 'right' })
  page.once('dialog', dialog => dialog.accept())
  await action(copied, 'Remove…').click()
  await card(copied).waitFor({ state: 'detached' })
  await chooseCommand(page, 'Edit', 'Undo')
  await card(copied).waitFor()
  await chooseCommand(page, 'Edit', 'Redo')
  await card(copied).waitFor({ state: 'detached' })
  await card(renamed).waitFor()
  console.log('3D scene cards: keyboard and pointer menus, rename, independent copy, remove, Undo and Redo verified.')
}

/** Add, wire, validate, and undo typed nodes in the real saved-graph editor. */
async function exerciseParticleGraph(page, graph, options) {
  const canvas = graph.getByRole('group', { name: 'Node canvas', exact: true })
  const menu = name => page.getByRole('menu', { name, exact: true })
  const item = (group, name) => menu(group).getByRole('menuitem', { name, exact: true })
  const card = name => graph.getByRole('article', { name, exact: true })
  const port = (node, name) => card(node).getByRole('button', { name, exact: true })
  const inspector = page.getByRole('region', { name: 'Node properties', exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const linkCount = () => graph.locator('[data-graph-link]').count()
  const before = await linkCount()

  await canvas.press('Shift+F10')
  await item('Add Node', 'Emission').press('ArrowRight')
  assert.ok(await item('Emission', 'Emit from Mesh').isDisabled())
  await item('Emission', 'Burst Emission').press('Enter')
  assert.equal(await card('Burst Emission').getByRole('button', { name: /^Input / }).count(), 3)
  assert.equal(await card('Burst Emission').getByRole('button', { name: /^Output / }).count(), 1)
  await inspector.getByRole('textbox', { name: 'Particles per Burst', exact: true }).waitFor()
  await undo.click()
  await card('Burst Emission').waitFor({ state: 'detached' })

  await graph.getByRole('button', { name: 'Add Node', exact: true }).press('Enter')
  await item('Add Node', 'Forces').press('ArrowRight')
  await item('Forces', 'Wind').press('Enter')
  const wind = card('Wind')
  assert.equal(await wind.getByRole('button', { name: /^Input / }).count(), 1)
  await inspector.getByRole('combobox', { name: 'Wind Mode', exact: true }).selectOption('targetVelocity')
  await port('Wind', 'Input Velocity').waitFor()
  await port('Wind', 'Input Drag').waitFor()
  assert.equal(await wind.getByRole('button', { name: /^Input / }).count(), 2)
  await inspector.getByRole('group', { name: 'Target Wind Velocity (m/s)', exact: true }).waitFor()
  await graph.getByRole('button', { name: 'Delete Nodes', exact: true }).click()
  await wind.waitFor({ state: 'detached' })

  const bounds = await canvas.boundingBox()
  const at = { x: Math.floor(bounds.width - 18), y: 20 }
  const search = graph.getByRole('searchbox', { name: 'Search particle nodes', exact: true })
  await search.fill('data.scalar')
  await canvas.click({ button: 'right', position: at })
  await item('Add Node', 'Data').hover()
  await item('Data', 'Scalar Value').click()
  const scalar = card('Scalar Value')
  const position = await scalar.evaluate(el => ({ x: parseFloat(el.style.left), y: parseFloat(el.style.top) }))
  assert.ok(Math.abs(position.x - at.x) <= 1 && Math.abs(position.y - at.y) <= 1, 'Right-click places a node at the graph point')
  await search.clear()
  const unit = inspector.getByRole('combobox', { name: 'Value Unit', exact: true })
  await unit.selectOption('particle/s')
  await enterNumber(inspector.getByRole('textbox', { name: 'Value', exact: true }), 12)
  await graph.getByRole('button', { name: 'Fit Graph', exact: true }).click()
  const from = port('Scalar Value', 'Output Value'), to = port('Continuous Emission', 'Input Rate')
  const a = await from.boundingBox(), b = await to.boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 })
  await page.mouse.up()
  assert.equal(await linkCount(), before + 1, 'Drag creates one typed link')
  await undo.click()
  assert.equal(await linkCount(), before, 'One Undo removes the drag transaction')
  await from.press('Enter')
  await to.press('Enter')
  assert.equal(await linkCount(), before + 1, 'Keyboard port selection creates the same link')

  await port('Gravity', 'Output Acceleration').click()
  await to.press('Enter')
  await graph.getByRole('status').filter({ hasText: 'Socket kind, SI unit and coordinate space must match exactly' }).waitFor()
  assert.equal(await linkCount(), before + 1, 'An invalid replacement preserves the existing link')
  await to.press('Escape')
  await unit.selectOption('m')
  await inspector.getByRole('alert').filter({ hasText: 'Disconnect output Value' }).waitFor()
  assert.equal(await unit.inputValue(), 'particle/s')
  await to.press('Delete')
  assert.equal(await linkCount(), before)
  await graph.getByRole('button', { name: 'Delete Nodes', exact: true }).click()
  await scalar.waitFor({ state: 'detached' })

  await graph.getByRole('button', { name: 'Reset Graph View', exact: true }).click()
  const add = graph.getByRole('button', { name: 'Add Node', exact: true })
  await add.hover()
  await page.getByRole('tooltip').filter({ hasText: 'Right-click empty graph space' }).waitFor()
  await add.press('Escape')
  await page.getByRole('tooltip').filter({ hasText: 'Right-click empty graph space' }).waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('group', { name: 'Unsaved detail changes', exact: true }).count(), 0,
    'Dismissing graph help keeps the draft open')
  if (options.screenshot) {
    await card('Initialize Particles').getByRole('button', { name: 'Initialize Particles', exact: true }).click()
    await inspector.getByRole('heading', { name: 'Initialize Particles', exact: true }).waitFor()
    await page.mouse.move(8, 120)
    await page.screenshot({ path: join(desktopOutput, 'v066-particle-graph.png') })
  }
}

/** Exercise a selected emitter's native gizmo, live XYZ values and explicit source picks. */
async function exerciseModelEmitter(page, graph, screenshot) {
  const vp = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = vp.getByRole('img', { name: '3D model view', exact: true }).or(vp.locator('canvas[aria-label="3D model view"]')).first()
  const emission = graph.getByRole('article', { name: 'Continuous Emission', exact: true })
  await emission.getByRole('button', { name: 'Continuous Emission', exact: true }).click()
  const inspector = page.getByRole('region', { name: 'Node properties', exact: true })
  const source = inspector.getByRole('region', { name: 'Emitter Source', exact: true })
  const y = inspector.getByRole('textbox', { name: 'Emitter Position (m) Y', exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  await enterNumber(y, .6)
  const marker = vp.getByRole('button', { name: 'Select Continuous Emission emitter', exact: true })
  await graph.getByRole('article', { name: 'Initialize Particles', exact: true })
    .getByRole('button', { name: 'Initialize Particles', exact: true }).click()
  assert.equal(await marker.getAttribute('aria-pressed'), 'false')
  await marker.click()
  assert.equal(await marker.getAttribute('aria-pressed'), 'true')
  const axis = vp.getByRole('button', { name: 'move emitter Y axis', exact: true })
  const center = await marker.boundingBox(), handle = await axis.boundingBox()
  const x = handle.x + handle.width / 2, startY = handle.y + handle.height / 2
  const dx = (x - center.x - center.width / 2) * .25, dy = (startY - center.y - center.height / 2) * .25
  await page.mouse.move(x, startY)
  await page.mouse.down()
  await page.mouse.move(x + dx, startY + dy, { steps: 6 })
  const live = Number(await y.inputValue())
  assert.ok(live > .6, 'Emitter XYZ updates during the gizmo gesture')
  await page.mouse.up()
  assert.ok(Math.abs(Number(await y.inputValue()) - live) < .05)
  await undo.click()
  assert.equal(Number(await y.inputValue()), .6)
  if (screenshot) {
    await page.mouse.move(8, 120)
    await page.screenshot({ path: join(desktopOutput, 'v060-emitter-viewport.png') })
  }

  const target = await canvas.boundingBox()
  const floor = { x: Math.round(target.width * .5), y: Math.round(target.height * .6) }
  await source.getByRole('button', { name: 'Object', exact: true }).click()
  const cancelPick = vp.getByRole('button', { name: 'Cancel Pick', exact: true })
  await cancelPick.click()
  await cancelPick.waitFor({ state: 'hidden' })
  await source.getByRole('button', { name: 'Object', exact: true }).click()
  await canvas.click({ position: floor })
  await source.getByText('Collision floor', { exact: true }).waitFor()
  assert.equal(Number(await y.inputValue()), -.1)
  await source.getByRole('button', { name: 'Surface', exact: true }).click()
  await canvas.click({ position: floor })
  await source.getByText(/Collision floor · Face f/).waitFor()
  assert.ok(Math.abs(Number(await y.inputValue())) < .001)
  await source.getByRole('button', { name: 'Volume', exact: true }).click()
  await source.getByRole('button', { name: 'Pick Volume Object', exact: true }).click()
  await canvas.click({ position: floor })
  await source.getByText('Collision floor', { exact: true }).waitFor()
  assert.equal(Number(await y.inputValue()), -.1)
  await source.getByRole('button', { name: 'Point', exact: true }).click()
  await source.getByRole('button', { name: 'Place Point in Viewport', exact: true }).click()
  await canvas.click({ position: floor })
  await vp.getByRole('button', { name: 'Cancel Pick', exact: true }).waitFor({ state: 'hidden' })
  assert.ok(Math.abs(Number(await y.inputValue())) < .001)
  // Restore the original burst-and-hit fixture through the ordinary controls.
  await source.getByRole('button', { name: 'Volume', exact: true }).click()
  for (const [axis, value] of [['X', 0], ['Y', 2.5], ['Z', 0]]) {
    await enterNumber(inspector.getByRole('textbox', { name: `Emitter Position (m) ${axis}`, exact: true }), value)
  }
}

/** Prepare in the Inspector and apply the same candidate from the Jobs dock.
 * A short interval still warms up through prior ticks and keeps the fixture bounded. */
async function exerciseModelParticleBake(page, tab, saveArtifacts) {
  await tab('Bake').click()
  const inspector = page.getByRole('tabpanel', { name: 'Bake', exact: true })
  const first = page.getByRole('textbox', { name: 'First bake tick', exact: true })
  await enterNumber(inspector.getByRole('textbox', { name: 'Last bake tick', exact: true }), 121)
  await enterNumber(first, 118)
  await inspector.getByRole('button', { name: 'Prepare Bake', exact: true }).click()
  await page.getByRole('tab', { name: 'Jobs & Bake', exact: true }).click()
  const jobs = page.getByRole('region', { name: '3D particle Bake', exact: true }).filter({ hasNot: first })
  await jobs.getByText('118–121 ticks', { exact: true }).waitFor()
  await jobs.getByRole('button', { name: 'Preview Bake', exact: true }).click()
  await jobs.getByRole('button', { name: 'End Bake preview', exact: true }).waitFor()
  if (saveArtifacts) await page.screenshot({ path: join(desktopOutput, 'v060-particle-bake-candidate.png') })
  await jobs.getByRole('button', { name: 'Apply playback', exact: true }).click()
  await jobs.getByText('Bake completed', { exact: true }).waitFor()
  const applied = inspector.getByText('Applied playback', { exact: true })
  await applied.waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await inspector.getByRole('button', { name: 'Prepare Bake', exact: true }).waitFor()
  await applied.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Redo', exact: true }).last().click()
  await applied.waitFor()
}

/** Verify particle authoring while future solver workspaces stay hidden. */
async function exerciseSimulationWorkspaces(application, page, profile, saveArtifacts) {
  const name = 'Simulation workspace tabs'
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  await resizeWindow(application, page, 1440, 900)
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await createNamedScene(page, name)
  await openModelWorkspace(workspaces, 'Simulation')

  assert.equal(await page.getByRole('tablist', { name: 'Simulation workspaces', exact: true }).count(), 0)
  for (const label of ['Particles & Fluids', 'Cloth & Sewing', 'Rigid Bodies & Fracture'])
    assert.equal(await page.getByRole('tab', { name: label, exact: true }).count(), 0)
  const editor = page.getByRole('group', { name: 'Particle graph editor', exact: true })
  const create = editor.getByRole('button', { name: 'Create Particle System', exact: true })
  await create.waitFor()
  assert.equal(await page.getByRole('button', { name: 'Load Bounce & Sparks Demo', exact: true }).count(), 0)
  assert.equal(await page.getByRole('tab', { name: 'Systems', exact: true }).count(), 0)
  await create.click()

  const systems = editor.getByRole('tablist', { name: 'Particle systems', exact: true })
  const activeSystem = systems.getByRole('tab', { selected: true })
  await activeSystem.waitFor()
  const first = systems.getByRole('tab', { name: await activeSystem.innerText(), exact: true })
  const graph = editor.getByRole('region', { name: 'Particle node graph', exact: true })
  const burst = graph.getByRole('article', { name: 'Burst Emission', exact: true })
  await graph.getByRole('button', { name: 'Add Source', exact: true }).press('Enter')
  await page.getByRole('menu', { name: 'Add Source', exact: true })
    .getByRole('menuitem', { name: 'Burst Emission', exact: true }).press('Enter')
  await burst.waitFor()
  await graph.getByRole('article', { name: 'Continuous Emission', exact: true }).waitFor()
  const zoom = graph.getByLabel('Graph zoom', { exact: true })
  await graph.getByRole('button', { name: 'Zoom Graph In', exact: true }).click()
  const firstZoom = await zoom.textContent()

  await create.click()
  assert.equal(await systems.getByRole('tab').count(), 2)
  await burst.waitFor({ state: 'detached' })
  assert.notEqual(await zoom.textContent(), firstZoom)
  const continuous = graph.getByRole('button', { name: 'Continuous Emission', exact: true })
  await continuous.click()
  assert.equal(await continuous.getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await burst.waitFor()
  assert.equal(await burst.getByRole('button', { name: 'Burst Emission', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: 'Redo', exact: true }).last().click()
  await burst.waitFor({ state: 'detached' })
  assert.equal(await continuous.getAttribute('aria-pressed'), 'true')
  await activeSystem.press('Home')
  assert.equal(await first.getAttribute('aria-selected'), 'true')
  await burst.waitFor()
  assert.equal(await zoom.textContent(), firstZoom)

  const time = page.getByRole('slider', { name: 'Simulation time', exact: true })
  await time.press('PageUp')
  const position = Number(await time.inputValue())
  assert.ok(position > 0)
  assert.equal(Number(await time.inputValue()), position)
  assert.equal(await first.getAttribute('aria-selected'), 'true')
  const canvasBounds = await graph.getByRole('group', { name: 'Node canvas', exact: true }).boundingBox()
  assert.ok(canvasBounds.height >= 100, 'The desktop graph keeps room for nodes beneath its controls')
  if (saveArtifacts) {
    await graph.getByRole('button', { name: 'Fit Graph', exact: true }).click()
    await page.mouse.move(8, 120)
    await page.screenshot({ path: join(desktopOutput, 'v060-simulation-workspaces.png') })
  }

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const project = await saveProject(application, page, join(profile, 'simulation-workspaces.chorono.json'))
  const [firstSource, secondSource] = project.projectModelScenes.find(scene => scene.name === name).model3d.simulation.systems
  const { nodes, links } = firstSource.source.asset.topology
  const burstNode = nodes.find(node => node.kind === 'source.emitBurst')
  assert.ok(burstNode && links.some(link => link.from.node === burstNode.id))
  assert.ok(nodes.some(node => node.kind === 'source.emitRate'))
  assert.ok(secondSource.source.asset.topology.nodes.every(node => node.kind !== 'source.emitBurst'))
  console.log('Desktop 3D Simulation: future dynamics hidden, independent graphs and multiple connected sources verified.')
}

/** Verify native 3D simulation, exact capture and portable applied playback
 * with an unbaked scene opened through the normal Scene JSON flow. */
async function exerciseModelSimulation(application, page, profile, saveArtifacts) {
  const name = '3D Simulation — Bounce and Hit Sparks'
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const simulation = workspaces.getByRole('button', { name: 'Simulation', exact: true })
  const inspection = page.getByRole('region', { name: 'Particle inspection', exact: true })
  const recorder = page.getByRole('region', { name: 'Particle capture', exact: true })
  const tabs = page.getByRole('tablist', { name: 'Simulation inspector views', exact: true })
  const tab = name => tabs.getByRole('tab', { name, exact: true })
  const transport = page.getByRole('group', { name: 'Simulation transport', exact: true })
  const time = page.getByRole('slider', { name: 'Simulation time', exact: true })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await simulation.click()
  const graph = page.getByRole('region', { name: 'Particle node graph', exact: true })
  await exerciseParticleGraph(page, graph, { screenshot: saveArtifacts })
  await exerciseModelEmitter(page, graph, saveArtifacts)
  const emission = graph.getByRole('article', { name: 'Continuous Emission', exact: true })
  await emission.getByRole('button', { name: 'Continuous Emission', exact: true }).click()
  await page.getByRole('region', { name: 'Node properties', exact: true }).waitFor()
  assert.equal(await tab('Node Settings').getAttribute('aria-selected'), 'true')
  const socket = emission.getByRole('button', { name: 'Output Particles', exact: true })
  await socket.click()
  await graph.getByText(/Connect Particles: choose an input/).waitFor()
  await socket.press('Escape')
  await graph.getByText(/Right-click to add a node/).waitFor()
  await tab('Node Settings').press('End')
  assert.equal(await tab('Record & Export').getAttribute('aria-selected'), 'true')
  assert.ok(await tab('Record & Export').evaluate(element => document.activeElement === element && element.matches(':focus-visible')))
  await recorder.getByRole('button', { name: 'Start Recording', exact: true }).click()
  await time.press('PageUp')
  await time.press('PageUp')
  await transport.getByText('Tick 120', { exact: true }).waitFor()
  await recorder.getByRole('button', { name: 'Stop Recording', exact: true }).click()
  await tab('Inspect Particles').click()
  await inspection.getByText(/Live · tick 120 ·/).waitFor()
  await inspection.getByRole('textbox', { name: 'Exact ID', exact: true }).fill('1')
  await inspection.getByRole('button', { name: 'Read selected ID history', exact: true }).click()
  await inspection.getByText(/Recorded selected history · .* hits/).waitFor()
  const history = await inspection.locator('pre').filter({ hasText: 'outgoingRelativeVelocity' }).textContent()
  const { hits } = JSON.parse(history)
  assert.ok(hits.length >= 2)
  assert.ok(hits.every(hit => hit.decision === 'bounce' && hit.point.length === 3 && hit.normal[1] > .999))
  assert.ok(hits[0].incomingRelativeVelocity[1] < 0 && hits[0].outgoingRelativeVelocity[1] > 0)
  await transport.getByRole('button', { name: 'Next Tick', exact: true }).click()
  await inspection.getByText(/Live · tick 121 ·/).waitFor()
  await transport.getByRole('button', { name: 'Previous Tick', exact: true }).click()
  await inspection.getByText(/Live · tick 120 ·/).waitFor()

  const captureFile = join(profile, 'particle-capture.json')
  await application.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path))
  }, captureFile)
  await tab('Record & Export').click()
  await recorder.getByRole('button', { name: 'Export JSON', exact: true }).click()
  const capture = await readCompleteJsonDownload(captureFile)
  assert.ok(capture.data.frames.some(frame => frame.particles.some(p => p.parentParticleId === '1' && p.spawnDepth === 1)))
  const csvFile = join(profile, 'particle-capture.csv')
  await application.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path))
  }, csvFile)
  await recorder.getByRole('button', { name: 'Export CSV', exact: true }).click()
  let csv
  for (let attempt = 0; attempt < 80; attempt++) {
    try { csv = await readFile(csvFile, 'utf8') }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    if (csv?.includes('particleId') && csv.includes('incomingRelativeVelocity')) break
    await delay(100)
  }
  assert.ok(csv?.includes('incomingRelativeVelocity'), 'CSV includes recorded collision data')

  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const viewBounds = await viewport.boundingBox(), graphBounds = await graph.boundingBox()
  assert.ok(viewBounds.width > 780 && graphBounds.y >= viewBounds.y + viewBounds.height, 'Graph leaves the full dock width for the viewport')
  assert.ok(await recorder.evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1), 'Capture controls fit the inspector')
  if (saveArtifacts) {
    await page.screenshot({ path: join(desktopOutput, 'v066-3d-simulation.png') })
    await writeFile(join(desktopOutput, 'v066-3d-particle-capture.json'), capture.bytes)
  }

  await resizeWindow(application, page, 1280, 800)
  assert.ok(await recorder.evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1), 'Capture fits at 1280 px')
  await resizeWindow(application, page, 820, 560)
  const narrow = page.getByRole('tablist', { name: '3D panels', exact: true })
  await narrow.getByRole('tab', { name: '3D Viewport', exact: true }).press('End')
  assert.equal(await narrow.getByRole('tab', { name: 'Inspector', exact: true }).getAttribute('aria-selected'), 'true')
  await tab('Record & Export').click()
  await recorder.getByRole('button', { name: 'View First Tick', exact: true }).click()
  await recorder.getByRole('button', { name: 'Return to Live', exact: true }).click()
  const narrowTabs = await tabs.boundingBox()
  const narrowContent = await recorder.boundingBox()
  assert.ok(narrowTabs.y >= 0 && narrowTabs.y + narrowTabs.height <= 560 && narrowContent.y < 560, 'Inspector tabs stay in view while browsing a recording')
  if (saveArtifacts) await page.screenshot({ path: join(desktopOutput, 'v066-3d-simulation-compact.png') })
  await narrow.getByRole('tab', { name: 'Particle Graph', exact: true }).click()
  const compactCanvas = graph.getByRole('group', { name: 'Node canvas', exact: true })
  await compactCanvas.press('Shift+F10')
  const addMenu = page.getByRole('menu', { name: 'Add Node', exact: true })
  const placement = await addMenu.boundingBox()
  assert.ok(placement.x >= 0 && placement.y >= 0 && placement.x + placement.width <= 820 && placement.y + placement.height <= 560)
  await addMenu.getByRole('menuitem', { name: 'Emission', exact: true }).press('ArrowRight')
  await page.getByRole('menu', { name: 'Emission', exact: true }).getByRole('menuitem', { name: 'Continuous Emission', exact: true }).press('Escape')
  await addMenu.waitFor({ state: 'hidden' })
  assert.ok(await compactCanvas.evaluate(element => element === document.activeElement))
  await resizeWindow(application, page, 1440, 900)

  await exerciseModelParticleBake(page, tab, saveArtifacts)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const projectFile = join(profile, 'v066-3d-bounce-and-sparks.chorono.json')
  const project = await saveProject(application, page, projectFile)
  const world = project.projectModelScenes.find(scene => scene.name === name)?.model3d
  assert.equal(world?.simulation.systems[0].source.asset.topology.spatialMode, 'world3d')
  assert.equal(world?.modeling.objects[0].name, 'Collision floor')
  const playback = world.simulation.systems[0].playback
  assert.ok(playback?.enabled && playback.generationId, 'Portable project references an applied particle generation')
  const asset = project.assets.find(asset => asset.id === playback.assetId)
  assert.equal(asset?.type, 'particlePlayback')
  assert.match(asset.url, /^data:[^,]+;base64,/)
  assert.equal(Buffer.from(asset.url.split(',')[1], 'base64').subarray(0, 8).toString('ascii'), 'CHPTCL01')
  assert.deepEqual(project.layers, [])
  const relocatedFolder = join(profile, 'relocated-particle-project')
  await mkdir(relocatedFolder)
  const relocatedProject = join(relocatedFolder, basename(projectFile))
  await rename(projectFile, relocatedProject)
  await assert.rejects(readFile(projectFile), { code: 'ENOENT' })
  await openUvVerificationProject(page, relocatedProject)
  const reopened = await saveProject(application, page, join(profile, 'v066-3d-reopened.chorono.json'))
  assert.deepEqual(reopened.projectModelScenes.find(scene => scene.name === name)?.model3d.simulation, world.simulation)
  assert.equal(reopened.assets.find(item => item.id === playback.assetId)?.url, asset.url)
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await simulation.click()
  await tab('Inspect Particles').click()
  await time.press('Home')
  await time.press('PageUp')
  await time.press('PageUp')
  await inspection.getByText(/tick 120 ·.*Applied playback/).waitFor()

  await openModelWorkspace(workspaces, 'Render')
  const render = page.getByRole('region', { name: 'Chorono Render settings' })
  await render.getByRole('button', { name: 'Add Camera from View', exact: true }).click()
  await render.getByRole('combobox', { name: 'Render engine', exact: true }).selectOption('cpu-embree')
  await enterNumber(render.getByRole('textbox', { name: 'Width (px)', exact: true }), 192)
  await enterNumber(render.getByRole('textbox', { name: 'Height (px)', exact: true }), 144)
  await enterNumber(render.getByRole('textbox', { name: 'Render time (ms)', exact: true }), 2000)
  await render.getByRole('button', { name: 'Render frame', exact: true }).click()
  const queue = page.getByRole('region', { name: 'Render queue', exact: true })
  await queue.locator('[data-render-state="completed"], [data-render-state="failed"]').waitFor({ timeout: 90_000 })
  assert.equal(await queue.locator('[data-render-state="completed"]').count(), 1, await queue.innerText())
  const image = page.getByRole('img', { name: 'Selected rendered frame', exact: true })
  await image.waitFor()
  if (saveArtifacts) {
    await writeFile(join(desktopOutput, 'v066-3d-bounce-and-sparks.chorono.json'), await readFile(relocatedProject))
    await image.screenshot({ path: join(desktopOutput, 'v060-3d-particle-bake-render.png') })
  }
  console.log('Desktop 3D Simulation: native viewport, exact hit and spawn capture, Bake, Undo/Redo, portable playback and baked-frame Render passed.')
}

/** Open the settings of one pane through its own reachable tool button. */
async function openViewportSettings(pane) {
  const trigger = pane.getByRole('button', { name: 'Viewport settings', exact: true })
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  const settings = pane.getByRole('region', { name: '3D viewport settings' })
  await settings.waitFor()
  return settings
}

/** Exercise shared scene state over all viewport presets, including mouse
 * and keyboard resizing, pane-local camera/light choices and toolbar edges. */
async function exerciseViewportLayout(page, screenshot) {
  const pane = index => page.getByRole('region', { name: `3D viewport ${index}`, exact: true })
  const count = page.getByRole('region', { name: /^3D viewport \d$/ })
  const paneView = (index, name) => pane(index).locator('[aria-label="Current viewport view"]').filter({ hasText: name }).waitFor()
  assert.equal(await page.getByRole('complementary', { name: 'Viewport tool rail' }).count(), 0)
  await pane(1).getByRole('toolbar', { name: '3D viewport tools' }).waitFor()

  for (const [layout, panes] of [['columns', 2], ['rows', 2], ['three', 3], ['four', 4]]) {
    const settings = await openViewportSettings(pane(1))
    await settings.getByRole('combobox', { name: 'Layout', exact: true }).selectOption(layout)
    await pane(panes).waitFor()
    assert.equal(await count.count(), panes)
  }
  await page.keyboard.press('Escape')
  for (const [index, label] of [[2, 'Top'], [3, 'Camera 1'], [4, 'Point Light']]) {
    const settings = await openViewportSettings(pane(index))
    await settings.getByRole('combobox', { name: 'View source' }).selectOption({ label })
    await page.keyboard.press('Escape')
  }
  await paneView(1, 'Perspective')
  await paneView(2, 'Top')
  await paneView(3, 'Camera 1')
  await paneView(4, 'Point Light')
  const columnHandle = page.getByRole('separator', { name: 'Resize viewport columns' })
  const rowHandle = page.getByRole('separator', { name: 'Resize viewport rows' })
  let previous = Number(await columnHandle.getAttribute('aria-valuenow'))
  const handle = await columnHandle.boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 4)
  await page.mouse.down()
  await page.mouse.move(handle.x + 40, handle.y + handle.height / 4, { steps: 4 })
  await page.mouse.up()
  assert.ok(Number(await columnHandle.getAttribute('aria-valuenow')) > previous)
  previous = Number(await rowHandle.getAttribute('aria-valuenow'))
  await rowHandle.press('ArrowDown')
  assert.ok(Number(await rowHandle.getAttribute('aria-valuenow')) > previous)

  const settings = await openViewportSettings(pane(2))
  const position = settings.getByRole('combobox', { name: 'Toolbar position' })
  for (const edge of ['right', 'bottom', 'left', 'top']) {
    await position.selectOption(edge)
    assert.equal(await pane(2).getAttribute('data-edge'), edge)
    const viewport = await pane(2).boundingBox(), menu = await settings.boundingBox()
    assert.ok(menu.x >= viewport.x && menu.x + menu.width <= viewport.x + viewport.width + 1)
    assert.ok(menu.y >= viewport.y && menu.y + menu.height <= viewport.y + viewport.height + 1)
  }
  await page.keyboard.press('Escape')
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-multi-viewport-smoke.png') })
}

/** Commit through the real keyboard path. React can finish formatting the
 * blurred ModelNumber either side of the input read. The scene and GLB checks
 * separately assert the committed coordinates at their full precision. */
export async function enterNumber(field, value) {
  // Focus before replacing text so Chromium selects the full-precision
  // draft, even when the idle control was showing a rounded value.
  await field.focus()
  await field.fill(String(value))
  assert.equal(Number(await field.inputValue()), value)
  await field.press('Tab')
  const display = Number(value.toFixed(Math.abs(value) < .001 ? 8 : 5))
  const compact = Math.abs(display) < .0001 ? display : Number(display.toFixed(4))
  const element = await field.elementHandle()
  await field.page().waitForFunction(({ element, values }) => values.includes(Number(element.value)),
    { element, values: [value, display, compact] }, { timeout: 2500 })
  if (compact !== display) {
    await field.focus()
    const full = Number(await field.inputValue())
    assert.ok(full === value || full === display, `Expected ${value} (display ${display}), got ${full}`)
    await field.press('Tab')
  }
}

/** Finish the explicit numeric alternative when a test needs a setup primitive.
 * Mouse-stage behavior is covered by creation-smoke instead of bypassing it. */
export async function finishNumericPrimitive(page) {
  const creation = page.getByRole('region', { name: '3D creation', exact: true })
  await creation.getByRole('button', { name: 'Numeric creation', exact: true }).click()
  await creation.getByRole('button', { name: 'Create object', exact: true }).click()
  await page.keyboard.press('Escape')
  const inspector = page.getByRole('region', { name: 'Primitive properties', exact: true })
  // Existing fixture coordinates use centered primitives. Creation now anchors
  // solids on the ground; center this setup object explicitly through its UI.
  for (const axis of ['X', 'Y', 'Z']) {
    const field = inspector.getByRole('textbox', { name: new RegExp(`^position ${axis} `) })
    if (Number(await field.inputValue()) !== 0) await enterNumber(field, 0)
  }
}

/** Verify scene-owned Wire authoring through both inspector and Graph Editors. */
async function exerciseSceneWire(application, page, profile, screenshot) {
  await resizeWindow(application, page, 1600, 1000)
  const mode = page.getByRole('navigation', { name: 'Editor mode', exact: true })
    .getByRole('button', { name: '3D Modeling & Animation', exact: true })
  await mode.click()
  const name = 'Scene Wire'
  await createNamedScene(page, name)
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  const properties = page.getByRole('region', { name: 'Primitive properties', exact: true })
  const position = axis => properties.getByRole('textbox', { name: new RegExp(`^position ${axis} `) })
  const light = page.getByRole('region', { name: 'light properties' })
  const intensity = light.getByRole('textbox', { name: 'Intensity', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const explorer = page.getByRole('tree', { name: '3D Scene Explorer', exact: true })
  const pick = object => explorer.getByRole('treeitem', { name: object, exact: true }).click()
  const inspector = () => page.getByRole('tab', { name: 'Inspector', exact: true }).click()
  const panel = page.getByRole('region', { name: '3D Wire Parameters', exact: true })
  const command = name => panel.getByRole('button', { name, exact: true })
  const field = name => panel.getByRole('textbox', { name, exact: true })
  const menu = () => chooseCommand(page, 'Graph Editors', 'Wire Parameters')
  const endpoint = (side, type) => panel.getByRole('combobox', { name: `Wire ${side} ${type}`, exact: true })
  const setEndpoint = async (side, object, channel) => {
    await endpoint(side, 'object').selectOption({ label: object })
    await endpoint(side, 'channel').selectOption({ label: channel })
  }
  const expectNumber = async (field, value, disabled) => {
    const input = await field.elementHandle()
    assert.ok(input)
    try {
      await page.waitForFunction(({ input, value, disabled }) => input.isConnected && Number(input.value) === value
        && input.disabled === disabled, { input, value, disabled })
    } finally { await input.dispose() }
  }

  await chooseCommand(page, 'Create', 'Box')
  await finishNumericPrimitive(page)
  await enterNumber(position('X'), 200)
  await chooseCommand(page, 'Create', 'Sphere')
  await finishNumericPrimitive(page)
  await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: 'Add light', exact: true }).click()
  await page.getByRole('button', { name: /^point$/i }).click()
  const originalIntensity = Number(await intensity.inputValue())
  assert.ok(Number.isFinite(originalIntensity))

  await pick('Sphere')
  await properties.getByRole('button', { name: 'Wire Parameter for position Y', exact: true }).click()
  const sphereY = await endpoint('target', 'channel').inputValue()
  assert.match(sphereY, /^model3d\.modeling\.objectsById\..+\.position\.y$/)
  await setEndpoint('source', 'Box', 'Position X · m')
  const boxX = await endpoint('source', 'channel').inputValue()
  await enterNumber(field('Multiplier'), 3)
  await enterNumber(field('Offset (m)'), 1)
  await command('Add wire').click()
  await panel.getByRole('status').filter({ hasText: 'Wire added.' }).waitFor()

  await inspector()
  await expectNumber(position('Y'), 700, true)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expectNumber(position('Y'), 0, false)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expectNumber(position('Y'), 700, true)

  await menu()
  await setEndpoint('source', 'Sphere', 'Position Y · m')
  await setEndpoint('target', 'Point Light', 'Intensity')
  const lightIntensity = await endpoint('target', 'channel').inputValue()
  await enterNumber(field('Multiplier'), 2)
  await command('Add wire').click()
  await panel.getByRole('status').filter({ hasText: 'Wire added.' }).waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-scene-wire.png'), animations: 'disabled' })

  await inspector()
  await pick('Point Light')
  await expectNumber(intensity, 14, true)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const path = join(profile, 'scene-wire.chorono.json')
  const document = await saveProject(application, page, path)
  const saved = document.projectModelScenes.find(record => record.name === name)
  assert.ok(saved)
  const model = saved.model3d
  assert.equal(model.modeling.objects.find(object => object.name === 'Box').position.x, 2)
  assert.equal(model.modeling.objects.find(object => object.name === 'Sphere').position.y, 0)
  assert.equal(model.sceneObjects.objects.find(object => object.name === 'Point Light').intensity, originalIntensity)
  assert.deepEqual(model.wires.connections.map(({ id, ...wire }) => wire), [
    { source: boxX, target: sphereY, multiplier: 3, offset: 1, enabled: true },
    { source: sphereY, target: lightIntensity, multiplier: 2, offset: 0, enabled: true },
  ])

  await openUvVerificationProject(page, path)
  if (!await viewport.isVisible()) {
    if (!await scene.isVisible()) await mode.click()
    await scene.click()
  }
  await pick('Point Light')
  await inspector()
  await expectNumber(intensity, 14, true)

  await menu()
  const lightWire = panel.getByRole('button', { name: 'Edit wire from Sphere · Position Y to Point Light · Intensity', exact: true })
  await lightWire.click()
  await panel.getByRole('checkbox', { name: 'Enable wire', exact: true }).uncheck()
  await command('Save wire').click()
  await panel.getByRole('status').filter({ hasText: 'Wire updated.' }).waitFor()
  await inspector()
  await expectNumber(intensity, originalIntensity, false)
  await menu()
  await lightWire.click()
  await command('Remove wire').click()
  await lightWire.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await lightWire.getByText('Disabled', { exact: true }).waitFor()
  console.log('3D scene Wire: Inspector and graph entry, 2 → 7 → 14, Undo/Redo, portable reopen, disable and remove verified.')
}

/** Teach local hand rotations in the packaged inspector and verify that the
 * same source drives the rendered post-IK readout and a reopened project. */
async function exercisePoseDriver(application, page, profile, screenshot) {
  await resizeWindow(application, page, 1440, 900)
  const name = 'Pose driver study'
  const asset = join(profile, `${name}.gltf`)
  await writeFile(asset, workspaceFixture(await readFile(join(root, 'examples/3d/chorono-robot.glb'))))
  const mode = page.getByRole('navigation', { name: 'Editor mode' })
    .getByRole('button', { name: '3D Modeling & Animation', exact: true })
  await mode.click()
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(asset)
  const nav = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const inspector = page.getByRole('region', { name: 'Rig inspector', exact: true })
  const skeleton = page.getByRole('region', { name: 'Rig skeleton', exact: true })
  const panel = inspector.getByRole('region', { name: 'Pose Driver', exact: true })
  const button = name => panel.getByRole('button', { name, exact: true })
  const field = name => inspector.getByRole('textbox', { name, exact: true })
  const angle = panel.locator('output[aria-label="Measured angle"]')
  const position = panel.locator('output[aria-label="Driven pose position"]')
  const readout = (locator, text) => locator.filter({ hasText: new RegExp(`^${text.replaceAll('.', '\\.')}\$`) }).waitFor()
  const chooseTask = async () => {
    await openModelWorkspace(nav, 'IK / Rig')
    await page.getByRole('group', { name: 'Rig task', exact: true }).getByText('Pose / Face', { exact: true }).click()
    await skeleton.getByRole('button', { name: 'Reach tip', exact: true }).click()
  }
  await chooseTask()
  const rootSelect = panel.getByRole('combobox', { name: 'Start bone', exact: true })
  await rootSelect.selectOption(await rootSelect.locator('option').filter({ hasText: /^Root joint · / }).getAttribute('value'))
  await panel.getByRole('combobox', { name: 'Reference direction', exact: true }).selectOption('+X')
  await button('Create pose driver').click()
  await readout(angle, '90.0°')
  await readout(position, '0.000')

  const targetId = await panel.getByRole('combobox', { name: 'Pose target', exact: true }).inputValue()
  assert.match(targetId, /^n\d+$/)
  const teach = button('Teach pose sample')
  await teach.click()
  await enterNumber(field('FK Z (°)'), 45)
  await enterNumber(field('Sample position'), .5)
  await teach.click()
  await enterNumber(field('FK Z (°)'), 90)
  await enterNumber(field('Sample position'), 1)
  await teach.click()
  const samples = panel.getByRole('group', { name: 'Taught pose samples', exact: true })
  await samples.getByRole('button', { name: '1 · 1 bones', exact: true }).waitFor()
  assert.equal(await samples.getByRole('button').count(), 3)

  await inspector.getByRole('button', { name: 'IK', exact: true }).click()
  await inspector.getByRole('checkbox', { name: 'Preview IK', exact: true }).check()
  await enterNumber(field('Target X'), .3)
  await inspector.getByRole('button', { name: 'Save IK', exact: true }).click()
  await page.waitForFunction(() => {
    const value = Number.parseFloat(document.querySelector('output[aria-label="Measured angle"]')?.textContent ?? '')
    return Number.isFinite(value) && Math.abs(value - 90) > .1
  })
  const solvedAngle = await angle.textContent()
  const solvedPosition = await position.textContent()
  assert.notEqual(solvedPosition, '0.500')
  await panel.getByRole('slider', { name: 'Hold pose', exact: true }).press('End')
  await readout(position, '0.500')
  await readout(angle, solvedAngle)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await readout(position, solvedPosition)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await readout(position, '0.500')
  assert.equal(await inspector.getByRole('region', { name: 'Character poses', exact: true }).count(), 1)
  assert.equal(await panel.count(), 1)
  if (screenshot) {
    await panel.getByRole('heading', { name: 'Pose Driver', exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(desktopOutput, '3d-pose-driver.png'), animations: 'disabled' })
  }

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const path = join(profile, 'pose-driver.chorono.json')
  const document = await saveProject(application, page, path)
  const instance = document.projectModelScenes.find(record => record.name === name).model3d.content.instances.primary
  assert.equal(instance.poseDriver.hold, 1)
  assert.equal(instance.poseDriver.holdPosition, .5)
  assert.equal(instance.poseDriver.assetRevision, instance.revision)
  assert.deepEqual(instance.poseDriver.samples.map(sample => sample.position), [0, .5, 1])
  assert.ok(instance.rig?.ik)
  for (const { position, joints } of instance.poseDriver.samples)
    assert.ok(Math.abs(joints[targetId].z - Math.sin(position * Math.PI / 4)) < 1e-6)

  // Accept only the isolated profile's workspace replacement prompt.
  // A portable 3D document can open directly into its saved viewport.
  await openUvVerificationProject(page, path)
  if (!await nav.isVisible()) {
    const gallery = page.getByRole('list', { name: 'Project 3D scenes' })
    if (!await gallery.isVisible()) await mode.click()
    await gallery.getByRole('button', { name, exact: true }).click()
  }
  await chooseTask()
  await readout(angle, solvedAngle)
  await readout(position, '0.500')
  console.log('Pose Driver: FK and post-IK angle, three taught samples, hold, Undo/Redo and portable reopen verified.')
}

/** Exercise drawing, portable skeleton binding and the locked Rig viewport rail. */
async function exerciseManualRig(application, page, profile) {
  await resizeWindow(application, page, 1600, 1000)
  // A new 3D viewport requires a project folder. Keep it inside the test profile.
  await beginFolder({ application, page, profile }, 'Manual rig checks')
  await page.getByRole('navigation', { name: 'Editor mode', exact: true })
    .getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const name = 'Manual Rig'
  await createNamedScene(page, name)
  const nav = page.getByRole('navigation', { name: '3D workspace · Beta', exact: true })
  const prompt = page.getByText('Select a model to work on its rig.', { exact: true })
  const openExplorer = page.getByRole('button', { name: 'Open Scene Explorer', exact: true })
  const explorer = page.getByRole('tree', { name: '3D Scene Explorer', exact: true })
  await openModelWorkspace(nav, 'UVW Map')
  await page.getByText('Select a mesh with UV coordinates.', { exact: true }).waitFor()
  await openExplorer.click()
  await explorer.waitFor()
  await openModelWorkspace(nav, 'IK / Rig')
  await prompt.waitFor()
  await openExplorer.click()
  await explorer.waitFor()
  await openModelWorkspace(nav, 'Modeling')
  await chooseCommand(page, 'Create', 'Box')
  await finishNumericPrimitive(page)
  await openModelWorkspace(nav, 'IK / Rig')
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = viewport.getByLabel('3D model view', { exact: true })
  const host = viewport.locator('[data-model-viewport-canvas]')
  const preview = slot => page.getByRole('region', { name: `3D viewport ${slot + 1}`, exact: true })
  const previewMenu = (slot, label) => page.getByRole('button', { name: `Rig preview ${slot} view, ${label}`, exact: true })
  const cameraName = name => viewport.locator('[aria-label="Current viewport view"]')
    .filter({ hasText: new RegExp(`^${name}(?: ·|$)`) }).waitFor()
  const persistedRig = async (index, fields) => {
    const handle = await page.waitForFunction(({ index, fields }) => {
      const key = Object.keys(localStorage).find(item => item.startsWith('chorono.modelViewport.v1.') && item.endsWith(',"rig"]'))
      if (!key) return
      const preferences = JSON.parse(localStorage.getItem(key))
      if (Object.entries(fields).every(([field, value]) => preferences.panes[index]?.[field] === value)) return preferences
    }, { index, fields })
    try { return await handle.jsonValue() } finally { await handle.dispose() }
  }
  await Promise.all([previewMenu(1, 'Top').waitFor(), previewMenu(2, 'Left').waitFor(), previewMenu(3, 'Right').waitFor()])
  await prompt.waitFor({ state: 'hidden' })
  if (!await explorer.isVisible()) await page.getByRole('tab', { name: 'Scene Explorer', exact: true }).click()
  const boxRow = explorer.getByRole('treeitem', { name: 'Box', exact: true })
  await boxRow.and(page.locator('[aria-selected="true"]')).waitFor()
  const initialFrame = (await persistedRig(0, { rigFramed: true })).panes[0].camera
  const rigBounds = await canvas.boundingBox()
  assert.ok(rigBounds)
  await page.mouse.click(rigBounds.x + 14, rigBounds.y + rigBounds.height / 3)
  await boxRow.and(page.locator('[aria-selected="false"]')).waitFor()
  await prompt.waitFor({ state: 'hidden' })
  await page.mouse.click(rigBounds.x + rigBounds.width / 2, rigBounds.y + rigBounds.height / 2)
  await boxRow.and(page.locator('[aria-selected="true"]')).waitFor()

  await previewMenu(2, 'Left').click()
  await page.getByRole('menuitem', { name: 'Perspective', exact: true }).click()
  const small = preview(2).getByRole('button', { name: 'Use Perspective in main viewport', exact: true })
  const originalPreview = (await persistedRig(2, { preset: 'perspective' })).panes[2].camera
  assert.deepEqual((await persistedRig(0, { rigFramed: true })).panes[0].camera, initialFrame)
  await small.press('ArrowRight')
  const smallBounds = await small.boundingBox()
  assert.ok(smallBounds)
  await page.mouse.move(smallBounds.x + smallBounds.width / 2, smallBounds.y + smallBounds.height / 2)
  await page.mouse.wheel(0, 450)
  await host.press('f')
  assert.deepEqual((await persistedRig(0, { preset: 'front' })).panes[2].camera, originalPreview)
  await small.click()
  await cameraName('Perspective')
  assert.deepEqual((await persistedRig(0, { preset: 'perspective' })).panes[0].camera, originalPreview)
  for (const gridMode of ['finite', 'hidden', 'infinite']) {
    await host.press('g')
    const saved = await persistedRig(0, { gridMode })
    assert.equal(saved.panes[1].gridMode, undefined)
    await viewport.getByLabel('Visible grid spacing', { exact: true }).waitFor({ state: gridMode === 'hidden' ? 'hidden' : 'visible' })
  }
  const saveView = slot => viewport.getByRole('button', { name: `Save View to Rig preview ${slot}`, exact: true })
  await host.press('f')
  await saveView(1).click()
  let savedView = await persistedRig(1, { preset: 'front' })
  assert.deepEqual(savedView.panes[1].camera, savedView.panes[0].camera)
  await host.press('i')
  await saveView(2).click()
  savedView = await persistedRig(2, { preset: 'isometric' })
  assert.deepEqual(savedView.panes[2].camera, savedView.panes[0].camera)
  await host.press('b')
  const start = await saveView(3).boundingBox()
  const end = await preview(3).getByLabel('3D model view', { exact: true }).boundingBox()
  assert.ok(start && end)
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  try {
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 })
    await page.locator('line[stroke-dasharray="6 4"][visibility="visible"]').waitFor()
  } finally {
    await page.mouse.up()
  }
  savedView = await persistedRig(3, { preset: 'bottom' })
  assert.deepEqual(savedView.panes[3].camera, savedView.panes[0].camera)
  assert.equal(savedView.nextRigSlot, 3)
  await host.press('f')
  await cameraName('Front')
  await preview(3).getByRole('button', { name: 'Use Bottom in main viewport', exact: true }).press('Enter')
  await cameraName('Bottom')
  await host.press('f')
  await cameraName('Front')
  const tools = page.getByRole('region', { name: 'Manual skeleton', exact: true })
  await tools.getByRole('button', { name: 'Add Bone', exact: true }).click()
  const bounds = await canvas.boundingBox()
  assert.ok(bounds && bounds.width > 200 && bounds.height > 150)
  for (const [x, y] of [[.48, .38], [.48, .45], [.52, .52], [.54, .58]]) {
    await page.mouse.click(bounds.x + x * bounds.width, bounds.y + y * bounds.height)
  }
  await host.press('Enter')
  const root = viewport.getByRole('button', { name: 'Select Bone 1 root', exact: true })
  await root.waitFor()
  assert.equal(await viewport.getByRole('button', { name: /^Select Bone \d (root|joint|tip)$/ }).count(), 4)
  await root.click()
  await host.press('w')
  const moveAxes = viewport.getByLabel('Selected bone joint move axes', { exact: true })
  await moveAxes.getByRole('button', { name: 'move bone joint X axis', exact: true }).press('ArrowRight')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await root.waitFor()
  await page.getByRole('tab', { name: 'Skeleton', exact: true }).click()
  const rootRow = page.getByRole('region', { name: 'Rig skeleton', exact: true }).getByRole('button', { name: 'Bone 1', exact: true })
  await rootRow.click({ button: 'right' })
  const confirmDelete = page.waitForEvent('dialog').then(async dialog => {
    assert.match(dialog.message(), /2 descendant bones/)
    await dialog.accept()
  })
  await page.getByRole('menuitem', { name: 'Delete Bone', exact: true }).click()
  await confirmDelete
  await rootRow.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await rootRow.waitFor()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'rig-manual-skeleton.png') })
  await tools.getByRole('button', { name: 'Link Model', exact: true }).click()
  await page.keyboard.press('Escape')
  await tools.getByRole('button', { name: 'Link Model', exact: true }).click()
  await page.getByRole('tab', { name: 'Scene Explorer', exact: true }).click()
  await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
  const skin = page.getByRole('region', { name: 'Native rig', exact: true })
  const [bendWorker] = await Promise.all([page.waitForEvent('worker'), skin.getByRole('button', { name: 'Bend active bone', exact: true }).click()])
  assert.ok(bendWorker.url().startsWith(new URL(page.url()).origin))
  const bendSlider = skin.getByRole('slider', { name: 'Test bend angle slider', exact: true })
  await bendSlider.press('ArrowRight')
  assert.equal(await bendSlider.inputValue(), '91')
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'rig-skin-bend.png') })
  await skin.getByRole('button', { name: 'End bend test', exact: true }).click()
  await bendSlider.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const saved = await saveProject(application, page, join(profile, 'manual-rig.chorono.json'))
  const scene = saved.projectModelScenes.find(item => item.name === name)
  assert.ok(scene)
  const source = scene.model3d.modeling.objects[0].modifierStack.modifiers.find(entry => entry.type === 'skin').settings.source
  assert.equal(source.bones.length, 3)
  assert.ok(source.bones.every(bone => Object.values(bone.poseDelta.rotation).every(angle => angle === 0)))
  assert.equal(scene.model3d.rigSkeletons, undefined)
  console.log('Manual three-bone drawing, undoable axes, link selection, locked Rig views, viewport grid, and unkeyed Skin test verified.')
}

/** Check numeric Area coverage and each camera pivot through the real viewport. */
export async function exerciseSceneCameraLights(page, viewport, screenshot) {
  await viewport.getByRole('button', { name: 'Add 3D object' }).click()
  await page.getByRole('button', { name: 'Add light', exact: true }).click()
  await page.getByRole('button', { name: /^area$/i }).click()
  const area = page.getByRole('region', { name: 'light properties' })
  await area.getByRole('group', { name: 'Area coverage' }).waitFor()
  for (const axis of ['X', 'Y', 'Z']) {
    const field = area.getByRole('textbox', { name: `Position ${axis}`, exact: true })
    await enterNumber(field, Number(await field.inputValue()) * .38)
  }
  await enterNumber(area.getByRole('textbox', { name: 'Spread (deg)', exact: true }), 68)
  const width = area.getByRole('textbox', { name: /^Emitter width/ })
  await enterNumber(width, Number(await width.inputValue()) * 1.4)
  const range = area.getByRole('textbox', { name: /^Coverage range/ })
  await enterNumber(range, Number(await range.inputValue()) * 1.25)
  const chooseView = async label => {
    const settings = await openViewportSettings(viewport)
    await settings.getByRole('combobox', { name: 'View source' }).selectOption({ label })
    await page.keyboard.press('Escape')
  }
  await chooseView('Right')
  const canvas = await viewport.locator('canvas').boundingBox()
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
  await page.mouse.wheel(0, 950)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-area-coverage-smoke.png') })

  const explorer = page.getByRole('tree', { name: '3D Scene Explorer', exact: true })
  const explorerRow = name => explorer.getByRole('treeitem', { name, exact: true })
  const showExplorerTarget = async name => {
    const parent = explorerRow(name), child = explorerRow(`${name} Target`)
    await parent.waitFor()
    if (await parent.getAttribute('aria-expanded') === 'false') await parent.press('ArrowRight')
    await child.waitFor()
    assert.equal(Number(await child.getAttribute('aria-level')), Number(await parent.getAttribute('aria-level')) + 1)
    return child
  }
  const cameraRow = explorerRow('Camera 1')
  await cameraRow.click()
  const camera = page.getByRole('region', { name: 'camera properties' })
  const mode = camera.getByRole('combobox', { name: 'Camera mode' })
  assert.equal(await mode.inputValue(), 'target')
  const fov = camera.getByRole('textbox', { name: 'Field of view (deg)', exact: true })
  const focal = camera.getByRole('textbox', { name: 'Focal length (mm)', exact: true })
  const sensor = camera.getByRole('combobox', { name: 'Sensor preset', exact: true })
  const originalFov = Number(await fov.inputValue())
  await enterNumber(fov, 90)
  // This fixture uses the default square render frame. A 36 mm sensor at
  // 90° has an 18 mm focal length. Wait for the dependent input to publish
  // its controlled value after the field's own text commits on blur.
  const focalField = await focal.elementHandle()
  const fovField = await fov.elementHandle()
  const focalIs18mm = field => Math.abs(Number(field.value) - 18) < .001
  await page.waitForFunction(focalIs18mm, focalField)
  await sensor.selectOption('aps-c-canon')
  const expectedFov = 360 / Math.PI * Math.atan(22.3 / 36)
  await page.waitForFunction(({ field, expected }) => Math.abs(Number(field.value) - expected) < .001,
    { field: fovField, expected: expectedFov })
  await page.waitForFunction(focalIs18mm, focalField)
  await sensor.selectOption('full-frame')
  await enterNumber(fov, originalFov)
  const viewportCanvasHost = viewport.locator('canvas[aria-label="3D model view"]').locator('..')
  const safeFrame = viewport.getByRole('img', { name: 'Render safe frame', exact: true })
  await viewportCanvasHost.press('Shift+F')
  await safeFrame.waitFor()
  await viewportCanvasHost.press('Shift+F')
  await safeFrame.waitFor({ state: 'hidden' })
  const position = camera.getByRole('textbox', { name: 'Position Z', exact: true })
  await enterNumber(position, Math.round(Number(await position.inputValue()) * .45))
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const axes = ['X', 'Y', 'Z']
  const toolbar = viewport.getByRole('toolbar', { name: '3D viewport tools', exact: true })
  const tool = name => toolbar.getByRole('button', { name, exact: true })
  const read = (point, inspector = camera) => Promise.all(axes.map(async axis => Number(await inspector
    .getByRole('textbox', { name: `${point} ${axis}`, exact: true }).inputValue())))
  const compare = (point, expected) => page.waitForFunction(({ point, expected }) => ['X', 'Y', 'Z'].every((axis, index) => {
    const field = document.querySelector(`input[aria-label="${point} ${axis}"]`)
    return field && Math.abs(Number(field.value) - expected[index]) < .001
  }), { point, expected })
  const waitForChange = async (point, prior, axis, inspector = camera) => {
    await page.waitForFunction(({ point, prior, axis }) => ['X', 'Y', 'Z'].some((name, index) => {
      if (axis && name !== axis) return false
      const field = document.querySelector(`input[aria-label="${point} ${name}"]`)
      return field && Math.abs(Number(field.value) - prior[index]) > .001
    }), { point, prior, axis })
    return read(point, inspector)
  }
  const aim = (eye, point) => point.map((coordinate, index) => coordinate - eye[index])
  /** Independent world-axis rotation fixture matching the documented 15-degree nudge. */
  const rotatedAim = ([x, y, z], axis) => {
    const sine = Math.sin(Math.PI / 12), cosine = Math.cos(Math.PI / 12)
    if (axis === 'X') return [x, y * cosine - z * sine, y * sine + z * cosine]
    if (axis === 'Y') return [x * cosine + z * sine, y, -x * sine + z * cosine]
    return [x * cosine - y * sine, x * sine + y * cosine, z]
  }
  const selectTool = async name => { if (await tool(name).getAttribute('aria-pressed') !== 'true') await tool(name).click() }
  const assertUnavailable = async name => {
    if (await tool(name).count() && await tool(name).isEnabled()) await tool(name).click()
    const axis = viewport.getByRole('button', { name: new RegExp(`^${name} (?:camera target |light target )?[XYZ] axis$`, 'i') })
    assert.equal(await axis.count(), 0, `${name} has no axis handle for this pivot.`)
  }
  const dragUp = async (x, y) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    try { await page.mouse.move(x, y - 26, { steps: 5 }) } finally { await page.mouse.up() }
  }
  const dragY = async handle => {
    await handle.waitFor()
    const rect = await handle.boundingBox()
    assert.ok(rect)
    await dragUp(rect.x + rect.width / 2, rect.y + rect.height / 2)
  }
  const initialPosition = await read('Position')
  const originalTarget = await read('Target')
  const target = viewport.getByRole('button', { name: 'Camera target', exact: true })
  const body = viewport.getByRole('button', { name: 'Move camera in view', exact: true })
  const cameraTargetRow = await showExplorerTarget('Camera 1')
  assert.equal(await body.getAttribute('aria-pressed'), 'true')
  await target.click()
  assert.equal(await target.getAttribute('aria-pressed'), 'true')
  await assertUnavailable('Rotate')
  await assertUnavailable('Scale')
  await selectTool('Move')
  const targetAxis = axis => viewport.getByRole('button', { name: `move camera target ${axis} axis`, exact: true })
  await dragY(targetAxis('Y'))
  const movedTarget = await waitForChange('Target', originalTarget, 'Y')
  assert.equal(movedTarget[0], originalTarget[0]); assert.equal(movedTarget[2], originalTarget[2])
  assert.deepEqual(await read('Position'), initialPosition)
  await chooseCommand(page, 'Edit', 'Undo')
  await compare('Target', originalTarget)
  await chooseCommand(page, 'Edit', 'Redo')
  await compare('Target', movedTarget)
  for (const axis of ['X', 'Z']) {
    const prior = await read('Target'), index = axes.indexOf(axis)
    await targetAxis(axis).press('ArrowRight')
    const moved = await waitForChange('Target', prior, axis)
    assert.deepEqual(moved.filter((_, i) => i !== index), prior.filter((_, i) => i !== index))
    assert.deepEqual(await read('Position'), initialPosition)
  }
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-camera-area-light-smoke.png') })

  assert.equal(await target.getAttribute('aria-pressed'), 'true')
  assert.equal(await body.getAttribute('aria-pressed'), 'false')
  const fixedTarget = await read('Target')
  const eyeBeforeDirectDrag = await read('Position')
  await dragY(body)
  const eyeAfterDirectDrag = await waitForChange('Position', eyeBeforeDirectDrag, 'Y')
  assert.equal(await body.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(eyeAfterDirectDrag.filter((_, index) => index !== 1), eyeBeforeDirectDrag.filter((_, index) => index !== 1))
  assert.deepEqual(await read('Target'), fixedTarget)

  // The mouse must also grab the rendered body outside the overlay button.
  // In the Right orthographic view, the two markers' Y separation gives the
  // pixel scale of the camera's 17 cm picking sphere without renderer hooks.
  await chooseView('Orthographic')
  await chooseView('Right')
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await target.click()
  assert.equal(await target.getAttribute('aria-pressed'), 'true')
  assert.equal(await body.getAttribute('aria-pressed'), 'false')
  const rawBodyPoint = await viewport.evaluate((host, [eye, aim]) => {
    const canvas = host.querySelector('canvas[aria-label="3D model view"]')
    const body = host.querySelector('button[aria-label="Move camera in view"]').getBoundingClientRect()
    const target = host.querySelector('button[aria-label="Camera target"]').getBoundingClientRect()
    const centerX = body.x + body.width / 2, centerY = body.y + body.height / 2
    const dx = Math.abs(centerX - target.x - target.width / 2), dy = Math.abs(centerY - target.y - target.height / 2)
    const scale = Math.abs(eye[1] - aim[1]) > 1 ? dy / Math.abs(eye[1] - aim[1])
      : Math.hypot(dx, dy) > 28 && Math.abs(eye[2] - aim[2]) > 1 ? dx / Math.abs(eye[2] - aim[2]) : 0
    const radius = 17 * scale, buttonRadius = Math.max(body.width, body.height) / 2
    for (const factor of [.75, .85, .94]) {
      if (radius * factor <= buttonRadius + 1) continue
      for (let step = 0; step < 16; step++) {
        const angle = step * Math.PI / 8, offset = radius * factor
        const x = centerX + Math.cos(angle) * offset, y = centerY + Math.sin(angle) * offset
        if (host.ownerDocument.elementFromPoint(x, y) === canvas) return { x, y }
      }
    }
  }, [eyeAfterDirectDrag, fixedTarget])
  assert.ok(rawBodyPoint, 'A visible camera-picking point exists outside the blue body overlay.')
  await dragUp(rawBodyPoint.x, rawBodyPoint.y)
  const eyeAfterCanvasDrag = await waitForChange('Position', eyeAfterDirectDrag, 'Y')
  assert.equal(await body.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(eyeAfterCanvasDrag.filter((_, index) => index !== 1), eyeAfterDirectDrag.filter((_, index) => index !== 1))
  assert.deepEqual(await read('Target'), fixedTarget)

  for (const axis of axes) {
    const prior = await read('Position'), index = axes.indexOf(axis)
    const handle = viewport.getByRole('button', { name: `move ${axis} axis`, exact: true })
    if (axis === 'Y') await dragY(handle)
    else await handle.press('ArrowRight')
    const moved = await waitForChange('Position', prior, axis)
    assert.deepEqual(moved.filter((_, i) => i !== index), prior.filter((_, i) => i !== index))
    assert.deepEqual(await read('Target'), fixedTarget)
  }
  const eye = await read('Position')
  await assertUnavailable('Scale')
  await selectTool('Rotate')
  for (const axis of axes) {
    const prior = await read('Target'), previousAim = aim(eye, prior)
    await viewport.getByRole('button', { name: `rotate ${axis} axis`, exact: true }).press('ArrowRight')
    const moved = await waitForChange('Target', prior), nextAim = aim(eye, moved)
    assert.deepEqual(await read('Position'), eye)
    assert.ok(Math.abs(Math.hypot(...nextAim) - Math.hypot(...previousAim)) < .001)
    assert.ok(rotatedAim(previousAim, axis).every((coordinate, index) => Math.abs(coordinate - nextAim[index]) < .001),
      `Camera target follows the body’s ${axis}-axis rotation with its position fixed.`)
  }

  await mode.selectOption('free')
  await target.waitFor({ state: 'hidden' })
  await cameraTargetRow.waitFor({ state: 'hidden' })
  const yaw = camera.getByRole('textbox', { name: 'Yaw (deg)', exact: true })
  await enterNumber(yaw, 25)
  assert.deepEqual(await read('Position'), eye)
  await selectTool('Rotate')
  const rotate = viewport.getByRole('button', { name: 'rotate Y axis', exact: true })
  await rotate.press('ArrowRight')
  await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Yaw (deg)"]')?.value) !== 25, undefined, { timeout: 4000 })
  assert.deepEqual(await read('Position'), eye)
  await mode.selectOption('target')
  await showExplorerTarget('Camera 1')
  await cameraTargetRow.click()
  await viewport.getByRole('button', { name: 'Camera target', exact: true, pressed: true }).waitFor()
  const treeTargetBefore = await read('Target')
  await targetAxis('X').press('ArrowRight')
  const treeTargetAfter = await waitForChange('Target', treeTargetBefore, 'X')
  assert.deepEqual(await read('Position'), eye)
  await cameraRow.click()
  await viewport.getByRole('button', { name: 'Move camera in view', exact: true, pressed: true }).waitFor()
  await selectTool('Move')
  await viewport.getByRole('button', { name: 'move X axis', exact: true }).press('ArrowRight')
  await waitForChange('Position', eye, 'X')
  assert.deepEqual(await read('Target'), treeTargetAfter)
  await mode.selectOption('free')
  await cameraTargetRow.waitFor({ state: 'hidden' })
  await chooseView('Perspective')

  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  await openModelWorkspace(workspace, 'Animation')
  await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: 'Add light', exact: true }).click()
  await page.getByRole('button', { name: /^point$/i }).click()
  const light = page.getByRole('region', { name: 'light properties', exact: true })
  assert.equal(await light.getByRole('combobox', { name: 'Light type', exact: true }).inputValue(), 'point')
  await viewport.getByRole('button', { name: 'Move light in view', exact: true }).waitFor()
  await viewport.getByRole('button', { name: 'Light target', exact: true }).waitFor()
  const lightTargetRow = await showExplorerTarget('Point Light')
  await selectTool('Move')
  const fixedLightTarget = await read('Target', light)
  for (const [index, axis] of axes.entries()) {
    const prior = await read('Position', light)
    await viewport.getByRole('button', { name: `move ${axis} axis`, exact: true }).press('ArrowRight')
    const moved = await waitForChange('Position', prior, axis, light)
    assert.deepEqual(moved.filter((_, i) => i !== index), prior.filter((_, i) => i !== index))
    assert.deepEqual(await read('Target', light), fixedLightTarget)
  }
  const lightEye = await read('Position', light)
  await chooseView('Right')
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
  await page.mouse.wheel(0, 950)
  await lightTargetRow.click()
  await viewport.getByRole('button', { name: 'Light target', exact: true, pressed: true }).waitFor()
  await assertUnavailable('Rotate')
  await assertUnavailable('Scale')
  await selectTool('Move')
  for (const [index, axis] of axes.entries()) {
    const prior = await read('Target', light)
    const handle = viewport.getByRole('button', { name: `move light target ${axis} axis`, exact: true })
    if (axis === 'Y') await dragY(handle)
    else await handle.press('ArrowRight')
    const moved = await waitForChange('Target', prior, axis, light)
    assert.deepEqual(moved.filter((_, i) => i !== index), prior.filter((_, i) => i !== index))
    assert.deepEqual(await read('Position', light), lightEye)
  }
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await explorerRow('Point Light').click()
  await viewport.getByRole('button', { name: 'Move light in view', exact: true, pressed: true }).waitFor()
  const priorLightTarget = await read('Target', light)
  await viewport.getByRole('button', { name: 'move X axis', exact: true }).press('ArrowRight')
  const lightPivot = await waitForChange('Position', lightEye, 'X', light)
  assert.deepEqual(await read('Target', light), priorLightTarget)
  await assertUnavailable('Scale')
  await selectTool('Rotate')
  const previousLightAim = aim(lightPivot, priorLightTarget)
  await viewport.getByRole('button', { name: 'rotate Y axis', exact: true }).press('ArrowRight')
  const movedLightTarget = await waitForChange('Target', priorLightTarget, undefined, light), nextLightAim = aim(lightPivot, movedLightTarget)
  assert.deepEqual(await read('Position', light), lightPivot)
  assert.ok(Math.abs(Math.hypot(...nextLightAim) - Math.hypot(...previousLightAim)) < .001)
  assert.ok(rotatedAim(previousLightAim, 'Y').every((coordinate, index) => Math.abs(coordinate - nextLightAim[index]) < .001))
  await chooseView('Perspective')
}

/** Verify standalone scene creation without adding a 2D layer, and the Render workspace. */
/** Check the same native mesh session across the wide dock and compact panels. */
async function exerciseModelingDesign(application, page, viewport, profile, screenshot) {
  await resizeWindow(application, page, 1440, 900)
  const mode = viewport.getByRole('combobox', { name: 'Modeling mode' })
  const vertex = viewport.getByRole('button', { name: 'Vertex', exact: true })
  const face = viewport.getByRole('button', { name: 'Face', exact: true })
  const canvas = viewport.locator('canvas')
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await mode.selectOption('mesh')
  assert.equal(await vertex.getAttribute('aria-pressed'), 'true')
  await face.click()
  const { width, height } = await canvas.boundingBox()
  await canvas.click({ position: { x: width / 2, y: height / 2 } })
  const mesh = page.getByRole('region', { name: 'Mesh selection', exact: true })
  await mesh.getByText('1 face selected', { exact: true }).waitFor()
  await face.click()
  await mesh.getByText('1 face selected', { exact: true }).waitFor()
  assert.equal(await mesh.getByRole('button', { name: 'Dissolve edge', exact: true }).count(), 0)
  const extrude = mesh.getByRole('button', { name: 'Extrude face', exact: true })
  const editTab = page.getByRole('tab', { name: 'Edit Mesh', exact: true })
  const modifiersTab = page.getByRole('tab', { name: 'Modifiers', exact: true })
  await extrude.click()
  await mesh.getByRole('button', { name: 'Commit Extrude', exact: true }).waitFor()
  assert.ok(await mode.isDisabled())
  assert.equal(await modifiersTab.getAttribute('aria-disabled'), 'true')
  await page.keyboard.press('Escape')
  await extrude.waitFor()
  await editTab.press('ArrowRight')
  await page.getByRole('region', { name: 'Modifier stack', exact: true }).waitFor()
  assert.equal(await modifiersTab.getAttribute('aria-selected'), 'true')
  await modifiersTab.press('ArrowLeft')
  await mesh.getByText('1 face selected', { exact: true }).waitFor()
  const assignment = mesh.getByLabel('Current face material', { exact: true })
  const pickMaterial = mesh.getByRole('combobox', { name: 'Assign face material', exact: true })
  await mesh.getByRole('button', { name: 'New face material', exact: true }).click()
  await assignment.filter({ hasText: /^Face Material 1$/ }).waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await assignment.filter({ hasText: /^Object surface$/ }).waitFor()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await assignment.filter({ hasText: /^Face Material 1$/ }).waitFor()
  await pickMaterial.selectOption({ label: 'Object surface' })
  await assignment.filter({ hasText: /^Object surface$/ }).waitFor()
  await pickMaterial.selectOption({ label: 'Face Material 1' })
  await assignment.filter({ hasText: /^Face Material 1$/ }).waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-modeling-wide.png') })

  await resizeWindow(application, page, 820, 560)
  const panels = page.getByRole('tablist', { name: '3D panels', exact: true })
  const viewTab = panels.getByRole('tab', { name: '3D Viewport', exact: true })
  await viewTab.waitFor()
  assert.deepEqual(await panels.getByRole('tab').allTextContents(), ['3D Viewport', 'Scene Explorer', 'Inspector'])
  await viewTab.click()
  assert.equal(await viewTab.getAttribute('aria-selected'), 'true')
  assert.equal(await face.getAttribute('aria-pressed'), 'true')
  assert.equal(await viewport.getByLabel('Active object').textContent(), 'Box')
  assert.equal(await page.getByRole('combobox', { name: '3D workspace', exact: true }).inputValue(), 'modeling')
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-modeling-compact.png') })

  await viewTab.press('ArrowRight')
  const explorer = panels.getByRole('tab', { name: 'Scene Explorer', exact: true })
  assert.equal(await explorer.getAttribute('aria-selected'), 'true')
  await page.getByRole('treeitem', { name: 'Box', exact: true }).waitFor()
  await explorer.press('ArrowRight')
  await mesh.getByText('1 face selected', { exact: true }).waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-modeling-compact-inspector.png') })
  await panels.getByRole('tab', { name: 'Inspector', exact: true }).press('Home')
  assert.equal(await viewTab.getAttribute('aria-selected'), 'true')
  await resizeWindow(application, page, 1440, 900)
  await mode.selectOption('object')
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-face-material-wide.png') })
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  await openSceneExport(page)
  const glb = await saveModelGlb(application, page, join(profile, 'face-materials.glb'))
  const box = glb.meshes[glb.nodes.find(node => node.name === 'Box').mesh]
  const accent = box.primitives.filter(primitive => glb.materials[primitive.material]?.name === 'Face Material 1')
  assert.equal(accent.length, 1)
  assert.equal(glb.accessors[accent[0].indices].count, 6, 'Only the chosen quad reaches the face material GLB primitive.')
  assert.equal(box.primitives.reduce((sum, primitive) => sum + glb.accessors[primitive.indices].count, 0), 36)
  await workspace.getByRole('button', { name: 'Modeling', exact: true }).click()
}

async function exerciseModes(application, page, profile, screenshot) {
  const nav = page.getByRole('navigation', { name: 'Editor mode' })
  const mode = name => nav.getByRole('button', { name, exact: true })
  assert.equal(await mode('2D Graphics & Animation').getAttribute('aria-pressed'), 'true')

  await mode('3D Modeling & Animation').click()
  await createNamedScene(page, 'Studio opener')
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  await workspace.getByRole('button', { name: 'Modeling', exact: true }).waitFor()
  assert.ok(await mode('2D Graphics & Animation').isDisabled())
  const firstViewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await chooseCommand(page, 'Create', 'Add 3D object…')
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).click()
  await page.getByRole('button', { name: 'Add box', exact: true }).click()
  await finishNumericPrimitive(page)
  await exerciseModelingDesign(application, page, firstViewport, profile, screenshot)
  await page.getByRole('button', { name: 'Add 3D object' }).click()
  await page.getByRole('button', { name: 'Add camera', exact: true }).click()
  await page.getByRole('button', { name: /^perspective$/i }).click()
  await resizeWindow(application, page, 1440, 900)
  await exerciseSceneCameraLights(page, firstViewport, screenshot)
  await page.getByRole('treeitem', { name: 'Box', exact: true }).click()
  await exerciseViewportLayout(page, screenshot)
  await workspace.getByRole('button', { name: 'Render', exact: true }).click()
  const render = page.getByRole('region', { name: 'Chorono Render settings' })
  assert.notEqual(await render.getByRole('combobox', { name: 'Render camera' }).inputValue(), '')
  const renderWindowMenu = commandMenu(page, 'Window')
  await renderWindowMenu.trigger.click()
  await renderWindowMenu.menu.waitFor()
  assert.equal(await renderWindowMenu.menu.getByText('Open Properties in Window', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await render.waitFor()
  if (screenshot) await page.screenshot({ path: join(root, 'build/desktop/3d-render-smoke.png') })
  await resizeWindow(application, page, 820, 560)
  await page.getByRole('tab', { name: 'Properties', exact: true }).click()
  await render.waitFor()
  await page.getByRole('tab', { name: 'Render View', exact: true }).click()
  const renderView = page.getByRole('group', { name: 'Render view', exact: true }).locator('..')
  await renderView.getByRole('button', { name: 'Scene View', exact: true, pressed: true }).waitFor()
  await renderView.getByRole('img', { name: 'Render safe frame', exact: true }).first().waitFor()
  await workspace.getByRole('combobox', { name: '3D workspace' }).selectOption('modeling')
  await page.getByRole('tab', { name: '3D Viewport', exact: true }).click()
  const settings = firstViewport.getByRole('button', { name: 'Viewport settings', exact: true })
  const settingsPanel = await openViewportSettings(firstViewport)
  assert.ok((await settingsPanel.boundingBox()).y > (await settings.boundingBox()).y)
  if (screenshot) await page.screenshot({ path: join(root, 'build/desktop/3d-compact-smoke.png') })
  await page.keyboard.press('Escape')
  assert.equal(await settings.evaluate(element => element === document.activeElement), true)
  await resizeWindow(application, page, 1440, 900)
  await workspace.getByRole('button', { name: 'Modeling', exact: true }).click()
  const restoredLight = page.getByRole('region', { name: '3D viewport 4', exact: true }).getByText('Point Light', { exact: true })
  await restoredLight.waitFor()
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await createNamedScene(page, 'Orbit study')
  await workspace.getByRole('button', { name: 'Modeling', exact: true }).waitFor()
  assert.equal(await page.getByRole('treeitem', { name: 'Box', exact: true }).count(), 0)
  await chooseCommand(page, 'Create', 'Add 3D object…')
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).press('ArrowDown')
  await page.getByRole('button', { name: 'Add sphere', exact: true }).click()
  await finishNumericPrimitive(page)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scenes = page.getByRole('list', { name: 'Project 3D scenes' })
  const tree = page.getByRole('region', { name: 'Project tree' })
  const original = tree.getByRole('button', { name: 'Studio opener', exact: true })
  const sceneId = await original.getAttribute('data-project-scene')
  await original.press('F2')
  const nameDialog = page.getByRole('dialog', { name: 'Rename 3D scene' })
  const nameField = nameDialog.getByRole('textbox', { name: 'Scene name' })
  const rename = nameDialog.getByRole('button', { name: 'Rename scene', exact: true })
  await nameField.fill('ORBIT STUDY')
  await rename.click()
  await nameDialog.getByRole('alert').filter({ hasText: 'already uses this name' }).waitFor()
  await nameField.fill('Stüdyo')
  await rename.click()
  await nameDialog.waitFor({ state: 'hidden' })
  const renamed = tree.getByRole('button', { name: 'Stüdyo', exact: true })
  assert.equal(await renamed.getAttribute('data-project-scene'), sceneId)
  const sceneNames = await scenes.locator('li > button.desktop-viewport-open').evaluateAll(buttons =>
    buttons.map(button => button.getAttribute('aria-label')))
  assert.deepEqual(sceneNames, ['Stüdyo', 'Orbit study'])
  assert.equal(await page.getByRole('list', { name: '2D composition models' }).count(), 0)
  await tree.getByRole('button', { name: 'Expand Stüdyo', exact: true }).click()
  await tree.locator('[data-project-model-group="models"]').waitFor()
  if (screenshot) await page.screenshot({ path: join(root, 'build/desktop/3d-scenes-smoke.png') })

  await mode('2D Graphics & Animation').click()
  await openGraphicsCanvas(page)
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  await page.getByRole('region', { name: 'Project tree' }).getByRole('button', { name: 'Stüdyo', exact: true }).dblclick()
  await page.getByRole('treeitem', { name: 'Box', exact: true }).waitFor()
  await restoredLight.waitFor()
  await page.getByRole('treeitem', { name: 'Camera 1', exact: true }).click()
  assert.equal(await page.getByRole('combobox', { name: 'Camera mode' }).inputValue(), 'free')
  await page.getByRole('treeitem', { name: 'Area Light', exact: true }).click()
  assert.equal(Number(await page.getByRole('textbox', { name: 'Spread (deg)' }).inputValue()), 68)
  assert.equal(await mode('3D Modeling & Animation').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByRole('treeitem', { name: 'Sphere', exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()

  const [modelPicker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await modelPicker.setFiles(join(root, 'examples/3d/chorono-robot.glb'))
  await workspace.getByRole('button', { name: 'Modeling', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await scenes.getByRole('button', { name: 'chorono-robot', exact: true }).waitFor()
  assert.equal(await page.getByRole('list', { name: '2D composition models' }).count(), 0)
  await chooseCommand(page, 'Edit', 'Undo')
  await scenes.getByRole('button', { name: 'chorono-robot', exact: true }).waitFor({ state: 'hidden' })
  await mode('2D Graphics & Animation').click()
  await openGraphicsCanvas(page)
  await page.getByTestId('editor-toolbar').waitFor()
}

/** Exercise the live Skeleton inspector, real projected loops and saved native FK state. */
async function exerciseSkeletonLoops(application, page, profile, screenshot) {
  await resizeWindow(application, page, 1440, 900)
  const mode3d = page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling & Animation', exact: true })
  await mode3d.click()
  await createNamedScene(page, 'Skeleton Loops')
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Skeleton Loops', exact: true })
  const nav = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const tasks = page.getByRole('group', { name: 'Rig task', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const rig = page.getByRole('region', { name: 'Native rig', exact: true })
  const button = name => rig.getByRole('button', { name, exact: true })
  const choose = name => tasks.getByText(name, { exact: true }).click()
  await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).press('ArrowDown')
  await page.getByRole('button', { name: 'Add sphere', exact: true }).click()
  await finishNumericPrimitive(page)
  await openModelWorkspace(nav, 'IK / Rig')
  await choose('Skeleton')
  const pickers = viewport.locator('svg[aria-hidden="true"] line[stroke-width="1.5"]')
  const canvas = viewport.getByLabel('3D model view')
  const host = canvas.locator('..')
  await host.press('u')
  await host.press('f')
  await host.press('z')
  await button('Chain from Loops').press('Space')
  await pickers.first().waitFor()
  // Pick genuine projected latitude edges on the front of the sphere.
  const levels = await pickers.evaluateAll(lines => {
    const rows = new Map()
    for (const line of lines) {
      const values = ['x1', 'y1', 'x2', 'y2'].map(key => Number(line.getAttribute(key)))
      const [x1, y1, x2, y2] = values
      if (Math.abs(y1 - y2) > .001 || Math.abs(x1 - x2) < 12) continue
      const key = Math.round(y1 * 100) / 100, width = Math.abs(x1 - x2)
      if (width > (rows.get(key)?.width ?? 0)) rows.set(key, { x: (x1 + x2) / 2, y: y1, width })
    }
    return [...rows.values()].sort((a, b) => a.y - b.y)
  })
  assert.ok(levels.length >= 7, JSON.stringify(levels))
  const rect = await canvas.boundingBox()
  for (const i of [2, Math.floor(levels.length / 2), levels.length - 3]) {
    const { x, y } = levels[i]
    await page.mouse.click(rect.x + x, rect.y + y)
  }
  const preview = viewport.getByRole('img', { name: 'Projected bone chain preview' })
  await preview.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-skeleton-loop-preview.png'), animations: 'disabled' })
  assert.equal(await viewport.locator('[data-rig-joint]').count(), 4)
  const tree = page.getByRole('region', { name: 'Rig skeleton', exact: true })
  const upper = tree.getByRole('button', { name: 'Upper Arm', exact: true })
  await host.press('Escape')
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await upper.count(), 0)

  await resizeWindow(application, page, 820, 560)
  await page.getByRole('tab', { name: 'Inspector', exact: true }).click()
  await button('Chain from Loops').press('Space')
  for (const [slot, index] of [['shoulder', 3], ['elbow', 8], ['wrist', 13]]) {
    const select = rig.getByRole('combobox', { name: `Choose ${slot} loop` })
    await select.focus()
    assert.equal(await select.evaluate(element => document.activeElement === element), true)
    await select.selectOption({ index })
  }
  await button('Add Bone Chain').waitFor()
  assert.equal(await button('Add Bone Chain').isEnabled(), true)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-skeleton-loop-compact.png'), animations: 'disabled' })
  await button('Add Bone Chain').press('Space')
  await resizeWindow(application, page, 1280, 800)
  await upper.waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await upper.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await upper.waitFor()
  await upper.click()
  await button('Add Branch Helpers').click()
  const forearm = viewport.getByRole('button', { name: 'Select Forearm FK helper', exact: true })
  await forearm.waitFor()
  await choose('Skin')
  await button('Auto distance weights').click()
  await button('Commit rig').click()
  const influence = rig.getByRole('combobox', { name: 'Native active bone', exact: true })
  await influence.selectOption({ label: 'Forearm' })
  const forearmId = await influence.inputValue()
  const testTail = viewport.locator(`[data-rig-joint="${forearmId}:tail"]`)
  const restX = Number(await testTail.getAttribute('cx'))
  await button('Bend active bone').click()
  await page.waitForFunction(({ id, rest }) => {
    const point = document.querySelector(`[data-rig-joint="${id}:tail"]`)
    return point && Math.abs(Number(point.getAttribute('cx')) - rest) > 2
  }, { id: forearmId, rest: restX })
  await rig.getByRole('status').filter({ hasText: 'Testing Forearm' }).waitFor()
  assert.equal(await rig.getByRole('slider', { name: 'Test bend angle slider' }).inputValue(), '90')

  // Click the projected, deformed vertex while a different bone is the brush
  // influence to verify the test remains on the original joint.
  await influence.selectOption({ label: 'Upper Arm' })
  const brushBoneId = await influence.inputValue()
  await button('Weight Paint').click()
  await rig.getByRole('combobox', { name: 'Weight paint operation' }).selectOption('replace')
  await rig.getByRole('combobox', { name: 'Weight paint falloff' }).selectOption('0')
  await enterNumber(rig.getByRole('textbox', { name: 'Brush radius (px)', exact: true }), 8)
  const brushWeight = rig.getByRole('textbox', { name: 'Target weight (%)', exact: true })
  await brushWeight.fill('25')
  await brushWeight.press('Tab')
  const markers = viewport.locator('[data-weight-vertex]')
  await markers.first().waitFor()
  const mark = await markers.evaluateAll(elements => elements.map(element => ({
    id: element.getAttribute('data-weight-vertex'),
    weight: Number(element.getAttribute('data-weight')),
    x: Number(element.getAttribute('cx')), y: Number(element.getAttribute('cy')),
    width: element.ownerSVGElement.viewBox.baseVal.width,
    height: element.ownerSVGElement.viewBox.baseVal.height,
  })).filter(item => item.x > 12 && item.x < item.width - 145
    && item.y > 50 && item.y < item.height - 40 && Math.abs(item.weight - .25) > .05)
    .sort((a, b) => Math.abs(a.weight - .25) - Math.abs(b.weight - .25))[0])
  assert.ok(mark, 'No suitable visible deformed source vertex for the bend test.')
  const paintRect = await canvas.boundingBox()
  await page.mouse.click(paintRect.x + mark.x, paintRect.y + mark.y)
  const edited = viewport.locator(`[data-weight-vertex="${mark.id}"]`)
  const expected = .25
  await page.waitForFunction(({ id, value }) => {
    const point = document.querySelector(`[data-weight-vertex="${id}"]`)
    return point && Math.abs(Number(point.getAttribute('data-weight')) - value) < 1e-6
  }, { id: mark.id, value: expected })
  assert.ok(Math.abs(Number(await edited.getAttribute('data-weight')) - expected) < 1e-6)
  await rig.getByRole('status').filter({ hasText: 'Testing Forearm' }).waitFor()
  await button('End bend test').click()
  await page.waitForFunction(({ id, rest }) => {
    const point = document.querySelector(`[data-rig-joint="${id}:tail"]`)
    return point && Math.abs(Number(point.getAttribute('cx')) - rest) < 1e-6
  }, { id: forearmId, rest: restX })
  await choose('Skeleton')
  await forearm.click()
  const slider = rig.getByRole('textbox', { name: 'FK Z (°)', exact: true })
  const tail = viewport.locator('[data-rig-joint$=":tail"]').last()
  const before = Number(await tail.getAttribute('cx'))
  await slider.fill('45')
  await slider.press('Tab')
  const commit = button('Commit rig')
  await commit.waitFor()
  assert.equal(await commit.isEnabled(), true, (await rig.getByRole('alert').allTextContents()).join(' · '))
  await commit.click()
  assert.ok(Math.abs(Number(await tail.getAttribute('cx')) - before) > 1)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-skeleton-fk-helpers.png'), animations: 'disabled' })
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const path = join(profile, 'skeleton-loops.chorono.json')
  const document = await saveProject(application, page, path)
  const saved = document.projectModelScenes.find(entry => entry.name === 'Skeleton Loops')
  const source = saved.model3d.modeling.objects[0].modifierStack.modifiers[0].settings.source
  assert.deepEqual(source.fkHelperBoneIds, source.bones.map(bone => bone.id))
  assert.equal(source.bones[1].poseDelta.rotation.z, 45)
  assert.equal(source.weights[mark.id].find(weight => weight.boneId === brushBoneId).weight, expected)
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(path)
  await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
  await mode3d.click()
  await scene.click()
  await page.getByRole('treeitem', { name: 'Sphere', exact: true }).click()
  await openModelWorkspace(nav, 'IK / Rig')
  await choose('Skeleton')
  await forearm.click()
  await page.waitForFunction(input => input.isConnected && input.value === '45', await slider.elementHandle())
  console.log('Skeleton loops: viewport and keyboard selection, cancellation, one Undo/Redo, FK pose and portable source verified.')
}

/** Import a skinned arm with actual anatomical cross-sections, then exercise
 * loop picks, draft history, editable persistence and current-pose export. */
async function exerciseImportedSkeletonLoops(application, page, profile, screenshot) {
  const asset = join(profile, 'Loop Rig Arm.glb')
  await writeFile(asset, armLoopGlb())
  await resizeWindow(application, page, 1440, 900)
  const mode3d = page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling & Animation', exact: true })
  await mode3d.click()
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(asset)
  const nav = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(nav, name)
  const tasks = page.getByRole('group', { name: 'Rig task', exact: true })
  const choose = name => tasks.getByText(name, { exact: true }).click()
  const mesh = page.getByRole('treeitem', { name: 'Left Arm', exact: true })
  const selectArm = async () => {
    await page.getByRole('searchbox', { name: 'Search 3D scene', exact: true }).fill('Left Arm')
    await mesh.click()
  }
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const inspector = page.getByRole('region', { name: 'Rig inspector', exact: true })
  const tree = page.getByRole('region', { name: 'Rig skeleton', exact: true })
  const upper = tree.getByRole('button', { name: 'Upper Arm', exact: true })
  const original = tree.getByRole('button', { name: 'Imported Elbow', exact: true })
  const button = name => inspector.getByRole('button', { name, exact: true })
  const canvas = viewport.getByLabel('3D model view')
  const host = canvas.locator('..')
  await selectArm()
  const notices = page.getByTitle('Dismiss', { exact: true })
  while (await notices.count()) await notices.first().click()
  await go('IK / Rig')
  await choose('Skeleton')
  await original.waitFor()
  await host.press('u')
  await host.press('f')
  await host.press('z')
  await button('Chain from Loops').press('Space')
  const candidates = viewport.locator('line[data-loop-edge]')
  await candidates.first().waitFor({ state: 'attached' })
  const rows = await candidates.evaluateAll(lines => {
    const byY = new Map()
    for (const line of lines) {
      const [x, y, endX, endY] = ['x1', 'y1', 'x2', 'y2'].map(name => Number(line.getAttribute(name)))
      const width = Math.abs(x - endX)
      if (Math.abs(y - endY) > .001 || width < 2) continue
      const key = Math.round(y * 100) / 100
      if (width > (byY.get(key)?.width ?? 0)) byY.set(key, { x: (x + endX) / 2, y, width })
    }
    return [...byY.values()].sort((a, b) => a.y - b.y)
  })
  const rect = await canvas.boundingBox()
  for (const [slot, y] of [['shoulder', '0.345'], ['elbow', '0.045'], ['wrist', '-0.280']]) {
    const options = await inspector.getByRole('combobox', { name: `Choose ${slot} loop` }).locator('option').allTextContents()
    assert.equal(options.length - 1, rows.length)
    const index = options.findIndex(option => option.split(', ')[1] === y) - 1
    assert.ok(index >= 0, JSON.stringify(options))
    await page.mouse.click(rect.x + rows[index].x, rect.y + rows[index].y)
  }
  const preview = viewport.getByRole('img', { name: 'Projected bone chain preview' })
  await preview.waitFor()
  assert.equal(await upper.count(), 0)
  const draft = viewport.locator('[data-rig-joint^="bone_"]')
  assert.equal(await draft.count(), 4)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-imported-arm-loop-preview.png'), animations: 'disabled' })
  await button('Add Bone Chain').click()
  await upper.waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await upper.waitFor({ state: 'hidden' })
  await original.waitFor()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await upper.click()
  await button('Add Branch Helpers').click()
  const forearm = viewport.getByRole('button', { name: 'Select Forearm FK helper', exact: true })
  await forearm.click()
  const slider = inspector.getByRole('textbox', { name: 'FK Z (°)', exact: true })
  const tail = viewport.locator('[data-rig-joint^="bone_"][data-rig-joint$=":tail"]').last()
  const before = Number(await tail.getAttribute('cx'))
  await slider.fill('35')
  await slider.press('Tab')
  await button('Commit rig').click()
  assert.ok(Math.abs(Number(await tail.getAttribute('cx')) - before) > 1)
  await resizeWindow(application, page, 1280, 800)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-imported-arm-fk.png'), animations: 'disabled' })
  await openSceneExport(page)
  await page.getByText(/Loop FK is baked into the mesh/).waitFor()
  const glb = await saveModelGlb(application, page, join(profile, 'loop-arm-pose.glb'))
  assert.ok(glb.nodes.some(node => node.name === 'Left_Arm' && node.skin !== undefined)
    || glb.nodes.some(node => node.mesh !== undefined && node.skin !== undefined))
  assert.equal(glb.skins[0].joints.length, 2)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const docPath = join(profile, 'arm-loops.chorono.json')
  const document = await saveProject(application, page, docPath)
  const saved = document.projectModelScenes.find(entry => entry.name === 'Loop Rig Arm')
  const source = saved.model3d.content.instances.primary.meshSkins.n0.g0
  assert.deepEqual(source.fkHelperBoneIds, source.bones.map(bone => bone.id))
  assert.equal(source.bones[1].poseDelta.rotation.z, 35)
  assert.ok(Object.keys(source.weights).length > 100)
  const [reopen] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await reopen.setFiles(docPath)
  await page.getByText(`Loaded scene from ${basename(docPath)}`, { exact: true }).waitFor()
  await mode3d.click()
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Loop Rig Arm', exact: true }).click()
  await selectArm()
  await go('IK / Rig')
  await choose('Skeleton')
  await forearm.click()
  // The numeric field synchronizes its local text after the selected bone renders.
  await page.waitForFunction(input => input.isConnected && input.value === '35', await slider.elementHandle())
  await resizeWindow(application, page, 820, 560)
  await page.getByRole('tab', { name: 'Inspector', exact: true }).click()
  await slider.focus()
  assert.equal(await slider.evaluate(element => document.activeElement === element), true)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-imported-arm-compact.png'), animations: 'disabled' })
  console.log('Imported GLB arm: shoulder, elbow and wrist picks, one Undo/Redo, live FK, GLB export and portable reopen passed.')
}

/** Open the searchable Material Graph catalog without assuming its current disclosure state. */
async function openMaterialNodePicker(page) {
  const picker = page.getByRole('region', { name: 'Material node library', exact: true })
  if (!(await picker.isVisible())) {
    const graph = page.getByRole('region', { name: 'Material graph', exact: true })
    await graph.getByRole('button', { name: 'Add Node', exact: true }).click()
  }
  await picker.waitFor()
  return picker
}

/** Add a node using the same catalog as a normal editor session. */
async function addMaterialGraphNode(page, name) {
  const picker = await openMaterialNodePicker(page)
  await picker.getByRole('button', { name: `Add ${name}`, exact: true }).click()
}

/** Verify clicked cables and backward insertion through the packaged canvas and its draft history. */
async function exerciseMaterialGraphPointerActions(graph) {
  const page = graph.page(), viewport = graph.getByRole('region', { name: 'Node connections', exact: true })
  const fit = viewport.getByRole('button', { name: 'Fit graph nodes', exact: true })
  const output = viewport.getByRole('button', { name: 'Material Output', exact: true })
  const undo = () => page.getByRole('button', { name: 'Undo', exact: true }).click()
  await fit.click()
  const blank = await viewport.evaluate(element => {
    const r = element.getBoundingClientRect()
    for (const u of [.18, .32, .46, .6, .72]) for (const v of [.32, .48, .64, .8]) {
      const x = r.x + r.width * u, y = r.y + r.height * v
      const hit = document.elementFromPoint(x, y)
      if (hit && element.contains(hit) && !hit.closest('article,[data-wire-hit],[data-graph-control]')) return { x, y }
    }
  })
  assert.ok(blank, 'The material canvas has a free insertion point.')
  const input = viewport.getByRole('button', { name: 'Input Base Color Map on Material Output', exact: true })
  const bounds = await input.boundingBox()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(blank.x, blank.y, { steps: 7 })
  await graph.locator('[data-wire-preview]').waitFor()
  await page.mouse.up()
  const menu = page.getByRole('menu', { name: 'Material graph actions', exact: true })
  await menu.getByRole('menuitem', { name: 'Add Checker', exact: true }).click()
  const checker = viewport.getByRole('button', { name: 'Checker 1', exact: true })
  await checker.waitFor()
  assert.equal(await input.getAttribute('data-linked'), 'true')
  await undo()
  await checker.waitFor({ state: 'hidden' })
  assert.equal(await input.getAttribute('data-linked'), 'true', 'Undo restores the previous cable and removes the inserted node.')

  const path = viewport.locator('[data-link="in:output.map"]')
  const wirePoint = await path.evaluate(cable => {
    for (const f of [.5, .35, .65, .2, .8]) {
      const { x, y } = cable.getPointAtLength(cable.getTotalLength() * f).matrixTransform(cable.getScreenCTM())
      if (document.elementFromPoint(x, y)?.dataset.wireHit === cable.dataset.link) return { x, y }
    }
  })
  assert.ok(wirePoint, 'The visible cable has a clickable stroke.')
  await page.mouse.click(wirePoint.x, wirePoint.y)
  assert.equal(await path.getAttribute('data-selected'), 'true')
  await page.mouse.click(wirePoint.x, wirePoint.y)
  await path.waitFor({ state: 'hidden' })
  await undo()
  await path.waitFor()

  /** Read the card origin in saved graph coordinates, independently of camera changes. */
  const outputOrigin = () => output.locator('xpath=ancestor::article').evaluate(element => {
    const css = getComputedStyle(element).transform
    const position = new DOMMatrix(css === 'none' ? undefined : css)
    return { x: element.offsetLeft + position.e, y: element.offsetTop + position.f }
  })
  const anchored = await outputOrigin()
  await output.press('ArrowLeft')
  assert.deepEqual(await outputOrigin(), anchored)
  await graph.getByRole('button', { name: 'Auto Layout', exact: true }).click()
  assert.deepEqual(await outputOrigin(), anchored)
  await path.waitFor()
  await undo()

  await fit.click()
  const zoom = viewport.getByRole('button', { name: 'Reset graph zoom', exact: true })
  const scale = Number.parseInt(await zoom.textContent(), 10)
  const zoomRect = await zoom.boundingBox()
  await output.dblclick()
  assert.ok(Number.parseInt(await zoom.textContent(), 10) > scale)
  const zoomedRect = await zoom.boundingBox()
  assert.deepEqual([zoomedRect.x, zoomedRect.y], [zoomRect.x, zoomRect.y], 'Zoom controls remain fixed over the lower-left canvas.')
  await fit.click()

  await addMaterialGraphNode(page, 'Checker')
  await fit.click()
  await checker.press('Backspace')
  await checker.waitFor({ state: 'hidden' })
  await undo()
  await checker.waitFor()
  await viewport.getByRole('button', { name: 'Remove Checker 1', exact: true }).click()
  await checker.waitFor({ state: 'hidden' })
}

/** Exercise active 3D design workspaces on a textured and rigged model.
 * Each compact capture uses the task panel that best shows its controls. */
async function exerciseProductionDesigns(application, page, profile, screenshot) {
  const file = join(profile, 'Assembly study.gltf')
  await writeFile(file, workspaceFixture(await readFile(join(root, 'examples/3d/chorono-robot.glb'))))
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(file)
  const nav = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(nav, name)
  await nav.getByRole('button', { name: 'Modeling', exact: true }).waitFor()
  const imports = page.getByRole('alert').filter({ hasText: 'Imported ' }).getByTitle('Dismiss')
  await imports.evaluateAll(buttons => buttons.forEach(button => button.click()))
  assert.deepEqual(await nav.locator(':scope > button').allTextContents(),
    ['Modeling', 'UVW Map', 'Material', 'IK / Rig', 'Animation', 'Simulation', 'Render', 'Export'])
  const pickChest = async () => {
    await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill('Body / blue chest')
    await page.getByRole('treeitem', { name: 'Body / blue chest', exact: true }).click()
  }
  await pickChest()
  /** Show the same selected model across a desktop resize and dock change. */
  const capture = async (id, panel, requireTask) => {
    await requireTask()
    if (screenshot) await page.screenshot({ path: join(desktopOutput, `3d-${id}-wide.png`), animations: 'disabled' })
    await resizeWindow(application, page, 820, 560)
    const tabs = page.getByRole('tablist', { name: '3D panels', exact: true })
    await tabs.getByRole('tab', { name: panel, exact: true }).click()
    await requireTask()
    if (screenshot) await page.screenshot({ path: join(desktopOutput, `3d-${id}-compact.png`), animations: 'disabled' })
    await resizeWindow(application, page, 1440, 900)
  }

  await go('UV Layout')
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  await capture('uv', 'UV Layout', () => atlas.getByRole('img', { name: 'Source UV outlines', exact: true }).waitFor())

  await go('Texture Edit')
  const image = page.getByRole('region', { name: 'Texture preview', exact: true })
  await page.getByRole('heading', { name: 'Material Inputs', exact: true }).waitFor()
  await capture('texture', 'Texture Preview', () => image.getByText('64 × 64 px', { exact: true }).waitFor())

  await go('Modeling')
  await openModelMaterial(page)
  const slots = page.getByRole('region', { name: 'Material slots', exact: true })
  await slots.getByRole('button', { name: 'Material 0', exact: true }).click()
  const material = page.getByRole('region', { name: 'PBR material', exact: true })
  const library = page.getByRole('region', { name: 'Material node library', exact: true })
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const materialViewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  /** Both task surfaces should be laid out on the same row with space between them. */
  const assertMaterialPair = async () => {
    await materialViewport.waitFor(); await graph.waitFor()
    const [preview, editor] = await Promise.all([materialViewport.boundingBox(), graph.boundingBox()])
    assert.ok(preview.width > 0 && editor.width > 0 && preview.x + preview.width < editor.x)
    assert.ok(Math.abs(preview.y - editor.y) < 3)
  }
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  const fitGraph = graph.getByRole('button', { name: 'Fit graph nodes', exact: true })
  const graphSurface = connections.locator('[data-graph-canvas]')
  const settings = page.getByRole('complementary', { name: 'Material node settings', exact: true })
  const outputCard = connections.getByRole('article', { name: 'Material Output', exact: true })
  const mixedSwatch = outputCard.locator('output').filter({ hasText: /^#bc00bc$/ })
  await connections.getByRole('button', { name: 'Material Output', exact: true }).click()
  await material.getByRole('combobox', { name: 'Base color texture', exact: true }).waitFor()
  const imageNode = connections.getByRole('button', { name: 'Image Texture · Base color', exact: true })
  await imageNode.click()
  const materialCanvas = await materialViewport.locator('canvas').elementHandle()
  const beforeDisconnect = await materialCanvas.evaluate(canvas => canvas.toDataURL())
  await settings.getByRole('button', { name: 'Disconnect image', exact: true }).click()
  await imageNode.waitFor({ state: 'hidden' })
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas: materialCanvas, before: beforeDisconnect })
  await openMaterialNodePicker(page)
  await library.getByText('Image Texture', { exact: true }).click()
  await library.getByRole('combobox', { name: 'Base color texture', exact: true }).selectOption({ label: 'Azure Grid' })
  const withoutImage = await materialCanvas.evaluate(canvas => canvas.toDataURL())
  await library.getByRole('button', { name: 'Connect image', exact: true }).click()
  await imageNode.waitFor()
  assert.equal(await imageNode.getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas: materialCanvas, before: withoutImage })
  await openMaterialNodePicker(page)
  const addColor = library.getByRole('button', { name: 'Add Color', exact: true })
  await library.getByRole('searchbox', { name: 'Search material nodes', exact: true }).fill('one color output')
  await addColor.press('Enter')
  await settings.getByLabel('Color value', { exact: true }).fill('#ff0000')
  await addMaterialGraphNode(page, 'Color')
  await settings.getByLabel('Color value', { exact: true }).fill('#0000ff')
  await addMaterialGraphNode(page, 'Mix Color')
  await fitGraph.click()
  const port = name => connections.getByRole('button', { name, exact: true })
  const colorCard = connections.getByRole('article', { name: 'Color 1', exact: true })
  assert.equal(await colorCard.getByRole('button', { name: /^Input / }).count(), 0)
  assert.equal(await colorCard.getByRole('button', { name: /^Output / }).count(), 1)
  await port('Output Color on Color 1').press('Enter')
  await port('Input Color 1 on Mix Color 1').press('Enter')
  await port('Output Color on Color 1').click()
  await port('Input Specular on Material Output').click()
  await graph.getByRole('status').getByText('Use compatible ports and avoid loops.').waitFor()
  await port('Output Color on Mix Color 1').click()
  await port('Input Base Color on Material Output').click()
  const beforeMix = await materialCanvas.evaluate(canvas => canvas.toDataURL())
  await dragMaterialGraphWire(graph, port('Output Color on Color 2'), port('Input Color 2 on Mix Color 1'))
  await mixedSwatch.waitFor()
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas: materialCanvas, before: beforeMix })
  await chooseCommand(page, 'Edit', 'Undo')
  assert.notEqual(await outputCard.locator('output').textContent(), '#bc00bc')
  await port('Output Color on Color 2').click()
  await port('Input Color 2 on Mix Color 1').click()
  await mixedSwatch.waitFor()
  await addMaterialGraphNode(page, 'Specular')
  await enterNumber(settings.getByRole('textbox', { name: 'Value', exact: true }), .35)
  await fitGraph.click()
  await port('Output Value on Specular 1').click()
  await port('Input Specular on Material Output').click()
  await connections.getByRole('button', { name: 'Material Output', exact: true }).click()
  assert.equal(await port('Input Specular on Material Output').getAttribute('data-linked'), 'true')
  assert.equal(await graph.locator('path[data-link="in:output.color"]').count(), 1)
  const mixed = await outputCard.locator('output').textContent()
  await fitGraph.click()
  const mixCard = connections.getByRole('article', { name: 'Mix Color 1', exact: true })
  const mixHeader = mixCard.getByRole('button', { name: 'Mix Color 1', exact: true })
  const colorCable = connections.locator('path[data-link="in:output.color"]')
  /** Inspect a card's graph coordinates independently of the viewport camera scale. */
  const nodePosition = node => node.evaluate(element => {
    const transform = new DOMMatrix(getComputedStyle(element).transform === 'none' ? undefined : getComputedStyle(element).transform)
    return { x: element.offsetLeft + transform.e, y: element.offsetTop + transform.f }
  })
  const beforeMove = await nodePosition(mixCard)
  const pathBeforeMove = await colorCable.getAttribute('d')
  const mixBounds = await mixHeader.boundingBox()
  const startX = mixBounds.x + mixBounds.width / 2, startY = mixBounds.y + mixBounds.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 14, startY - 36, { steps: 6 })
  const cableHandle = await colorCable.elementHandle()
  await page.waitForFunction(({ cable, before }) => cable.getAttribute('d') !== before, { cable: cableHandle, before: pathBeforeMove })
  assert.equal(await mixCard.getAttribute('data-moving'), 'true')
  const mixId = await mixCard.getAttribute('data-node')
  assert.ok(await colorCable.evaluate((cable, id) => {
    const start = cable.getPointAtLength(0).matrixTransform(cable.getScreenCTM())
    const dot = document.querySelector(`[data-socket="out:${id}.color"]`).getBoundingClientRect()
    return Math.hypot(start.x - dot.left - dot.width / 2, start.y - dot.top - dot.height / 2) < 1
  }, mixId), 'The live cable endpoint stays on the dragged output socket.')
  await page.mouse.up()
  const movedNode = await nodePosition(mixCard)
  assert.ok(movedNode.x > beforeMove.x && movedNode.y < beforeMove.y)
  await chooseCommand(page, 'Edit', 'Undo')
  assert.deepEqual(await nodePosition(mixCard), beforeMove)
  await chooseCommand(page, 'Edit', 'Redo')
  assert.deepEqual(await nodePosition(mixCard), movedNode)
  const movedBounds = await mixHeader.boundingBox()
  await page.mouse.move(movedBounds.x + movedBounds.width / 2, movedBounds.y + movedBounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(movedBounds.x + movedBounds.width / 2 + 18, movedBounds.y + movedBounds.height / 2, { steps: 3 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual(await nodePosition(mixCard), movedNode)
  await mixHeader.press('ArrowUp')
  const savedNode = await nodePosition(mixCard)
  assert.equal(savedNode.y, movedNode.y - 8)
  await fitGraph.click()
  /** Placement is anchored to the card's top-left even under a fitted graph camera. */
  const assertPlaced = async (node, screen) => {
    await node.waitFor()
    const bounds = await node.boundingBox()
    assert.ok(Math.abs(bounds.x - screen.x) < 1.5 && Math.abs(bounds.y - screen.y) < 1.5,
      `Placed card should start at (${screen.x}, ${screen.y}); it started at (${bounds.x}, ${bounds.y}).`)
  }
  const wideGraphBounds = await connections.boundingBox()
  const dropPoint = { x: Math.round(wideGraphBounds.width * .68), y: Math.round(wideGraphBounds.height * .59) }
  const addedRoughness = connections.getByRole('article', { name: 'Roughness 1', exact: true })
  await openMaterialNodePicker(page)
  await library.getByRole('button', { name: 'Add Roughness', exact: true }).dragTo(connections, { targetPosition: dropPoint })
  await assertPlaced(addedRoughness, { x: wideGraphBounds.x + dropPoint.x, y: wideGraphBounds.y + dropPoint.y })
  const droppedNodePosition = await nodePosition(addedRoughness)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await addedRoughness.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  assert.deepEqual(await nodePosition(addedRoughness), droppedNodePosition)
  const imageDrop = { ...dropPoint, y: Math.round(wideGraphBounds.height * .79) }
  await openMaterialNodePicker(page)
  await library.locator('summary').filter({ hasText: 'Image Texture' }).dragTo(connections, { targetPosition: imageDrop })
  await assertPlaced(connections.getByRole('article', { name: 'Image Texture · Base color', exact: true }),
    { x: wideGraphBounds.x + imageDrop.x, y: wideGraphBounds.y + imageDrop.y })
  assert.equal(await graph.getByRole('button', { name: 'Stack', exact: true }).count(), 0)
  await assertMaterialPair()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-material-wide.png'), animations: 'disabled' })
  await resizeWindow(application, page, 820, 560)
  const materialPanels = page.getByRole('tablist', { name: '3D panels', exact: true })
  const workspaceTab = materialPanels.getByRole('tab', { name: 'Viewport & Editor', exact: true })
  await workspaceTab.waitFor()
  assert.equal(await workspaceTab.getAttribute('aria-selected'), 'true')
  await assertMaterialPair()
  const divider = page.getByRole('separator', { name: 'Resize 3D panels horizontally', exact: true })
  const ratio = Number(await divider.getAttribute('aria-valuenow'))
  await divider.press('ArrowRight')
  assert.equal(Number(await divider.getAttribute('aria-valuenow')), ratio + 5)
  await divider.press('ArrowLeft')
  assert.equal(Number(await divider.getAttribute('aria-valuenow')), ratio)
  await materialPanels.getByRole('tab', { name: 'Node Properties', exact: true }).click()
  await settings.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-material-compact-properties.png'), animations: 'disabled' })
  await workspaceTab.click()
  await port('Input Color 2 on Mix Color 1').waitFor()
  await fitGraph.click()
  /** Read the camera's viewport-space pan and zoom from the rendered canvas. */
  const camera = () => graphSurface.evaluate(element => {
    const matrix = new DOMMatrix(getComputedStyle(element).transform)
    return { x: matrix.e, y: matrix.f, scale: matrix.a }
  })
  const atFit = await camera()
  const graphBounds = await connections.boundingBox()
  assert.ok(atFit.scale < 1, 'Fit zooms the compact graph out to frame the nodes.')
  for (const card of await connections.getByRole('article').all()) {
    const bounds = await card.boundingBox()
    assert.ok(bounds.x >= graphBounds.x && bounds.y >= graphBounds.y
      && bounds.x + bounds.width <= graphBounds.x + graphBounds.width
      && bounds.y + bounds.height <= graphBounds.y + graphBounds.height, 'Fit keeps each card inside the compact graph.')
  }
  const anchor = { x: graphBounds.width * .6, y: graphBounds.height * .45 }
  await page.mouse.move(graphBounds.x + anchor.x, graphBounds.y + anchor.y)
  await page.mouse.wheel(0, -120)
  const canvasElement = await graphSurface.elementHandle()
  await page.waitForFunction(({ element, before }) => new DOMMatrix(getComputedStyle(element).transform).a > before, { element: canvasElement, before: atFit.scale })
  const zoomed = await camera()
  assert.ok(Math.abs((anchor.x - atFit.x) / atFit.scale - (anchor.x - zoomed.x) / zoomed.scale) < 1)
  assert.ok(Math.abs((anchor.y - atFit.y) / atFit.scale - (anchor.y - zoomed.y) / zoomed.scale) < 1)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(graphBounds.x + anchor.x + 42, graphBounds.y + anchor.y + 18, { steps: 5 })
  await page.mouse.up({ button: 'middle' })
  const panned = await camera()
  assert.ok(Math.abs(panned.x - zoomed.x - 42) < 1 && Math.abs(panned.y - zoomed.y - 18) < 1)
  await graph.getByRole('button', { name: 'Zoom graph out', exact: true }).click()
  assert.ok((await camera()).scale < zoomed.scale)
  await fitGraph.click()
  assert.deepEqual(await nodePosition(mixCard), savedNode)
  const compactBounds = await mixHeader.boundingBox()
  await page.mouse.move(compactBounds.x + compactBounds.width / 2, compactBounds.y + compactBounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(compactBounds.x + compactBounds.width / 2 + 12, compactBounds.y + compactBounds.height / 2, { steps: 4 })
  await page.mouse.up()
  const compactMove = await nodePosition(mixCard)
  assert.ok(Math.abs((compactMove.x - savedNode.x) * atFit.scale - 12) < 1)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  assert.deepEqual(await nodePosition(mixCard), savedNode)
  await graph.getByRole('button', { name: 'Zoom graph in', exact: true }).click()
  const menuPoint = { x: Math.round(graphBounds.x + graphBounds.width * .71), y: Math.round(graphBounds.y + graphBounds.height * .67) }
  await page.mouse.click(menuPoint.x, menuPoint.y, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Add Node', exact: true }).hover()
  const addNodeMenu = page.getByRole('menuitem', { name: 'Add Metallic', exact: true })
  if (screenshot) {
    await addNodeMenu.waitFor()
    await page.screenshot({ path: join(desktopOutput, '3d-material-compact-add-menu.png'), animations: 'disabled' })
  }
  await addNodeMenu.click()
  const addedMetallic = connections.getByRole('article', { name: 'Metallic 1', exact: true })
  await assertPlaced(addedMetallic, menuPoint)
  const menuNodePosition = await nodePosition(addedMetallic)
  await connections.press('Shift+F10')
  const keyboardItem = page.getByRole('menuitem', { name: 'Add Node', exact: true })
  await keyboardItem.waitFor()
  assert.ok(await keyboardItem.evaluate(item => item === document.activeElement))
  await page.keyboard.press('Escape')
  await keyboardItem.waitFor({ state: 'hidden' })
  assert.ok(await connections.evaluate(element => element === document.activeElement))
  await fitGraph.click()
  assert.equal(await graph.getByRole('button', { name: 'Stack', exact: true }).count(), 0)
  assert.equal(await outputCard.locator('output').textContent(), mixed)
  await assertMaterialPair()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-material-compact.png'), animations: 'disabled' })
  await resizeWindow(application, page, 1440, 900)

  await go('IK / Rig')
  const rigTasks = page.getByRole('group', { name: 'Rig task', exact: true })
  const chooseRigTask = name => rigTasks.getByText(name, { exact: true }).click()
  await chooseRigTask('Pose / Face')
  const skeleton = page.getByRole('region', { name: 'Rig skeleton', exact: true })
  const rigInspector = page.getByRole('region', { name: 'Rig inspector', exact: true })
  const rigViewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const overlay = rigViewport.getByRole('img', { name: 'Projected skeleton', exact: true })
  const tip = overlay.locator('[data-rig-joint]').last()
  const rigTool = name => rigInspector.getByRole('button', { name, exact: true }).click()
  const resetRig = () => rigInspector.getByRole('button', { name: 'Reset test pose', exact: true }).click()
  const selectBone = name => skeleton.getByRole('button', { name, exact: true }).click()
  const tipPosition = () => tip.evaluate(joint => ({ x: joint.cx.baseVal.value, y: joint.cy.baseVal.value }))
  /** Observe displacement along either screen axis in the main rig viewport. */
  const moved = async before => {
    const joint = await tip.elementHandle()
    try {
      await page.waitForFunction(({ joint, before }) =>
        Math.hypot(joint.cx.baseVal.value - before.x, joint.cy.baseVal.value - before.y) > 1, { joint, before })
    } finally {
      await joint.dispose()
    }
  }
  await selectBone('Root joint')
  await tip.waitFor()
  const initialJoint = await tipPosition()
  await enterNumber(rigInspector.getByRole('textbox', { name: 'FK Z (°)', exact: true }), 25)
  await moved(initialJoint)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-rig-motion.png'), animations: 'disabled' })
  await resetRig()
  await rigTool('Face Rig')
  const smile = rigInspector.getByRole('slider', { name: 'Smile weight', exact: true })
  await smile.waitFor()
  const canvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
  const originalFace = await canvas.evaluate(element => element.toDataURL())
  await smile.press('End')
  assert.equal(await smile.inputValue(), '1')
  await page.waitForFunction(({ canvas, originalFace }) => canvas.toDataURL() !== originalFace, { canvas, originalFace })
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-rig-face.png'), animations: 'disabled' })
  await resetRig()
  await selectBone('Reach tip')
  await rigTool('IK')
  const beforeIk = await tipPosition()
  await rigInspector.getByRole('checkbox', { name: 'Preview IK', exact: true }).check()
  await overlay.locator('[data-rig-guide="target"]').waitFor()
  await overlay.locator('[data-rig-guide="pole"]').waitFor()
  const targetX = rigInspector.getByRole('textbox', { name: 'Target X', exact: true })
  await enterNumber(targetX, .3)
  await moved(beforeIk)
  const poleZ = rigInspector.getByRole('textbox', { name: 'Pole Z', exact: true })
  assert.ok(await targetX.evaluate(input => parseFloat(getComputedStyle(input).paddingInlineEnd) >= 32), 'Rig numbers leave room for the calculator.')
  await poleZ.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-rig-wide.png'), animations: 'disabled' })
  await resizeWindow(application, page, 820, 560)
  await page.getByRole('tab', { name: 'Inspector', exact: true }).click()
  await rigInspector.getByRole('button', { name: 'IK', exact: true }).waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-rig-compact.png'), animations: 'disabled' })
  await poleZ.waitFor()
  await page.getByRole('tab', { name: '3D Viewport', exact: true }).click()
  await overlay.locator('[data-rig-guide="target"]').waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-rig-compact-viewport.png'), animations: 'disabled' })
  await resizeWindow(application, page, 1440, 900)
  await poleZ.waitFor()
  await resetRig()
  await chooseRigTask('Skeleton')
  await selectBone('Spine joint')
  await rigInspector.getByRole('combobox', { name: 'Joint channel', exact: true }).selectOption({ label: 'Rotation Z' })
  await rigInspector.getByRole('button', { name: 'Expose input', exact: true }).click()
  await rigInspector.getByRole('combobox', { name: 'Wire source for Rotation Z', exact: true }).selectOption({ label: 'Root joint · Rotation Z' })
  const beforeWire = await tipPosition()
  await enterNumber(rigInspector.getByRole('textbox', { name: 'Wire offset', exact: true }), 25)
  await moved(beforeWire)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-rig-wire.png'), animations: 'disabled' })

  await go('Animation')
  await pickChest()
  const timeline = page.getByRole('region', { name: 'Content Timeline', exact: true })
  await timeline.getByRole('button', { name: '+ Clip', exact: true }).click()
  const autoKey = timeline.getByRole('button', { name: 'Auto Key', exact: true })
  assert.equal(await autoKey.getAttribute('aria-pressed'), 'false')
  await autoKey.click()
  assert.equal(await autoKey.getAttribute('aria-pressed'), 'true')
  await autoKey.click()
  const key = timeline.getByRole('button', { name: '◆ Set Key', exact: true })
  await key.click()
  const playhead = page.getByRole('slider', { name: 'Viewport playhead', exact: true })
  await playhead.press('End')
  assert.ok(Number(await playhead.inputValue()) > 0)
  const motionTime = await playhead.inputValue()
  await key.click()
  const layout = page.getByRole('combobox', { name: 'Layout', exact: true })
  await layout.selectOption('dope')
  const dope = page.getByRole('tabpanel', { name: '3D Dope Sheet', exact: true })
  await dope.getByText('Notes', { exact: true }).click()
  await dope.getByRole('button', { name: 'Add Note at Playhead', exact: true }).click()
  await dope.getByRole('textbox', { name: 'Note text', exact: true }).fill('Reach check')
  await dope.getByRole('button', { name: 'Save Note', exact: true }).click()
  await playhead.press('Home')
  assert.equal(await playhead.inputValue(), '0')
  await dope.getByRole('button', { name: 'Go to Note', exact: true }).click()
  assert.equal(await playhead.inputValue(), motionTime)

  await layout.selectOption('curve')
  const curve = page.getByRole('tabpanel', { name: '3D Curve Editor', exact: true })
  const generate = curve.getByRole('button', { name: 'Generate Keys…', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Generate Keys', exact: true })
  const positionKeys = count => curve.locator(`button[aria-label="Hide Position X curve"][title$=" · ${count} keys"]`)
  const previewSine = async () => {
    await generate.click()
    await dialog.getByRole('combobox', { name: 'Channel', exact: true }).selectOption({ label: 'Position · X (glTF)' })
    await dialog.getByRole('spinbutton', { name: 'Samples per second', exact: true }).fill('4')
    await dialog.getByRole('spinbutton', { name: 'Amplitude (channel units)', exact: true }).fill('0.125')
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click()
    await dialog.getByText('5 samples · 3 generated keys · 0 replaced', { exact: true }).waitFor()
    await positionKeys(5).waitFor()
  }
  await positionKeys(2).waitFor()
  await previewSine()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await positionKeys(2).waitFor()
  await previewSine()
  await dialog.getByRole('button', { name: 'Bake to Keys', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await positionKeys(5).waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await positionKeys(2).waitFor()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await positionKeys(5).waitFor()

  await layout.selectOption('combined')
  await layout.selectOption('timeline')
  await go('IK / Rig')
  await timeline.waitFor({ state: 'hidden' })
  await go('Animation')
  assert.equal(await playhead.inputValue(), motionTime, 'Animation layouts and Rig setup retain the clip playhead.')
  await capture('animation', '3D Viewport', async () => {
    await playhead.waitFor()
    assert.ok(Number(await playhead.inputValue()) > 0)
  })

  await openSceneExport(page)
  const exporter = page.getByRole('region', { name: '3D export', exact: true })
  const exportButton = exporter.getByRole('button', { name: 'Export GLB', exact: true })
  await exportButton.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-export.png') })
  const glb = await saveModelGlb(application, page, join(profile, 'workspace-test.glb'))
  assert.ok(glb.materials.some(entry => {
    const { baseColorFactor: color, baseColorTexture } = entry.pbrMetallicRoughness ?? {}
    return color && Math.abs(color[0] - .503) < .01 && color[1] < .001 && Math.abs(color[2] - .503) < .01 && baseColorTexture
      && Math.abs(entry.extensions?.KHR_materials_specular?.specularFactor - .35) < .0001
  }), 'GLB includes the graph color, linked specular factor and connected image.')

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Assembly study', exact: true })
  await scene.waitFor()
  await scene.click()
  await nav.getByRole('button', { name: 'Modeling', exact: true }).waitFor()
  await pickChest()
  await go('Material')
  await port('Input Color 2 on Mix Color 1').waitFor()
  await imageNode.waitFor()
  assert.deepEqual(await nodePosition(mixCard), savedNode)
  assert.deepEqual(await nodePosition(addedRoughness), droppedNodePosition)
  assert.deepEqual(await nodePosition(addedMetallic), menuNodePosition)
  assert.equal(await outputCard.locator('output').textContent(), mixed)
  await go('IK / Rig')
  await chooseRigTask('Skeleton')
  await selectBone('Spine joint')
  assert.equal(await rigInspector.getByRole('textbox', { name: 'Wire offset', exact: true }).inputValue(), '25')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await scene.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
}

/** Check imported multi-primitive material usage, selection and the shared draft in both layouts. */
async function exerciseMaterialReference(application, page, profile, screenshot) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(join(root, 'examples/3d/chorono-door-material-study.glb'))
  const search = page.getByRole('searchbox', { name: 'Search 3D scene' })
  await search.fill('Door A')
  await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  await search.clear()
  const imports = page.getByRole('alert').filter({ hasText: 'Imported ' }).getByTitle('Dismiss')
  await imports.evaluateAll(buttons => buttons.forEach(button => button.click()))
  await openModelMaterial(page)

  const slots = page.getByRole('region', { name: 'Material slots', exact: true })
  const paint = slots.getByRole('button', { name: 'Terracotta paint', exact: true })
  const handle = slots.getByRole('button', { name: 'Brushed metal handle', exact: true })
  await slots.getByRole('button', { name: 'Window glass', exact: true }).waitFor()
  await paint.click()
  const assignment = page.getByRole('region', { name: 'Material assignment', exact: true })
  const users = assignment.locator('details')
  const showUsers = async count => {
    const summary = users.getByText(`Used By (${count})`, { exact: true })
    await summary.waitFor()
    if (await users.getAttribute('open') === null) await summary.click()
  }
  await showUsers(2)
  await users.getByRole('button', { name: 'Select Door A', exact: true }).waitFor()
  await users.getByRole('button', { name: 'Select Door B', exact: true }).waitFor()

  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  await graph.getByRole('button', { name: 'Material Output', exact: true }).click()
  const color = page.getByRole('region', { name: 'PBR material', exact: true }).getByLabel('Base color', { exact: true })
  assert.equal(await color.inputValue(), '#b6402c')
  const output = graph.getByRole('article', { name: 'Material Output', exact: true })
  assert.equal(await graph.getByRole('button', { name: 'Base Material', exact: true }).count(), 0)
  for (const map of ['Base Color', 'Emission', 'Occlusion', 'Roughness', 'Metallic', 'Normal']) {
    const input = output.getByRole('button', { name: `Input ${map} Map on Material Output`, exact: true })
    assert.equal(await input.getAttribute('data-linked'), 'false')
  }
  const inlineColor = output.getByLabel('Base Color on Material Output', { exact: true })
  const inlineRoughness = output.getByRole('spinbutton', { name: 'Roughness on Material Output', exact: true })
  const panelRoughness = page.getByRole('region', { name: 'PBR material', exact: true }).getByLabel('Roughness', { exact: true })
  const originalRoughness = await inlineRoughness.inputValue()
  await inlineRoughness.fill('0.23')
  await inlineRoughness.press('Enter')
  await page.waitForFunction(field => field.value === '0.23', await panelRoughness.elementHandle())
  assert.equal(await panelRoughness.inputValue(), '0.23')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  assert.equal(await inlineRoughness.inputValue(), originalRoughness)
  const canvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
  const before = await canvas.evaluate(element => element.toDataURL())
  await inlineColor.fill('#c47532')
  assert.equal(await color.inputValue(), '#c47532')
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas, before })
  await users.getByRole('button', { name: 'Select Door B', exact: true }).click()
  await slots.getByRole('heading', { name: 'Door B', exact: true }).waitFor()
  assert.equal(await paint.getAttribute('aria-pressed'), 'true')
  assert.equal(await color.inputValue(), '#c47532')
  await handle.click()
  await graph.getByRole('button', { name: 'Material Output', exact: true }).click()
  assert.equal(await color.inputValue(), '#cad0d7')
  await paint.click()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-material-assignment-wide.png'), animations: 'disabled' })
  await resizeWindow(application, page, 820, 560)
  await page.getByRole('tab', { name: 'Node Properties', exact: true }).click()
  await showUsers(2)
  await users.getByRole('button', { name: 'Select Door A', exact: true }).waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-material-assignment-compact.png'), animations: 'disabled' })
  await users.getByRole('button', { name: 'Select Door A', exact: true }).click()
  await page.getByRole('tab', { name: 'Material Slots', exact: true }).click()
  await slots.getByRole('heading', { name: 'Door A', exact: true }).waitFor()
  await resizeWindow(application, page, 1440, 900)

  await showUsers(2)
  await users.getByRole('button', { name: 'Select Door B', exact: true }).click()
  await assignment.getByRole('button', { name: 'Make Unique', exact: true }).click()
  const unique = slots.getByRole('button', { name: 'Terracotta paint (Unique)', exact: true })
  assert.equal(await unique.getAttribute('aria-pressed'), 'true')
  await users.getByText('Used By (1)', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await users.getByText('Used By (2)', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await unique.waitFor()
  await graph.getByRole('button', { name: 'Material Output', exact: true }).click()
  assert.equal(await color.inputValue(), '#c47532')
  const reopenedCanvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
  const sharedAppearance = await reopenedCanvas.evaluate(element => element.toDataURL())
  await color.fill('#347ac4')
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas: reopenedCanvas, before: sharedAppearance })
  const assign = assignment.getByRole('combobox', { name: 'Replace Material…', exact: true })
  await assign.selectOption({ label: 'Terracotta paint' })
  await paint.waitFor()
  await users.getByText('Used By (2)', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await unique.waitFor()
  await assignment.getByRole('button', { name: 'New Material', exact: true }).click()
  await showUsers(0)
  assert.equal(await unique.getAttribute('aria-pressed'), 'true')
  await page.getByRole('tab', { name: 'Scene Explorer', exact: true }).click()
  await search.fill('Door')
  await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  await page.getByRole('treeitem', { name: 'Door B', exact: true }).click({ modifiers: ['Shift'] })
  const openMaterial = assignment.getByRole('combobox', { name: 'Open Material', exact: true })
  assert.equal(await openMaterial.inputValue(), '')
  await openMaterial.selectOption(await openMaterial.getByRole('option').filter({ hasText: /New Material/ }).first().getAttribute('value'))
  await assignment.getByText('2 selected material slots', { exact: true }).waitFor()
  await assignment.getByRole('button', { name: 'Assign Material', exact: true }).click()
  await showUsers(2)
  await users.getByRole('button', { name: 'Isolate Door A', exact: true }).click()
  assert.equal(await users.getByRole('button', { name: 'Isolate Door A', exact: true }).getAttribute('aria-pressed'), 'true')
  await users.getByRole('button', { name: 'Isolate Door A', exact: true }).click()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await showUsers(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.getByRole('treeitem', { name: 'Door B', exact: true }).click()
  await page.getByRole('tab', { name: 'Material Slots', exact: true }).click()
  await unique.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-material-unique-doors.png'), animations: 'disabled' })

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'chorono-door-material-study', exact: true })
  await scene.waitFor()
  const saved = await saveProject(application, page, join(profile, 'door-material-bindings.chorono.json'))
  const instance = saved.projectModelScenes.find(entry => entry.model3d.content?.instances.primary.materialBindings).model3d.content.instances.primary
  assert.equal(instance.materials.m0.color, '#c47532')
  const [copyId] = Object.keys(instance.materialAssets)
  assert.equal(instance.materials[copyId].color, '#347ac4')
  assert.deepEqual(instance.materialBindings, { n2: { p0: copyId } })
  await scene.click()
  await search.fill('Door B')
  await page.getByRole('treeitem', { name: 'Door B', exact: true }).click()
  await openModelMaterial(page)
  await unique.waitFor()
  await graph.getByRole('button', { name: 'Material Output', exact: true }).click()
  assert.equal(await color.inputValue(), '#347ac4')
  await openModelWorkspace(page.getByRole('navigation', { name: '3D workspace · Beta' }), 'Modeling')
  await search.fill('Door')
  const doorA = page.getByRole('treeitem', { name: 'Door A', exact: true })
  await doorA.click()
  await page.getByRole('treeitem', { name: 'Door B', exact: true }).click({ modifiers: ['Shift'] })
  await doorA.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Assign Material…', exact: true }).click()
  await assignment.getByText('2 selected material slots', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await scene.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
}

/** Connect a UV set and a packed image channel to a real textured assembly,
 * then check rendered changes, portable graph data and GLB UV metadata. */
async function exerciseTextureGraph(application, page, profile, screenshot) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const file = join(profile, 'Texture graph doors.gltf')
  await writeFile(file, textureGraphFixture(await readFile(join(root, 'examples/3d/chorono-door-material-study.glb'))))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(file)
  await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill('Door A')
  await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  const imports = page.getByRole('alert').filter({ hasText: 'Imported ' }).getByTitle('Dismiss')
  await imports.evaluateAll(buttons => buttons.forEach(button => button.click()))
  await page.getByRole('button', { name: 'Edit material', exact: true }).click()
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const settings = page.getByRole('complementary', { name: 'Material node settings' })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  const port = name => connections.getByRole('button', { name, exact: true })
  const connect = (from, to) => connectMaterialGraphPorts(connections, from, to)
  for (const name of ['Bitmap', 'UV Transform', 'Channel Extract'])
    await addMaterialGraphNode(page, name)
  await graph.getByRole('button', { name: 'Fit graph nodes', exact: true }).click()
  await dragMaterialGraphWire(graph, port('Output UV on UV Transform 1'), port('Input UV on Bitmap 1'))
  await connect('Color Texture on Bitmap 1', 'Base Color Map on Material Output')
  await connect('Raw RGBA on Bitmap 1', 'Raw RGBA on Channel Extract 1')
  await connect('Channel Texture on Channel Extract 1', 'Roughness Map on Material Output')
  const canvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
  const pixels = () => canvas.evaluate(element => element.toDataURL())
  const expectChanged = before => page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas, before })
  await connections.getByRole('button', { name: 'UV Transform 1', exact: true }).click()
  const beforeUv = await pixels()
  await settings.getByRole('combobox', { name: 'UV set', exact: true }).selectOption('1')
  await expectChanged(beforeUv)
  await enterNumber(settings.getByRole('textbox', { name: 'Offset U', exact: true }), .18)
  await enterNumber(settings.getByRole('textbox', { name: 'Scale V', exact: true }), .65)
  await enterNumber(settings.getByRole('textbox', { name: 'UV rotation (°)', exact: true }), 22)
  await connections.getByRole('button', { name: 'Channel Extract 1', exact: true }).click()
  const beforeChannel = await pixels()
  await settings.getByRole('combobox', { name: 'Image channel', exact: true }).selectOption('b')
  await expectChanged(beforeChannel)
  await graph.getByRole('button', { name: 'Fit graph nodes', exact: true }).click()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-graph-wide.png'), animations: 'disabled' })
  await resizeWindow(application, page, 820, 560)
  await connections.getByRole('button', { name: 'Material Output', exact: true }).press('Enter')
  await graph.getByRole('button', { name: 'Fit graph nodes', exact: true }).click()
  await port('Input Roughness Map on Material Output').waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-graph-compact.png'), animations: 'disabled' })
  await resizeWindow(application, page, 1440, 900)

  await addMaterialGraphNode(page, 'Color')
  await settings.getByLabel('Color value', { exact: true }).fill('#ff5c20')
  await connect('Color on Color 1', 'Base Color on Material Output')
  await graph.getByLabel('Base Color on Material Output: #ff5c20, connected to Color 1', { exact: true }).waitFor()
  await port('Input Base Color on Material Output').press('Delete')
  await addMaterialGraphNode(page, 'Mix Color')
  await connect('Color Texture on Bitmap 1', 'Texture 1 on Mix Color 1')
  await connect('Color on Color 1', 'Color 2 on Mix Color 1')
  await addMaterialGraphNode(page, 'Composite Color')
  await connect('Color Texture on Bitmap 1', 'Background on Composite Color 1')
  await connect('Color Texture on Mix Color 1', 'Foreground on Composite Color 1')
  await connect('Color Texture on Composite Color 1', 'Base Color Map on Material Output')
  const layeredCanvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
  const beforeOpacity = await layeredCanvas.evaluate(element => element.toDataURL())
  await enterNumber(settings.getByRole('textbox', { name: 'Foreground opacity', exact: true }), .42)
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas: layeredCanvas, before: beforeOpacity })
  await connections.getByRole('article', { name: 'Composite Color 1', exact: true }).getByLabel('Texture preview', { exact: true }).waitFor()
  await graph.getByRole('button', { name: 'Fit graph nodes', exact: true }).click()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-composite-wide.png'), animations: 'disabled' })
  await exerciseMaterialGraphPointerActions(graph)

  await openSceneExport(page)
  const glb = await saveModelGlb(application, page, join(profile, 'texture-graph-doors.glb'))
  const paint = glb.materials.find(material => material.name === 'Terracotta paint').pbrMetallicRoughness
  for (const map of [paint.baseColorTexture, paint.metallicRoughnessTexture]) {
    assert.equal(map.texCoord, 1)
    const uv = map.extensions.KHR_texture_transform
    assert.ok(Math.abs(uv.offset[0] - .18) < 1e-5 && Math.abs(uv.rotation - 22 * Math.PI / 180) < 1e-5)
    assert.deepEqual(uv.scale, [1, .65])
  }
  assert.notEqual(glb.textures[paint.baseColorTexture.index].source, glb.textures[paint.metallicRoughnessTexture.index].source)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Texture graph doors', exact: true })
  await scene.waitFor()
  const saved = await saveProject(application, page, join(profile, 'texture-graph-doors.chorono.json'))
  const material = saved.projectModelScenes.find(item => item.name === 'Texture graph doors').model3d.content.instances.primary.materials.m0
  assert.deepEqual(material.graph.nodes.map(node => node.kind), ['bitmap', 'uvTransform', 'channelExtract', 'color', 'mix', 'compositeColor'])
  assert.equal(material.graph.nodes[2].channel, 'b')
  assert.equal(material.graph.nodes[5].opacity, .42)
  await scene.click()
  await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill('Door A')
  await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  await openModelMaterial(page)
  await connections.getByRole('button', { name: 'Channel Extract 1', exact: true }).click()
  assert.equal(await settings.getByRole('combobox', { name: 'Image channel', exact: true }).inputValue(), 'b')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await scene.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
}

/** Find the named door's exported paint primitive through its child meshes. */
function doorPaintPrimitive(glb, name) {
  const branchPrimitives = node => [
    ...(glb.meshes[node.mesh]?.primitives ?? []),
    ...(node.children ?? []).flatMap(id => branchPrimitives(glb.nodes[id])),
  ]
  const door = glb.nodes.find(node => node.name?.replaceAll('_', ' ') === name)
  assert.ok(door, `${name} exists in the GLB.`)
  const paint = branchPrimitives(door).filter(primitive => glb.materials[primitive.material]?.name === 'Terracotta paint')
  assert.equal(paint.length, 1)
  return paint[0]
}

/** Verify the two door primitives have the expected exported UV attribute. */
function doorPaintMaterials(glb, uvSet) {
  const paintIds = new Set()
  for (const name of ['Door A', 'Door B']) {
    const paint = doorPaintPrimitive(glb, name)
    assert.ok(paint.attributes[`TEXCOORD_${uvSet}`] !== undefined)
    paintIds.add(paint.material)
  }
  return Array.from(paintIds, id => glb.materials[id])
}

/** Check Bitmap alpha and extracted red independently, and verify the normal
 * direction, strength and UV set through both the viewport and real GLB bytes. */
async function exerciseMaskAndNormal(application, page, profile, screenshot) {
  const samples = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    const image = context.createImageData(64, 64)
    const map = pixel => {
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) image.data.set(pixel(x, y), (y * 64 + x) * 4)
      context.putImageData(image, 0, 0)
      return canvas.toDataURL()
    }
    return {
      coverage: map((x, y) => [y < 32 ? 48 : 224, 128, 88, x < 32 ? 64 : 228]),
      normal: map((x, y) => {
        const nx = .21 * Math.sin(x * Math.PI / 8)
        const ny = y < 32 ? .5 : -.36
        return [128 + nx * 127, 128 + ny * 127, 128 + Math.sqrt(1 - nx * nx - ny * ny) * 127, 255]
      }),
    }
  })
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const file = join(profile, 'Masked relief doors.gltf')
  await writeFile(file, textureGraphFixture(await readFile(join(root, 'examples/3d/chorono-door-material-study.glb')), samples))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(file)
  const search = page.getByRole('searchbox', { name: 'Search 3D scene' })
  await search.fill('Door A')
  await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  const notices = page.getByRole('alert').getByTitle('Dismiss')
  await notices.evaluateAll(buttons => buttons.forEach(button => button.click()))
  await openModelMaterial(page)
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspace, name)
  const add = name => addMaterialGraphNode(page, name)
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const settings = page.getByRole('complementary', { name: 'Material node settings' })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  const node = name => connections.getByRole('button', { name, exact: true }).press('Enter')
  const connect = (from, to) => connectMaterialGraphPorts(connections, from, to)
  const fit = () => graph.getByRole('button', { name: 'Fit graph nodes', exact: true }).click()
  const compareViewport = async change => {
    const canvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
    const before = await canvas.evaluate(canvas => canvas.toDataURL())
    await change()
    await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas, before })
  }
  await node('Material Output')
  await settings.getByText('Transparency & faces', { exact: true }).click()
  await settings.getByRole('combobox', { name: 'Alpha mode', exact: true }).selectOption('mask')
  await add('Bitmap')
  await add('Bitmap')
  await settings.getByRole('combobox', { name: 'Bitmap image', exact: true }).selectOption({ label: 'Coverage Study' })
  await add('Bitmap')
  await settings.getByRole('combobox', { name: 'Bitmap image', exact: true }).selectOption({ label: 'Relief Normals' })
  await add('UV Transform')
  await settings.getByRole('combobox', { name: 'UV set', exact: true }).selectOption('1')
  await add('Mask')
  await add('Channel Extract')
  await add('Normal Decode')
  await fit()
  for (const number of [1, 2, 3]) await connect('UV on UV Transform 1', `UV on Bitmap ${number}`)
  await connect('Color Texture on Bitmap 1', 'Color Texture on Mask 1')
  await connect('Raw RGBA on Bitmap 2', 'Raw RGBA on Channel Extract 1')
  await connect('Alpha on Bitmap 2', 'Coverage on Mask 1')
  await compareViewport(() => connect('Color Texture on Mask 1', 'Base Color Map on Material Output'))
  await connect('Raw RGBA on Bitmap 3', 'Raw RGBA on Normal Decode 1')
  await compareViewport(() => connect('Tangent Normal on Normal Decode 1', 'Normal Map on Material Output'))
  await node('Normal Decode 1')
  await enterNumber(settings.getByRole('textbox', { name: 'Normal strength', exact: true }), 1.6)
  await fit()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-mask-bitmap-alpha.png'), animations: 'disabled' })

  const points = [[12, 12], [52, 12], [12, 52], [52, 52]]
  async function inspectExport(name, expectedAlpha, expectedGreen) {
    await openSceneExport(page)
    const file = join(profile, `${name}.glb`)
    const glb = await saveModelGlb(application, page, file)
    for (const mesh of glb.meshes) for (const primitive of mesh.primitives)
      if (glb.materials[primitive.material]?.name === 'Terracotta paint') assert.equal(primitive.attributes.TANGENT, undefined)
    for (const material of doorPaintMaterials(glb, 1)) {
      assert.equal(material.alphaMode, 'MASK')
      assert.equal(material.alphaCutoff ?? .5, .5)
      assert.equal(material.normalTexture.texCoord, 1)
      assert.equal(material.normalTexture.scale, 1.6)
      const paint = material.pbrMetallicRoughness.baseColorTexture
      assert.equal(paint.texCoord, 1)
      const alpha = (await readGlbImagePixels(page, file, glb, paint, points)).map(pixel => pixel[3])
      // Canvas unpremultiplication can round the RGB source of an extracted channel.
      assert.ok(alpha.every((value, i) => Math.abs(value - expectedAlpha[i]) <= 2), `GLB mask alpha is ${alpha}, expected ${expectedAlpha}.`)
      const normal = (await readGlbImagePixels(page, file, glb, material.normalTexture, points)).map(pixel => pixel[1])
      assert.deepEqual(normal, expectedGreen)
    }
    if (screenshot) await writeFile(join(desktopOutput, `${name}.glb`), await readFile(file))
  }
  await inspectExport('bitmap-alpha-mask', [64, 228, 64, 228], [192, 192, 82, 82])
  await go('Material')
  await fit()
  await compareViewport(() => connect('Channel Texture on Channel Extract 1', 'Coverage on Mask 1'))
  await node('Normal Decode 1')
  await compareViewport(() => settings.getByRole('combobox', { name: 'Normal convention', exact: true }).selectOption('directx'))
  await fit()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-mask-channel-and-normal.png'), animations: 'disabled' })
  await inspectExport('channel-mask-directx-normal', [48, 48, 224, 224], [63, 63, 173, 173])

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Masked relief doors', exact: true })
  await scene.waitFor()
  const saved = await saveProject(application, page, join(profile, 'masked-relief-doors.chorono.json'))
  const paint = saved.projectModelScenes.find(item => item.name === 'Masked relief doors').model3d.content.instances.primary.materials.m0
  const normal = paint.graph.nodes.find(node => node.kind === 'normalDecode')
  assert.equal(normal.convention, 'directx')
  assert.equal(normal.strength, 1.6)
  assert.equal(paint.graph.links.find(link => link.to.port === 'coverage').from.port, 'scalar')
  await scene.click()
  await search.fill('Door A')
  await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  await openModelMaterial(page)
  await node('Normal Decode 1')
  assert.equal(await settings.getByRole('combobox', { name: 'Normal convention', exact: true }).inputValue(), 'directx')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await scene.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
}

/** Author the two procedural sources through the packaged editor, inspect both
 * doors in WebGL, and decode the baked Checker texels and Noise alpha in GLB. */
async function exerciseProceduralMaps(application, page, profile, screenshot) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const source = join(profile, 'Procedural study doors.gltf')
  await writeFile(source, textureGraphFixture(await readFile(join(root, 'examples/3d/chorono-door-material-study.glb'))))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(source)
  const search = page.getByRole('searchbox', { name: 'Search 3D scene' })
  const selectDoor = async () => {
    await search.fill('Door A')
    await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  }
  await selectDoor()
  const notices = page.getByRole('alert').getByTitle('Dismiss')
  await notices.evaluateAll(buttons => buttons.forEach(button => button.click()))
  const editMaterial = () => openModelMaterial(page)
  await editMaterial()
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspace, name)
  const add = name => addMaterialGraphNode(page, name)
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const settings = page.getByRole('complementary', { name: 'Material node settings' })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  const node = name => connections.getByRole('button', { name, exact: true }).press('Enter')
  const connect = (from, to) => connectMaterialGraphPorts(connections, from, to)
  const fit = () => graph.getByRole('button', { name: 'Fit graph nodes', exact: true }).click()
  const field = name => settings.getByRole('textbox', { name, exact: true })
  const uv = () => settings.getByRole('combobox', { name: 'UV set', exact: true })
  const capture = async name => {
    if (screenshot) await page.screenshot({ path: join(desktopOutput, `${name}.png`), animations: 'disabled' })
  }
  const compareViewport = async change => {
    const canvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
    try {
      const before = await canvas.evaluate(canvas => canvas.toDataURL())
      await change()
      await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas, before })
    } finally { await canvas.dispose() }
  }
  const report = page.getByRole('region', { name: 'GLB material report', exact: true })
  const exportButton = page.getByRole('button', { name: 'Export GLB', exact: true })
  async function reportFile(name, bake) {
    await report.getByText('Terracotta paint', { exact: true }).click()
    await report.getByText(bake, { exact: false }).waitFor()
    await capture(`${name}-report`)
    const file = join(profile, `${name}-report.json`)
    await application.evaluate(({ BrowserWindow }, path) => {
      BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path))
    }, file)
    await report.getByRole('button', { name: 'Save report', exact: true }).click()
    const { bytes, data } = await readCompleteJsonDownload(file)
    assert.equal(data.profile, 'glb-current-pose')
    assert.equal(data.timeMs, 0)
    assert.match(data.sources[0].revision, /^[0-9a-f]{64}$/)
    assert.deepEqual(data.blockers, [])
    const material = data.materials.find(item => item.name === 'Terracotta paint')
    assert.equal(material.meshCount, 2)
    assert.equal(material.entries.find(entry => entry.feature === 'PBR surface').status, 'native')
    assert.deepEqual(material.entries.find(entry => entry.feature === 'Base color map'),
      { feature: 'Base color map', status: 'baked', detail: `UV1 · 256 × 256 · ${bake}` })
    if (screenshot) await writeFile(join(desktopOutput, `${name}-report.json`), bytes)
  }
  async function inspectExport(name, bake, check) {
    await openSceneExport(page)
    await reportFile(name, bake)
    const file = join(profile, `${name}.glb`)
    const glb = await saveModelGlb(application, page, file)
    for (const material of doorPaintMaterials(glb, 1)) {
      const texture = material.pbrMetallicRoughness.baseColorTexture
      assert.equal(texture.texCoord, 1)
      await check(material, points => readGlbImagePixels(page, file, glb, texture, points))
    }
    if (screenshot) await writeFile(join(desktopOutput, `${name}.glb`), await readFile(file))
    await go('Material')
  }

  await add('Checker')
  await settings.getByLabel('Color A', { exact: true }).fill('#183448')
  await enterNumber(field('Tiles U'), 6)
  await add('UV Transform')
  await connect('UV on UV Transform 1', 'UV on Checker 1')
  await compareViewport(() => connect('Color Texture on Checker 1', 'Base Color Map on Material Output'))
  await node('UV Transform 1')
  await fit()
  await capture('3d-checker-uv0')
  await compareViewport(() => uv().selectOption('1'))
  await capture('3d-checker-uv1')
  await inspectExport('checker-uv1-doors', 'Checker', async (_material, sample) => {
    const a = [24, 52, 72, 255], b = [242, 241, 208, 255]
    assert.deepEqual(await sample([[21, 16], [63, 16], [21, 48], [63, 48]]), [a, b, b, a])
  })

  await node('Material Output')
  await settings.getByText('Transparency & faces', { exact: true }).click()
  await settings.getByRole('combobox', { name: 'Alpha mode', exact: true }).selectOption('mask')
  await add('Noise')
  await add('Mask')
  await connect('UV on UV Transform 1', 'UV on Noise 1')
  await connect('Color Texture on Checker 1', 'Color Texture on Mask 1')
  await connect('Noise Texture on Noise 1', 'Coverage on Mask 1')
  await compareViewport(() => connect('Color Texture on Mask 1', 'Base Color Map on Material Output'))
  await node('Noise 1')
  await compareViewport(() => enterNumber(field('Seed'), 37))
  await compareViewport(() => enterNumber(field('Scale'), 7))
  await enterNumber(field('Octaves'), 4)
  await fit()
  await capture('3d-noise-mask')
  await inspectExport('noise-mask-doors', 'Noise → Mask', async (material, sample) => {
    assert.equal(material.alphaMode, 'MASK')
    assert.equal(material.alphaCutoff ?? .5, .5)
    const coordinates = Array.from({ length: 8 }, (_, index) => 16 + index * 32)
    const alpha = (await sample(coordinates.flatMap(y => coordinates.map(x => [x, y])))).map(pixel => pixel[3])
    assert.ok(Math.min(...alpha) < 85 && Math.max(...alpha) > 170, `Expected cutout coverage, got ${alpha}.`)
    assert.ok(new Set(alpha).size > 30, 'GLB stores graduated linear coverage.')
  })

  // The same normalized UV tile also masks a lower-resolution embedded bitmap.
  await add('Bitmap')
  await connect('UV on UV Transform 1', 'UV on Bitmap 1')
  await compareViewport(() => connect('Color Texture on Bitmap 1', 'Color Texture on Mask 1'))
  await compareViewport(() => connect('Color Texture on Checker 1', 'Color Texture on Mask 1'))

  // Two scalar maps can each render in the viewport, but GLB must pack
  // them under one UV set and sampler. Verify the real preflight and recovery.
  await add('Noise')
  await connect('Noise Texture on Noise 1', 'Roughness Map on Material Output')
  await connect('Noise Texture on Noise 2', 'Metallic Map on Material Output')
  await openSceneExport(page)
  const blockers = report.getByRole('list', { name: 'GLB export blockers' })
  await blockers.getByText(/Terracotta paint · Metallic \/ Roughness/).waitFor()
  assert.equal(await exportButton.isDisabled(), true)
  await capture('3d-glb-bake-required')
  await closeSceneExport(page)
  await go('Material')
  await connect('UV on UV Transform 1', 'UV on Noise 2')
  await openSceneExport(page)
  await report.getByRole('button', { name: 'Save report', exact: true }).waitFor()
  await blockers.waitFor({ state: 'hidden' })
  assert.equal(await exportButton.isEnabled(), true)
  await closeSceneExport(page)
  await go('Material')

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Procedural study doors', exact: true })
  await scene.waitFor()
  const saved = await saveProject(application, page, join(profile, 'procedural-study-doors.chorono.json'))
  const material = saved.projectModelScenes.find(item => item.name === 'Procedural study doors').model3d.content.instances.primary.materials.m0
  const { graph: data } = material
  const noise = data.nodes.find(node => node.kind === 'noise')
  assert.deepEqual(noise, { id: noise.id, kind: 'noise', algorithm: 1, seed: 37, scale: 7, octaves: 4 })
  assert.equal(data.nodes.find(node => node.kind === 'checker').colorA, '#183448')
  assert.equal(data.nodes.find(node => node.kind === 'uvTransform').transform.set, 1)
  assert.deepEqual(data.links.find(link => link.to.port === 'coverage').from, { node: noise.id, port: 'scalar' })
  await scene.click()
  await selectDoor()
  await editMaterial()
  await node('Noise 1')
  assert.equal(await field('Seed').inputValue(), '37')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await scene.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
}

/** Apply each preset through the live PBR inspector and read the exact
 * materials saved for both doors. Existing image alpha drives Cutout. */
async function exerciseMaterialPresets(application, page, profile, screenshot) {
  const presets = [
    { id: 'matte-paint', label: 'Matte Paint', color: '#b05238', roughness: .86, metallic: 0, specular: .48 },
    { id: 'painted-metal', label: 'Painted Metal', color: '#285980', roughness: .36, metallic: .22, specular: .8 },
    { id: 'polished-metal', label: 'Polished Metal', color: '#d7dce4', roughness: .12, metallic: 1, specular: 1 },
    { id: 'glossy-plastic', label: 'Glossy Plastic', color: '#cb3549', roughness: .16, metallic: 0, specular: .9 },
    { id: 'emissive', label: 'Emissive', color: '#424754', roughness: .42, metallic: 0, specular: .5, emission: '#37aefa' },
    { id: 'alpha-cutout', label: 'Alpha Cutout', color: '#ffffff', roughness: .65, metallic: 0, specular: .5, cutoff: .55 },
  ]
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const source = join(profile, 'PBR preset doors.gltf')
  const fixture = JSON.parse(textureGraphFixture(await readFile(join(root, 'examples/3d/chorono-door-material-study.glb'))))
  fixture.images[0].uri = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 64, 64)
    for (let y = 0; y < 64; y += 16) for (let x = 0; x < 64; x += 16)
      if ((x + y) % 32 === 0) ctx.clearRect(x, y, 16, 16)
    return canvas.toDataURL()
  })
  await writeFile(source, JSON.stringify(fixture))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(source)
  const search = page.getByRole('searchbox', { name: 'Search 3D scene' })
  await search.fill('Door A')
  await page.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  await openModelMaterial(page)
  const notices = page.getByRole('alert').getByTitle('Dismiss')
  await notices.evaluateAll(buttons => buttons.forEach(button => button.click()))
  const go = name => openModelWorkspace(page.getByRole('navigation', { name: '3D workspace · Beta' }), name)
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const node = graph.getByRole('region', { name: 'Node connections', exact: true }).getByRole('button', { name: 'Material Output', exact: true })
  const settings = page.getByRole('complementary', { name: 'Material node settings' })
  const selector = settings.getByRole('combobox', { name: 'PBR preset', exact: true })
  const apply = settings.getByRole('button', { name: 'Apply preset', exact: true })
  const colorInput = settings.getByLabel('Base color', { exact: true })
  const linear = hex => [1, 3, 5].map(start => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4
  })
  await node.press('Enter')
  assert.equal(await selector.getByRole('option').count(), 7)
  for (const preset of presets) {
    await selector.selectOption(preset.id)
    const canvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
    try {
      const previous = await canvas.evaluate(canvas => canvas.toDataURL())
      await apply.press('Enter')
      await settings.getByText(`${preset.label} values applied.`, { exact: true }).waitFor()
      await page.waitForFunction(({ canvas, previous }) => canvas.toDataURL() !== previous, { canvas, previous })
    } finally { await canvas.dispose() }
    assert.equal(await colorInput.inputValue(), preset.color)
    if (screenshot && (preset.emission || preset.cutoff))
      await page.screenshot({ path: join(desktopOutput, `3d-preset-${preset.id}.png`), animations: 'disabled' })
    await openSceneExport(page)
    const output = join(profile, `preset-${preset.id}-doors.glb`)
    const glb = await saveModelGlb(application, page, output)
    for (const material of doorPaintMaterials(glb, 0)) {
      const pbr = material.pbrMetallicRoughness
      assert.equal(pbr.roughnessFactor, preset.roughness)
      assert.equal(pbr.metallicFactor, preset.metallic)
      assert.equal(pbr.baseColorTexture.texCoord ?? 0, 0)
      assert.equal(material.extensions?.KHR_materials_specular?.specularFactor ?? 1, preset.specular)
      const rgba = pbr.baseColorFactor ?? [1, 1, 1, 1]
      assert.equal(rgba[3], 1)
      assert.ok(linear(preset.color).every((value, channel) => Math.abs(value - rgba[channel]) < 1e-5))
      if (preset.emission) {
        assert.ok(linear(preset.emission).every((value, channel) => Math.abs(value - material.emissiveFactor[channel]) < 1e-5))
        assert.equal(material.extensions.KHR_materials_emissive_strength.emissiveStrength, 3)
      } else assert.deepEqual(material.emissiveFactor ?? [0, 0, 0], [0, 0, 0])
      assert.equal(material.alphaMode ?? 'OPAQUE', preset.cutoff ? 'MASK' : 'OPAQUE')
      if (preset.cutoff) {
        assert.equal(material.alphaCutoff, preset.cutoff)
        const alpha = await readGlbImagePixels(page, output, glb, pbr.baseColorTexture, [[8, 8], [24, 8]])
        assert.deepEqual(alpha.map(pixel => pixel[3]), [0, 255])
      }
    }
    if (screenshot) await writeFile(join(desktopOutput, `preset-${preset.id}-doors.glb`), await readFile(output))
    await go('Material')
    await node.press('Enter')
  }
  const detail = page.getByRole('button', { name: 'Apply & return', exact: true })
  await colorInput.fill('#e3e6ea')
  await detail.click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'PBR preset doors', exact: true })
  await scene.waitFor()
  const saved = await saveProject(application, page, join(profile, 'pbr-preset-doors.chorono.json'))
  const material = saved.projectModelScenes.find(item => item.name === 'PBR preset doors').model3d.content.instances.primary.materials.m0
  assert.equal(material.color, '#e3e6ea')
  assert.equal(material.alphaMode, 'mask')
  assert.equal(material.alphaCutoff, .55)
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
}

/** Exercise authored UVs across source, the two workspace views and GLB.
 * Selecting an edit channel must leave the sampled material attribute intact. */
async function exercisePrimitiveUv(application, page, profile, screenshot, pointOnly = false) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const restoreGallery = await createNamedScene(page, 'UV channels')
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspaces, name)
  await workspaces.getByRole('button', { name: 'Modeling', exact: true }).waitFor()
  const firstView = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await firstView.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).press('ArrowDown')
  await page.getByRole('button', { name: 'Add plane', exact: true }).press('Enter')
  await finishNumericPrimitive(page)
  const inspector = page.getByRole('region', { name: 'UV inspector', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const control = name => inspector.getByRole('button', { name, exact: true })
  const editChannel = inspector.getByRole('combobox', { name: 'Edit channel' })
  const field = name => inspector.getByRole('textbox', { name, exact: true })
  await go('UV Layout')
  await control('Duplicate UV channel').press('Enter')
  const uv1 = await editChannel.inputValue()
  assert.match(uv1, /^uv_[a-z0-9]+$/)
  await field('Channel name').fill('Detail')
  await control('Rename channel').press('Enter')
  await control('Move up').press('Enter')
  assert.deepEqual(await editChannel.getByRole('option').allTextContents(), ['UV1 · Detail', 'UV0'])

  await go('Material')
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const settings = page.getByRole('complementary', { name: 'Material node settings' })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  await addMaterialGraphNode(page, 'Checker')
  await addMaterialGraphNode(page, 'UV Transform')
  await settings.getByRole('combobox', { name: 'UV set', exact: true }).selectOption('1')
  await connectMaterialGraphPorts(connections, 'UV on UV Transform 1', 'UV on Checker 1')
  await connectMaterialGraphPorts(connections, 'Color Texture on Checker 1', 'Base Color Map on Material Output')
  await go('UV Layout')

  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas')
  const canvas = await viewport.elementHandle()
  const read = () => canvas.evaluate(element => element.toDataURL())
  // The inspector defaults to p0 even with no atlas selection. The footer
  // reports only an explicitly selected component of the current channel.
  const selectCorner = () => selectAtlasPoint(page, inspector, 'p0')
  await selectCorner()
  const before = await read()
  await enterNumber(field('U'), .375)
  await enterNumber(field('V'), .625)
  const point = inspector.getByRole('combobox', { name: 'Point', exact: true })
  assert.equal(await editChannel.inputValue(), uv1)
  assert.equal(await point.inputValue(), 'p0')
  await control('Apply UV point').press('Enter')
  await selectCorner()
  await atlas.getByText(/U 0\.375 · V 0\.625/).waitFor()
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas, before })
  const edited = await read()
  await editChannel.selectOption('uv_default')
  await selectCorner()
  await atlas.getByText(/U 0\.000 · V 1\.000/).waitFor()
  assert.equal(await read(), edited)
  await editChannel.selectOption(uv1)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await selectCorner()
  await atlas.getByText(/U 0\.000 · V 1\.000/).waitFor()
  await page.getByRole('button', { name: 'Redo', exact: true }).last().click()
  await selectCorner()
  await atlas.getByText(/U 0\.375 · V 0\.625/).waitFor()
  await canvas.dispose()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-editable-uv.png'), animations: 'disabled' })
  await resizeWindow(application, page, 820, 560)
  const panels = page.getByRole('tablist', { name: '3D panels', exact: true })
  await panels.getByRole('tab', { name: 'Inspector', exact: true }).click()
  assert.equal(await editChannel.inputValue(), uv1)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-editable-uv-compact.png'), animations: 'disabled' })
  await resizeWindow(application, page, 1440, 900)

  await openSceneExport(page)
  const file = join(profile, 'editable-uv-plane.glb')
  const glb = await saveModelGlb(application, page, file)
  const binary = await readFile(file)
  const primitive = glb.meshes[glb.nodes.find(node => node.name === 'Plane').mesh].primitives[0]
  const uv = accessorIndex => {
    const accessor = glb.accessors[accessorIndex], view = glb.bufferViews[accessor.bufferView]
    const start = 28 + binary.readUInt32LE(12) + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
    return [binary.readFloatLE(start), binary.readFloatLE(start + 4)]
  }
  assert.deepEqual(uv(primitive.attributes.TEXCOORD_0), [0, 0])
  assert.deepEqual(uv(primitive.attributes.TEXCOORD_1), [.375, .375])
  assert.equal(glb.materials[primitive.material].pbrMetallicRoughness.baseColorTexture.texCoord, 1)
  if (screenshot) await writeFile(join(desktopOutput, 'editable-uv-plane.glb'), binary)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'UV channels', exact: true })
  await scene.waitFor()
  const saved = await saveProject(application, page, join(profile, 'editable-uv.chorono.json'))
  const [detail, base] = saved.projectModelScenes.find(item => item.name === 'UV channels').model3d.modeling.objects[0].uv.channels
  assert.deepEqual([detail.id, detail.name, detail.set, detail.points.p0], [uv1, 'Detail', 1, [.375, .625]])
  assert.deepEqual([base.id, base.set, base.points.p0], ['uv_default', 0, [0, 1]])
  if (pointOnly) {
    await openUvVerificationProject(page, join(profile, 'editable-uv.chorono.json'))
    await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  }
  await scene.click()
  await page.getByRole('treeitem', { name: 'Plane', exact: true }).click()
  await go('UV Layout')
  await editChannel.selectOption(uv1)
  await selectCorner()
  await atlas.getByText(/U 0\.375 · V 0\.625/).waitFor()
  if (pointOnly) return
  await go('Texture Edit')
  const set = page.getByRole('region', { name: 'Texture Set', exact: true })
  await set.getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  await set.getByRole('combobox', { name: 'Texture set UV channel', exact: true }).selectOption(uv1)
  const expectedMaskPixels = await exerciseTextureGroupMask(page)
  await go('Material')
  await connectLayerStackOutput(page)
  if (screenshot) {
    await go('Texture Edit')
    await page.screenshot({ path: join(desktopOutput, '3d-texture-group-mask.png'), animations: 'disabled' })
  }
  await openSceneExport(page)
  const stackPath = join(profile, 'layer-stack-native-mask.glb')
  const stackGlb = await saveModelGlb(application, page, stackPath)
  const plane = stackGlb.meshes[stackGlb.nodes.find(node => node.name === 'Plane').mesh].primitives[0]
  const map = stackGlb.materials[plane.material].pbrMetallicRoughness.baseColorTexture
  assert.equal(map.texCoord, 1)
  assert.deepEqual(await readGlbImagePixels(page, stackPath, stackGlb, map, [[8, 8], [128, 282]]), expectedMaskPixels)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const maskPath = join(profile, 'native-layer-masks.chorono.json')
  const painted = await saveProject(application, page, maskPath)
  const maskLayers = painted.projectModelScenes.find(item => item.name === 'UV channels').model3d.textureSets.sets[0].layers
  const group = maskLayers.find(layer => layer.kind === 'group')
  const anchor = maskLayers.find(layer => layer.mask?.source.kind === 'anchor')
  assert.equal(group.mode, 'isolated')
  assert.equal(group.mask.source.strokes.length, 1)
  assert.deepEqual(group.mask.effects.map(effect => effect.kind), ['invert', 'blur', 'levels'])
  assert.equal(anchor.mask.source.stage, 'result')
  assert.equal(anchor.mask.source.layerId, maskLayers[0].id)
  if (screenshot) {
    await writeFile(join(desktopOutput, 'native-layer-masks.chorono.json'), await readFile(maskPath))
    await writeFile(join(desktopOutput, 'layer-stack-native-mask.glb'), await readFile(stackPath))
  }
  console.log('Texture groups and masks: Multiply isolation, mask stroke and ordered effects, anchor updates, portable source, and UV1 GLB pixels verified.')
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await restoreGallery()
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()

  const baselinePath = join(profile, 'before-native-mask-reopen.chorono.json')
  await saveProject(application, page, baselinePath)
  await openUvVerificationProject(page, maskPath)
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await scene.dblclick()
  await page.getByRole('treeitem', { name: 'Plane', exact: true }).click()
  await go('Texture Edit')
  const layers = page.getByRole('region', { name: 'Texture layers', exact: true })
  await layers.getByRole('button', { name: 'Fill 3', exact: true }).click()
  await layers.getByRole('button', { name: 'Edit mask', exact: true }).click()
  const reopenedMask = page.getByRole('img', { name: 'Texture mask preview', exact: true })
  await reopenedMask.waitFor()
  await page.waitForFunction(canvas => canvas.getContext('2d').getImageData(8, 8, 1, 1).data[0] === 153, await reopenedMask.elementHandle())
  await page.getByRole('button', { name: /Back$/ }).click()
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  await openUvVerificationProject(page, baselinePath)
  console.log('Portable mask reopened with the saved anchor coverage.')
}

/** Author an isolated group with separate mask paint, then source another
 * mask from an earlier layer. Return pixels for the normal GLB output path. */
async function exerciseTextureGroupMask(page) {
  const layers = page.getByRole('region', { name: 'Texture layers', exact: true })
  const mask = layers.getByRole('region', { name: 'Layer Mask', exact: true })
  const button = name => layers.getByRole('button', { name, exact: true })
  const number = name => layers.getByRole('textbox', { name, exact: true })
  const options = name => layers.getByRole('combobox', { name, exact: true })
  const preview = page.getByRole('region', { name: 'Texture preview', exact: true })
  const color = preview.getByRole('img', { name: 'Layered texture preview', exact: true })
  const coverage = preview.getByRole('img', { name: 'Texture mask preview', exact: true })
  const pixel = async (canvas, u, v, expected) => {
    await canvas.waitFor()
    await page.waitForFunction(({ canvas, u, v, expected }) => {
      const data = canvas.getContext('2d').getImageData(Math.floor(u * canvas.width), Math.floor(v * canvas.height), 1, 1).data
      return expected.every((value, i) => value === data[i])
    }, { canvas: await canvas.elementHandle(), u, v, expected })
    await preview.locator('[aria-busy="false"]').waitFor()
  }
  const black = [0, 0, 0, 255], white = [255, 255, 255, 255]
  await button('Add Fill Layer').click()
  await layers.getByLabel('Fill value', { exact: true }).fill('#000000')
  await pixel(color, .5, .5, black)
  await button('Add Group').click()
  await button('Add Fill Layer').click()
  await options('Layer blend').selectOption('multiply')
  await pixel(color, .5, .5, white)
  await button('Group 1').click()
  await options('Group mode').selectOption('pass-through')
  await pixel(color, .5, .5, black)
  await options('Group mode').selectOption('isolated')
  await pixel(color, .5, .5, white)

  await button('Add Layer Mask').click()
  await enterNumber(number('Mask fill value'), 0)
  await button('Edit mask').click()
  await enterNumber(number('Brush diameter'), 400)
  await pixel(coverage, .25, .55, black)
  const bounds = await coverage.boundingBox()
  await page.mouse.click(bounds.x + .25 * bounds.width, bounds.y + .55 * bounds.height)
  await pixel(coverage, .25, .55, white)
  await pixel(coverage, .85, .5, black)
  await button('Add mask effect').click()
  await options('Mask effect type').selectOption('blur')
  await button('Add mask effect').click()
  await options('Mask effect type').selectOption('levels')
  await button('Add mask effect').click()
  await enterNumber(number('Mask gamma'), 2)
  const order = mask.getByRole('list', { name: 'Mask effect order', exact: true })
  assert.deepEqual(await order.locator('strong').allTextContents(), ['1. Invert', '2. Blur', '3. Levels'])
  await button('Move effect 3. Levels earlier').click()
  assert.deepEqual(await order.locator('strong').allTextContents(), ['1. Invert', '2. Levels', '3. Blur'])
  await button('Move effect 2. Levels later').click()
  await pixel(coverage, .25, .55, black)
  await pixel(coverage, .85, .5, white)
  await button('Edit mask').click()
  await pixel(color, .25, .55, black)
  await pixel(color, .85, .5, white)

  await button('Fill 1').click()
  await enterNumber(number('Layer opacity'), .4)
  await button('Add Fill Layer').click()
  await layers.getByLabel('Fill value', { exact: true }).fill('#b44227')
  await button('Add Layer Mask').click()
  await options('Mask source').selectOption('anchor')
  await options('Mask anchor').selectOption({ label: 'Fill 1' })
  await button('Edit mask').click()
  await pixel(coverage, .5, .5, [102, 102, 102, 255])
  await options('Anchor stage').selectOption('source')
  await pixel(coverage, .5, .5, white)
  await options('Anchor stage').selectOption('result')
  await button('Fill 1').click()
  // The shared inspector first publishes the newly selected layer's value.
  const opacity = number('Layer opacity')
  await page.waitForFunction(input => Number(input.value) === .4, await opacity.elementHandle())
  await opacity.fill('0.6')
  await opacity.press('Enter')
  await page.waitForFunction(input => Number(input.value) === .6, await opacity.elementHandle())
  await button('Fill 3').click()
  await pixel(coverage, .5, .5, [153, 153, 153, 255])
  await button('Edit mask').click()
  const expected = [[214, 176, 172, 255], [155, 56, 32, 214]]
  await pixel(color, 8.5 / 512, 8.5 / 512, expected[0])
  await pixel(color, 128.5 / 512, 282.5 / 512, expected[1])
  return expected
}

/** Load the same two-door source, connect the shared Checker, and give
 * Door B its own render UV channel through the normal editor controls. */
async function prepareImportedUvDoors(page, profile, name) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const fixture = join(profile, `${name}.glb`)
  await writeFile(fixture, await readFile(join(root, 'examples/3d/chorono-door-material-study.glb')))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(fixture)
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspaces, name)
  const search = page.getByRole('searchbox', { name: 'Search 3D scene' })
  const pickDoor = async name => {
    await search.fill(name)
    await page.getByRole('treeitem', { name, exact: true }).click()
  }
  await pickDoor('Door A')
  const imports = page.getByRole('alert').getByTitle('Dismiss')
  await imports.evaluateAll(buttons => buttons.forEach(button => button.click()))
  await page.getByRole('button', { name: 'Edit material', exact: true }).click()
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  const graphNode = name => connections.getByRole('button', { name, exact: true }).press('Enter')
  const slots = page.getByRole('region', { name: 'Material slots', exact: true })
  const baseUv = slots.getByRole('combobox', { name: 'Base color UV', exact: true })
  const users = page.getByRole('region', { name: 'Material assignment', exact: true }).locator('details')
  await graphNode('Material Output')
  await page.getByRole('complementary', { name: 'Material node settings' }).getByLabel('Base color', { exact: true }).fill('#f8f5ef')
  await addMaterialGraphNode(page, 'Checker')
  await connectMaterialGraphPorts(connections, 'Color Texture on Checker 1', 'Base Color Map on Material Output')
  await baseUv.selectOption('uv_source0')
  if (await users.getAttribute('open') === null) await users.getByText('Used By (2)', { exact: true }).click()
  await users.getByRole('button', { name: 'Select Door B', exact: true }).click()
  assert.equal(await baseUv.inputValue(), '')

  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const editChannel = uv.getByRole('combobox', { name: 'Edit channel', exact: true })
  const field = name => uv.getByRole('textbox', { name, exact: true })
  await go('UV Layout')
  await uv.getByRole('combobox', { name: 'Mesh', exact: true }).selectOption('g0')
  await uv.getByRole('button', { name: 'Duplicate UV channel', exact: true }).press('Enter')
  const detail = await editChannel.inputValue()
  assert.match(detail, /^uv_[a-z0-9]+$/)
  await field('Channel name').fill('Door B detail')
  await uv.getByRole('button', { name: 'Rename channel', exact: true }).press('Enter')
  await go('Material')
  await baseUv.selectOption(detail)
  await users.getByText('Used By (2)', { exact: true }).waitFor()

  await go('UV Layout')
  return { fixture, modes, go, pickDoor, baseUv, uv, field, editChannel, detail }
}

/** Edit and export a vertex UV while both doors use the shared Checker. */
async function exerciseImportedUv(application, page, profile, screenshot) {
  const { modes, go, pickDoor, baseUv, uv, field, editChannel, detail } =
    await prepareImportedUvDoors(page, profile, 'Imported UV doors')
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  await uv.getByRole('combobox', { name: 'Point', exact: true }).selectOption('p88')
  const canvas = await page.getByRole('region', { name: '3D viewport 1', exact: true }).locator('canvas').elementHandle()
  const read = () => canvas.evaluate(element => element.toDataURL())
  const before = await read()
  await enterNumber(field('U'), .42)
  await enterNumber(field('V'), .58)
  await uv.getByRole('button', { name: 'Apply UV point', exact: true }).press('Enter')
  await selectAtlasPoint(page, uv, 'p88')
  await atlas.getByText(/U 0\.420 · V 0\.580/).waitFor()
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas, before })
  const edited = await read()
  await editChannel.selectOption('uv_source0')
  await selectAtlasPoint(page, uv, 'p88')
  await atlas.getByText(/U 0\.000 · V 0\.000/).waitFor()
  assert.equal(await read(), edited)
  await editChannel.selectOption(detail)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await selectAtlasPoint(page, uv, 'p88')
  await atlas.getByText(/U 0\.000 · V 0\.000/).waitFor()
  await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
  await selectAtlasPoint(page, uv, 'p88')
  await atlas.getByText(/U 0\.420 · V 0\.580/).waitFor()
  await canvas.dispose()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-imported-door-uv.png'), animations: 'disabled' })
  await resizeWindow(application, page, 820, 560)
  await page.getByRole('tablist', { name: '3D panels', exact: true }).getByRole('tab', { name: 'Inspector', exact: true }).click()
  assert.equal(await editChannel.inputValue(), detail)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-imported-door-uv-compact.png'), animations: 'disabled' })
  await resizeWindow(application, page, 1440, 900)
  await go('Material')
  assert.equal(await baseUv.inputValue(), detail)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-imported-door-material-binding.png'), animations: 'disabled' })

  await openSceneExport(page)
  const file = join(profile, 'two-door-mesh-uv-bindings.glb')
  const glb = await saveModelGlb(application, page, file)
  const bytes = await readFile(file)
  const a = doorPaintPrimitive(glb, 'Door A'), b = doorPaintPrimitive(glb, 'Door B')
  const maps = [a, b].map(primitive => glb.materials[primitive.material].pbrMetallicRoughness.baseColorTexture)
  assert.deepEqual(maps.map(map => map.texCoord ?? 0), [0, 1])
  assert.equal(glb.textures[maps[0].index].source, glb.textures[maps[1].index].source)
  assert.deepEqual(glb.materials[a.material].pbrMetallicRoughness.baseColorFactor, glb.materials[b.material].pbrMetallicRoughness.baseColorFactor)
  const uvAt = (attribute, vertex) => {
    const accessor = glb.accessors[attribute], view = glb.bufferViews[accessor.bufferView]
    const start = 28 + bytes.readUInt32LE(12) + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + (view.byteStride ?? 8) * vertex
    return [bytes.readFloatLE(start), bytes.readFloatLE(start + 4)]
  }
  assert.deepEqual(uvAt(a.attributes.TEXCOORD_0, 88), [0, 1])
  assert.deepEqual(uvAt(b.attributes.TEXCOORD_0, 88), [0, 1])
  assert.deepEqual(uvAt(b.attributes.TEXCOORD_1, 88), [Math.fround(.42), Math.fround(1 - .58)])
  assert.equal(a.attributes.TEXCOORD_1, undefined)
  assert.deepEqual(await readGlbImagePixels(page, file, glb, maps[1], [[16, 16], [48, 16]]), [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'two-door-mesh-uv-bindings.glb'), bytes)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Imported UV doors', exact: true })
  await scene.waitFor()
  const saved = await saveProject(application, page, join(profile, 'imported-uv-doors.chorono.json'))
  const instance = saved.projectModelScenes.find(item => item.name === 'Imported UV doors').model3d.content.instances.primary
  assert.deepEqual(instance.materialUvBindings, { n1: { p0: { map: 'uv_source0' } }, n2: { p0: { map: detail } } })
  assert.equal(instance.meshUvs.n1, undefined)
  assert.deepEqual(instance.meshUvs.n2.g0.channels.find(channel => channel.id === detail).points, { p88: [.42, .58] })
  assert.equal(instance.materialBindings, undefined)
  assert.equal(instance.materialAssets, undefined)
  assert.equal(instance.materials.m0.graph.nodes.find(node => node.kind === 'checker').tilesU, 8)
  await scene.click()
  await pickDoor('Door B')
  await go('UV Layout')
  await editChannel.selectOption(detail)
  await uv.getByRole('combobox', { name: 'Point', exact: true }).selectOption('p88')
  await selectAtlasPoint(page, uv, 'p88')
  await atlas.getByText(/U 0\.420 · V 0\.580/).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
}

/** Read the triangle draw stream from exported (or source) glTF accessors.
 * Account for indexed/unindexed data and buffer-view strides. */
function glbUvDrawStream(bytes, glb, primitive, set) {
  const dataOffset = 28 + bytes.readUInt32LE(12)
  const at = (id, row, lanes, width, read) => {
    const accessor = glb.accessors[id], view = glb.bufferViews[accessor.bufferView]
    const offset = dataOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + row * (view.byteStride ?? lanes * width)
    return Array.from({ length: lanes }, (_, lane) => read.call(bytes, offset + lane * width))
  }
  const index = glb.accessors[primitive.indices]
  const readers = { 5121: [1, bytes.readUInt8], 5123: [2, bytes.readUInt16LE], 5125: [4, bytes.readUInt32LE] }
  return Array.from({ length: index?.count ?? glb.accessors[primitive.attributes.POSITION].count }, (_, ordinal) => {
    const vertex = index ? at(primitive.indices, ordinal, 1, ...readers[index.componentType])[0] : ordinal
    return {
      position: at(primitive.attributes.POSITION, vertex, 3, 4, bytes.readFloatLE),
      uv: at(primitive.attributes[`TEXCOORD_${set}`], vertex, 2, 4, bytes.readFloatLE),
    }
  })
}

/** The inspector point selector and atlas selection are separate controls. */
async function selectAtlasPoint(page, inspector, id) {
  const selection = inspector.getByRole('region', { name: 'UV selection', exact: true })
  await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('point')
  await chooseUvComponents(selection, id)
  assert.deepEqual(await selectedUvComponents(page), [id])
}

/** Choose exact source components, including overlapping UVs, without materializing a full inspector list. */
async function chooseUvComponents(panel, ids) {
  const lookup = panel.getByRole('textbox', { name: 'UV component IDs', exact: true })
  if (!await lookup.isVisible()) await panel.getByText('Select by ID', { exact: true }).click()
  await lookup.fill((Array.isArray(ids) ? ids : [ids]).join(' '))
  await panel.getByRole('button', { name: 'Select UV components by ID', exact: true }).click()
}

async function selectedUvComponents(page) {
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  return (await atlas.getAttribute('data-uv-selection') ?? '').split(' ').filter(Boolean)
}

/** Project exact source faces in the packaged viewport. Compare saved
 * geometry and UVs by original triangle corner, including shared vertices. */
async function exerciseUvProjection(application, page, profile, screenshot) {
  const name = 'UV Projection doors'
  const { fixture, modes, go, pickDoor, uv, detail } = await prepareImportedUvDoors(page, profile, name)
  const source = await readFile(fixture)
  const gltf = JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12)).toString())
  const sourceStream = glbUvDrawStream(source, gltf, doorPaintPrimitive(gltf, 'Door B'), 0)
  const method = uv.getByRole('combobox', { name: 'Projection', exact: true })
  const preview = uv.getByRole('button', { name: 'Preview projection', exact: true })
  const apply = uv.getByRole('button', { name: 'Apply projection', exact: true })
  const cancel = uv.getByRole('button', { name: 'Cancel projection', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = await viewport.locator('canvas').elementHandle()
  const read = () => canvas.evaluate(element => element.toDataURL())
  const waitForImage = (before, equals) => page.waitForFunction(({ canvas, before, equals }) =>
    (canvas.toDataURL() === before) === equals, { canvas, before, equals })
  const capture = async (file) => {
    if (!screenshot) return
    await uv.getByRole('heading', { name: 'UV Projection', exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(desktopOutput, file), animations: 'disabled' })
  }
  const exportAndCheck = async (kind, expectedFaces, expectedUv) => {
    await openSceneExport(page)
    const file = join(profile, `${kind}-selected-door-faces.glb`)
    const glb = await saveModelGlb(application, page, file), bytes = await readFile(file)
    const a = doorPaintPrimitive(glb, 'Door A'), b = doorPaintPrimitive(glb, 'Door B')
    const maps = [a, b].map(primitive => glb.materials[primitive.material].pbrMetallicRoughness.baseColorTexture)
    assert.deepEqual(maps.map(map => map.texCoord ?? 0), [0, 1])
    assert.equal(glb.textures[maps[0].index].source, glb.textures[maps[1].index].source)
    assert.deepEqual(glbUvDrawStream(bytes, glb, a, 0), sourceStream)
    assert.deepEqual(glbUvDrawStream(bytes, glb, b, 0), sourceStream)
    const projected = glbUvDrawStream(bytes, glb, b, 1)
    assert.equal(projected.length, sourceStream.length)
    projected.forEach(({ position, uv }, corner) => {
      assert.deepEqual(position, sourceStream[corner].position)
      const face = Math.floor(corner / 3)
      if (!expectedFaces.includes(face)) assert.deepEqual(uv, sourceStream[corner].uv, `Unselected corner ${corner}`)
      else {
        const expected = expectedUv(face, position)
        assert.ok(uv.every((value, axis) => Math.abs(value - expected[axis]) < 1e-6), `Projected corner ${corner}: ${uv} vs ${expected}.`)
      }
    })
    assert.deepEqual(await readGlbImagePixels(page, file, glb, maps[1], [[16, 16], [48, 16]]),
      [[19, 52, 74, 255], [242, 241, 208, 255]])
    if (screenshot) await writeFile(join(desktopOutput, `${kind}-selected-door-faces.glb`), bytes)
    await go('UV Layout')
  }

  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const pick = uv.getByRole('button', { name: 'Pick faces in viewport', exact: true })
  assert.equal(await pick.getAttribute('aria-pressed'), 'true')
  const box = await viewport.locator('canvas').boundingBox()
  await viewport.locator('canvas').click({ position: { x: box.width / 2, y: box.height * .66 } })
  assert.equal((await selectedUvComponents(page)).length, 1)
  await uv.locator('[data-uv-selection-info]').filter({ hasText: /Face ID f/ }).waitFor()
  await chooseUvComponents(uv, ['f44'])
  const before = await read()
  await capture('3d-planar-before.png')
  await preview.click()
  await cancel.waitFor()
  await waitForImage(before, false)
  await capture('3d-planar-preview.png')
  await cancel.click()
  await waitForImage(before, true)
  await preview.click()
  await waitForImage(before, false)
  const planar = await read()
  await apply.click()
  await apply.waitFor({ state: 'hidden' })
  await waitForImage(planar, true)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await waitForImage(before, true)
  await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
  await waitForImage(planar, true)
  // Lower panel spans 0.60 m in X, 0.93 m in Y and 0.08 m in Z.
  const frontUv = ([x, y]) => [.5 + x / .93, 1 - y / .93]
  await exportAndCheck('planar', [44], (_, position) => frontUv(position))

  await chooseUvComponents(uv, ['f36', 'f37', 'f44', 'f45'])
  await method.selectOption('box')
  const boxCanvas = await viewport.locator('canvas').elementHandle()
  const beforeBox = await boxCanvas.evaluate(element => element.toDataURL())
  await preview.click()
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas: boxCanvas, before: beforeBox })
  await capture('3d-box-preview.png')
  if (screenshot) {
    await resizeWindow(application, page, 820, 560)
    await page.getByRole('tablist', { name: '3D panels', exact: true }).getByRole('tab', { name: 'Inspector', exact: true }).click()
    await apply.scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(desktopOutput, '3d-box-preview-compact.png'), animations: 'disabled' })
    await resizeWindow(application, page, 1440, 900)
  }
  await apply.click()
  await apply.waitFor({ state: 'hidden' })
  await exportAndCheck('box', [36, 37, 44, 45], (face, position) =>
    face >= 44 ? frontUv(position) : [.5 - position[2] / .93, 1 - position[1] / .93])
  await canvas.dispose()
  await boxCanvas.dispose()

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  const project = await saveProject(application, page, join(profile, 'uv-projection.chorono.json'))
  const instance = project.projectModelScenes.find(item => item.name === name).model3d.content.instances.primary
  assert.equal(instance.meshUvs.n1, undefined)
  assert.equal(instance.materialBindings, undefined)
  assert.equal(instance.materials.m0.graph.nodes.some(node => node.kind === 'checker'), true)
  const corners = instance.meshUvs.n2.g0.channels.find(channel => channel.id === detail).corners
  assert.deepEqual(Object.keys(corners).sort(), [36, 37, 44, 45].flatMap(face => [0, 1, 2].map(i => `c${3 * face + i}`)).sort())
  await scene.click()
  await pickDoor('Door B')
  await go('UV Layout')
  await uv.getByRole('combobox', { name: 'Edit channel', exact: true }).selectOption(detail)
  await uv.getByRole('combobox', { name: 'Point', exact: true }).selectOption('c132')
  await selectAtlasPoint(page, uv, 'c132')
  await page.getByRole('region', { name: 'UV layout', exact: true }).getByText(/c132 · U 0\.177 · V 1\.000/).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  console.log('Planar and Box: two-door Checker preview, Cancel, Undo/Redo and binary GLB UVs verified.')
}

/** Verify a native unit cylinder/sphere GLB against its original draw stream
 * and analytical UVs. Check seam duplicates and each pole's wedge separately. */
function verifyAngularUvDrawStream(kind, original, projected, unselected) {
  assert.equal(projected.length, original.length)
  const cylinder = kind === 'cylinder'
  assert.equal(projected.length / 3, cylinder ? 92 : 720)
  const epsilon = 1e-6
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < epsilon, `${kind}: ${actual} ≠ ${expected}`)
  const seam = new Set()
  for (let i = 0; i < projected.length; i += 3) {
    const ordinal = i / 3
    const face = cylinder ? ordinal < 48 ? Math.floor(ordinal / 2) : ordinal < 70 ? 24 : 25
      : ordinal < 24 ? ordinal : ordinal >= 696 ? ordinal - 336 : 24 + Math.floor((ordinal - 24) / 2)
    const triangle = projected.slice(i, i + 3)
    triangle.forEach(({ position: [x, y, z], uv: [u, v] }, corner) => {
      assert.deepEqual(triangle[corner].position, original[i + corner].position)
      if (face === unselected) {
        assert.deepEqual([u, v], original[i + corner].uv)
        return
      }
      if (cylinder && face >= 24) {
        const top = face === 24
        near(u, (top ? .25 : .75) + x / 4)
        near(v, 1 / 6 + (top ? z : -z) / 4)
        return
      }
      const radial = Math.hypot(x, z)
      near(v, cylinder ? 1 - (y + .5) * 2 / 3 : .5 - Math.atan2(y, radial) / Math.PI)
      if (radial < epsilon) {
        const others = triangle.filter((_, index) => index !== corner)
        near(u, (others[0].uv[0] + others[1].uv[0]) / 2)
      } else {
        const turn = Math.atan2(-z, x) / (2 * Math.PI)
        near(u - turn, Math.round(u - turn))
        if (x > epsilon && Math.abs(z) < epsilon) seam.add(Math.round(u))
      }
    })
    if (face !== unselected && (!cylinder || face < 24)) {
      const u = triangle.map(vertex => vertex.uv[0])
      assert.ok(Math.max(...u) - Math.min(...u) - 1 / 24 < epsilon, 'The triangle interior must not cross the full seam.')
    }
  }
  assert.deepEqual(Array.from(seam).sort(), [0, 1])
}

/** Exercise both angular modes with live Checker, Cancel and a binary GLB
 * from the normal export route. Keep one logical side face as a control. */
async function exerciseAngularUvProjection(application, page, profile, screenshot) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspaces, name)
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const inspector = page.getByRole('region', { name: 'UV inspector', exact: true })
  const controls = name => inspector.getByRole('button', { name, exact: true })
  const canvasLocator = viewport.locator('canvas')

  for (const [kind, label, skippedFace] of [['cylinder', 'Cylinder', 14], ['sphere', 'Sphere', 182]]) {
    await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
    const name = `${label} UV projection`
    const restoreGallery = await createNamedScene(page, name)
    await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
    await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).press('ArrowDown')
    await page.getByRole('button', { name: `Add ${kind}`, exact: true }).press('Enter')
    await finishNumericPrimitive(page)

    await go('Material')
    const graph = page.getByRole('region', { name: 'Material graph', exact: true })
    const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
    await addMaterialGraphNode(page, 'Checker')
    await connectMaterialGraphPorts(connections, 'Color Texture on Checker 1', 'Base Color Map on Material Output')

    const exportStream = async (filename) => {
      await openSceneExport(page)
      const file = join(profile, filename)
      const glb = await saveModelGlb(application, page, file), bytes = await readFile(file)
      const primitive = glb.meshes[glb.nodes.find(node => node.name === label).mesh].primitives[0]
      return { file, glb, bytes, primitive, stream: glbUvDrawStream(bytes, glb, primitive, 0) }
    }
    const original = await exportStream(`${kind}-before-projection.glb`)
    await go('UV Layout')
    await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
    if (kind === 'cylinder') {
      const component = inspector.getByRole('combobox', { name: 'UV component', exact: true })
      await component.selectOption('edge')
      await chooseUvComponents(inspector, 'v0_v2')
      await controls('Edge loop').click()
      assert.equal((await selectedUvComponents(page)).length, 24)
      await chooseUvComponents(inspector, ['v0_v2', 'v1_v3'])
      await controls('Shortest edge path').click()
      assert.equal((await selectedUvComponents(page)).length, 3)
      await component.selectOption('face')
    }
    const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
    const count = kind === 'cylinder' ? 26 : 384
    assert.equal(await atlas.locator('[data-uv-face]').count(), count)
    await chooseUvComponents(inspector, Array.from({ length: count }, (_, i) => `f${i}`).filter(id => id !== `f${skippedFace}`))
    await inspector.getByRole('combobox', { name: 'Projection', exact: true }).selectOption(kind)
    assert.equal(await inspector.getByRole('combobox', { name: 'Projection axis', exact: true }).inputValue(), 'y')
    const canvas = await canvasLocator.elementHandle()
    const read = () => canvas.evaluate(element => element.toDataURL())
    const waitForImage = (before, equals) => page.waitForFunction(({ canvas, before, equals }) =>
      (canvas.toDataURL() === before) === equals, { canvas, before, equals })
    const before = await read()
    const preview = controls('Preview projection'), apply = controls('Apply projection'), cancel = controls('Cancel projection')
    await preview.click()
    await cancel.waitFor()
    await waitForImage(before, false)
    await cancel.click()
    await waitForImage(before, true)
    await preview.click()
    await waitForImage(before, false)
    const projected = await read()
    if (screenshot) await page.screenshot({ path: join(desktopOutput, `3d-${kind}-uv-preview.png`), animations: 'disabled' })
    await apply.click()
    await apply.waitFor({ state: 'hidden' })
    await waitForImage(projected, true)
    await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
    await waitForImage(before, true)
    await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
    await waitForImage(projected, true)
    await canvas.dispose()

    const filename = `${kind}-selected-faces.glb`
    const { file, glb, bytes, primitive, stream } = await exportStream(filename)
    verifyAngularUvDrawStream(kind, original.stream, stream, skippedFace)
    const map = glb.materials[primitive.material].pbrMetallicRoughness.baseColorTexture
    assert.equal(map.texCoord ?? 0, 0)
    assert.equal(glb.samplers[glb.textures[map.index].sampler].wrapS ?? 10497, 10497)
    assert.deepEqual(await readGlbImagePixels(page, file, glb, map, [[16, 16], [48, 16]]),
      [[19, 52, 74, 255], [242, 241, 208, 255]])
    if (screenshot) await writeFile(join(desktopOutput, filename), bytes)

    await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
    await scene.waitFor()
    await chooseCommand(page, 'Edit', 'Undo')
    await chooseCommand(page, 'Edit', 'Undo')
    await scene.waitFor({ state: 'hidden' })
    await restoreGallery()
    await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
    console.log(`${label}: live Checker, Cancel, Undo/Redo, seam and GLB coordinates verified.`)
  }
}

/** Check linked viewport/atlas selection and two-face UV cutting on the
 * original indexed GLB. Keep the other door and unselected corners as controls. */
async function exerciseUvSeams(application, page, profile, screenshot) {
  const name = 'UV seam doors'
  const { fixture, modes, go, uv, field, pickDoor, detail } = await prepareImportedUvDoors(page, profile, name)
  const source = await readFile(fixture)
  const sourceGlb = JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12)).toString())
  const original = glbUvDrawStream(source, sourceGlb, doorPaintPrimitive(sourceGlb, 'Door B'), 0)
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const mode = selection.getByRole('combobox', { name: 'UV component', exact: true })
  const button = name => selection.getByRole('button', { name, exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const overlay = viewport.getByLabel('UV viewport selection', { exact: true })
  const canvas = viewport.locator('canvas')
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()

  // The lower painted quad has two indexed triangles (f44 and f45).
  await chooseUvComponents(selection, 'f44')
  assert.equal(await overlay.getAttribute('data-uv-selection'), 'f44')
  const path = overlay.locator('path').first()
  await page.waitForFunction(el => el.getAttribute('d')?.startsWith('M'), await path.elementHandle())
  const polygon = (await path.getAttribute('d')).match(/-?[0-9.]+/g).map(Number)
  assert.equal(polygon.length, 6)
  const vertices = [0, 2, 4].map(i => ({ x: polygon[i], y: polygon[i + 1] }))
  const center = { x: (vertices[0].x + vertices[1].x + vertices[2].x) / 3, y: (vertices[0].y + vertices[1].y + vertices[2].y) / 3 }
  const near = (point, inset = 3) => {
    const length = Math.hypot(center.x - point.x, center.y - point.y)
    return { x: point.x + (center.x - point.x) * inset / length, y: point.y + (center.y - point.y) * inset / length }
  }

  await mode.selectOption('point')
  await chooseUvComponents(selection, 'p88')
  assert.equal(await overlay.getAttribute('data-uv-selection'), 'p88')
  assert.equal(await button('Pick points in viewport').getAttribute('aria-pressed'), 'true')
  await canvas.click({ position: near(vertices[2]) })
  assert.equal(await atlas.getAttribute('data-uv-selection'), 'p89')

  const sync = selection.getByRole('checkbox', { name: 'Sync UV selection', exact: true })
  await sync.uncheck()
  await canvas.click({ position: near(vertices[0]) })
  assert.equal(await overlay.getAttribute('data-uv-selection'), 'p88')
  assert.equal(await atlas.getAttribute('data-uv-selection'), 'p89')
  await sync.check()

  await atlas.getByRole('button', { name: 'Box select UV', exact: true }).click()
  const chartPoint = await atlas.locator('[data-uv-point="p88"]').boundingBox()
  const px = chartPoint.x + chartPoint.width / 2, py = chartPoint.y + chartPoint.height / 2
  await page.mouse.move(px - 7, py - 7)
  await page.mouse.down()
  await page.mouse.move(px + 7, py + 7, { steps: 5 })
  await page.mouse.up()
  assert.ok((await atlas.getAttribute('data-uv-selection')).split(' ').includes('p88'))
  assert.equal(await overlay.getAttribute('data-uv-selection'), await atlas.getAttribute('data-uv-selection'))
  await atlas.getByRole('button', { name: 'Box select UV', exact: true }).click()

  await mode.selectOption('edge')
  const edge = 'v89_v90', middle = { x: (vertices[1].x + vertices[2].x) / 2, y: (vertices[1].y + vertices[2].y) / 2 }
  await canvas.click({ position: near(middle) })
  assert.equal(await atlas.getAttribute('data-uv-selection'), edge)
  const selectionInfo = selection.locator('[data-uv-selection-info]')
  const read = () => canvas.evaluate(el => el.toDataURL())
  const before = await read()
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  await button('Mark Seam').click()
  await selectionInfo.filter({ hasText: '· Seam' }).waitFor()
  assert.equal(await read(), before)
  await button('Clear Seam').click()
  assert.equal(await selectionInfo.textContent(), '1 edge selected')
  await undo.press('Enter')
  await selectionInfo.filter({ hasText: '· Seam' }).waitFor()
  await mode.selectOption('island')
  assert.equal(await atlas.locator('[data-uv-component="i45"]').count(), 0)
  await mode.selectOption('edge')
  await chooseUvComponents(selection, edge)
  await button('Cut UV').click()
  await selectionInfo.filter({ hasText: '· Cut' }).waitFor()
  assert.equal(await read(), before)
  await undo.press('Enter')
  await selectionInfo.filter({ hasText: '· Seam' }).waitFor()
  await redo.press('Enter')
  await selectionInfo.filter({ hasText: '· Cut' }).waitFor()
  await mode.selectOption('island')
  await chooseUvComponents(selection, 'i45')
  assert.equal(await overlay.getAttribute('data-uv-selection'), 'i45')
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-seam-selection.png'), animations: 'disabled' })

  await mode.selectOption('point')
  await chooseUvComponents(selection, 'c135')
  await uv.getByRole('combobox', { name: 'Point', exact: true }).selectOption('c135')
  await enterNumber(field('U'), .25)
  await enterNumber(field('V'), .25)
  await uv.getByRole('button', { name: 'Apply UV point', exact: true }).press('Enter')
  await openSceneExport(page)
  const file = join(profile, 'uv-seam-doors.glb')
  const glb = await saveModelGlb(application, page, file), bytes = await readFile(file)
  const a = doorPaintPrimitive(glb, 'Door A'), b = doorPaintPrimitive(glb, 'Door B')
  assert.deepEqual(glbUvDrawStream(bytes, glb, a, 0), original)
  assert.deepEqual(glbUvDrawStream(bytes, glb, b, 0), original)
  const cut = glbUvDrawStream(bytes, glb, b, 1)
  assert.deepEqual(cut, original.map(({ position, uv }, i) => ({ position, uv: i === 135 ? [.25, .75] : uv })))
  const maps = [a, b].map(primitive => glb.materials[primitive.material].pbrMetallicRoughness.baseColorTexture)
  assert.deepEqual(maps.map(map => map.texCoord ?? 0), [0, 1])
  assert.equal(glb.textures[maps[0].index].source, glb.textures[maps[1].index].source)
  if (screenshot) await writeFile(join(desktopOutput, 'uv-seam-doors.glb'), bytes)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  const document = await saveProject(application, page, join(profile, 'uv-seam-doors.chorono.json'))
  const mesh = document.projectModelScenes.find(scene => scene.name === name).model3d.content.instances.primary.meshUvs.n2.g0
  const channel = mesh.channels.find(item => item.id === detail)
  assert.deepEqual(channel.seams, [edge])
  assert.deepEqual(channel.cuts, [edge])
  assert.deepEqual(Object.keys(channel.corners).sort(), ['c135', 'c137'])
  await scene.click()
  await pickDoor('Door B')
  await go('UV Layout')
  await uv.getByRole('combobox', { name: 'Edit channel', exact: true }).selectOption(detail)
  await mode.selectOption('edge')
  await chooseUvComponents(selection, edge)
  await selectionInfo.filter({ hasText: '· Cut' }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  console.log('UV point, edge, face and island sync, region selection, seam undo and indexed GLB cuts verified.')
}

/** Check the world matrix, non-square texel aspect, movable gizmo and
 * repeat projection against the rotated box's analytical GLB coordinates. */
async function exerciseUvProjectionFrames(application, page, profile, screenshot) {
  const name = 'UV projection controls'
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspaces, name)
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const restoreGallery = await createNamedScene(page, name)
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Add box', exact: true }).press('Enter')
  await finishNumericPrimitive(page)
  await enterNumber(page.getByRole('region', { name: 'Primitive properties' }).getByRole('textbox', { name: 'rotation Y', exact: true }), 90)
  await go('Material')
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  await addMaterialGraphNode(page, 'Checker')
  await connectMaterialGraphPorts(connections, 'Color Texture on Checker 1', 'Base Color Map on Material Output')

  const exportBox = async filename => {
    await openSceneExport(page)
    const file = join(profile, filename)
    const glb = await saveModelGlb(application, page, file), bytes = await readFile(file)
    const primitive = glb.meshes[glb.nodes.find(node => node.name === 'Box').mesh].primitives[0]
    if (screenshot && filename !== 'uv-frame-source.glb') await writeFile(join(desktopOutput, filename), bytes)
    return glbUvDrawStream(bytes, glb, primitive, 0)
  }
  const original = await exportBox('uv-frame-source.glb')
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const input = label => uv.getByRole('textbox', { name: label, exact: true })
  const action = label => uv.getByRole('button', { name: label, exact: true })
  const space = uv.getByRole('combobox', { name: 'Projection space', exact: true })
  const axis = uv.getByRole('combobox', { name: 'Planar axis', exact: true })
  const preview = action('Preview projection'), apply = action('Apply projection'), cancel = action('Cancel projection')
  const aspect = uv.getByRole('checkbox', { name: 'Correct texture aspect', exact: true })
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()

  await chooseUvComponents(uv, 'f0')
  await space.selectOption('world')
  await axis.selectOption('z')
  await preview.click()
  await uv.getByRole('alert').filter({ hasText: /edge-on/ }).waitFor()
  await axis.selectOption('x')
  await aspect.check()
  await enterNumber(input('Texture width'), 2048)
  await preview.click()
  await apply.click()
  await apply.waitFor({ state: 'hidden' })
  assert.deepEqual(await selectedUvComponents(page), ['f0'])
  const canvas = viewport.locator('canvas')
  const read = () => canvas.evaluate(element => element.toDataURL())
  const world = await read()
  await chooseUvComponents(uv, 'f1')
  await space.selectOption('gizmo')
  await action('Reproject last').click()
  await cancel.waitFor()
  assert.equal(await space.inputValue(), 'world')
  assert.equal(await axis.inputValue(), 'x')
  assert.deepEqual(await selectedUvComponents(page), ['f0'])
  assert.equal(await read(), world)
  await cancel.click()
  const worldUvs = await exportBox('uv-world-aspect-box.glb')
  assert.deepEqual(worldUvs, original.map(({ position, uv }, i) =>
    ({ position, uv: i < 6 ? [.5 + position[0] / 2, .5 - position[1]] : uv })))

  await go('UV Layout')
  await chooseUvComponents(uv, 'f0')
  await space.selectOption('gizmo')
  await axis.selectOption('z')
  const handle = viewport.getByRole('button', { name: 'Move UV projection gizmo', exact: true })
  const start = await handle.boundingBox()
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + start.width / 2 + 24, start.y + start.height / 2 + 12, { steps: 6 })
  await page.mouse.up()
  assert.notEqual(Number(await input('Gizmo origin X').inputValue()), 0)
  await viewport.getByRole('button', { name: 'Rotate projection', exact: true }).click()
  const rotateHandle = viewport.getByRole('button', { name: 'Rotate UV projection gizmo Y', exact: true })
  await rotateHandle.press('ArrowUp')
  await rotateHandle.press('ArrowRight')
  const turned = ['X', 'Y', 'Z'].map(axis => input(`Gizmo rotation ${axis}`).inputValue())
  assert.ok((await Promise.all(turned)).some(value => Math.abs(Number(value)) > 0))
  await viewport.getByRole('button', { name: 'Scale projection', exact: true }).click()
  const lengthX = await input('Gizmo length X (m)').inputValue()
  const scaleHandle = viewport.getByRole('button', { name: 'Scale UV projection gizmo X', exact: true })
  await scaleHandle.press('Shift+ArrowRight')
  await scaleHandle.press('Shift+ArrowUp')
  assert.notEqual(await input('Gizmo length X (m)').inputValue(), lengthX)
  await enterNumber(input('Gizmo rotation X'), 0)
  await enterNumber(input('Gizmo rotation Z'), 0)
  await enterNumber(input('Gizmo origin X'), 0)
  await enterNumber(input('Gizmo origin Y'), .25)
  await enterNumber(input('Gizmo origin Z'), 0)
  await enterNumber(input('Gizmo rotation Y'), 90)
  await enterNumber(input('Gizmo size'), 2)
  await preview.click()
  await cancel.waitFor()
  assert.notEqual(await read(), world)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-gizmo-preview.png'), animations: 'disabled' })
  await cancel.click()
  assert.equal(await read(), world)
  await preview.click()
  await apply.click()
  await apply.waitFor({ state: 'hidden' })
  assert.deepEqual(await selectedUvComponents(page), ['f0'])
  const gizmoUvs = await exportBox('uv-gizmo-box.glb')
  assert.deepEqual(gizmoUvs, original.map(({ position, uv }, i) =>
    ({ position, uv: i < 6 ? [.5 + position[0] / 4, .5 - (position[1] - .25) / 2] : uv })))
  await go('UV Layout')
  await resizeWindow(application, page, 820, 560)
  await page.getByRole('tablist', { name: '3D panels', exact: true }).getByRole('tab', { name: 'Inspector', exact: true }).click()
  assert.equal(await space.inputValue(), 'gizmo')
  await resizeWindow(application, page, 1440, 900)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await restoreGallery()
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  console.log('World axes, rectangular aspect, gizmo drag, reproject and GLB texture coordinates verified.')
}

/** Verify Worker LSCM on a real Checker plane, two hard pins, an atomic
 * preview/Cancel/Undo lifecycle and exported UVs in original corner order. */
async function exerciseUvLscm(application, page, profile, screenshot) {
  const name = 'Pinned LSCM plane'
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const restoreGallery = await createNamedScene(page, name)
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspaces, name)
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).press('ArrowDown')
  await page.getByRole('button', { name: 'Add plane', exact: true }).press('Enter')
  await finishNumericPrimitive(page)
  await go('Material')
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  await addMaterialGraphNode(page, 'Checker')
  await connectMaterialGraphPorts(connections, 'Color Texture on Checker 1', 'Base Color Map on Material Output')

  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const mode = selection.getByRole('combobox', { name: 'UV component', exact: true })
  const unwrap = uv.getByRole('region', { name: 'UV Unwrap', exact: true })
  const button = label => unwrap.getByRole('button', { name: label, exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const point = uv.getByRole('combobox', { name: 'Point', exact: true })
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await mode.selectOption('point')
  for (const [id, u] of [['p0', .125], ['p1', .625]]) {
    await point.selectOption(id)
    await enterNumber(uv.getByRole('textbox', { name: 'U', exact: true }), u)
    await enterNumber(uv.getByRole('textbox', { name: 'V', exact: true }), .25)
    await uv.getByRole('button', { name: 'Apply UV point', exact: true }).press('Enter')
  }
  await chooseUvComponents(selection, ['p0', 'p1'])
  await button('Pin selected UVs').click()
  assert.equal(await atlas.locator('[data-uv-pin="hard"]').count(), 2)
  await mode.selectOption('face')
  await chooseUvComponents(selection, 'f0')
  const canvas = await viewport.locator('canvas').elementHandle()
  const read = () => canvas.evaluate(el => el.toDataURL())
  const waitForImage = (original, equals) => page.waitForFunction(({ canvas, original, equals }) =>
    (canvas.toDataURL() === original) === equals, { canvas, original, equals })
  const before = await read()
  const preview = button('Preview unwrap'), apply = button('Apply unwrap'), cancel = button('Cancel unwrap')
  await preview.click()
  await unwrap.getByRole('status').filter({ hasText: /1 chart · 0 cuts/ }).waitFor()
  await waitForImage(before, false)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-lscm-preview.png'), animations: 'disabled' })
  await cancel.click()
  await waitForImage(before, true)
  await preview.click()
  await waitForImage(before, false)
  const solved = await read()
  await apply.click()
  await apply.waitFor({ state: 'hidden' })
  await waitForImage(solved, true)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await waitForImage(before, true)
  await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
  await waitForImage(solved, true)
  await canvas.dispose()

  await openSceneExport(page)
  const file = join(profile, 'pinned-lscm-checker.glb')
  const glb = await saveModelGlb(application, page, file), bytes = await readFile(file)
  const primitive = glb.meshes[glb.nodes.find(node => node.name === 'Plane').mesh].primitives[0]
  const stream = glbUvDrawStream(bytes, glb, primitive, 0)
  const expected = [[.125, .75], [.625, .75], [.625, .25], [.125, .75], [.625, .25], [.125, .25]]
  assert.equal(stream.length, expected.length)
  stream.forEach(({ uv }, i) => uv.forEach((value, axis) => assert.ok(Math.abs(value - expected[i][axis]) < 1e-6)))
  const map = glb.materials[primitive.material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(await readGlbImagePixels(page, file, glb, map, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'pinned-lscm-checker.glb'), bytes)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  const document = await saveProject(application, page, join(profile, 'pinned-lscm.chorono.json'))
  const saved = document.projectModelScenes.find(item => item.name === name).model3d.modeling.objects[0].uv.channels[0]
  assert.deepEqual(saved.pins, { h0: { uv: [.125, .25] }, h1: { uv: [.625, .25] } })
  await scene.click()
  await page.getByRole('treeitem', { name: 'Plane', exact: true }).click()
  await go('UV Layout')
  assert.equal(await atlas.locator('[data-uv-pin="hard"]').count(), 2)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await restoreGallery()
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  console.log('Pinned LSCM: Worker Preview, Cancel, Undo/Redo, project pins and Checker GLB verified.')
}

/** Solve one indexed door triangle and compare every draw corner through the
 * actual GLB exporter. The adjacent triangle shares source vertices. */
async function exerciseImportedUvLscm(application, page, profile, screenshot) {
  const name = 'LSCM imported doors'
  const { fixture, modes, go, uv } = await prepareImportedUvDoors(page, profile, name)
  const source = await readFile(fixture)
  const sourceGlb = JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12)).toString())
  const original = glbUvDrawStream(source, sourceGlb, doorPaintPrimitive(sourceGlb, 'Door B'), 0)
  const unwrap = uv.getByRole('region', { name: 'UV Unwrap', exact: true })
  await chooseUvComponents(uv, 'f44')
  await unwrap.getByRole('button', { name: 'Preview unwrap', exact: true }).click()
  await unwrap.getByRole('status').filter({ hasText: /1 chart · 0 cuts/ }).waitFor()
  await unwrap.getByRole('button', { name: 'Apply unwrap', exact: true }).click()
  await openSceneExport(page)
  const file = join(profile, 'lscm-selected-door-face.glb')
  const glb = await saveModelGlb(application, page, file), bytes = await readFile(file)
  const a = doorPaintPrimitive(glb, 'Door A'), b = doorPaintPrimitive(glb, 'Door B')
  assert.deepEqual(glbUvDrawStream(bytes, glb, a, 0), original)
  assert.deepEqual(glbUvDrawStream(bytes, glb, b, 0), original)
  const b1 = glbUvDrawStream(bytes, glb, b, 1)
  assert.equal(b1.length, original.length)
  const cut = b1.slice(132, 135)
  b1.forEach(({ position, uv }, i) => {
    assert.deepEqual(position, original[i].position)
    if (i < 132 || i >= 135) assert.deepEqual(uv, original[i].uv)
  })
  const length = (a, b) => Math.hypot(...a.map((coordinate, i) => coordinate - b[i]))
  const scales = cut.map((point, i) => {
    const next = cut[(i + 1) % 3]
    return length(point.uv, next.uv) / length(point.position, next.position)
  })
  assert.ok(scales.every(scale => scale > 0 && Math.abs(scale - scales[0]) < 1e-6))
  const maps = [a, b].map(primitive => glb.materials[primitive.material].pbrMetallicRoughness.baseColorTexture)
  assert.deepEqual(maps.map(map => map.texCoord ?? 0), [0, 1])
  assert.equal(glb.textures[maps[0].index].source, glb.textures[maps[1].index].source)
  if (screenshot) await writeFile(join(desktopOutput, 'lscm-selected-door-face.glb'), bytes)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  console.log('Imported LSCM: selected GLB triangle is conformal and shared unselected corners keep their source UVs.')
}

/** Verify interactive and final solves on a curved indexed patch. A delayed
 * real worker request also exercises revision invalidation while solving. */
async function exerciseUvLiveUnwrap(application, page, profile, screenshot) {
  const name = 'Live Unwrap patch'
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  const fixture = join(profile, `${name}.gltf`)
  await writeFile(fixture, liveUnwrapFixture())
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(fixture)
  await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill('BentPatch')
  await page.getByRole('treeitem', { name: 'BentPatch', exact: true }).click()
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspaces, name)
  await go('Material')
  const graph = page.getByRole('region', { name: 'Material graph', exact: true })
  const connections = graph.getByRole('region', { name: 'Node connections', exact: true })
  await addMaterialGraphNode(page, 'Checker')
  await connectMaterialGraphPorts(connections, 'Color Texture on Checker 1', 'Base Color Map on Material Output')

  /** Read the prepared mesh's actual GLB draw stream before or after the edit. */
  const exportPatch = async filename => {
    await openSceneExport(page)
    const file = join(profile, filename)
    const glb = await saveModelGlb(application, page, file), bytes = await readFile(file)
    const primitive = glb.meshes[glb.nodes.find(node => node.name === 'BentPatch').mesh].primitives[0]
    return { file, glb, primitive, bytes, stream: glbUvDrawStream(bytes, glb, primitive, 0) }
  }
  const original = await exportPatch('live-unwrap-source.glb')
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const unwrap = uv.getByRole('region', { name: 'UV Unwrap', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = await viewport.locator('canvas').elementHandle()
  const read = () => canvas.evaluate(el => el.toDataURL())
  const waitForImage = (original, equals) => page.waitForFunction(({ canvas, original, equals }) =>
    (canvas.toDataURL() === original) === equals, { canvas, original, equals })
  const button = label => unwrap.getByRole('button', { name: label, exact: true })
  const status = unwrap.getByRole('status')
  const apply = button('Apply pin move')
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('point')
  await chooseUvComponents(selection, ['p0', 'p8'])
  await button('Pin selected UVs').click()
  await unwrap.getByRole('checkbox', { name: 'Live Unwrap', exact: true }).check()
  const firstPin = atlas.locator('[data-uv-live-pin="c0"]')
  const baseline = await read()
  const bounds = await firstPin.boundingBox()
  assert.ok(bounds)
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await page.mouse.move(x + 18, y - 9, { steps: 4 })
    await status.filter({ hasText: 'Live pin preview' }).waitFor()
    await waitForImage(baseline, false)
    assert.equal(await apply.isDisabled(), true)
  } finally { await page.mouse.up() }
  await status.filter({ hasText: 'Pin move ready' }).waitFor()
  const lastGood = await read()

  const pinU = unwrap.getByRole('textbox', { name: 'Live pin U', exact: true })
  const pinV = unwrap.getByRole('textbox', { name: 'Live pin V', exact: true })
  await enterNumber(pinU, .875)
  await enterNumber(pinV, .875)
  await button('Preview pin move').click()
  await unwrap.getByRole('alert').filter({ hasText: /coincident hard pins/ }).waitFor()
  assert.equal(await apply.isDisabled(), true)
  assert.equal(await read(), lastGood)
  await button('Cancel pin move').click()
  await waitForImage(baseline, true)
  assert.equal(await firstPin.getAttribute('cx'), '55')

  await page.evaluate(() => {
    const post = Worker.prototype.postMessage, held = []
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.kind === 'solve' && message.solve?.quality === 'final') {
        held.push(() => post.call(this, message, ...args))
      } else post.call(this, message, ...args)
    }
    window.choronoLiveUnwrapSmoke = {
      held,
      restore() {
        Worker.prototype.postMessage = post
        for (const release of held) release()
        delete window.choronoLiveUnwrapSmoke
      },
    }
  })
  try {
    await enterNumber(pinU, .25)
    await button('Preview pin move').click()
    await page.waitForFunction(() => window.choronoLiveUnwrapSmoke.held.length === 1)
    await undo.press('Enter')
    await firstPin.waitFor({ state: 'hidden' })
    await apply.waitFor({ state: 'hidden' })
  } finally {
    await page.evaluate(() => window.choronoLiveUnwrapSmoke?.restore())
  }
  await waitForImage(baseline, true)
  await redo.press('Enter')
  await firstPin.waitFor()
  assert.equal(await firstPin.getAttribute('cx'), '55')

  await enterNumber(pinU, .25)
  await enterNumber(pinV, .21875)
  await button('Preview pin move').click()
  await status.filter({ hasText: 'Pin move ready' }).waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-live-unwrap-preview.png'), animations: 'disabled' })
  const last = await read()
  await apply.click()
  await apply.waitFor({ state: 'hidden' })
  await waitForImage(last, true)
  await undo.press('Enter')
  await waitForImage(baseline, true)
  assert.equal(await firstPin.getAttribute('cx'), '55')
  await redo.press('Enter')
  await waitForImage(last, true)
  assert.equal(await firstPin.getAttribute('cx'), '90')
  await canvas.dispose()

  const out = await exportPatch('live-unwrap-bent-patch.glb')
  assert.deepEqual(out.stream.map(point => point.position), original.stream.map(point => point.position))
  assert.deepEqual(out.stream[0].uv, [.25, .78125])
  const end = original.stream.at(-2).position
  const secondPin = out.stream.filter(point => point.position.every((value, axis) => value === end[axis]))
  assert.ok(secondPin.length > 0 && secondPin.every(point => point.uv[0] === .875 && point.uv[1] === .125))
  assert.ok(out.stream.some((point, i) => i !== 0 && point.uv.some((value, axis) => value !== original.stream[i].uv[axis])))
  const map = out.glb.materials[out.primitive.material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(await readGlbImagePixels(page, out.file, out.glb, map, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'live-unwrap-bent-patch.glb'), out.bytes)

  await exerciseUvConvexAndRelax(page, go, exportPatch, out, screenshot)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  const document = await saveProject(application, page, join(profile, 'live-unwrap.chorono.json'))
  const instance = document.projectModelScenes.find(item => item.name === name).model3d.content.instances.primary
  const mesh = Object.values(instance.meshUvs)[0].g0
  assert.deepEqual(mesh.channels[0].pins.c0.uv, [.25, .21875])
  await chooseCommand(page, 'Edit', 'Undo')
  await chooseCommand(page, 'Edit', 'Undo')
  await scene.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  console.log('Live Unwrap: curved patch drag, final pin targets, rejected candidate, Cancel, stale revision, single Undo and GLB verified.')
}

/** Verify the alternate unwrap and local Relax on the same imported patch.
 * Round-trip immutable boundaries, shared UV corners, pins and Checker. */
async function exerciseUvConvexAndRelax(page, go, exportPatch, before, screenshot) {
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const unwrap = uv.getByRole('region', { name: 'UV Unwrap', exact: true })
  const relax = uv.getByRole('region', { name: 'UV Relax', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const button = (panel, name) => panel.getByRole('button', { name, exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  const selectPatch = async () => {
    await go('UV Layout')
    await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('face')
    await chooseUvComponents(selection, Array.from({ length: 8 }, (_, i) => `f${i}`))
  }
  const screenshotUv = async name => {
    if (screenshot) await page.screenshot({ path: join(desktopOutput, name), animations: 'disabled' })
  }
  const waitForImage = (canvas, before, equals) => page.waitForFunction(({ canvas, before, equals }) =>
    (canvas.toDataURL() === before) === equals, { canvas, before, equals })

  await selectPatch()
  const live = unwrap.getByRole('checkbox', { name: 'Live Unwrap', exact: true })
  if (await live.isChecked()) await live.uncheck()
  await unwrap.getByRole('combobox', { name: 'Unwrap method', exact: true }).selectOption('convex')
  const unwrapCanvas = await viewport.locator('canvas').elementHandle()
  const conformalImage = await unwrapCanvas.evaluate(el => el.toDataURL())
  await button(unwrap, 'Preview unwrap').click()
  await unwrap.getByRole('status').filter({ hasText: '1 convex' }).waitFor()
  await waitForImage(unwrapCanvas, conformalImage, false)
  assert.equal(await atlas.locator('[data-uv-point="p0"]').count(), 0)
  await atlas.locator('[data-uv-point="c0"][data-uv-pin="hard"]').waitFor()
  await screenshotUv('3d-convex-unwrap-preview.png')
  await button(unwrap, 'Cancel unwrap').click()
  await waitForImage(unwrapCanvas, conformalImage, true)
  await button(unwrap, 'Preview unwrap').click()
  await button(unwrap, 'Apply unwrap').click()
  await unwrapCanvas.dispose()

  const convex = await exportPatch('convex-unwrap-bent-patch.glb')
  assert.deepEqual(convex.stream.map(entry => entry.position), before.stream.map(entry => entry.position))
  assert.deepEqual(convex.stream[0].uv, before.stream[0].uv)
  assert.deepEqual(convex.stream.at(-2).uv, before.stream.at(-2).uv)
  assert.notDeepEqual(convex.stream.map(entry => entry.uv), before.stream.map(entry => entry.uv))
  if (screenshot) await writeFile(join(desktopOutput, 'convex-unwrap-bent-patch.glb'), convex.bytes)

  await selectPatch()
  await relax.locator('summary').click()
  const relaxCanvas = await viewport.locator('canvas').elementHandle()
  const convexImage = await relaxCanvas.evaluate(el => el.toDataURL())
  await button(relax, 'Preview Relax').click()
  const applyRelax = button(relax, 'Apply Relax')
  await applyRelax.waitFor()
  await waitForImage(relaxCanvas, convexImage, false)
  await screenshotUv('3d-relax-preview.png')
  await button(relax, 'Cancel Relax').click()
  await waitForImage(relaxCanvas, convexImage, true)
  await button(relax, 'Preview Relax').click()
  await waitForImage(relaxCanvas, convexImage, false)
  const relaxedImage = await relaxCanvas.evaluate(el => el.toDataURL())
  await applyRelax.click()
  await waitForImage(relaxCanvas, relaxedImage, true)
  await undo.press('Enter')
  await waitForImage(relaxCanvas, convexImage, true)
  await redo.press('Enter')
  await waitForImage(relaxCanvas, relaxedImage, true)
  await relaxCanvas.dispose()

  const relaxed = await exportPatch('relaxed-bent-patch.glb')
  assert.deepEqual(relaxed.stream.map(entry => entry.position), convex.stream.map(entry => entry.position))
  const center = convex.stream[2].position
  let moved = 0
  for (const [i, entry] of convex.stream.entries()) {
    if (entry.position.every((value, axis) => value === center[axis])) {
      assert.notDeepEqual(relaxed.stream[i].uv, entry.uv)
      assert.deepEqual(relaxed.stream[i].uv, relaxed.stream[2].uv)
      moved++
    } else {
      assert.deepEqual(relaxed.stream[i].uv, entry.uv)
    }
  }
  assert.equal(moved, 6)
  const map = relaxed.glb.materials[relaxed.primitive.material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(await readGlbImagePixels(page, relaxed.file, relaxed.glb, map, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'relaxed-bent-patch.glb'), relaxed.bytes)
  await go('Modeling')
  await calibrateUvWidth(page, 1.2)
  await selectPatch()
  const previewDensity = button(relax, 'Preview Relax')
  if (!(await previewDensity.isVisible())) await relax.locator('summary').click()
  await relax.getByRole('checkbox', { name: 'Keep island boundaries', exact: true }).uncheck()
  await relax.getByRole('checkbox', { name: 'Set target density', exact: true }).check()
  await enterNumber(relax.getByRole('textbox', { name: 'Target density (px/m)', exact: true }), 180)
  await previewDensity.click()
  await relax.getByRole('status').filter({ hasText: /[1-9][\d.]* px\/m achieved/ }).waitFor()
  await button(relax, 'Cancel Relax').click()
  console.log('Convex unwrap and local Relax: Checker Preview/Cancel, hard pins, fixed boundary, measured density, Undo/Redo and GLB verified.')
}

/** Import and texture an indexed UV test patch using visible application
 * commands. Return normal viewport navigation and binary GLB verification. */
async function openUvVerificationPatch(application, page, profile, name, nodeName, bytes, checker = true) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const mode = label => modes.getByRole('button', { name: label, exact: true }).click()
  await mode('3D Modeling & Animation')
  const fixture = join(profile, `${name}.gltf`)
  await writeFile(fixture, bytes)
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(fixture)
  const pickPatch = async () => {
    await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill(nodeName)
    await page.getByRole('treeitem', { name: nodeName, exact: true }).click()
  }
  await pickPatch()
  const workspaces = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const go = name => openModelWorkspace(workspaces, name)
  if (checker) {
    await go('Material')
    const connections = page.getByRole('region', { name: 'Node connections', exact: true })
    await addMaterialGraphNode(page, 'Checker')
    await connectMaterialGraphPorts(connections, 'Color Texture on Checker 1', 'Base Color Map on Material Output')
  }
  const exportPatch = async filename => {
    await openSceneExport(page)
    const path = join(profile, filename), glb = await saveModelGlb(application, page, path), bytes = await readFile(path)
    const primitive = glb.meshes[glb.nodes.find(node => node.name === nodeName).mesh].primitives[0]
    return { path, glb, bytes, primitive, stream: glbUvDrawStream(bytes, glb, primitive, 0) }
  }
  return { mode, go, pickPatch, exportPatch }
}

/** A displaced source keeps its authored placement and gives UV panes an
 * independent centered orbit and bidirectionally linked area selection. */
async function exerciseUvInspectionViewport(page, output) {
  await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await createNamedScene(page, 'UV inspection viewport')
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const canvas = viewport.locator('canvas[aria-label="3D model view"]')
  await viewport.getByRole('button', { name: 'Add 3D object' }).click()
  await page.getByRole('button', { name: 'Add camera', exact: true }).click()
  await page.getByRole('button', { name: /^perspective$/i }).click()
  await chooseCommand(page, 'Create', 'Box')
  await finishNumericPrimitive(page)
  const position = page.getByRole('region', { name: 'Primitive properties', exact: true }).getByRole('textbox', { name: /^position X / })
  await enterNumber(position, 425)
  const cameras = viewport.getByRole('button', { name: 'Scene cameras', exact: true })
  const cameraMenu = viewport.getByRole('region', { name: '3D scene cameras', exact: true })
  await cameras.click()
  await cameraMenu.getByRole('button', { name: 'Camera 1', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await openModelWorkspace(workspace, 'UV Layout')
  await cameras.waitFor({ state: 'hidden' })

  const camera = async () => {
    const value = await page.waitForFunction(() => {
      const key = Object.keys(localStorage).find(name => name.startsWith('chorono.modelViewport.v1.') && name.endsWith(',"uv"]'))
      const camera = key && JSON.parse(localStorage.getItem(key)).panes[0].camera
      return camera && Math.abs(camera.targetX - 4.25) < 1e-6 && camera
    })
    try { return await value.jsonValue() } finally { await value.dispose() }
  }
  const start = await camera()
  const drag = async (x, y, nextX, nextY, onDrag) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    try {
      await page.mouse.move(nextX, nextY, { steps: 6 })
      await onDrag?.()
    } finally { await page.mouse.up() }
  }
  const nav = viewport.getByRole('group', { name: 'Camera navigation', exact: true })
  const orbit = nav.getByRole('button', { name: 'Orbit', exact: true })
  const { x, y, width, height } = await canvas.boundingBox()
  await orbit.click()
  await drag(x + width * .4, y + height * .6, x + width * .48, y + height * .62)
  await page.waitForFunction(yaw => Object.keys(localStorage).some(name => name.startsWith('chorono.modelViewport.v1.') && name.endsWith(',"uv"]') &&
    JSON.parse(localStorage.getItem(name)).panes[0].camera.yaw !== yaw), start.yaw)
  const end = await camera()
  assert.deepEqual([end.targetX, end.targetY, end.targetZ], [start.targetX, start.targetY, start.targetZ])
  await orbit.click()

  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const atlasTools = atlas.getByRole('toolbar', { name: 'UV Layout tools', exact: true })
  await atlasTools.getByRole('button', { name: 'Box select UV', exact: true }).click()
  const outlines = atlas.getByRole('img', { name: 'Source UV outlines', exact: true })
  const stage = await outlines.locator('..').boundingBox()
  await drag(stage.x + 8, stage.y + 8, stage.x + stage.width - 8, stage.y + stage.height - 8,
    () => atlas.locator('[data-uv-selection-region="box"]').waitFor({ timeout: 4000 }))
  const atlasElement = await atlas.elementHandle()
  await page.waitForFunction(el => el.getAttribute('data-uv-selection')?.trim().split(/\s+/).length === 6, atlasElement)
  const overlay = viewport.getByLabel('UV viewport selection', { exact: true })
  assert.equal(await overlay.getAttribute('data-uv-selection'), await atlas.getAttribute('data-uv-selection'))

  const regions = viewport.getByRole('group', { name: '3D selection region', exact: true })
  await regions.getByRole('button', { name: 'Square', exact: true }).click()
  await drag(x + width * .08, y + height * .16, x + width * .82, y + height * .86)
  await page.waitForFunction(el => {
    const count = el.getAttribute('data-uv-selection')?.trim().split(/\s+/).filter(Boolean).length
    return count > 1 && count < 6
  }, atlasElement)
  await atlasElement.dispose()
  const faces = await selectedUvComponents(page)
  assert.ok(faces.length > 1 && faces.length < 6, `Expected several front-facing box faces, got ${faces.join(' ')}`)
  assert.equal(await overlay.getAttribute('data-uv-selection'), faces.join(' '))
  if (output) await page.screenshot({ path: join(output, '3d-uv-inspection-viewport.png'), animations: 'disabled' })
  await openModelWorkspace(workspace, 'Modeling')
  assert.equal(Number(await position.inputValue()), 425)
  await cameras.click()
  await cameraMenu.getByRole('button', { name: 'Camera 1', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  console.log('UVW Map: displaced model auto-frame and orbit, camera isolation, and linked area selection verified.')
}

/** Set one authored UV point using the numeric coordinate inspector. */
async function editProjectUvPoint(uv, id, u, v) {
  await uv.getByRole('combobox', { name: 'Point', exact: true }).selectOption(id)
  await enterNumber(uv.getByRole('textbox', { name: 'U', exact: true }), u)
  await enterNumber(uv.getByRole('textbox', { name: 'V', exact: true }), v)
  await uv.getByRole('button', { name: 'Apply UV point', exact: true }).click()
}

/** Reopen the portable JSON through the editor's normal local file input. */
async function openUvVerificationProject(page, path) {
  const [dialog] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  const replace = async prompt => {
    if (prompt.type() === 'confirm' && prompt.message().startsWith('Replace the current workspace?')) await prompt.accept()
    else await prompt.dismiss()
  }
  page.on('dialog', replace)
  try {
    await dialog.setFiles(path)
    await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
  } finally { page.off('dialog', replace) }
}

/** Exercise distinct alignment and durable ownership in the real imported
 * material/UV/editor pipeline. Reload the portable project and cut again. */
async function exerciseUvJoining(application, page, profile, screenshot, previousProject) {
  const name = 'UV join patch'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'JoinPatch', uvJoinFixture())
  const original = await exportPatch('uv-join-original.glb')
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const joinPanel = uv.getByRole('region', { name: 'UV Join', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const button = (panel, label) => panel.getByRole('button', { name: label, exact: true })
  const point = id => atlas.locator(`[data-uv-point="${id}"]`)
  const select = async (mode, ids) => {
    await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption(mode)
    await chooseUvComponents(selection, ids)
  }
  const selectEdge = () => select('edge', 'v0_v1')
  const setUv = (id, u, v) => editProjectUvPoint(uv, id, u, v)
  const reopenJoin = async label => {
    if (!(await button(joinPanel, label).isVisible())) await joinPanel.locator('summary').click()
  }
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await selectEdge()
  await button(selection, 'Mark Seam').click()
  await button(selection, 'Cut UV').click()
  await setUv('c3', .75, .375)
  await setUv('c4', .75, .1875)
  await setUv('p3', .9375, .375)

  await reopenJoin('Preview Stitch')
  const canvas = await viewport.locator('canvas').elementHandle()
  const read = () => canvas.evaluate(el => el.toDataURL())
  const waitImage = (before, equal) => page.waitForFunction(({ canvas, before, equal }) =>
    (canvas.toDataURL() === before) === equal, { canvas, before, equal })
  const separated = await read()
  await button(joinPanel, 'Preview Stitch').click()
  await joinPanel.getByRole('status').filter({ hasText: '2 welded points' }).waitFor()
  await waitImage(separated, false)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-stitch-preview.png'), animations: 'disabled' })
  await button(joinPanel, 'Cancel Stitch').click()
  await waitImage(separated, true)
  await joinPanel.getByRole('checkbox', { name: 'Weld stitched points', exact: true }).uncheck()
  await button(joinPanel, 'Preview Stitch').click()
  await button(joinPanel, 'Apply Stitch').click()
  await point('c3').waitFor()
  await point('c4').waitFor()
  await waitImage(separated, false)
  await canvas.dispose()

  await select('point', ['p0', 'p1', 'c3', 'c4'])
  await reopenJoin('Preview Weld')
  await button(joinPanel, 'Preview Weld').click()
  await button(joinPanel, 'Apply Weld').click()
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  await point('c4').waitFor({ state: 'hidden' })
  await point('c0').waitFor()
  await undo.press('Enter')
  await point('c4').waitFor()
  await redo.press('Enter')
  await point('c4').waitFor({ state: 'hidden' })
  await setUv('c0', .1875, .5)

  const welded = await exportPatch('uv-welded.glb')
  assert.deepEqual(welded.stream.map(entry => entry.position), original.stream.map(entry => entry.position))
  assert.deepEqual(welded.stream.map(entry => entry.uv), [[.1875, .5], [.5, .5], [.125,.125], [.5,.5], [.1875,.5], [.5,.875]])
  const map = welded.glb.materials[welded.primitive.material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(await readGlbImagePixels(page, welded.path, welded.glb, map, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'uv-welded.glb'), welded.bytes)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  const saved = join(profile, 'uv-welded.chorono.json')
  const project = await saveProject(application, page, saved)
  const instance = project.projectModelScenes.find(item => item.name === name).model3d.content.instances.primary
  const channel = Object.values(instance.meshUvs)[0].g0.channels[0]
  assert.deepEqual(channel.welds, { c4: 'c0', c3: 'c1' })
  assert.deepEqual(channel.corners.c0, [.1875, .5])
  assert.equal(channel.cuts.length, 0)
  assert.equal(channel.seams.length, 0)

  const openProject = path => openUvVerificationProject(page, path)
  await mode('2D Graphics & Animation')
  await openProject(saved)
  await mode('3D Modeling & Animation')
  await scene.dblclick()
  await pickPatch()
  await go('UV Layout')
  await point('c0').waitFor()
  assert.equal(await point('c4').count(), 0)
  await selectEdge()
  await button(selection, 'Cut UV').click()
  await point('c4').waitFor()
  assert.equal(await point('c4').getAttribute('cx'), await point('c0').getAttribute('cx'))
  await undo.press('Enter')
  await point('c4').waitFor({ state: 'hidden' })
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-welded-project-reopened.png'), animations: 'disabled' })
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openProject(previousProject)
  console.log('UV Stitch/Weld: imported Checker, alignment without welding, shared point edits, Undo/Redo, GLB, portable reopen and Cut verified.')
}

/** Verify numeric transforms, explicit winding and both pixel snap targets
 * through the packaged UV editor and a textured indexed draw stream. */
async function exerciseUvTransforms(application, page, profile, screenshot, previousProject) {
  const name = 'UV transform patch'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'TransformPatch', uvTransformFixture())
  const original = await exportPatch('uv-transform-source.glb')
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const panel = uv.getByRole('region', { name: 'UV Transform', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const edit = panel.getByRole('combobox', { name: 'UV tool', exact: true })
  const winding = panel.getByLabel('UV winding', { exact: true })
  const button = label => panel.getByRole('button', { name: label, exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const select = async (component, ids) => {
    await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption(component)
    await chooseUvComponents(selection, ids)
  }
  const selectTool = async name => {
    if (!(await edit.isVisible())) await panel.locator('summary').click()
    await edit.selectOption(name)
  }
  const expectPoint = async (id, [u, v]) => {
    const circle = atlas.locator(`[data-uv-point="${id}"]`)
    await circle.waitFor()
    assert.ok(Math.abs(Number(await circle.getAttribute('cx')) - (20 + 280 * u)) < 1e-8, `${id} U`)
    assert.ok(Math.abs(Number(await circle.getAttribute('cy')) - (300 - 280 * v)) < 1e-8, `${id} V`)
  }

  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const toolbar = atlas.getByRole('toolbar', { name: 'UV Layout tools', exact: true })
  const toScreen = (u, v) => atlas.getByRole('img', { name: 'Source UV outlines', exact: true }).evaluate((svg, [x, y]) => {
    const point = new DOMPoint(20 + 280 * x, 300 - 280 * y).matrixTransform(svg.getScreenCTM())
    return [point.x, point.y]
  }, [u, v])
  const start = await toScreen(.4375, .53125), moved = await toScreen(.5625, .53125), turned = await toScreen(.46875, .4375)
  const drag = async (end, beforeRelease, from = start) => {
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...end, { steps: 6 })
    await beforeRelease?.()
    await page.mouse.up()
  }
  const expectGesturePoint = async (u, v) => {
    const point = await atlas.locator('[data-uv-point="p2"]').elementHandle()
    await page.waitForFunction(({ point, x, y }) => Math.abs(Number(point.getAttribute('cx')) - x) < 1 &&
      Math.abs(Number(point.getAttribute('cy')) - y) < 1, { point, x: 20 + 280 * u, y: 300 - 280 * v })
    await point.dispose()
  }
  await page.mouse.click(...start)
  assert.deepEqual(await selectedUvComponents(page), ['f0'])
  assert.equal(await viewport.getByLabel('UV viewport selection', { exact: true }).getAttribute('data-uv-selection'), 'f0')
  const info = selection.locator('[data-uv-selection-info]')
  assert.equal(await info.textContent(), 'Face ID f0')
  await chooseUvComponents(selection, ['f0', 'f1'])
  assert.equal(await info.textContent(), '2 faces selected')
  const moveUv = toolbar.getByRole('button', { name: 'Move UVs', exact: true })
  await moveUv.hover()
  await page.locator('[role="tooltip"]').filter({ hasText: 'Drag selected UV components to a new position.' }).waitFor()
  await moveUv.click()
  await drag(moved, async () => {
    await expectGesturePoint(.5, .625)
    await page.keyboard.press('Escape')
  })
  await expectPoint('p2', [.375, .625])
  await drag(moved)
  await expectGesturePoint(.5, .625)
  await undo.press('Enter')
  await expectPoint('p2', [.375, .625])
  const outlines = atlas.getByRole('img', { name: 'Source UV outlines', exact: true })
  const initialView = await outlines.getAttribute('viewBox')
  const belowUnitTile = await toScreen(.4375, .00125)
  await drag(belowUnitTile, async () => {
    await expectGesturePoint(.375, .095)
    assert.equal(await outlines.getAttribute('viewBox'), initialView)
  })
  await page.waitForFunction(({ svg, view }) => svg.getAttribute('viewBox') !== view,
    { svg: await outlines.elementHandle(), view: initialView })
  const crossedFace = outlines.locator('[data-uv-face="f0"]')
  const tileGrid = outlines.locator('[data-uv-atlas-grid]')
  const faceBounds = await crossedFace.evaluate(path => {
    const { y, height } = path.getBBox()
    return { y, bottom: y + height }
  })
  const gridBottom = Number(await tileGrid.getAttribute('y')) + Number(await tileGrid.getAttribute('height'))
  assert.ok(faceBounds.bottom > 300 && faceBounds.bottom <= gridBottom, 'The same face extends into the repeat below V=0.')
  const [faceBox, atlasBox] = await Promise.all([crossedFace.boundingBox(), outlines.boundingBox()])
  assert.ok(faceBox && atlasBox && faceBox.y + faceBox.height <= atlasBox.y + atlasBox.height + 1, 'The crossed face is visible after the gesture.')
  assert.deepEqual(await selectedUvComponents(page), ['f0', 'f1'])
  await undo.press('Enter')
  await expectPoint('p2', [.375, .625])
  await toolbar.getByRole('button', { name: 'Rotate UVs', exact: true }).click()
  await drag(turned)
  await expectGesturePoint(.375, .375)
  await undo.press('Enter')
  await expectPoint('p2', [.375, .625])

  await toolbar.getByRole('button', { name: 'Scale UVs', exact: true }).click()
  const handle = await atlas.locator('[data-uv-transform-handle="scale-both"] circle').boundingBox()
  assert.ok(handle)
  const pivot = await toScreen(.5, .5)
  const scaleStart = [handle.x + handle.width / 2, handle.y + handle.height / 2]
  const scaleEnd = scaleStart.map((value, axis) => (value + pivot[axis]) / 2)
  await drag(scaleEnd, () => expectGesturePoint(.4375, .5625), scaleStart)
  await expectGesturePoint(.4375, .5625)
  await undo.press('Enter')
  await expectPoint('p2', [.375, .625])

  await toolbar.getByRole('button', { name: 'Vertex', exact: true }).click()
  await chooseUvComponents(selection, 'p2')
  const frame = atlas.locator('[data-uv-transform-gizmo] rect').first()
  assert.ok(Number(await frame.getAttribute('width')) > 0 && Number(await frame.getAttribute('height')) > 0)
  const unwrap = uv.getByRole('region', { name: 'UV Unwrap', exact: true })
  await unwrap.getByRole('combobox', { name: 'UV pin constraint', exact: true }).selectOption('soft')
  await enterNumber(unwrap.getByRole('textbox', { name: 'UV pin weight', exact: true }), 25)
  await toolbar.getByRole('button', { name: 'Pin selected UVs', exact: true }).click()
  await atlas.locator('[data-uv-point="p2"][data-uv-pin="soft"]').waitFor()
  await undo.press('Enter')
  await atlas.locator('[data-uv-point="p2"][data-uv-pin="soft"]').waitFor({ state: 'hidden' })
  const vertex = toolbar.getByRole('button', { name: 'Vertex', exact: true })
  await vertex.click()
  assert.equal(await vertex.getAttribute('aria-pressed'), 'false')
  assert.deepEqual(await selectedUvComponents(page), [])
  await frame.waitFor({ state: 'hidden' })
  await vertex.click()

  await editProjectUvPoint(uv, 'p2', .40625, .625)
  await select('edge', 'v0_v2')
  await selectTool('align')
  await panel.getByRole('combobox', { name: 'Align direction', exact: true }).selectOption('v')
  await button('Preview Align').click()
  await button('Apply Align').waitFor()
  await expectPoint('p2', [.390625, .625])
  await button('Cancel Align').click()
  await expectPoint('p2', [.40625, .625])
  await undo.press('Enter')
  await expectPoint('p2', [.375, .625])

  await select('island', 'i0')
  await selectTool('affine')
  await enterNumber(panel.getByRole('textbox', { name: 'Edit texture width', exact: true }), 2048)
  await enterNumber(panel.getByRole('textbox', { name: 'Edit texture height', exact: true }), 4096)
  await enterNumber(panel.getByRole('textbox', { name: 'Rotate (°)', exact: true }), 90)
  const canvas = await viewport.locator('canvas').elementHandle()
  const before = await canvas.evaluate(el => el.toDataURL())
  await button('Preview Transform').click()
  await button('Apply Transform').waitFor()
  await expectPoint('p2', [.25, .4375])
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before, { canvas, before })
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-pixel-rotation.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await button('Apply Transform').waitFor({ state: 'hidden' })
  await expectPoint('p2', [.375, .625])
  await button('Preview Transform').click()
  await button('Apply Transform').click()
  await canvas.dispose()

  const rotated = await exportPatch('uv-pixel-rotation.glb')
  assert.deepEqual(rotated.stream.map(entry => entry.position), original.stream.map(entry => entry.position))
  assert.deepEqual(rotated.stream.map(entry => entry.uv), [
    [.5, .5625], [.5, .4375], [.25, .5625], [.5, .4375], [.5, .5625], [.75, .4375],
  ])

  await go('UV Layout')
  await select('island', 'i0')
  await selectTool('mirror')
  await button('Preview Mirror').click()
  await button('Apply Mirror').waitFor()
  await expectPoint('p2', [.75, .4375])
  await winding.filter({ hasText: '2 mirrored · 0 folded · 0 collapsed' }).waitFor()
  await button('Apply Mirror').click()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-mirror.png'), animations: 'disabled' })
  await editProjectUvPoint(uv, 'p2', .375, .4375)
  await winding.filter({ hasText: '1 mirrored · 1 folded · 0 collapsed' }).waitFor()
  await undo.press('Enter')
  await winding.filter({ hasText: '2 mirrored · 0 folded · 0 collapsed' }).waitFor()

  await select('point', 'p0')
  // Use the inspector's five decimal places while keeping the point in the
  // same pixel-edge and texel-center snapping cells.
  const unsnappedUv = [.51313, .43812]
  await editProjectUvPoint(uv, 'p0', ...unsnappedUv)
  await selectTool('snap')
  const target = panel.getByRole('combobox', { name: 'Snap target', exact: true })
  const edgeUv = [1051 / 2048, 1795 / 4096], centerUv = [1050.5 / 2048, 1794.5 / 4096]
  await target.selectOption('pixel-edge')
  await button('Preview Snap').click()
  await button('Apply Snap').waitFor()
  await expectPoint('p0', edgeUv)
  await button('Cancel Snap').click()
  await expectPoint('p0', unsnappedUv)
  await target.selectOption('texel-center')
  await button('Preview Snap').click()
  await button('Apply Snap').waitFor()
  await expectPoint('p0', centerUv)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-texel-snap.png'), animations: 'disabled' })
  await button('Apply Snap').click()

  const output = await exportPatch('uv-mirrored-texel-snapped.glb')
  assert.deepEqual(output.stream.map(entry => entry.position), original.stream.map(entry => entry.position))
  assert.deepEqual(output.stream.map(entry => entry.uv), [
    [centerUv[0], 1 - centerUv[1]], [.5, .4375], [.75, .5625], [.5, .4375], [centerUv[0], 1 - centerUv[1]], [.25, .4375],
  ])
  const material = output.glb.materials[output.primitive.material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, material, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) {
    await writeFile(join(desktopOutput, 'uv-pixel-rotation.glb'), rotated.bytes)
    await writeFile(join(desktopOutput, 'uv-mirrored-texel-snapped.glb'), output.bytes)
  }

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const scene = page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true })
  await scene.waitFor()
  const saved = join(profile, 'uv-transformed.chorono.json')
  const project = await saveProject(application, page, saved)
  const instance = project.projectModelScenes.find(item => item.name === name).model3d.content.instances.primary
  const channel = Object.values(instance.meshUvs)[0].g0.channels[0]
  assert.deepEqual(channel.winding, { f0: -1, f1: -1 })
  assert.deepEqual(channel.points.p0, centerUv)
  assert.deepEqual(Object.keys(channel.corners ?? {}), [])
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, saved)
  await mode('3D Modeling & Animation')
  await scene.dblclick()
  await pickPatch()
  await go('UV Layout')
  await selectTool('mirror')
  await winding.filter({ hasText: '2 mirrored · 0 folded · 0 collapsed' }).waitFor()
  await expectPoint('p0', centerUv)
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UV transforms: Align, rectangular pixel rotation, Escape, recorded Mirror, fold diagnostics, distinct pixel snaps, GLB and reopen verified.')
}

/** Calibrate an imported instance using its known fixture width in metres. */
async function calibrateUvWidth(page, width) {
  const dimensions = page.getByRole('region', { name: 'World dimensions', exact: true })
  await dimensions.getByRole('combobox', { name: 'Calibration axis', exact: true }).selectOption('width')
  const length = dimensions.getByRole('textbox', { name: /^Known length/ })
  const label = await length.getAttribute('aria-label')
  assert.match(label, /\((m|cm|in)\)$/)
  const amount = label.endsWith('(cm)') ? width * 100 : label.endsWith('(in)') ? width / .0254 : width
  await enterNumber(length, amount)
  await dimensions.getByRole('button', { name: 'Calibrate instance', exact: true }).click()
  await dimensions.getByText('Instance calibrated from a known length.', { exact: true }).waitFor()
}

/** Sum exported triangle areas in normalized UV², independent of renderer
 * indexing and glTF's V flip. */
function glbDrawUvArea(stream) {
  let area = 0
  for (let i = 0; i < stream.length; i += 3) {
    const [a, b, c] = [stream[i].uv, stream[i + 1].uv, stream[i + 2].uv]
    area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
  }
  return area
}

/** Real-editor T27–T29 with a calibrated unit fixture, nonuniform node scale,
 * atlas diagnostics and binary density verification. */
async function exerciseUvQuality(application, page, profile, screenshot, previousProject) {
  const { mode, go, exportPatch } = await openUvVerificationPatch(application, page, profile, 'UV quality patch', 'QualityPatch', uvQualityFixture())
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const panel = uv.getByRole('region', { name: 'UV Quality', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const button = name => panel.getByRole('button', { name, exact: true })
  const totals = panel.locator('[aria-label="UV totals"]')
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  const analyze = async (area, density) => {
    if (!(await button('Analyze UVs').isVisible())) await panel.locator('summary').click()
    await button('Analyze UVs').click()
    await totals.getByText(area, { exact: true }).waitFor()
    await totals.getByText(density, { exact: true }).waitFor()
  }
  const pickIsland = async () => {
    await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('island')
    await chooseUvComponents(selection, 'i0')
  }
  const corner = atlas.locator('[data-uv-point="p0"]')
  const expectU = async u => {
    await corner.waitFor()
    assert.ok(Math.abs(Number(await corner.getAttribute('cx')) - (20 + 280 * u)) < 1e-7)
  }
  await go('UV Layout')
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await analyze('2.0000 normalized units²', '181.02 px/normalized unit')
  await pickIsland()
  assert.equal(await button('Preview target density').isDisabled(), true)

  await go('Modeling')
  await calibrateUvWidth(page, 1)
  await go('UV Layout')
  await analyze('1.0000 m²', '256.00 px/m')
  await panel.getByText('1.000×', { exact: true }).first().waitFor()
  await go('Modeling')
  await enterNumber(page.getByRole('textbox', { name: 'Node scale X', exact: true }), 2)
  await go('UV Layout')
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await analyze('2.0000 m²', '181.02 px/m')
  await panel.getByText('2.000×', { exact: true }).first().waitFor()

  await editProjectUvPoint(uv, 'p3', .625, .375)
  await analyze('2.0000 m²', '181.02 px/m')
  await panel.getByText('Pairwise overlap', { exact: true }).locator('xpath=following-sibling::dd[1]')
    .filter({ hasText: '0.031250 UV²' }).waitFor()
  await panel.getByRole('combobox', { name: 'Atlas overlay', exact: true }).selectOption('overlap')
  await atlas.locator('[data-uv-quality-face="f0"]').waitFor()
  await atlas.locator('[data-uv-quality-face="f1"]').waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-overlap.png'), animations: 'disabled' })
  await button('Select problem faces').click()
  await selection.getByText('2 faces selected', { exact: true }).waitFor()
  await undo.press('Enter')

  const original = await exportPatch('uv-density-source.glb')
  await go('UV Layout')
  await pickIsland()
  if (!(await button('Analyze UVs').isVisible())) await panel.locator('summary').click()
  await enterNumber(panel.getByRole('textbox', { name: 'UV target density (px/m)', exact: true }), 512 / Math.sqrt(2))
  await button('Preview target density').click()
  await panel.getByText('i0 · 181.02 → 362.04 px/m', { exact: true }).waitFor()
  await expectU(.25)
  await button('Cancel density').click()
  await expectU(.375)
  await button('Preview target density').click()
  await button('Apply density').click()
  await expectU(.25)
  await undo.press('Enter')
  await expectU(.375)
  await redo.press('Enter')
  await expectU(.25)
  await analyze('2.0000 m²', '362.04 px/m')
  await totals.getByText('262144.00 px²', { exact: true }).waitFor()
  await panel.getByRole('combobox', { name: 'Atlas overlay', exact: true }).selectOption('density')
  await atlas.locator('[data-uv-quality-face="f0"]').waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-texel-density.png'), animations: 'disabled' })

  const output = await exportPatch('uv-density-doubled.glb')
  assert.deepEqual(output.stream.map(entry => entry.position), original.stream.map(entry => entry.position))
  assert.equal(glbDrawUvArea(output.stream), glbDrawUvArea(original.stream) * 4)
  const material = output.glb.materials[output.primitive.material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, material, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'uv-density-doubled.glb'), output.bytes)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UV Quality: calibrated areas, nonuniform world scale, atlas overlap, doubled density, Cancel/Undo/Redo and binary Checker GLB verified.')
}

/** T26 in the packaged editor. Own the pointer across a real atlas drag;
 * distinguish a moved interior point from a nearby hard pin and a distant
 * movable point, through both preview paths and their binary GLB output. */
async function exerciseUvBrush(application, page, profile, screenshot, previousProject) {
  const name = 'UV brush patch'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'BrushPatch', uvBrushFixture())
  const before = await exportPatch('uv-brush-source.glb')
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const panel = uv.getByRole('region', { name: 'UV Brush', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const quality = uv.getByRole('region', { name: 'UV Quality', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const svg = atlas.getByRole('img', { name: 'Source UV outlines', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  const button = label => panel.getByRole('button', { name: label, exact: true })
  const open = async () => { if (!(await button('Brush on atlas').isVisible())) await panel.locator('summary').first().click() }
  const points = () => atlas.locator('[data-uv-point]').evaluateAll(nodes => Object.fromEntries(nodes.map(node =>
    [node.dataset.uvPoint, [Number(node.getAttribute('cx')), Number(node.getAttribute('cy'))]])))
  const screen = (u, v) => svg.evaluate((node, [u, v]) => {
    const { x, y } = new DOMPoint(20 + 280 * u, 300 - 280 * v).matrixTransform(node.getScreenCTM())
    return { x, y }
  }, [u, v])
  const draw = async () => {
    const start = await screen(.28125, .46875), end = await screen(.44, .46)
    await page.mouse.move(start.x, start.y)
    await atlas.locator('[data-uv-brush-radius]').waitFor()
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 8 })
  }
  const expectLocalMove = async original => {
    await panel.getByRole('status').filter({ hasText: '1 point on i0' }).waitFor()
    const after = await points()
    assert.deepEqual(Object.keys(after), Object.keys(original))
    assert.deepEqual(Object.keys(after).filter(id => after[id].some((value, i) => value !== original[id][i])), ['p6'])
    return after
  }
  const checkExport = async (output, name) => {
    assert.deepEqual(output.stream.map(entry => entry.position), before.stream.map(entry => entry.position))
    let moved = 0
    for (const [i, entry] of before.stream.entries()) {
      if (entry.position[0] === .5 && entry.position[1] === .5) {
        assert.notDeepEqual(output.stream[i].uv, entry.uv)
        moved++
      } else assert.deepEqual(output.stream[i].uv, entry.uv)
    }
    assert.equal(moved, 6)
    const map = output.glb.materials[output.primitive.material].pbrMetallicRoughness.baseColorTexture
    assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, map, [[16, 16], [48, 16]]),
      [[19, 52, 74, 255], [242, 241, 208, 255]])
    if (screenshot) await writeFile(join(desktopOutput, name), output.bytes)
  }

  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('point')
  await chooseUvComponents(selection, 'p7')
  const unwrap = uv.getByRole('region', { name: 'UV Unwrap', exact: true })
  const pin = unwrap.getByRole('button', { name: 'Pin selected UVs', exact: true })
  if (!(await pin.isVisible())) await unwrap.getByText('Pins', { exact: true }).click()
  await pin.click()
  await atlas.locator('[data-uv-point="p7"][data-uv-pin="hard"]').waitFor()
  await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('face')
  await chooseUvComponents(selection, [])
  const height = quality.getByRole('textbox', { name: 'Measure texture height', exact: true })
  if (!(await height.isVisible())) await quality.locator('summary').first().click()
  await enterNumber(height, 2048)
  await open()
  await button('Brush on atlas').click()
  await enterNumber(panel.getByRole('textbox', { name: 'Brush radius (px)', exact: true }), 145)
  const original = await points()

  await draw()
  const ring = atlas.locator('[data-uv-brush-radius]')
  assert.equal(Number(await ring.getAttribute('rx')) / Number(await ring.getAttribute('ry')), 2)
  await atlas.locator('[data-uv-brush-stroke]').waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-brush-stroke.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await atlas.locator('[data-uv-brush-stroke]').waitFor({ state: 'detached' })
  assert.equal(await button('Apply brush stroke').count(), 0)
  assert.deepEqual(await points(), original)

  const canvas = await viewport.locator('canvas').elementHandle()
  const baseline = await canvas.evaluate(node => node.toDataURL())
  await draw()
  await page.mouse.up()
  const relaxed = await expectLocalMove(original)
  await page.waitForFunction(({ canvas, baseline }) => canvas.toDataURL() !== baseline, { canvas, baseline })
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-brush-relax.png'), animations: 'disabled' })
  await button('Apply brush stroke').click()
  assert.deepEqual(await points(), relaxed)
  await undo.press('Enter')
  assert.deepEqual(await points(), original)
  await redo.press('Enter')
  assert.deepEqual(await points(), relaxed)
  await canvas.dispose()
  const relaxedFile = 'uv-brush-relax.glb'
  await checkExport(await exportPatch(relaxedFile), relaxedFile)

  await go('UV Layout')
  await undo.press('Enter')
  await open()
  assert.deepEqual(await points(), original)
  await panel.getByRole('combobox', { name: 'Brush mode', exact: true }).selectOption('unfold')
  await panel.getByText('Numeric dab', { exact: true }).click()
  await enterNumber(panel.getByRole('textbox', { name: 'Brush center U', exact: true }), .28125)
  await enterNumber(panel.getByRole('textbox', { name: 'Brush center V', exact: true }), .46875)
  await button('Preview dab').click()
  const unfolded = await expectLocalMove(original)
  assert.notDeepEqual(unfolded.p6, relaxed.p6)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-brush-unfold.png'), animations: 'disabled' })
  await button('Cancel brush stroke').click()
  assert.deepEqual(await points(), original)
  await button('Preview dab').click()
  await button('Apply brush stroke').click()
  const unfoldedFile = 'uv-brush-unfold.glb'
  await checkExport(await exportPatch(unfoldedFile), unfoldedFile)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const saved = join(profile, 'uv-brushed.chorono.json')
  await saveProject(application, page, saved)
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, saved)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('UV Layout')
  assert.deepEqual(await points(), unfolded)
  await atlas.locator('[data-uv-point="p7"][data-uv-pin="hard"]').waitFor()
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UV Brush: rectangular radius, real drag, hard pin, zero-weight UVs, Cancel/Undo/Redo, portable reopen and both Checker GLBs verified.')
}

/** The 4K fixture is compared through the packaged texture inspector and
 * GLB exporter. Bounds and density are independently read from binary UVs. */
async function exerciseUvPack(application, page, profile, screenshot, previousProject, hole = false) {
  const name = hole ? 'UV pack frame' : 'UV pack notch'
  const fileStem = hole ? 'uv-pack-frame' : 'uv-pack-notch'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name,
    hole ? 'PackFrame' : 'PackNotch', uvPackFixture(hole))
  const baseline = await exportPatch(`${fileStem}-source.glb`)
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const panel = uv.getByRole('region', { name: 'Pack UV Islands', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const button = label => panel.getByRole('button', { name: label, exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  const reportValue = async label => Number((await panel.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]').textContent()).split(' ')[0])
  const svgPoints = () => atlas.locator('[data-uv-point]').evaluateAll(nodes => nodes.map(node =>
    [node.dataset.uvPoint, node.getAttribute('cx'), node.getAttribute('cy')]))
  const open = async () => { if (!(await button('Preview pack').isVisible())) await panel.locator('summary').first().click() }
  const capture = async tag => {
    if (screenshot) await page.screenshot({ path: join(desktopOutput, `3d-${fileStem}-${tag}.png`), animations: 'disabled' })
  }
  const alignView = () => viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const packed = total => panel.getByRole('status').filter({ hasText: total === 1 ? '1 island packed' : '2 islands packed' }).waitFor()
  const toPixels = ({ uv: [u, v] }) => [u * 4096, (1 - v) * 4096]
  const bounds = entries => {
    const pixels = entries.map(toPixels), xs = pixels.map(point => point[0]), ys = pixels.map(point => point[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  const isCompanion = ({ position }) => position[0] >= 1.125
  const checkGlb = async (output, reference, filename) => {
    assert.deepEqual(output.stream.map(entry => entry.position), reference.stream.map(entry => entry.position))
    for (const selected of [true, false]) {
      const faces = data => data.stream.filter(entry => isCompanion(entry) === selected)
      assert.equal(glbDrawUvArea(faces(output)), glbDrawUvArea(faces(reference)))
    }
    const map = output.glb.materials[output.primitive.material].pbrMetallicRoughness.baseColorTexture
    assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, map, [[16, 16], [48, 16]]),
      [[19, 52, 74, 255], [242, 241, 208, 255]])
    if (screenshot) await writeFile(join(desktopOutput, filename), output.bytes)
  }

  await alignView()
  await open()
  await enterNumber(panel.getByRole('textbox', { name: 'Pack texture width', exact: true }), 4096)
  await enterNumber(panel.getByRole('textbox', { name: 'Pack texture height', exact: true }), 4096)
  await panel.getByRole('checkbox', { name: 'Allow quarter turns', exact: true }).uncheck()
  const profileField = panel.getByRole('combobox', { name: 'Pack profile', exact: true })
  if (!hole) await profileField.selectOption('rectangle')
  const original = await svgPoints()
  await button('Preview pack').click()
  await panel.getByRole('alert').filter({ hasText: `No complete ${hole ? 'contour' : 'rectangle'} layout found at the current texel density` }).waitFor()
  assert.deepEqual(await svgPoints(), original)
  await capture('blocked')
  if (hole) await panel.getByRole('checkbox', { name: 'Allow placement inside holes', exact: true }).check()
  else await profileField.selectOption('contour')
  await panel.getByText('Region and search', { exact: true }).click()
  await enterNumber(panel.getByRole('textbox', { name: 'Raster cell (px)', exact: true }), 64)

  const canvas = await viewport.locator('canvas').elementHandle()
  const originalImage = await canvas.evaluate(node => node.toDataURL())
  await button('Preview pack').click()
  await packed(2)
  assert.equal(await reportValue('Border clearance'), 4)
  assert.ok(await reportValue('Nearest gap') >= 8)
  const preview = await svgPoints()
  assert.notDeepEqual(preview, original)
  await page.waitForFunction(({ canvas, originalImage }) => canvas.toDataURL() !== originalImage, { canvas, originalImage })
  await button('Apply pack').scrollIntoViewIfNeeded()
  await capture('preview')
  await button('Cancel pack').click()
  assert.deepEqual(await svgPoints(), original)
  await button('Preview pack').click()
  await button('Apply pack').click()
  assert.deepEqual(await svgPoints(), preview)
  await undo.press('Enter')
  assert.deepEqual(await svgPoints(), original)
  await redo.press('Enter')
  assert.deepEqual(await svgPoints(), preview)
  await canvas.dispose()

  const filename = `${fileStem}.glb`
  const output = await exportPatch(filename)
  await checkGlb(output, baseline, filename)
  const outline = bounds(output.stream.filter(entry => !isCompanion(entry)))
  const companion = bounds(output.stream.filter(isCompanion))
  const inset = hole ? 736 : 1024
  assert.ok(companion[0] - outline[0] - inset >= 8 && companion[1] - outline[1] - inset >= 8)
  assert.ok(outline[2] - companion[2] >= (hole ? inset + 8 : 0) && outline[3] - companion[3] >= (hole ? inset + 8 : 0))
  assert.equal(Math.min(outline[0], outline[1]), 4)

  if (!hole) {
    await go('UV Layout')
    await open()
    const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
    await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('island')
    await chooseUvComponents(selection, 'i6')
    await panel.getByRole('checkbox', { name: 'Allow quarter turns', exact: true }).uncheck()
    const reserved = panel.getByRole('checkbox', { name: 'Reserve an atlas region', exact: true })
    if (!(await reserved.isVisible())) await panel.getByText('Region and search', { exact: true }).click()
    await panel.getByRole('checkbox', { name: 'Pack into a custom region', exact: true }).check()
    await reserved.check()
    await enterNumber(panel.getByRole('textbox', { name: 'Reserved region min U', exact: true }), .25)
    await enterNumber(panel.getByRole('textbox', { name: 'Reserved region min V', exact: true }), .25)
    await enterNumber(panel.getByRole('textbox', { name: 'Reserved region max U', exact: true }), .3125)
    await enterNumber(panel.getByRole('textbox', { name: 'Reserved region max V', exact: true }), .3125)
    await button('Preview pack').click()
    await packed(1)
    await atlas.locator('[data-uv-pack-guide="reserved"]').waitFor()
    await button('Apply pack').scrollIntoViewIfNeeded()
    await capture('region')
    await button('Apply pack').click()
    const partialFile = 'uv-pack-region.glb'
    const partial = await exportPatch(partialFile)
    await checkGlb(partial, output, partialFile)
    assert.deepEqual(partial.stream.filter(entry => !isCompanion(entry)), output.stream.filter(entry => !isCompanion(entry)))
    const shifted = bounds(partial.stream.filter(isCompanion))
    assert.ok(shifted[0] >= 1288 || shifted[1] >= 1288)
    assert.ok(shifted[2] <= 3580 && shifted[3] <= 3580)
  }

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const saved = join(profile, `${fileStem}.chorono.json`)
  await saveProject(application, page, saved)
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, saved)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('UV Layout')
  if (hole) assert.deepEqual(await svgPoints(), preview)
  else {
    const reopened = await exportPatch('uv-pack-region-reopened.glb')
    const shifted = bounds(reopened.stream.filter(isCompanion))
    assert.ok(shifted[0] >= 1288 || shifted[1] >= 1288)
  }
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log(`UV Pack ${hole ? 'frame' : 'notch'}: 4K gap, contour admission, immutable density, Cancel/Undo/Redo, portable reopen and binary Checker verified.`)
}

/** T33/T37/T41. Prove independent locks in a region that requires rotation,
 * then pack a second island across heterogeneous UDIM tile dimensions. */
async function exerciseUvUdim(application, page, profile, screenshot, previousProject) {
  const name = 'UDIM layouts'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'UdimPatch', uvUdimFixture())
  const baseline = await exportPatch('uv-udim-source.glb')
  await go('Modeling')
  await calibrateUvWidth(page, 1.125 + 600 / 4096)
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const panel = uv.getByRole('region', { name: 'Pack UV Islands', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const quality = uv.getByRole('region', { name: 'UV Quality', exact: true })
  const box = name => panel.getByRole('textbox', { name, exact: true })
  const check = name => panel.getByRole('checkbox', { name, exact: true })
  const button = name => panel.getByRole('button', { name, exact: true })
  const atlasTile = atlas.getByRole('combobox', { name: 'Atlas tile', exact: true })
  const destination = panel.getByRole('combobox', { name: 'Pack destination', exact: true })
  const allowed = panel.getByRole('listbox', { name: 'Allowed island tiles', exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last(), redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  const choose = ids => chooseUvComponents(selection, ids)
  const useIslands = () => selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('island')
  const openPack = async () => { if (!(await button('Preview pack').isVisible())) await panel.locator('summary').first().click() }
  const openLocks = async () => { if (!(await check('Lock island position').isVisible())) await panel.getByText('Island pack locks', { exact: true }).click() }
  const snap = async label => {
    if (screenshot) await page.screenshot({ path: join(desktopOutput, `3d-uv-udim-${label}.png`), animations: 'disabled' })
  }
  const point = async id => {
    const node = atlas.locator(`[data-uv-point="${id}"]`)
    return [Number(await node.getAttribute('cx')), Number(await node.getAttribute('cy'))]
  }
  const assertLocks = async rotation => {
    for (const key of ['position', 'scale', 'tile']) assert.equal(await check(`Lock island ${key}`).isChecked(), true)
    assert.equal(await check('Lock island rotation').isChecked(), rotation)
  }
  const analyzeCompanion = async () => {
    const analyze = quality.getByRole('button', { name: 'Analyze UVs', exact: true })
    if (!(await analyze.isVisible())) await quality.locator('summary').first().click()
    await analyze.click()
    await quality.getByText('240000.00 px²', { exact: true }).first().waitFor()
    await quality.getByText('4096.00 px/m', { exact: true }).first().waitFor()
  }

  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  await openPack()
  await enterNumber(box('Pack texture width'), 4096)
  await enterNumber(box('Pack texture height'), 4096)
  await panel.getByText('UDIM tile dimensions', { exact: true }).click()
  await enterNumber(box('UDIM width (px)'), 2048)
  await button('Save tile dimensions').click()
  await destination.getByRole('option', { name: '1002 · 2048 × 1024 px' }).waitFor({ state: 'attached' })
  await useIslands()
  await choose('i0')
  await openLocks()
  for (const key of ['position', 'scale', 'tile', 'rotation']) await check(`Lock island ${key}`).check()
  await assertLocks(true)
  await panel.getByText('Region and search', { exact: true }).click()
  await check('Pack into a custom region').check()
  for (const [field, value] of [['min U', .3125], ['min V', .125], ['max U', .5625], ['max V', .5625]])
    await enterNumber(box(`Pack region ${field}`), value)
  await enterNumber(box('Scale unlocked islands (%)'), 50)
  const unrotated = await point('p0')
  await button('Preview pack').click()
  await panel.getByRole('alert').filter({ hasText: 'No complete contour layout' }).waitFor()
  assert.deepEqual(await point('p0'), unrotated)
  await check('Lock island rotation').uncheck()
  await assertLocks(false)
  await button('Preview pack').click()
  await button('Apply pack').waitFor()
  assert.deepEqual(await point('p0'), [20 + 2208 * 280 / 4096, 300 - 608 * 280 / 4096])
  await button('Cancel pack').click()
  assert.deepEqual(await point('p0'), unrotated)
  await button('Preview pack').click()
  await button('Apply pack').click()
  await assertLocks(false)

  await check('Pack into a custom region').uncheck()
  await enterNumber(box('Scale unlocked islands (%)'), 100)
  await check('Allow quarter turns').uncheck()
  await choose('i2')
  await allowed.selectOption('1002')
  await analyzeCompanion()
  await choose([])
  await destination.selectOption('1002')
  await button('Preview pack').click()
  await panel.getByRole('alert').filter({ hasText: 'No requested tile satisfies the pack locks for UV island i0' }).waitFor()
  await destination.selectOption('')
  await button('Preview pack').click()
  await panel.getByText('i2 · 1001 → 1002 · 100.0% texel density', { exact: true }).waitFor()
  await atlasTile.selectOption('1002')
  const packed = [20 + 4 * 280 / 2048, 300 - 4 * 280 / 1024]
  assert.deepEqual(await point('p4'), packed)
  await button('Apply pack').scrollIntoViewIfNeeded()
  await snap('preview')
  await button('Apply pack').click()
  await undo.press('Enter')
  assert.notDeepEqual(await point('p4'), packed)
  await redo.press('Enter')
  assert.deepEqual(await point('p4'), packed)
  await choose('i2')
  await analyzeCompanion()

  const filename = 'uv-udim-packed.glb'
  const output = await exportPatch(filename)
  assert.deepEqual(output.stream.map(entry => entry.position), baseline.stream.map(entry => entry.position))
  const companion = ({ position }) => position[0] >= 1.125
  assert.equal(glbDrawUvArea(output.stream.filter(companion)) * 2048 * 1024,
    glbDrawUvArea(baseline.stream.filter(companion)) * 4096 ** 2)
  assert.equal(glbDrawUvArea(output.stream.filter(entry => !companion(entry))) * 4096 ** 2, 1600 * 768)
  assert.equal(Math.min(...output.stream.filter(companion).map(({ uv }) => uv[0])), 1 + 4 / 2048)
  assert.equal(Math.max(...output.stream.filter(companion).map(({ uv }) => uv[1])), 1 - 4 / 1024)
  const material = output.glb.materials[output.primitive.material].pbrMetallicRoughness
  assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, material.baseColorTexture, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, filename), output.bytes)
  const report = page.getByRole('region', { name: 'GLB material report', exact: true })
  await openSceneExport(page)
  await report.getByText('UDIM export mapping', { exact: true }).click()
  await report.getByText(/TEXCOORD_0.*1002 2048 × 1024 px/).waitFor()
  await snap('export')
  await closeSceneExport(page)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const saved = join(profile, 'uv-udim.chorono.json')
  const project = await saveProject(application, page, saved)
  const instance = project.projectModelScenes.find(item => item.name === name).model3d.content.instances.primary
  const channel = Object.values(instance.meshUvs)[0].g0.channels[0]
  assert.deepEqual(channel.packing.tiles, { 1001: [4096, 4096], 1002: [2048, 1024] })
  assert.deepEqual(channel.packing.rules, [
    { faces: ['f0', 'f1'], policy: { position: true, scale: true, tile: 1001 } },
    { faces: ['f2', 'f3'], policy: { allowed: [1002] } },
  ])
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, saved)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('UV Layout')
  await openPack()
  await atlasTile.selectOption('1002')
  assert.deepEqual(await point('p4'), packed)
  await useIslands()
  await choose('i0')
  await openLocks()
  await assertLocks(false)
  await choose('i2')
  assert.equal(await allowed.inputValue(), '1002')
  await analyzeCompanion()
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UV UDIM: independent locks, multi-tile atlas, calibrated density, Undo/Redo, portable reopen and raw Checker GLB coordinates verified.')
}

/** Real-editor T38 and T42. Check group constraints in the atlas, exported
 * draw streams and reopened editable source, using ordinary UI commands. */
async function exerciseUvGroups(application, page, profile, screenshot, previousProject) {
  const name = 'UV island groups'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'GroupPatch', uvGroupFixture())
  const baseline = await exportPatch('uv-groups-source.glb')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const pack = uv.getByRole('region', { name: 'Pack UV Islands', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const quality = uv.getByRole('region', { name: 'UV Quality', exact: true })
  const button = label => pack.getByRole('button', { name: label, exact: true })
  const choose = ids => chooseUvComponents(selection, ids)
  const useIslands = () => selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('island')
  const openGroups = async () => {
    if (!(await button('Preview pack').isVisible())) await pack.locator('summary').first().click()
    if (!(await button('Create rigid group').isVisible())) await pack.getByText('Island groups', { exact: true }).click()
  }
  const point = async id => {
    const node = atlas.locator(`[data-uv-point="${id}"]`)
    await node.waitFor({ state: 'attached' })
    return [Number(await node.getAttribute('cx')), Number(await node.getAttribute('cy'))]
  }
  const subtract = (a, b) => a.map((value, axis) => value - b[axis])
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  const snap = async label => {
    if (screenshot) await page.screenshot({ path: join(desktopOutput, `3d-uv-groups-${label}.png`), animations: 'disabled' })
  }
  const analyze = async expectedOverlap => {
    const analyzeButton = quality.getByRole('button', { name: 'Analyze UVs', exact: true })
    if (!(await analyzeButton.isVisible())) await quality.locator('summary').first().click()
    await analyzeButton.click()
    await quality.getByText('Overlap pairs', { exact: true }).locator('xpath=following-sibling::dd[1]')
      .filter({ hasText: expectedOverlap }).waitFor()
    const approved = quality.getByText(/Approved overlap/)
    if (!(await approved.isVisible())) await quality.getByText('Stack validation', { exact: true }).click()
    await approved.waitFor()
    await quality.getByText('Shared UV placement', { exact: true }).waitFor()
    await quality.getByText('Unstack for unique bakes', { exact: true }).waitFor()
  }

  await go('UV Layout')
  await page.getByRole('region', { name: '3D viewport 1', exact: true }).getByRole('button', { name: 'Frame selection', exact: true }).click()
  await openGroups()
  for (const side of ['width', 'height']) await enterNumber(pack.getByRole('textbox', { name: `Pack texture ${side}`, exact: true }), 4096)
  await pack.getByRole('checkbox', { name: 'Allow quarter turns', exact: true }).uncheck()
  await useIslands()
  await choose(['i0', 'i2'])
  await button('Create rigid group').click()
  await button('Dissolve group').waitFor()
  const initial = await point('p0'), relative = subtract(await point('p4'), initial), third = await point('p8')
  await choose('i2')
  await button('Preview pack').click()
  await pack.getByText('Rigid group · i0 / i2 · tile 1001', { exact: true }).waitFor()
  const master = await point('p0'), member = await point('p4')
  assert.notDeepEqual(master, initial)
  assert.deepEqual(subtract(member, master), relative)
  assert.deepEqual(await point('p8'), third)
  await button('Apply pack').scrollIntoViewIfNeeded()
  await snap('rigid')
  await button('Apply pack').click()

  const rigidFile = 'uv-rigid-group.glb', rigid = await exportPatch(rigidFile)
  const delta = stream => subtract(stream[6].uv, stream[0].uv)
  assert.deepEqual(rigid.stream.map(item => item.position), baseline.stream.map(item => item.position))
  assert.deepEqual(delta(rigid.stream), delta(baseline.stream))
  assert.notDeepEqual(rigid.stream[0].uv, baseline.stream[0].uv)
  assert.deepEqual(rigid.stream.slice(12), baseline.stream.slice(12))
  if (screenshot) await writeFile(join(desktopOutput, rigidFile), rigid.bytes)

  await go('UV Layout')
  await openGroups()
  await button('Dissolve group').click()
  await useIslands()
  await choose(['i0', 'i2'])
  await pack.getByRole('combobox', { name: 'Stack master', exact: true }).selectOption('i0')
  await pack.getByRole('combobox', { name: 'Stack bake policy', exact: true }).selectOption('unique')
  await button('Preview stack').click()
  await button('Apply stack').waitFor()
  assert.deepEqual(await point('p4'), master)
  await button('Cancel stack').click()
  assert.deepEqual(await point('p4'), member)
  await button('Preview stack').click()
  await button('Apply stack').click()
  assert.deepEqual(await point('p4'), master)
  await undo.press('Enter')
  assert.deepEqual(await point('p4'), member)
  assert.equal(await button('Dissolve group').count(), 0)
  await redo.press('Enter')
  assert.deepEqual(await point('p4'), master)
  await button('Dissolve group').waitFor()

  await choose([])
  await analyze(/^0$/)
  await editProjectUvPoint(uv, 'p8', .05, .05)
  await analyze(/^[1-9]d*$/)
  await quality.getByRole('combobox', { name: 'Atlas overlay', exact: true }).selectOption('overlap')
  await atlas.locator('[data-uv-quality-face="f4"]').waitFor()
  await quality.getByText('Stack validation', { exact: true }).scrollIntoViewIfNeeded()
  await snap('stack-overlap')
  await undo.press('Enter')
  assert.deepEqual(await point('p8'), third)

  const stackFile = 'uv-stack-group.glb', stack = await exportPatch(stackFile)
  assert.deepEqual(stack.stream.map(item => item.position), baseline.stream.map(item => item.position))
  assert.deepEqual(stack.stream.slice(0, 6).map(item => item.uv), stack.stream.slice(6, 12).map(item => item.uv))
  assert.deepEqual(stack.stream.slice(12), baseline.stream.slice(12))
  const material = stack.glb.materials[stack.primitive.material].pbrMetallicRoughness
  assert.deepEqual(await readGlbImagePixels(page, stack.path, stack.glb, material.baseColorTexture, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, stackFile), stack.bytes)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const saved = join(profile, 'uv-groups.chorono.json'), project = await saveProject(application, page, saved)
  const instance = project.projectModelScenes.find(item => item.name === name).model3d.content.instances.primary
  const channel = Object.values(instance.meshUvs)[0].g0.channels[0]
  const [group] = channel.packing.groups
  assert.equal(group.kind, 'stack')
  assert.equal(group.bake, 'unique')
  assert.deepEqual(group.members.map(item => item.faces), [['f0', 'f1'], ['f2', 'f3']])
  assert.equal(group.members[1].matches.length, 2)
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, saved)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('UV Layout')
  assert.deepEqual(await point('p4'), master)
  await analyze(/^0$/)
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UV groups: rigid partial selection, exact offsets, stack Preview/Cancel, Undo/Redo, scoped overlap, portable reopen and raw Checker GLB verified.')
}

/** Compare mip-aware packing on 4K and rectangular NPOT images. Use the
 * editor to author per-tile constraints and read back the binary draw stream. */
async function exerciseUvMip(application, page, profile, screenshot, previousProject) {
  const name = 'UV mip clearance'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'MipPatch', uvMipFixture())
  const baseline = await exportPatch('uv-mip-source.glb')
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const pack = uv.getByRole('region', { name: 'Pack UV Islands', exact: true })
  const selection = uv.getByRole('region', { name: 'UV selection', exact: true })
  const atlasTile = atlas.getByRole('combobox', { name: 'Atlas tile', exact: true })
  const box = label => pack.getByRole('textbox', { name: label, exact: true })
  const check = label => pack.getByRole('checkbox', { name: label, exact: true })
  const button = label => pack.getByRole('button', { name: label, exact: true })
  const choose = ids => chooseUvComponents(selection, ids)
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
  const redo = page.getByRole('button', { name: 'Redo', exact: true }).last()
  const point = async id => {
    const node = atlas.locator(`[data-uv-point="${id}"]`)
    await node.waitFor({ state: 'attached' })
    return [Number(await node.getAttribute('cx')), Number(await node.getAttribute('cy'))]
  }
  const near = (actual, expected, tolerance = .001) => {
    assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${expected} ± ${tolerance}, received ${actual}`)
  }
  const openPack = async () => { if (!(await button('Preview pack').isVisible())) await pack.locator('summary').first().click() }

  await page.getByRole('region', { name: '3D viewport 1', exact: true }).getByRole('button', { name: 'Frame selection', exact: true }).click()
  await openPack()
  await enterNumber(box('Pack texture width'), 4096)
  await enterNumber(box('Pack texture height'), 4096)
  await check('Allow quarter turns').uncheck()
  await pack.getByText('UDIM tile dimensions', { exact: true }).click()
  await enterNumber(box('UDIM width (px)'), 271)
  await enterNumber(box('UDIM height (px)'), 191)
  await button('Save tile dimensions').click()
  await pack.getByRole('combobox', { name: 'Pack destination', exact: true })
    .getByRole('option', { name: '1002 · 271 × 191 px' }).waitFor({ state: 'attached' })
  await selection.getByRole('combobox', { name: 'UV component', exact: true }).selectOption('island')
  await choose('i0')
  await pack.getByText('Island pack locks', { exact: true }).click()
  await check('Lock island tile').check()
  await choose('i6')
  await check('Lock island tile').check()
  for (const island of ['i2', 'i4']) {
    await choose(island)
    await pack.getByRole('listbox', { name: 'Allowed island tiles', exact: true }).selectOption('1002')
  }
  await choose([])
  const source = await point('p0')
  await pack.getByText('Mip clearance', { exact: true }).click()
  await pack.getByRole('combobox', { name: 'Mip filter', exact: true }).selectOption('trilinear')
  await enterNumber(box('Target mip level'), 3)

  const verifyPreview = async () => {
    await button('Preview pack').click()
    const mipReport = pack.getByRole('list', { name: 'Mip clearance by tile' })
    await mipReport.getByText('1001 · trilinear mip 4 (256 × 256 px) · 48 px gap · 17 px border', { exact: true }).waitFor()
    await mipReport.getByText('1002 · trilinear mip 4 (16 × 11 px) · 50 px gap · 18 px border', { exact: true }).waitFor()
  }
  await verifyPreview()
  const fromTile1 = await point('p0')
  near(fromTile1[0], 20 + 17 / 4096 * 280)
  await button('Cancel pack').click()
  assert.deepEqual(await point('p0'), source)
  await verifyPreview()
  await atlasTile.selectOption('1002')
  const fromTile2 = await point('p4')
  near(fromTile2[0], 20 + 18 / 271 * 280)
  near(fromTile2[1], 300 - 18 / 191 * 280)
  await pack.getByRole('list', { name: 'Mip clearance by tile' }).scrollIntoViewIfNeeded()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-mip-clearance.png'), animations: 'disabled' })
  await button('Apply pack').click()
  await undo.press('Enter')
  await atlasTile.selectOption('1001')
  assert.deepEqual(await point('p0'), source)
  await redo.press('Enter')
  assert.deepEqual(await point('p0'), fromTile1)

  const filename = 'uv-mip-udim.glb', output = await exportPatch(filename)
  assert.deepEqual(output.stream.map(item => item.position), baseline.stream.map(item => item.position))
  const chart = index => output.stream.slice(index * 6, (index + 1) * 6)
  const verifyPair = (first, second, origin, w, h, gap, border) => {
    const pixels = index => chart(index).map(({ uv: [u, v] }) => [(u - origin) * w, (1 - v) * h])
    const a = pixels(first), b = pixels(second)
    near(Math.min(...a.map(([u]) => u)), border)
    near(Math.min(...a.map(([, v]) => v)), border)
    near(Math.min(...b.map(([u]) => u)) - Math.max(...a.map(([u]) => u)), gap)
    near(Math.min(...b.map(([, v]) => v)), border)
  }
  verifyPair(0, 3, 0, 4096, 4096, 48, 17)
  verifyPair(1, 2, 1, 271, 191, 50, 18)
  for (const [index, width, height, resolution] of [[0, 70, 40, 4096 ** 2], [1, 60, 32, 271 * 191], [2, 50, 29, 271 * 191], [3, 54, 31, 4096 ** 2]])
    near(glbDrawUvArea(chart(index)) * resolution, width * height, .01)
  const material = output.glb.materials[output.primitive.material].pbrMetallicRoughness
  assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, material.baseColorTexture, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, filename), output.bytes)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const saved = join(profile, 'uv-mip.chorono.json')
  await saveProject(application, page, saved)
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, saved)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('UV Layout')
  await openPack()
  await atlasTile.selectOption('1002')
  assert.deepEqual(await point('p4'), fromTile2)
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UV mip clearance: distinct per-tile pixel gaps and borders, preserved area, Cancel/Undo/Redo, Checker GLB and portable reopen verified.')
}

/** T39/T40 exercise the actual worker, draft preview, and exported mesh. */
async function exerciseUvPackCheckpoint(application, page, profile, screenshot, previousProject) {
  const name = 'UV pack checkpoint'
  const { mode, go, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'PackNotch', uvPackFixture())
  const baseline = await exportPatch('uv-checkpoint-source.glb')
  await go('UV Layout')
  const uv = page.getByRole('region', { name: 'UV inspector', exact: true })
  const pack = uv.getByRole('region', { name: 'Pack UV Islands', exact: true })
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const status = pack.getByRole('status', { name: 'Pack search progress', exact: true })
  const hash = pack.locator('output[aria-label="Pack layout hash"]')
  const button = label => pack.getByRole('button', { name: label, exact: true })
  const box = label => pack.getByRole('textbox', { name: label, exact: true })
  const point = async () => {
    const corner = atlas.locator('[data-uv-point="p0"]')
    await corner.waitFor({ state: 'attached' })
    return [Number(await corner.getAttribute('cx')), Number(await corner.getAttribute('cy'))]
  }
  const start = () => button('Preview pack').click()
  const expectPhase = text => status.getByText(text).waitFor()
  const stop = async () => {
    await button('Stop pack search').click()
    await expectPhase(/^Stopped ·/)
    return Number((await status.innerText()).match(/([0-9]+) candidates? checked/)?.[1])
  }
  await page.getByRole('region', { name: '3D viewport 1', exact: true }).getByRole('button', { name: 'Frame selection', exact: true }).click()
  if (!(await button('Preview pack').isVisible())) await pack.locator('summary').first().click()
  await enterNumber(box('Pack texture width'), 4096)
  await enterNumber(box('Pack texture height'), 4096)
  await pack.getByText('Region and search', { exact: true }).click()
  await pack.getByRole('combobox', { name: 'Pack search mode', exact: true }).selectOption('quality')
  await enterNumber(box('Pack seed'), 73)
  await enterNumber(box('Candidate budget'), 12)
  const source = await point()
  await start()
  await expectPhase('Candidate budget reached · 12 candidates checked · seed 73')
  const repeatableHash = await hash.innerText(), repeatablePoint = await point()
  assert.match(repeatableHash, /^[a-f0-9]{16}$/)
  assert.notDeepEqual(repeatablePoint, source)
  await button('Cancel pack').click()
  assert.deepEqual(await point(), source)
  await start()
  await expectPhase('Candidate budget reached · 12 candidates checked · seed 73')
  assert.equal(await hash.innerText(), repeatableHash)
  assert.deepEqual(await point(), repeatablePoint)
  await button('Cancel pack').click()

  await enterNumber(box('Candidate budget'), 256)
  await enterNumber(box('Pack time limit (s)'), .01)
  await start()
  await expectPhase(/^Time limit reached ·/)
  await button('Cancel pack').click()
  assert.deepEqual(await point(), source)
  await enterNumber(box('Pack time limit (s)'), 20)
  await start()
  await expectPhase(/^Best valid candidate/)
  const stopped = await stop()
  assert.ok(stopped > 0 && stopped < 256)
  const firstHash = await hash.innerText()
  assert.equal(await button('Apply best').isEnabled(), true)
  await button('Continue pack search').click()
  await expectPhase(/^Searching ·/)
  await status.getByText(/candidates? checked/).waitFor()
  await page.waitForFunction(previous => {
    const text = document.querySelector('[aria-label="Pack search progress"]')?.textContent
    return Number(text?.match(/([0-9]+) candidates? checked/)?.[1]) > previous
  }, stopped)
  const resumed = await stop()
  assert.ok(resumed > stopped && resumed < stopped + 256)
  const finalPoint = await point()
  assert.notDeepEqual(finalPoint, source)
  assert.match(firstHash, /^[a-f0-9]{16}$/)
  if (screenshot) {
    await button('Apply best').scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(desktopOutput, '3d-uv-pack-checkpoint.png'), animations: 'disabled' })
  }
  await button('Apply best').click()
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  assert.deepEqual(await point(), source)
  await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
  assert.deepEqual(await point(), finalPoint)
  const output = await exportPatch('uv-pack-checkpoint.glb')
  assert.deepEqual(output.stream.map(item => item.position), baseline.stream.map(item => item.position))
  assert.notDeepEqual(output.stream.map(item => item.uv), baseline.stream.map(item => item.uv))
  assert.equal(glbDrawUvArea(output.stream), glbDrawUvArea(baseline.stream))
  assert.deepEqual([20 + output.stream[0].uv[0] * 280, 20 + output.stream[0].uv[1] * 280], finalPoint)
  const material = output.glb.materials[output.primitive.material].pbrMetallicRoughness
  assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, material.baseColorTexture, [[16, 16], [48, 16]]),
    [[19, 52, 74, 255], [242, 241, 208, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'uv-pack-checkpoint.glb'), output.bytes)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log(`UV pack checkpoint: Stop at ${stopped}, Continue and Stop at ${resumed}, seed 73 hash ${repeatableHash}, Cancel, Undo/Redo and Checker GLB verified.`)
}

/** T04 exercises view-only image replacement, tile scoping, and both
 * Checker/picture layers against real editor screenshots and exports. */
async function exerciseUvAtlasReference(application, page, profile, screenshot, previousProject) {
  const name = 'UV atlas reference'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'UdimPatch', uvUdimFixture())
  await go('UV Layout')
  const pack = page.getByRole('region', { name: 'Pack UV Islands', exact: true })
  await pack.locator('summary').first().click()
  await pack.getByText('UDIM tile dimensions', { exact: true }).click()
  await pack.getByRole('button', { name: 'Save tile dimensions', exact: true }).click()
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const before = await saveProject(application, page, join(profile, 'uv-reference-before.chorono.json'))
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  const baseline = await exportPatch('uv-reference-before.glb')
  await go('UV Layout')

  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const display = atlas.getByRole('region', { name: 'UV atlas display', exact: true })
  const svg = atlas.getByRole('img', { name: 'Source UV outlines', exact: true })
  const tile = atlas.getByRole('combobox', { name: 'Atlas tile', exact: true })
  const editButtons = ['Undo', 'Redo'].map(label => page.getByRole('button', { name: label, exact: true }).last())
  const history = () => Promise.all(editButtons.map(button => button.isDisabled()))
  const previousHistory = await history()
  const probeColors = async (points) => {
    const bounds = await svg.boundingBox()
    const pixels = points.map(([x, y]) => [Math.floor(x * bounds.width / 320), Math.floor(y * bounds.height / 320)])
    return readEncodedImagePixels(page, await svg.screenshot({ scale: 'css' }), 'image/png', pixels, 'default')
  }
  // Screen capture uses the OS display profile. Allow up to two code
  // values of RGB rounding through the conversion back to sRGB.
  const expectColors = async (points, expected) => {
    const actual = await probeColors(points)
    assert.equal(actual.length, expected.length)
    for (const [index, pixel] of actual.entries()) {
      assert.equal(pixel[3], expected[index][3])
      assert.ok(pixel.slice(0, 3).every((channel, i) => Math.abs(channel - expected[index][i]) <= 2),
        `Atlas pixel ${points[index]} expected ${expected[index]}, received ${pixel}`)
    }
  }
  const reference = () => svg.locator('[data-uv-atlas-reference] img')
  const openImage = async (label, file) => {
    const [dialog] = await Promise.all([
      page.waitForEvent('filechooser'), display.getByRole('button', { name: label, exact: true }).click(),
    ])
    await dialog.setFiles(file)
  }
  const toasts = page.getByTitle('Dismiss', { exact: true })
  await toasts.evaluateAll(buttons => buttons.forEach(button => button.click()))
  await toasts.first().waitFor({ state: 'detached' })
  await atlas.getByRole('button', { name: 'Display', exact: true }).click()
  const checker = display.getByRole('checkbox', { name: 'Checker background', exact: true })
  await checker.check()
  await expectColors([[45, 45], [72, 45]], [[20, 35, 56, 255], [39, 56, 80, 255]])
  const first = await textureImageFixture(page, 'atlas-direction.png', ['#c76f31', 'transparent', '#276893', '#4ca183'])
  await openImage('Open reference image', first)
  await display.getByText('atlas-direction.png · 192 × 96 px · Tile 1001', { exact: true }).waitFor()
  await reference().waitFor()
  const initialSource = await reference().getAttribute('src')
  await expectColors([[45, 45], [247, 45], [45, 257], [247, 257]], [
    [199, 111, 49, 255], [20, 35, 56, 255], [39, 104, 147, 255], [76, 161, 131, 255],
  ])
  // Visibility is independent. The same reference comes back when toggled.
  const visibility = display.getByRole('checkbox', { name: 'Show reference image', exact: true })
  await visibility.uncheck()
  await reference().waitFor({ state: 'detached' })
  await visibility.check()
  assert.equal(await reference().getAttribute('src'), initialSource)
  await checker.uncheck()
  await expectColors([[247, 45]], [[19, 34, 54, 255]])
  await checker.check()

  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-reference-wide.png'), animations: 'disabled' })

  await openImage('Replace reference image', { name: 'atlas-invalid.png', mimeType: 'image/png', buffer: Buffer.from('Invalid PNG') })
  await display.getByRole('alert').waitFor()
  assert.equal(await reference().getAttribute('src'), initialSource)

  await tile.selectOption('1002')
  await reference().waitFor({ state: 'detached' })
  await svg.locator('[data-uv-atlas-checker="1002"]').waitFor({ state: 'attached' })
  const replacement = await textureImageFixture(page, 'atlas-tile-1002.png', ['#285f84', '#a9325e', '#c69c46', '#7c8a59'])
  await openImage('Replace reference image', replacement)
  await display.getByText('atlas-tile-1002.png · 192 × 96 px · Tile 1002', { exact: true }).waitFor()
  await svg.locator('[data-uv-atlas-reference="1002"] img').waitFor()
  assert.notEqual(await reference().getAttribute('src'), initialSource)
  assert.deepEqual(await history(), previousHistory)
  await resizeWindow(application, page, 820, 620)
  await page.getByRole('tablist', { name: '3D panels', exact: true }).getByRole('tab', { name: 'UV Layout', exact: true }).click()
  await tile.selectOption('1002')
  await reference().waitFor()
  if (!(await display.isVisible())) await atlas.getByRole('button', { name: 'Display', exact: true }).click()
  const displayBounds = await display.boundingBox()
  assert.ok(displayBounds.x >= 0 && displayBounds.x + displayBounds.width <= 821)
  await expectColors([[45, 45], [247, 257]], [[40, 95, 132, 255], [124, 138, 89, 255]])
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-uv-reference-compact.png'), animations: 'disabled' })
  await resizeWindow(application, page, 1440, 900)

  const exported = await exportPatch('uv-reference-after.glb')
  assert.deepEqual(exported.bytes, baseline.bytes)
  if (screenshot) await writeFile(join(desktopOutput, 'uv-atlas-source.glb'), exported.bytes)
  await go('UV Layout')
  await tile.selectOption('1002')
  await svg.locator('[data-uv-atlas-reference="1002"] img').waitFor()
  if (!(await display.isVisible())) await atlas.getByRole('button', { name: 'Display', exact: true }).click()
  await display.getByRole('button', { name: 'Clear reference', exact: true }).click()
  await reference().waitFor({ state: 'detached' })
  assert.equal(await checker.isChecked(), true)
  assert.deepEqual(await history(), previousHistory)
  await page.getByRole('button', { name: /Back$/ }).click()
  const after = await saveProject(application, page, join(profile, 'uv-reference-after.chorono.json'))
  const source = project => project.projectModelScenes.find(item => item.name === name).model3d
  assert.deepEqual(source(after), source(before))
  assert.deepEqual(after.layers, before.layers)
  assert.deepEqual(after.assets, before.assets)
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UV atlas reference: oriented pixels, checker visibility, failed replacement, UDIM and compact UI verified. GLB, project and history unchanged.')
}

/** Import an untouched GLB from the gallery and verify assembly gestures,
 * independent part controls, draft Undo/Redo and portable reopen. */
async function exerciseImportedAssemblyTransform(application, page, profile) {
  const name = 'Imported assembly transform'
  await resizeWindow(application, page, 1440, 900)
  const modeling = page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling & Animation', exact: true })
  await modeling.click()
  const file = join(profile, `${name}.glb`)
  await writeFile(file, await readFile(join(root, 'examples/3d/chorono-door-material-study.glb')))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await picker.setFiles(file)
  const explorer = page.getByRole('tree', { name: '3D Scene Explorer' })
  const assembly = explorer.getByRole('treeitem', { name: 'Model', exact: true })
  await assembly.click()
  const notices = page.getByTitle('Dismiss', { exact: true })
  while (await notices.count()) await notices.first().click()
  const number = label => page.getByRole('textbox', { name: label, exact: true })
  const waitForNumber = async (field, value) => page.waitForFunction(
    ({ input, value }) => Number(input.value) === value, { input: await field.elementHandle(), value })
  const x = number('Instance position X (cm)')
  assert.equal(Number(await x.inputValue()), 0)
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const host = viewport.getByLabel('3D model view', { exact: true }).locator('..')
  await host.press('g')
  const move = viewport.getByRole('button', { name: 'move model assembly X axis', exact: true })
  await move.waitFor()
  const axis = await move.boundingBox()
  assert.ok(axis)
  const axisX = axis.x + axis.width / 2, axisY = axis.y + axis.height / 2
  await page.mouse.move(axisX, axisY)
  await page.mouse.down()
  await page.mouse.move(axisX + 44, axisY, { steps: 8 })
  await page.mouse.up()
  const draggedX = Number(await x.inputValue())
  assert.ok(Math.abs(draggedX) > 1, `Expected pointer drag to move the imported assembly, got ${draggedX} cm`)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await waitForNumber(x, 0)
  await page.getByRole('button', { name: 'Redo', exact: true }).last().click()
  await waitForNumber(x, draggedX)
  await enterNumber(x, 125)

  await host.press('e')
  const rotate = viewport.getByRole('button', { name: 'rotate model assembly Z axis', exact: true })
  await rotate.press('ArrowRight')
  await waitForNumber(number('Instance rotation Z (deg)'), 15)
  await host.press('s')
  await viewport.getByRole('button', { name: 'Uniform scale model assembly', exact: true }).first().press('ArrowRight')
  await waitForNumber(number('Instance scale'), 1.05)

  const search = page.getByRole('searchbox', { name: 'Search 3D scene', exact: true })
  await search.fill('Door A')
  await explorer.getByRole('treeitem', { name: 'Door A', exact: true }).click()
  const localX = number('Node position X')
  const partX = Number((Number(await localX.inputValue()) + .25).toFixed(5))
  await enterNumber(localX, partX)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const portable = join(profile, 'imported-assembly.chorono.json')
  const project = await saveProject(application, page, portable)
  const instance = project.projectModelScenes.find(scene => scene.name === name).model3d.content.instances.primary
  assert.equal(instance.position.x, 1.25)
  assert.equal(instance.rotation.z, 15)
  assert.equal(instance.scale, 1.05)
  assert.equal(instance.nodes.n1.position.x, partX)

  await openUvVerificationProject(page, portable)
  const gallery = page.getByRole('list', { name: 'Project 3D scenes', exact: true })
  if (!await gallery.isVisible()) await modeling.click()
  await gallery.getByRole('button', { name, exact: true }).click()
  await assembly.click()
  await waitForNumber(x, 125)
  console.log('Imported GLB assembly: pointer transform, Undo/Redo, numeric placement, local part editing and portable reopen verified.')
}

/** Exercise the UVW Map row on authored primitives and imported glTF, using
 * the actual panel and stored portable recipes. */
async function exerciseUvModifierAuthoring(application, page, profile, previousProject) {
  const importedName = 'Imported UVW Map'
  const { mode, go } = await openUvVerificationPatch(application, page, profile, importedName, 'SurfaceSeam',
    textureSurfaceSeamFixture(), false)
  const tab = page.getByRole('tab', { name: 'Modifiers', exact: true })
  await go('Modeling')
  await tab.click()
  const imported = page.getByRole('region', { name: 'Imported modifier stack', exact: true })
  await imported.getByRole('button', { name: 'Add UVW Map', exact: true }).click()
  await imported.getByRole('combobox', { name: 'UVW mapping', exact: true }).selectOption('planar')
  await imported.getByRole('button', { name: 'Gizmo', exact: true }).click()
  const importedMove = page.getByRole('button', { name: 'Move UV projection gizmo', exact: true })
  await importedMove.waitFor()
  assert.equal(await page.locator('[aria-label^="Selected object "]').count(), 0)
  await importedMove.press('ArrowRight')
  await imported.getByRole('button', { name: 'Apply UVW Map', exact: true }).click()
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const importedProject = await saveProject(application, page, join(profile, 'uvw-imported-modifier.chorono.json'))
  const importedSource = importedProject.projectModelScenes.find(scene => scene.name === importedName).model3d.content.instances.primary
  const importedMaps = Object.values(importedSource.meshUvs).flatMap(meshes => Object.values(meshes)).flatMap(mesh => mesh.maps ?? [])
  assert.equal(importedMaps.length, 1)
  assert.equal(importedMaps[0].settings.mapping.kind, 'planar')

  const nativeName = 'Native UVW Map'
  await createNamedScene(page, nativeName)
  await chooseCommand(page, 'Create', 'Box')
  await finishNumericPrimitive(page)
  // Keep the source at zero while a clip key moves the rendered box away
  // from the origin. A modifier preview must draw the same evaluated pose.
  await go('Animation')
  const timeline = page.getByRole('region', { name: 'Content Timeline', exact: true })
  await timeline.getByRole('button', { name: '+ Clip', exact: true }).click()
  await timeline.getByRole('button', { name: 'Auto Key', exact: true }).click()
  const properties = page.getByRole('region', { name: 'Primitive properties', exact: true })
  await enterNumber(properties.getByRole('textbox', { name: /^position X / }), 125)
  await go('Modeling')
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const canvas = viewport.locator('canvas[aria-label="3D model view"]')
  const posedFrame = () => canvas.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return element.toDataURL()
  })
  await tab.click()
  const native = page.getByRole('region', { name: 'Modifier stack', exact: true })
  await native.getByRole('combobox', { name: 'Add modifier', exact: true }).selectOption('uvwMap')
  await native.getByRole('combobox', { name: 'Modifier submode', exact: true }).selectOption('Gizmo')
  const nativeMove = page.getByRole('button', { name: 'Move UV projection gizmo', exact: true })
  await nativeMove.waitFor()
  assert.equal(await page.locator('[aria-label^="Selected object "]').count(), 0)
  const grip = await nativeMove.boundingBox()
  assert.ok(grip)
  const beforeDrag = await posedFrame()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  try {
    await page.mouse.move(grip.x + grip.width / 2 + 24, grip.y + grip.height / 2 + 12, { steps: 6 })
    assert.equal((await posedFrame()) === beforeDrag, true, 'UV gizmo drag keeps the box at its evaluated position.')
    const movedGrip = await nativeMove.boundingBox()
    assert.ok(movedGrip && Math.abs(movedGrip.x - grip.x - 24) < 2 && Math.abs(movedGrip.y - grip.y - 12) < 2,
      'The UV gizmo follows the pointer without jumping to the source origin.')
  } finally {
    await page.mouse.up()
  }
  await native.getByRole('combobox', { name: 'Modifier submode', exact: true }).selectOption('Mapping')
  assert.equal((await posedFrame()) === beforeDrag, true, 'Closing the gizmo preserves the evaluated position.')
  const mapping = native.getByRole('combobox', { name: 'UVW mapping', exact: true })
  assert.deepEqual(await mapping.locator('option').evaluateAll(nodes => nodes.map(node => node.value)),
    ['planar', 'cylinder', 'sphere', 'shrinkWrap', 'box', 'face', 'xyz'])
  await mapping.selectOption('planar')
  await native.getByRole('alert').filter({ hasText: /edge-on to Planar/ }).waitFor()
  assert.equal(await mapping.inputValue(), 'planar')
  assert.equal(await native.getByRole('button', { name: 'Commit modifier', exact: true }).isDisabled(), true)
  await mapping.selectOption('box')
  await native.getByRole('button', { name: 'Commit modifier', exact: true }).click()
  assert.equal((await posedFrame()) === beforeDrag, true, 'Committing the modifier preserves the evaluated position.')
  await mapping.selectOption('xyz')
  await native.getByRole('button', { name: 'Commit modifier', exact: true }).click()
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const nativeProject = await saveProject(application, page, join(profile, 'uvw-native-modifier.chorono.json'))
  const nativeSource = nativeProject.projectModelScenes.find(scene => scene.name === nativeName).model3d
  const box = nativeSource.modeling.objects[0]
  assert.equal(box.modifierStack.modifiers[0].type, 'uvwMap')
  assert.equal(box.modifierStack.modifiers[0].settings.mapping.kind, 'xyz')
  assert.deepEqual(box.position, { x: 0, y: 0, z: 0 })
  assert.deepEqual(box.rotation, { x: 0, y: 0, z: 0 })
  assert.equal(box.scale, 1)
  const positionTrack = nativeSource.animation.clips[0].tracks
    .find(track => track.target.endsWith(`.model3d.modeling.objectsById.${box.id}.position.x`))
  assert.ok(positionTrack?.keyframes.some(key => key.timeMs === 0 && key.value === 1.25))
  assert.ok(Math.hypot(...Object.values(box.modifierStack.modifiers[0].settings.frame.origin)) > 0)
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('Native and imported UVW Map modifiers, evaluated box pose during gizmo drag and portable settings verified.')
}

/** Encode a directional PNG for real native file-picker tests. */
async function textureImageFixture(page, name, colors) {
  const encoded = await page.evaluate(colors => {
    const canvas = document.createElement('canvas')
    canvas.width = 192
    canvas.height = 96
    const context = canvas.getContext('2d')
    colors.forEach((color, index) => {
      context.fillStyle = color
      context.fillRect(index % 2 * 96, Math.floor(index / 2) * 48, 96, 48)
    })
    return canvas.toDataURL().split(',')[1]
  }, colors)
  return { name, mimeType: 'image/png', buffer: Buffer.from(encoded, 'base64') }
}

/** Check UVW navigation and the live image editor for a single authored UV tile. */
async function exerciseUvTextureDocument(application, page, profile, screenshot, previousProject) {
  const name = 'UVW linked texture'
  const { mode, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'SurfaceSeam', textureSurfaceSeamFixture(), false)
  const nav = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const editorMode = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  const activeMode = label => editorMode.getByRole('button', { name: label, exact: true, pressed: true })
  const activeView = nav.getByRole('button', { name: 'UVW Map', exact: true }).and(page.locator('[aria-current="page"]'))
  const textures = page.getByRole('region', { name: 'Textures', exact: true })
  const textureHeading = textures.getByRole('heading', { name: 'Textures', exact: true })
  const waitForFocus = async locator => {
    const element = await locator.elementHandle()
    try { await page.waitForFunction(control => control === document.activeElement, element) }
    finally { await element.dispose() }
  }
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await resizeWindow(application, page, 1440, 900)
  assert.deepEqual(await nav.locator(':scope > button').allTextContents(),
    ['Modeling', 'UVW Map', 'Material', 'IK / Rig', 'Animation', 'Simulation', 'Render', 'Export'])
  await nav.getByRole('button', { name: 'Modeling', exact: true }).focus()
  await page.keyboard.press('Meta+3')
  await activeView.waitFor()
  await textureHeading.waitFor()
  await waitForFocus(textureHeading)
  await viewport.waitFor()
  await atlas.waitFor()
  await page.keyboard.press('Meta+2')
  await waitForFocus(activeView)
  await resizeWindow(application, page, 820, 560)
  const compact = nav.getByRole('combobox', { name: '3D workspace', exact: true })
  assert.equal(await compact.inputValue(), 'uv')
  await compact.focus()
  await page.keyboard.press('Meta+3')
  await textures.waitFor()
  await waitForFocus(textureHeading)
  const panels = page.getByRole('tablist', { name: '3D panels', exact: true })
  await panels.getByRole('tab', { name: '3D Viewport', exact: true }).click()
  await viewport.waitFor()
  await resizeWindow(application, page, 1440, 900)
  const uvInspector = page.getByRole('region', { name: 'UV inspector', exact: true })
  await chooseUvComponents(uvInspector, 'f0')
  assert.deepEqual(await selectedUvComponents(page), ['f0'])
  const toolbar = atlas.getByRole('toolbar', { name: 'UV Layout tools', exact: true })
  await atlas.focus()
  for (const [key, tool] of [['w', 'Move UVs'], ['e', 'Rotate UVs'], ['r', 'Scale UVs'], ['v', 'Select UVs']]) {
    await page.keyboard.press(key)
    assert.equal(await toolbar.getByRole('button', { name: tool, exact: true, pressed: true }).getAttribute('aria-keyshortcuts'), key.toUpperCase())
  }
  await viewport.locator('svg[data-uv-selection="f0"]').waitFor()
  await atlas.getByRole('button', { name: 'Display', exact: true }).click()
  const checkerPanel = atlas.getByRole('region', { name: 'UV atlas display', exact: true })
  const checkerCanvas = await viewport.getByLabel('3D model view', { exact: true }).elementHandle()
  const unmarkedModel = await checkerCanvas.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return element.toDataURL()
  })
  await checkerPanel.getByRole('checkbox', { name: 'Checker background', exact: true }).check()
  await page.waitForFunction(({ element, original }) => element.toDataURL() !== original, { element: checkerCanvas, original: unmarkedModel })
  await checkerPanel.getByRole('checkbox', { name: 'Show on Model', exact: true }).uncheck()
  await page.waitForFunction(({ element, original }) => element.toDataURL() === original, { element: checkerCanvas, original: unmarkedModel })
  await checkerCanvas.dispose()
  await atlas.getByRole('button', { name: 'Display', exact: true }).click()

  const pack = page.getByRole('region', { name: 'Pack UV Islands', exact: true })
  const dimensions = pack.getByText('UDIM tile dimensions', { exact: true })
  if (!await dimensions.isVisible()) await pack.locator('summary').first().click()
  const saveTile = pack.getByRole('button', { name: 'Save tile dimensions', exact: true })
  if (!await saveTile.isVisible()) await dimensions.click()
  await saveTile.click()
  const tile = atlas.getByRole('combobox', { name: 'Atlas tile', exact: true })
  const edit = (filename, region = textures) => region.getByRole('button', { name: `Edit ${filename}`, exact: true })
  const editor = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const canvas = editor.getByLabel('Image painting canvas', { exact: true })
  const model = editor.getByLabel('Live UV texture model', { exact: true })
  const openAddTexture = async (name, region = textures) => {
    await region.getByRole('button', { name: 'Add texture…', exact: true }).click()
    await region.page().getByRole('menu', { name: 'Add texture… actions', exact: true })
      .getByRole('menuitem', { name, exact: true }).click()
  }
  const original = [76, 161, 131, 255], painted = [212, 42, 105, 255]
  const first = 'linked-tile-1001.png', second = 'linked-tile-1002.png'
  const previewTextures = page.getByRole('list', { name: 'Model textures', exact: true })
  const showAtlas = () => openModelWorkspace(nav, 'UV Layout')
  for (const [id, filename, color] of [['1001', first, '#a7bfd4'], ['1002', second, '#4ca183']]) {
    await tile.selectOption(id)
    await textures.getByRole('combobox', { name: 'Add texture to', exact: true }).selectOption('reference')
    const [picker] = await Promise.all([page.waitForEvent('filechooser'),
      openAddTexture('Import Image…')])
    await picker.setFiles(await textureImageFixture(page, filename, Array(4).fill(color)))
    await edit(filename).waitFor()
    await previewTextures.getByText(filename, { exact: true }).waitFor()
    await showAtlas()
  }
  const expectPixel = async rgba => {
    await canvas.waitFor()
    await page.waitForFunction(({ element, rgba }) => {
      const pixel = element.getContext('2d').getImageData(element.width / 2, element.height / 2, 1, 1).data
      return pixel.every((value, index) => value === rgba[index])
    }, { element: await canvas.elementHandle(), rgba })
  }
  const paint = async (editButton, detach = false) => {
    await editButton.click()
    await activeMode('Image Editor').waitFor()
    await nav.waitFor({ state: 'hidden' })
    assert.equal(await editor.count(), 1)
    await editor.locator('footer').getByText('UV tile 1002', { exact: true }).waitFor()
    await editor.locator('svg[data-uv-selection="f0"]').waitFor()
    await expectPixel(original)
    assert.ok(await editor.getByRole('img', { name: 'UV layout overlay', exact: true }).locator('path').first().getAttribute('d'))
    await editor.getByLabel('Brush color', { exact: true }).fill('#d42a69')
    await editor.getByLabel('Brush size', { exact: true }).fill('32')
    await model.waitFor()
    let child
    if (detach) {
      ;[child] = await Promise.all([application.waitForEvent('window'),
        editor.getByRole('button', { name: 'Open 3D Preview in Window', exact: true }).click()])
    }
    const preview = child ? child.getByLabel('Live UV texture model', { exact: true }) : model
    await preview.waitFor()
    const frame = await preview.elementHandle()
    const before = await frame.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return element.toDataURL()
    })
    // The new native window can take focus after Electron emits "window".
    // Wait for its preview before returning to the resized paint surface.
    if (child) await page.bringToFront()
    await canvas.hover()
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + .4 * box.width, box.y + .5 * box.height)
    await page.mouse.down()
    try {
      await page.mouse.move(box.x + .6 * box.width, box.y + .5 * box.height, { steps: 6 })
      await expectPixel(painted)
      await (child ?? page).waitForFunction(({ frame, before }) => frame.toDataURL() !== before, { frame, before })
    } finally {
      await page.mouse.up()
      await frame.dispose()
    }
    if (child) {
      const dockAsTab = child.getByRole('combobox', { name: 'Dock 3D Preview as tab', exact: true })
      await Promise.all([child.waitForEvent('close'), dockAsTab.selectOption({ label: 'Inspector' }).catch(error => {
        if (!child.isClosed()) throw error
      })])
      await model.waitFor()
      const group = editor.getByRole('tablist', { name: 'Panel tabs', exact: true })
        .filter({ has: page.getByRole('tab', { name: '3D Preview', exact: true }) })
      await group.getByRole('tab', { name: 'Inspector', exact: true }).waitFor()
      await group.getByRole('tab', { name: '3D Preview', exact: true }).waitFor()
    }
  }
  const close = () => editor.getByRole('button', { name: 'Cancel texture edit', exact: true }).click()
  await paint(edit(second), true)
  await close()
  await editor.getByRole('button', { name: 'Discard draft', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await openAddTexture('Create Texture')
  await activeMode('Image Editor').waitFor()
  await editor.locator('footer').getByText('UV tile 1002', { exact: true }).waitFor()
  await close()
  await editor.waitFor({ state: 'hidden' })
  await activeMode('3D Modeling & Animation').waitFor()
  await activeView.waitFor()
  assert.deepEqual(await selectedUvComponents(page), ['f0'])
  assert.equal(await textures.getByRole('combobox', { name: 'Atlas tile', exact: true }).inputValue(), '1002')
  const linkedTextures = textures
  await openAddTexture('Asset Library…', linkedTextures)
  await linkedTextures.getByRole('button', { name: `Choose image ${first}`, exact: true }).click()
  await edit(first, linkedTextures).waitFor()
  await linkedTextures.getByRole('button', { name: `Remove ${first} from UV tile`, exact: true }).click()
  await paint(edit(second, linkedTextures))
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'uvw-linked-texture.png'), animations: 'disabled' })
  await editor.getByRole('button', { name: 'Save & return', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await activeMode('3D Modeling & Animation').waitFor()
  await activeView.waitFor()
  await openAddTexture('Create Texture', linkedTextures)
  const created = 'Created UV tile'
  const documentName = editor.getByRole('textbox', { name: 'Image document name', exact: true })
  await documentName.fill(created)
  await documentName.press('Tab')
  await editor.getByRole('button', { name: 'Save & return', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await edit(created, linkedTextures).waitFor()
  await previewTextures.getByText(created, { exact: true }).waitFor()
  await showAtlas()
  await tile.selectOption('1001')
  const materialImage = 'assignment-roughness.png'
  await textures.getByRole('combobox', { name: 'Add texture to', exact: true }).selectOption('roughnessMap')
  const [typedPicker] = await Promise.all([page.waitForEvent('filechooser'), openAddTexture('Import Image…')])
  await typedPicker.setFiles(await textureImageFixture(page, materialImage, Array(4).fill('#707070')))
  const typedRow = textures.getByRole('listitem').filter({ hasText: materialImage })
  try {
    await typedRow.getByText(/ · Roughness$/).waitFor()
  } catch (error) {
    const fields = await textures.innerText()
    const notices = await page.getByRole('alert').allTextContents()
    throw new Error(`The roughness assignment did not appear. Inspector: ${fields}. Notices: ${notices.join(' | ')}`, { cause: error })
  }
  await previewTextures.getByText(materialImage, { exact: true }).waitFor()
  await showAtlas()
  await atlas.locator('[data-uv-atlas-texture="1001"]').waitFor()
  const toggle = textures.getByRole('checkbox', { name: 'Show texture in UV Layout', exact: true })
  await toggle.uncheck()
  await atlas.locator('[data-uv-atlas-texture]').waitFor({ state: 'hidden' })
  await toggle.check()
  await atlas.locator('[data-uv-atlas-texture="1001"]').waitFor()
  await typedRow.getByRole('button', { name: 'Open in Material', exact: true }).click()
  const roughnessInput = page.getByRole('button', { name: 'Input Roughness Map on Material Output', exact: true })
  await roughnessInput.waitFor()
  assert.equal(await roughnessInput.getAttribute('data-linked'), 'true')
  await waitForFocus(roughnessInput)
  const baseColor = page.getByRole('region', { name: 'Base Color image', exact: true })
  const imported = 'direct-base-color.png'
  const [baseImagePicker] = await Promise.all([page.waitForEvent('filechooser'),
    baseColor.getByRole('button', { name: 'Import Image…', exact: true }).click()])
  await baseImagePicker.setFiles(await textureImageFixture(page, imported, Array(4).fill('#a638ba')))
  await baseColor.getByText(imported, { exact: true }).waitFor()
  await baseColor.getByText('Material Graph', { exact: true }).waitFor()
  const imageGraph = page.getByRole('region', { name: 'Material graph', exact: true })
  await imageGraph.getByRole('button', { name: 'Image Texture 1', exact: true }).waitFor()
  assert.equal(await imageGraph.getByRole('button', { name: 'Input Base Color Map on Material Output', exact: true }).getAttribute('data-linked'), 'true')
  await baseColor.getByRole('button', { name: 'Asset Library…', exact: true }).click()
  await baseColor.getByRole('button', { name: `Choose image ${first}`, exact: true }).click()
  await baseColor.getByRole('button', { name: 'Asset Library…', exact: true }).click()
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const renderCanvas = viewport.getByLabel('3D model view', { exact: true })
  const canvasBounds = await renderCanvas.boundingBox()
  await baseColor.getByRole('button', { name: `Choose image ${created}`, exact: true }).dragTo(renderCanvas, {
    targetPosition: { x: canvasBounds.width * .46, y: canvasBounds.height * .5 },
  })
  await baseColor.getByText(created, { exact: true }).and(baseColor.locator('p')).waitFor()
  await baseColor.getByRole('button', { name: `Choose image ${first}`, exact: true }).click()
  await baseColor.getByRole('button', { name: 'Edit Texture', exact: true }).click()
  await editor.getByLabel('Live Base Color model', { exact: true }).waitFor()
  await activeMode('Image Editor').waitFor()
  await close()
  await editor.waitFor({ state: 'hidden' })
  await activeMode('3D Modeling & Animation').waitFor()
  assert.equal(await nav.getByRole('button', { name: 'Material', exact: true }).getAttribute('aria-current'), 'page')
  const output = await exportPatch('base-color-project-asset.glb')
  const baseMap = output.glb.materials[output.primitive.material].pbrMetallicRoughness.baseColorTexture
  assert.ok(baseMap)
  assert.deepEqual(await readGlbImagePixels(page, output.path, output.glb, baseMap, [[8, 8]]), [[167, 191, 212, 255]])
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const savedPath = join(profile, 'uvw-linked-texture.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const instance = saved.projectModelScenes.find(scene => scene.name === name).model3d.content.instances.primary
  const links = Object.values(instance.meshUvs)[0].g0.channels.find(channel => channel.id === 'uv_source0').textures
  assert.deepEqual(links.map(link => link.tile), [1001, 1002, 1002])
  const [unchanged, edited, authored] = links.map(link => saved.assets.find(asset => asset.id === link.assetId))
  const sets = saved.projectModelScenes.find(scene => scene.name === name).model3d.textureSets.sets
  assert.equal(sets[0].baseColorAsset, unchanged.id)
  assert.equal(sets[0].images.roughnessMap, saved.assets.find(asset => asset.name === materialImage)?.id)
  assert.equal(authored.name, created)
  assert.ok(authored.editableImage)
  assert.equal(unchanged.name, first)
  assert.equal(unchanged.editableImage, undefined)
  assert.equal(edited.name, second)
  assert.ok(edited.editableImage)

  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, savedPath)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await openModelWorkspace(nav, 'UV Layout')
  await tile.selectOption('1002')
  await edit(second).click()
  await expectPixel(painted)
  await close()
  await editor.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('UVW selection round-trip, embedded Texture Edit, native preview, paint, asset assignment and GLB texture verified.')
}

/** Verify source pixels, cancellation, publication and ownership for a real
 * imported model containing two doors that share an embedded map. */
async function exerciseImportedUvTexture(application, page, profile, previousProject) {
  const name = 'Imported UV texture'
  const source = textureGraphFixture(await readFile(join(root, 'examples/3d/chorono-door-material-study.glb')))
  const { mode, go } = await openUvVerificationPatch(application, page, profile, name, 'Door A', source, false)
  await resizeWindow(application, page, 1440, 900)
  await go('UV Layout')
  const atlas = page.getByRole('region', { name: 'UV layout', exact: true })
  const textures = page.getByRole('region', { name: 'Textures', exact: true })
  const embedded = atlas.locator('canvas[data-uv-embedded-texture="0"]')
  const edit = textures.getByRole('button', { name: 'Edit Azure Grid', exact: true })
  await embedded.waitFor()
  const texels = canvas => {
    const context = canvas.getContext('2d')
    return [[8, 8], [55, 8], [32, 32], [8, 55], [55, 55]].flatMap(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data))
  }
  const original = await embedded.evaluate(texels)
  assert.ok(original.some((value, index) => index % 4 === 3 && value), 'No native image pixels in the UV atlas.')
  const toggle = textures.getByRole('checkbox', { name: 'Show texture in UV Layout', exact: true })
  await toggle.uncheck()
  await embedded.waitFor({ state: 'hidden' })
  await toggle.check()
  await embedded.waitFor()

  const uvInspector = page.getByRole('region', { name: 'UV inspector', exact: true })
  await chooseUvComponents(uvInspector, 'f0')
  const editor = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const activeMode = page.getByRole('navigation', { name: 'Editor mode', exact: true })
    .getByRole('button', { name: 'Image Editor', exact: true, pressed: true })
  const apply = editor.getByRole('button', { name: 'Save & return', exact: true })
  const previewTextures = page.getByRole('list', { name: 'Model textures', exact: true })
  const open = async (fromPreview = false) => {
    if (fromPreview) {
      await textures.getByRole('button', { name: 'Open Texture Preview', exact: true }).click()
      await previewTextures.getByRole('button', { name: /^Azure Grid/ }).click()
      await page.getByRole('button', { name: 'Edit Texture', exact: true }).click()
    } else await edit.click()
    await activeMode.waitFor()
    await editor.locator('svg[data-uv-selection="f0"]').waitFor()
    await editor.locator('footer').getByText('Base color · UV tile 1001', { exact: true }).waitFor()
    const canvas = editor.getByLabel('Image painting canvas', { exact: true })
    await canvas.waitFor()
    const element = await canvas.elementHandle()
    try {
      await page.waitForFunction(({ element, original }) => {
        if (element.width !== 64 || element.height !== 64) return false
        const context = element.getContext('2d')
        const samples = [[8, 8], [55, 8], [32, 32], [8, 55], [55, 55]]
          .flatMap(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data))
        return samples.every((value, index) => Math.abs(value - original[index]) <= 1)
      }, { element, original })
    } finally { await element.dispose() }
    return canvas
  }
  await open(true)
  await editor.getByRole('button', { name: 'Cancel texture edit', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await go('UV Layout')
  assert.deepEqual(await embedded.evaluate(texels), original)

  const canvas = await open()
  await editor.getByLabel('Brush color', { exact: true }).fill('#c62b71')
  await canvas.click()
  const element = await canvas.elementHandle()
  try {
    await page.waitForFunction(element => {
      const context = element.getContext('2d')
      return [198, 43, 113, 255].every((value, index) => Math.abs(context.getImageData(32, 32, 1, 1).data[index] - value) <= 1)
    }, element)
  } finally { await element.dispose() }
  const outputName = 'Edited door base color'
  await editor.getByRole('textbox', { name: 'Image document name', exact: true }).fill(outputName)
  await editor.getByRole('textbox', { name: 'Image document name', exact: true }).press('Tab')
  await apply.click()
  await editor.waitFor({ state: 'hidden' })
  await textures.getByRole('button', { name: `Edit ${outputName}`, exact: true }).waitFor()
  await previewTextures.getByText(outputName, { exact: true }).waitFor()
  await go('UV Layout')
  await atlas.locator('image[data-uv-atlas-texture="1001"]').waitFor()
  await embedded.waitFor({ state: 'hidden' })
  assert.deepEqual(await selectedUvComponents(page), ['f0'])

  await go('Modeling')
  await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill('Door B')
  await page.getByRole('treeitem', { name: 'Door B', exact: true }).click()
  await go('UV Layout')
  await embedded.waitFor()
  assert.deepEqual(await embedded.evaluate(texels), original)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const saved = await saveProject(application, page, join(profile, 'imported-uv-texture.chorono.json'))
  const item = saved.projectModelScenes.find(scene => scene.name === name)
  const [set] = item.model3d.textureSets.sets
  assert.equal(item.model3d.textureSets.sets.length, 1)
  assert.equal(set.uvChannelId, 'uv_source0')
  assert.deepEqual(set.resolution, [64, 64])
  assert.equal(set.assignment.nodeId, 'n1')
  const published = saved.assets.find(asset => asset.id === set.baseColorDocument)
  assert.equal(published?.name, outputName)
  assert.deepEqual([published.editableImage.width, published.editableImage.height], [64, 64])
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('Embedded glTF atlas pixels, Texture Edit round trip and shared material preservation verified.')
}

/** Paint on a real GLB's slot UVs, observe the transient viewport before
 * releasing the brush, and verify separate live, portable and GLB sources. */
async function exerciseTextureDocument(application, page, profile, screenshot, previousProject) {
  const name = 'Texture Mode doors'
  const { modes, go, pickDoor, detail } = await prepareImportedUvDoors(page, profile, name)
  await go('Texture Edit')
  const controls = page.getByRole('region', { name: 'Texture Set', exact: true })
  const field = label => controls.getByRole('combobox', { name: label, exact: true })
  const create = () => controls.getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  const edit = () => controls.getByRole('button', { name: 'Edit Texture', exact: true }).click()
  const editor = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const canvas = editor.getByLabel('Image painting canvas', { exact: true })
  const model = editor.getByLabel('Live Base Color model', { exact: true })
  const apply = editor.getByRole('button', { name: 'Save & return', exact: true })
  const source = field('Base color source')
  // The layer list and live model share a tab group after testing docking.
  const verifySourceLayer = async () => {
    await verifyTextureLayer(editor, 'base-color-source.png')
    const preview = editor.getByRole('tab', { name: '3D Preview', exact: true })
    if (await preview.isVisible()) await preview.click()
    await model.waitFor()
  }
  const color = editor.getByLabel('Brush color', { exact: true })
  const size = editor.getByLabel('Brush size', { exact: true })
  const setRes = async () => {
    for (const axis of ['width', 'height']) {
      await enterNumber(controls.getByRole('textbox', { name: `Texture set ${axis}`, exact: true }), 64)
    }
  }
  const paint = async (hex, expected) => {
    await apply.waitFor()
    await page.waitForFunction(button => !button.disabled, await apply.elementHandle())
    const svg = editor.getByRole('img', { name: 'UV layout overlay', exact: true })
    assert.ok((await svg.locator('path').first().getAttribute('d')).length > 40)
    await color.fill(hex)
    await size.fill('32')
    const frame = await model.elementHandle()
    const before = await frame.evaluate(async element => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return element.toDataURL()
    })
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + .25 * box.width, box.y + .5 * box.height)
    await page.mouse.down()
    await page.mouse.move(box.x + .75 * box.width, box.y + .5 * box.height, { steps: 6 })
    await page.waitForFunction(({ element, expected }) => [...element.getContext('2d').getImageData(32, 32, 1, 1).data].join() === expected.join(),
      { element: await canvas.elementHandle(), expected })
    await page.waitForFunction(({ frame, before }) => frame.toDataURL() !== before, { frame, before })
    await page.mouse.up()
    await frame.dispose()
  }

  await pickDoor('Door A')
  await create()
  await setRes()
  await edit()
  await canvas.waitFor()
  await page.waitForFunction(button => !button.disabled, await apply.elementHandle())
  const picker = await openTextureImport(page, editor)
  await picker.setFiles(await textureImageFixture(page, 'base-color-source.png', Array(4).fill('#a7bfd4')))
  await verifySourceLayer()
  await paint('#d23034', [210, 48, 52, 255])
  await apply.click()
  await editor.waitFor({ state: 'hidden' })
  await go('Texture Edit')
  const original = await source.inputValue()
  assert.ok(original)
  await pickDoor('Door B')
  await create()
  await setRes()
  await field('Texture set UV channel').selectOption(detail)
  await source.selectOption(original)
  assert.equal(await source.inputValue(), original)

  await pickDoor('Door A')
  assert.equal(await source.inputValue(), original)
  await edit()
  await page.waitForFunction(element => element.getContext('2d').getImageData(32, 32, 1, 1).data[0] === 210, await canvas.elementHandle())
  await paint('#27aa57', [39, 170, 87, 255])
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'texture-mode-two-doors.png'), animations: 'disabled' })
  await apply.click()
  await editor.waitFor({ state: 'hidden' })
  await go('Texture Edit')
  const unique = await source.inputValue()
  assert.ok(unique && unique !== original)
  await pickDoor('Door B')
  assert.equal(await source.inputValue(), original)

  await openSceneExport(page)
  const path = join(profile, 'texture-mode-two-doors.glb')
  const glb = await saveModelGlb(application, page, path)
  const maps = ['Door A', 'Door B'].map(door =>
    glb.materials[doorPaintPrimitive(glb, door).material].pbrMetallicRoughness.baseColorTexture)
  assert.deepEqual(maps.map(map => map.texCoord ?? 0), [0, 1])
  const points = [[32, 32], [8, 8]]
  assert.deepEqual(await readGlbImagePixels(page, path, glb, maps[0], points), [[39, 170, 87, 255], [167, 191, 212, 255]])
  assert.deepEqual(await readGlbImagePixels(page, path, glb, maps[1], points), [[210, 48, 52, 255], [167, 191, 212, 255]])
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const savedPath = join(profile, 'texture-mode-two-doors.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const sets = saved.projectModelScenes.find(scene => scene.name === name).model3d.textureSets.sets
  assert.deepEqual(sets.map(set => set.baseColorDocument), [unique, original])
  const a = saved.assets.find(asset => asset.id === unique), b = saved.assets.find(asset => asset.id === original)
  assert.notEqual(a.editableImage.id, b.editableImage.id)
  const dependency = saved.assets.find(asset => asset.name === 'base-color-source.png')
  assert.ok([a, b, dependency].every(asset => asset.url.startsWith('data:image/png')))
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  await openUvVerificationProject(page, savedPath)
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await page.getByRole('list', { name: 'Project 3D scenes', exact: true }).getByRole('button', { name, exact: true }).dblclick()
  await pickDoor('Door A')
  await go('Texture Edit')
  for (const [door, id, expected] of [['Door A', unique, [39, 170, 87, 255]], ['Door B', original, [210, 48, 52, 255]]]) {
    await pickDoor(door)
    await expandTextureTools(page)
    assert.equal(await source.inputValue(), id)
    await edit()
    await page.waitForFunction(({ element, expected }) => [...element.getContext('2d').getImageData(32, 32, 1, 1).data].join() === expected.join(),
      { element: await canvas.elementHandle(), expected })
    await verifySourceLayer()
    await editor.getByRole('button', { name: 'Cancel texture edit', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click()
  if (screenshot) {
    await writeFile(join(desktopOutput, 'texture-mode-two-doors.glb'), await readFile(path))
    await writeFile(join(desktopOutput, 'texture-mode-two-doors.chorono.json'), await readFile(savedPath))
  }
  await openUvVerificationProject(page, previousProject)
  console.log('Texture Mode UV painting, live stroke preview, assignment-local copy, portable reopen and GLB pixels verified.')
}

/** Exercise the existing project import and relink path on two independent
 * Texture Sets that share an authored material. Reopen their portable data. */
async function exerciseTextureSetSources(application, page, profile, screenshot, previousProject) {
  const name = 'Texture source doors'
  const { modes, go, pickDoor, detail } = await prepareImportedUvDoors(page, profile, name)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const projectTree = page.getByRole('region', { name: 'Project tree', exact: true })
  const projectRow = projectTree.getByRole('button', { name, exact: true })
  await projectTree.getByRole('button', { name: `Expand ${name}`, exact: true }).click()
  const entry = projectRow.locator('xpath=ancestor::li[1]')
  const textures = entry.locator('[data-project-model-group="textures"]')
  if (await textures.getAttribute('aria-expanded') !== 'true') await textures.click()
  const file = (filename, color) => textureImageFixture(page, filename, [color, color, color, color])
  const images = await Promise.all([
    file('copper-source.png', '#b44c30'), file('jade-source.png', '#28775a'), file('rough-source.png', '#6d6d6d'),
  ])
  await textures.click({ button: 'right' })
  const [picker] = await Promise.all([page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: 'Add files…', exact: true }).click()])
  await picker.setFiles(images)
  for (const image of images) await entry.getByRole('button', { name: image.name, exact: true }).waitFor()
  const before = await saveProject(application, page, join(profile, 'texture-sources-before.chorono.json'))
  const assets = Object.fromEntries(images.map(image => [image.name, before.assets.find(asset => asset.name === image.name)?.id]))
  assert.ok(Object.values(assets).every(Boolean))

  const scenes = page.getByRole('list', { name: 'Project 3D scenes', exact: true })
  const openScene = () => scenes.getByRole('button', { name, exact: true }).dblclick()
  await openScene()
  const controls = page.getByRole('region', { name: 'Texture Set', exact: true })
  const preview = page.getByRole('region', { name: 'Texture preview', exact: true })
  const combobox = label => controls.getByRole('combobox', { name: label, exact: true })
  const number = label => controls.getByRole('textbox', { name: label, exact: true })
  const editButton = label => page.getByRole('button', { name: label, exact: true }).last()
  const chooseImage = (channel, name) => combobox(`${channel} source`).selectOption({ label: name })
  const createSet = () => controls.getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  const verifyImage = async (name, expected) => {
    const image = preview.getByRole('img', { name: `${name} preview`, exact: true })
    await image.waitFor()
    assert.deepEqual(await image.evaluate(canvas => [...canvas.getContext('2d').getImageData(256, 256, 1, 1).data]), expected)
  }

  await pickDoor('Door A')
  await go('Texture Edit')
  await createSet()
  await enterNumber(number('Texture set width'), 2048)
  await enterNumber(number('Texture set height'), 1024)
  await chooseImage('Base color', 'copper-source.png')
  await verifyImage('copper-source.png', [180, 76, 48, 255])
  assert.equal(await combobox('Texture set UV channel').inputValue(), 'uv_source0')

  await pickDoor('Door B')
  await createSet()
  await combobox('Texture set UV channel').selectOption(detail)
  await chooseImage('Base color', 'jade-source.png')
  await verifyImage('jade-source.png', [40, 119, 90, 255])
  await combobox('Texture set channel').selectOption({ label: 'Roughness · Linear' })
  await chooseImage('Roughness', 'rough-source.png')
  await verifyImage('rough-source.png', [109, 109, 109, 255])
  await combobox('Texture set channel').selectOption({ label: 'Base color · sRGB' })

  await pickDoor('Door A')
  await chooseImage('Base color', 'jade-source.png')
  await verifyImage('jade-source.png', [40, 119, 90, 255])
  await editButton('Undo').press('Enter')
  await verifyImage('copper-source.png', [180, 76, 48, 255])
  await editButton('Redo').press('Enter')
  await verifyImage('jade-source.png', [40, 119, 90, 255])
  await editButton('Undo').press('Enter')
  await verifyImage('copper-source.png', [180, 76, 48, 255])
  if (screenshot) {
    const toasts = page.getByTitle('Dismiss', { exact: true })
    await toasts.evaluateAll(buttons => buttons.forEach(button => button.click()))
    await toasts.first().waitFor({ state: 'detached' })
    await page.screenshot({ path: join(desktopOutput, '3d-texture-set-sources.png'), animations: 'disabled' })
  }

  await resizeWindow(application, page, 820, 620)
  const panels = page.getByRole('tablist', { name: '3D panels', exact: true })
  await panels.getByRole('tab', { name: 'Inspector', exact: true }).click()
  await expandTextureTools(page)
  assert.equal(await combobox('Base color source').inputValue(), assets['copper-source.png'])
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-set-compact.png'), animations: 'disabled' })
  await panels.getByRole('tab', { name: 'Texture Preview', exact: true }).click()
  await verifyImage('copper-source.png', [180, 76, 48, 255])
  await resizeWindow(application, page, 1440, 900)
  await go('Texture Edit')

  const layered = preview.getByRole('img', { name: 'Layered texture preview', exact: true })
  const layerControls = page.getByRole('region', { name: 'Texture layers', exact: true })
  const layerButton = name => layerControls.getByRole('button', { name, exact: true })
  const verifyPixel = async (u, v, rgba) => {
    await layered.waitFor()
    await page.waitForFunction(({ canvas, u, v, rgba }) => {
      const sample = canvas.getContext('2d').getImageData(Math.floor(u * canvas.width), Math.floor(v * canvas.height), 1, 1).data
      return rgba.every((value, i) => value === sample[i])
    }, { canvas: await layered.elementHandle(), u, v, rgba })
    await preview.locator('[aria-busy="false"]').waitFor()
  }
  const white = [255, 255, 255, 255], orange = [255, 154, 88, 255]
  await layerButton('Add Fill Layer').click()
  await verifyPixel(.5, .34, white)
  await layerButton('Add Paint Layer').click()
  await enterNumber(layerControls.getByRole('textbox', { name: 'Brush diameter', exact: true }), 256)
  const strokeStart = async (u, v) => {
    const bounds = await layered.boundingBox()
    await page.mouse.move(bounds.x + bounds.width * u, bounds.y + bounds.height * v)
    await page.mouse.down()
    return bounds
  }
  const imageBounds = await strokeStart(.25, .34)
  await page.mouse.move(imageBounds.x + .75 * imageBounds.width, imageBounds.y + .34 * imageBounds.height, { steps: 10 })
  await page.mouse.up()
  await verifyPixel(.5, .34, orange)
  await verifyPixel(.5, .65, white)

  await editButton('Undo').press('Enter')
  await verifyPixel(.5, .34, white)
  await editButton('Redo').press('Enter')
  await verifyPixel(.5, .34, orange)
  await layerButton('Move layer down').click()
  await verifyPixel(.5, .34, white)
  await editButton('Undo').press('Enter')
  await verifyPixel(.5, .34, orange)

  await strokeStart(.5, .65)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await verifyPixel(.5, .65, white)
  await layerControls.getByRole('combobox', { name: 'Brush tool', exact: true }).selectOption('erase')
  await strokeStart(.5, .34)
  await page.mouse.up()
  await verifyPixel(.5, .34, white)
  await verifyPixel(.3, .34, orange)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-paint-layers.png'), animations: 'disabled' })

  await resizeWindow(application, page, 820, 620)
  await panels.getByRole('tab', { name: 'Texture Preview', exact: true }).click()
  await verifyPixel(.3, .34, orange)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-paint-compact.png'), animations: 'disabled' })
  await resizeWindow(application, page, 1440, 900)
  await go('Texture Edit')

  await layerControls.getByRole('combobox', { name: 'Brush tool', exact: true }).selectOption('paint')
  await layerControls.getByRole('checkbox', { name: 'Paint in viewport', exact: true }).check()
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  const modelCanvas = viewport.locator('canvas[aria-label="3D model view"]')
  const bounds = await modelCanvas.boundingBox()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-before-surface.png'), animations: 'disabled' })
  const beforeSurface = await layered.evaluate(canvas => canvas.toDataURL())
  const pixels = async (before, equals) => {
    await page.waitForFunction(({ canvas, before, equals }) => (canvas.toDataURL() === before) === equals,
      { canvas: await layered.elementHandle(), before, equals })
    await preview.locator('[aria-busy="false"]').waitFor()
  }
  const brushDoor = async (from, to) => {
    await page.mouse.move(bounds.x + from * bounds.width, bounds.y + .45 * bounds.height)
    await page.mouse.down()
    await page.mouse.move(bounds.x + to * bounds.width, bounds.y + .51 * bounds.height, { steps: 9 })
    await page.mouse.up()
  }
  // After reopening the compact inspector UVW Map frames the selected door
  // in the center. Stay clear of the view cube for the intentional miss.
  await brushDoor(.15, .23)
  await viewport.getByText('Brush the visible faces of the selected material assignment.').waitFor()
  await pixels(beforeSurface, true)
  await brushDoor(.45, .55)
  await pixels(beforeSurface, false)
  const afterSurface = await layered.evaluate(canvas => canvas.toDataURL())
  await editButton('Undo').press('Enter')
  await pixels(beforeSurface, true)
  await editButton('Redo').press('Enter')
  await pixels(afterSurface, true)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-surface-doors.png'), animations: 'disabled' })

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const savedPath = join(profile, 'texture-sources.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  if (screenshot) await writeFile(join(desktopOutput, 'texture-sources.chorono.json'), await readFile(savedPath))
  const data = project => project.projectModelScenes.find(item => item.name === name).model3d
  const [a, b] = data(saved).textureSets.sets
  assert.notEqual(a.id, b.id)
  assert.notEqual(a.assignment.nodeId, b.assignment.nodeId)
  assert.equal(a.assignment.instanceId, b.assignment.instanceId)
  assert.equal(a.assignment.revision, b.assignment.revision)
  assert.deepEqual([a.uvChannelId, a.resolution, a.images], ['uv_source0', [2048, 1024], { map: assets['copper-source.png'] }])
  assert.deepEqual([b.uvChannelId, b.images], [detail, { map: assets['jade-source.png'], roughnessMap: assets['rough-source.png'] }])
  assert.deepEqual(a.layers.map(layer => layer.kind), ['fill', 'paint'])
  assert.deepEqual(a.layers[1].strokes.map(stroke => stroke.operation), ['paint', 'erase', 'paint'])
  assert.equal(a.layers[1].strokes[2].projection, 'surface')
  assert.ok(a.layers[1].strokes[2].patches.length > 1)
  assert.deepEqual(a.layers[1].strokes[0].resolution, [2048, 1024])
  assert.equal(b.layers, undefined)
  // Assigning a roughness image connects its layer stack to the material.
  // The original checker and every other source field must survive unchanged.
  const expectedContent = structuredClone(data(before).content)
  const expectedGraph = expectedContent.instances.primary.materials.m0.graph
  const stack = data(saved).content.instances.primary.materials.m0.graph.nodes.find(node => node.kind === 'layerStack')
  assert.ok(stack?.id, 'Missing material input for the roughness stack')
  expectedGraph.nodes.push({ id: stack.id, kind: 'layerStack' })
  expectedGraph.links.push({ from: { node: stack.id, port: 'roughnessMap' }, to: { node: 'output', port: 'roughnessMap' } })
  assert.deepEqual(data(saved).content, expectedContent)
  for (const id of Object.values(assets)) assert.ok(saved.assets.find(asset => asset.id === id).url.startsWith('data:image/png;base64,'))

  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  await openUvVerificationProject(page, savedPath)
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await openScene()
  await pickDoor('Door B')
  await go('Texture Edit')
  assert.equal(await combobox('Texture set UV channel').inputValue(), detail)
  await verifyImage('jade-source.png', [40, 119, 90, 255])
  await combobox('Texture set channel').selectOption({ label: 'Roughness · Linear' })
  await verifyImage('rough-source.png', [109, 109, 109, 255])
  await combobox('Texture set channel').selectOption({ label: 'Base color · sRGB' })
  await pickDoor('Door A')
  await pixels(afterSurface, true)

  // Keep the exported color identical to the edited stack at both sample points.
  const points = [[80, 48], [350, 172]]
  const expectedA = await layered.evaluate((canvas, positions) => positions.map(([x, y]) =>
    Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data)), points)
  // Leave a conflicting older binding on Door B so the stack's UV channel
  // must win in the viewport and in binary output.
  await pickDoor('Door B')
  await go('Material')
  const slots = page.getByRole('region', { name: 'Material slots', exact: true })
  await slots.getByRole('combobox', { name: 'Base color UV', exact: true }).selectOption('uv_source0')
  const users = page.getByRole('region', { name: 'Material assignment', exact: true }).locator('details')
  if (await users.getAttribute('open') === null) await users.getByText('Used By (2)', { exact: true }).click()
  await users.getByRole('button', { name: 'Select Door A', exact: true }).click()
  const materialCanvas = page.getByRole('region', { name: '3D viewport 1', exact: true })
    .locator('canvas[aria-label="3D model view"]')
  const checker = await materialCanvas.evaluate(canvas => canvas.toDataURL())
  await connectLayerStackOutput(page, true)
  await page.waitForFunction(({ canvas, checker }) => canvas.toDataURL() !== checker,
    { canvas: await materialCanvas.elementHandle(), checker })
  const painted = await materialCanvas.evaluate(canvas => canvas.toDataURL())
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-stack-material.png'), animations: 'disabled' })

  await openSceneExport(page)
  const outputPath = join(profile, 'two-door-layer-stack.glb')
  const glb = await saveModelGlb(application, page, outputPath)
  const [materialA, materialB] = ['Door A', 'Door B'].map(name =>
    glb.materials[doorPaintPrimitive(glb, name).material].pbrMetallicRoughness)
  const [colorA, colorB] = [materialA.baseColorTexture, materialB.baseColorTexture]
  assert.deepEqual([colorA.texCoord ?? 0, colorB.texCoord], [0, 1])
  assert.notEqual(glb.textures[colorA.index].source, glb.textures[colorB.index].source)
  assert.deepEqual(await readGlbImagePixels(page, outputPath, glb, colorA, points), expectedA)
  assert.deepEqual(await readGlbImagePixels(page, outputPath, glb, colorB, points), [[40, 119, 90, 255], [40, 119, 90, 255]])
  const dataMapB = materialB.metallicRoughnessTexture
  assert.equal(dataMapB.texCoord, 1)
  assert.equal((await readGlbImagePixels(page, outputPath, glb, dataMapB, [[32, 32]]))[0][1], 109)
  if (screenshot) await writeFile(join(desktopOutput, 'two-door-layer-stack.glb'), await readFile(outputPath))

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const stackPath = join(profile, 'layer-stack-shared-material.chorono.json')
  const stackProject = await saveProject(application, page, stackPath)
  const paintedData = data(stackProject)
  assert.deepEqual(paintedData.textureSets, data(saved).textureSets)
  assert.equal(paintedData.content.instances.primary.materialBindings, undefined)
  assert.equal(paintedData.content.instances.primary.materialAssets, undefined)
  assert.ok(paintedData.content.instances.primary.materials.m0.graph.nodes.some(node => node.kind === 'layerStack'))
  if (screenshot) await writeFile(join(desktopOutput, 'layer-stack-shared-material.chorono.json'), await readFile(stackPath))
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  await openUvVerificationProject(page, stackPath)
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await openScene()
  await pickDoor('Door A')
  await go('Material')
  await page.waitForFunction(({ canvas, painted }) => canvas.toDataURL() === painted,
    { canvas: await materialCanvas.elementHandle(), painted })
  await page.getByRole('button', { name: /Back$/ }).click()
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  await openUvVerificationProject(page, previousProject)
  console.log('Texture Set sources: project PNG import, independent door assignments, UV and typed channel links, relink Undo/Redo, Paint/Fill order, stroke Undo/Redo, Escape, erase, compact preview, assignment-scoped surface painting, Layer Stack viewport pixels, material sharing, linear GLB data, explicit UV channels, and portable reopen verified.')
}

/** Connect a shared material to the source of its current assignment. */
async function connectLayerStackOutput(page, roughness = false) {
  const connections = page.getByRole('region', { name: 'Node connections', exact: true })
  await addMaterialGraphNode(page, 'Layer Stack Output')
  await connectMaterialGraphPorts(connections, 'Base Color Map on Layer Stack Output 1', 'Base Color Map on Material Output')
  if (roughness) await connectMaterialGraphPorts(connections, 'Roughness Map on Layer Stack Output 1', 'Roughness Map on Material Output')
}

/** Verify one screen-space stroke spans disjoint UV islands and both tiles. */
async function exerciseTextureSurfaceUdim(application, page, profile, screenshot, previousProject) {
  const name = 'Surface seam painting'
  const { mode, go, pickPatch } = await openUvVerificationPatch(application, page, profile, name, 'SurfaceSeam', textureSurfaceSeamFixture())
  await go('UV Layout')
  const pack = page.getByRole('region', { name: 'Pack UV Islands', exact: true })
  await pack.locator('summary').first().click()
  await pack.getByText('UDIM tile dimensions', { exact: true }).click()
  await enterNumber(pack.getByRole('textbox', { name: 'UDIM width (px)', exact: true }), 2048)
  await pack.getByRole('button', { name: 'Save tile dimensions', exact: true }).click()
  await go('Texture Edit')
  const set = page.getByRole('region', { name: 'Texture Set', exact: true })
  await set.getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  const tile = page.getByRole('combobox', { name: 'Texture tile', exact: true })
  await tile.getByRole('option', { name: '1002', exact: true }).waitFor({ state: 'attached' })
  const layers = page.getByRole('region', { name: 'Texture layers', exact: true })
  await layers.getByRole('button', { name: 'Add Paint Layer', exact: true }).click()
  await layers.getByRole('checkbox', { name: 'Paint in viewport', exact: true }).check()
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await viewport.getByRole('button', { name: 'Viewport settings', exact: true }).click()
  await viewport.getByRole('combobox', { name: 'View source', exact: true }).selectOption('preset:front')
  await page.keyboard.press('Escape')
  await viewport.getByRole('button', { name: 'Frame selection', exact: true }).click()
  const rect = await viewport.locator('canvas[aria-label="3D model view"]').boundingBox()
  await page.mouse.move(rect.x + .42 * rect.width, rect.y + .5 * rect.height)
  await page.mouse.down()
  await page.mouse.move(rect.x + .58 * rect.width, rect.y + .5 * rect.height, { steps: 12 })
  await page.mouse.up()

  const preview = page.getByRole('region', { name: 'Texture preview', exact: true })
  const canvas = preview.getByRole('img', { name: 'Layered texture preview', exact: true })
  const verifyTile = async (selected, uMin, uMax, width, height) => {
    await tile.selectOption(selected)
    await canvas.waitFor()
    await page.waitForFunction(({ target, left, right }) => {
      const bytes = target.getContext('2d').getImageData(0, 0, target.width, target.height).data
      let painted = 0
      for (let i = 3; i < bytes.length; i += 4) {
        if (!bytes[i]) continue
        const u = ((i >> 2) % target.width + .5) / target.width
        if (u < left || u > right) return false
        painted++
      }
      return painted > 10
    }, { target: await canvas.elementHandle(), left: uMin, right: uMax })
    assert.deepEqual(await canvas.evaluate(target => [target.width, target.height]), [width, height])
  }
  await verifyTile('1001', .5, 1, 512, 512)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-surface-tile-1001.png'), animations: 'disabled' })
  await verifyTile('1002', .25, .75, 512, 256)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-surface-tile-1002.png'), animations: 'disabled' })

  const step = label => page.getByRole('button', { name: label, exact: true }).last().press('Enter')
  await step('Undo')
  await preview.locator('[aria-busy="false"]').waitFor()
  assert.equal(await canvas.evaluate(target => target.getContext('2d').getImageData(0, 0, target.width, target.height).data.some(Boolean)), false)
  await step('Redo')
  const solidTexel = () => canvas.evaluate(target => {
    const { width, height } = target
    const bytes = target.getContext('2d').getImageData(0, 0, width, height).data
    const solid = (x, y) => bytes[(y * width + x) * 4 + 3] === 255
    for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++)
      if (solid(x, y) && solid(x - 2, y - 2) && solid(x + 2, y + 2)) return [x, y]
    throw new Error('No solid texel in the painted footprint.')
  })
  await verifyTile('1002', .25, .75, 512, 256)
  const [u2, v2] = await solidTexel()
  await verifyTile('1001', .5, 1, 512, 512)
  const first = await solidTexel()
  await go('Material')
  await connectLayerStackOutput(page)
  await openSceneExport(page)
  const file = join(profile, 'layer-stack-udim.glb')
  const glb = await saveModelGlb(application, page, file)
  const mesh = glb.meshes[glb.nodes.find(node => node.name === 'SurfaceSeam').mesh]
  const map = glb.materials[mesh.primitives[0].material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(map.extensions.KHR_texture_transform.scale, [.5, 1])
  assert.deepEqual(await readGlbImagePixels(page, file, glb, map, [first, [u2 + 512, v2 * 2], [5, 5]]),
    [[255, 154, 88, 255], [255, 154, 88, 255], [0, 0, 0, 0]])
  if (screenshot) await writeFile(join(desktopOutput, 'layer-stack-udim.glb'), await readFile(file))

  await go('Texture Edit')
  const button = label => layers.getByRole('button', { name: label, exact: true })
  const number = label => layers.getByRole('textbox', { name: label, exact: true })
  const presets = layers.locator('details[aria-label="Brush presets"]')
  const pressure = number('Pressure gamma')
  const spacing = number('Brush spacing')
  const viewportDiameter = number('Viewport brush diameter (px)')
  const loadPreset = async () => {
    if (!(await button('Load brush preset').isVisible())) await presets.locator('summary').click()
    await presets.getByRole('combobox', { name: 'Saved brush', exact: true }).selectOption({ label: 'Seam pencil' })
    await button('Load brush preset').click()
    await viewportDiameter.waitFor()
    const fields = await Promise.all([pressure, spacing, viewportDiameter].map(item => item.elementHandle()))
    await page.waitForFunction(([pressure, spacing, diameter]) =>
      Number(pressure.value) === 2 && Number(spacing.value) === .3 && Number(diameter.value) === 60, fields)
  }

  await button('Paint 1').click()
  await enterNumber(pressure, 2)
  await enterNumber(spacing, .3)
  await enterNumber(viewportDiameter, 60)
  await presets.locator('summary').click()
  await presets.getByRole('textbox', { name: 'Brush preset name', exact: true }).fill('Seam pencil')
  await button('Save brush preset').click()
  await enterNumber(pressure, 1)
  await enterNumber(spacing, .5)
  await loadPreset()

  await button('Add Layer Mask').click()
  const maskSource = layers.getByRole('combobox', { name: 'Mask source', exact: true })
  await maskSource.locator('option[value="faceIds"]:enabled').waitFor({ state: 'attached' })
  await maskSource.selectOption('faceIds')
  await button('Edit mask').click()
  const maskIds = layers.getByRole('listbox', { name: 'Mask face IDs', exact: true })
  const maskViewport = viewport.locator('canvas[aria-label="3D model view"]')
  const maskRect = await maskViewport.boundingBox()
  await page.mouse.click(maskRect.x + .58 * maskRect.width, maskRect.y + .48 * maskRect.height)
  const clickedFace = await maskIds.inputValue()
  assert.ok(['f2', 'f3'].includes(clickedFace), `Expected a face on the right chart, got ${clickedFace}`)
  await maskIds.selectOption(['f2', 'f3'])

  const maskImage = preview.getByRole('img', { name: 'Texture mask preview', exact: true })
  const verifyIdTile = async (selected, middle) => {
    await tile.selectOption(selected)
    await maskImage.waitFor()
    await page.waitForFunction(({ target, middle }) => {
      const context = target.getContext('2d')
      const sample = u => Array.from(context.getImageData(Math.floor(u * target.width), Math.floor(.5 * target.height), 1, 1).data)
      return sample(.5).join() === `${middle},${middle},${middle},255` && sample(.125).join() === '0,0,0,255'
    }, { target: await maskImage.elementHandle(), middle })
  }
  await verifyIdTile('1001', 0)
  await verifyIdTile('1002', 255)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-face-id-mask.png'), animations: 'disabled' })

  await openSceneExport(page)
  const maskedFile = join(profile, 'layer-stack-face-id-mask.glb')
  const maskedGlb = await saveModelGlb(application, page, maskedFile)
  const maskedMesh = maskedGlb.meshes[maskedGlb.nodes.find(node => node.name === 'SurfaceSeam').mesh]
  const maskedMap = maskedGlb.materials[maskedMesh.primitives[0].material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(maskedMap.extensions.KHR_texture_transform.scale, [.5, 1])
  assert.deepEqual(await readGlbImagePixels(page, maskedFile, maskedGlb, maskedMap, [first, [u2 + 512, v2 * 2]]),
    [[0, 0, 0, 0], [255, 154, 88, 255]])
  if (screenshot) await writeFile(join(desktopOutput, 'layer-stack-face-id-mask.glb'), await readFile(maskedFile))

  await go('Texture Edit')
  await button('Edit mask').click()
  await button('Add Paint Layer').click()
  await layers.getByRole('combobox', { name: 'Brush tool', exact: true }).selectOption('polygon-fill')
  await layers.getByRole('combobox', { name: 'Polygon fill scope', exact: true }).selectOption('island')
  await layers.getByText('Click a face with the viewport Select tool.', { exact: true }).waitFor()
  const fillSamples = [[.30, .33], [.70, .67]]
  const verifyFill = async (selected, expected, samples = fillSamples) => {
    await tile.selectOption(selected)
    await canvas.waitFor()
    await page.waitForFunction(({ target, samples, expected }) => {
      const context = target.getContext('2d')
      return samples.every(([u, v]) => Array.from(context.getImageData(
        Math.floor(u * target.width), Math.floor(v * target.height), 1, 1,
      ).data).join() === expected.join())
    }, { target: await canvas.elementHandle(), samples, expected })
  }
  const orange = [255, 154, 88, 255]
  const clear = [0, 0, 0, 0]
  await verifyFill('1002', clear)
  await page.mouse.click(maskRect.x + .58 * maskRect.width, maskRect.y + .48 * maskRect.height)
  await verifyFill('1002', orange)
  await step('Undo')
  await verifyFill('1002', clear)
  await step('Redo')
  await verifyFill('1002', orange)
  await verifyFill('1001', clear, [[.78, .5]])
  await verifyFill('1002', orange)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-texture-polygon-fill.png'), animations: 'disabled' })

  await openSceneExport(page)
  const fillFile = join(profile, 'layer-stack-polygon-fill.glb')
  const fillGlb = await saveModelGlb(application, page, fillFile)
  const fillMesh = fillGlb.meshes[fillGlb.nodes.find(node => node.name === 'SurfaceSeam').mesh]
  const fillMap = fillGlb.materials[fillMesh.primitives[0].material].pbrMetallicRoughness.baseColorTexture
  assert.deepEqual(fillMap.extensions.KHR_texture_transform.scale, [.5, 1])
  assert.deepEqual(await readGlbImagePixels(page, fillFile, fillGlb, fillMap, [first, ...fillSamples.map(([u, v]) =>
    [512 + Math.floor(u * 512), Math.floor(v * 512)])]), [clear, orange, orange])
  if (screenshot) await writeFile(join(desktopOutput, 'layer-stack-polygon-fill.glb'), await readFile(fillFile))

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const savedPath = join(profile, 'texture-surface-seam.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  if (screenshot) await writeFile(join(desktopOutput, 'texture-surface-seam.chorono.json'), await readFile(savedPath))
  const savedTexture = saved.projectModelScenes.find(item => item.name === name).model3d.textureSets.sets[0]
  const [stroke] = savedTexture.layers[0].strokes
  assert.equal(stroke.projection, 'surface')
  assert.ok(stroke.patches.some(patch => patch.some(([u]) => u < 1)))
  assert.ok(stroke.patches.some(patch => patch.some(([u]) => u > 1)))
  const source = savedTexture.layers[0].mask.source
  assert.equal(source.kind, 'faceIds')
  assert.deepEqual(source.ids, ['f2', 'f3'])
  assert.match(source.topology, /^[0-9a-f]{16}$/)
  const [preset] = savedTexture.brushPresets
  assert.deepEqual([preset.name, preset.port, preset.target, preset.brush.pressureGamma, preset.brush.spacing, preset.viewport.diameter],
    ['Seam pencil', 'map', 'layer', 2, .3, 60])

  const [mark] = savedTexture.layers[1].strokes
  assert.equal(mark.projection, 'polygon-fill')
  assert.equal(mark.topology, source.topology)
  assert.deepEqual(mark.triangles.map(item => item.ordinal), [2, 3])
  assert.deepEqual(mark.tiles, [1002])

  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, savedPath)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('Texture Edit')
  await button('Paint 1').click()
  await loadPreset()
  await button('Edit mask').click()
  await verifyIdTile('1002', 255)
  await button('Edit mask').click()
  await verifyFill('1002', orange)
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('Surface brush, Face IDs and Polygon Fill: stroke across a UV seam, pin-point viewport picking, UV island fills, Undo/Redo, GLB atlas pixels, and portable masks, brush presets and fills verified.')
}

/** Prove the Worker preview uses one explicitly addressed high shell and
 * invalidates its diagnostics as soon as the cage settings change. */
async function exerciseTextureBakeCage(application, page, profile, screenshot, previousProject) {
  const { mode, go } = await openUvVerificationPatch(application, page, profile, 'Bake cage preparation', 'Bake Low', textureBakeCageFixture())
  await go('Texture Edit')
  await page.getByRole('region', { name: 'Texture Set', exact: true }).getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  const bake = page.locator('details[aria-label="Texture Bake"]')
  await bake.locator('summary').click()
  const sources = bake.getByRole('combobox', { name: 'Bake source mesh', exact: true })
  await sources.selectOption({ label: 'Bake High' })
  assert.deepEqual(await sources.locator('option').allTextContents(), ['Choose high mesh', 'Bake High', 'Unrelated mesh'])
  const outward = bake.getByRole('textbox', { name: 'Cage outward distance', exact: true })
  const solve = bake.getByRole('button', { name: 'Preview bake cage', exact: true })
  const preview = page.getByRole('region', { name: 'Texture bake preview', exact: true })
  const counts = preview.locator('[aria-label="Bake diagnostic counts"]')
  const canvas = preview.getByRole('img', { name: 'Bake cage diagnostics', exact: true })
  const verify = async (hit, miss, color) => {
    await counts.getByText(`Hit ${hit}`, { exact: true }).waitFor()
    assert.deepEqual(await counts.locator('li').allTextContents(),
      [`Hit ${hit}`, `Miss ${miss}`, 'Multiple surfaces 0', 'Overlapping UV 0', 'Degenerate UV faces 0'])
    await page.waitForFunction(({ image, color }) =>
      Array.from(image.getContext('2d').getImageData(100, 150, 1, 1).data).join() === color.join(),
    { image: await canvas.elementHandle(), color })
  }
  await enterNumber(outward, .001)
  await solve.click()
  await verify(0, 65536, [220, 70, 86, 255])
  if (screenshot) {
    const notices = page.getByTitle('Dismiss', { exact: true })
    for (let count = 0; count < 10 && await notices.count(); count++)
      await notices.first().click({ timeout: 1000 }).catch(() => {})
  }
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-bake-cage-miss.png'), animations: 'disabled' })
  await enterNumber(outward, .4)
  await counts.waitFor({ state: 'hidden' })
  await solve.click()
  await verify(65536, 0, [36, 185, 154, 255])
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-bake-cage-hit.png'), animations: 'disabled' })
  await resizeWindow(application, page, 820, 650)
  await page.getByRole('tab', { name: 'Texture Preview', exact: true }).click()
  await verify(65536, 0, [36, 185, 154, 255])
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-bake-cage-compact.png'), animations: 'disabled' })
  await preview.getByRole('button', { name: 'Return to texture', exact: true }).click()
  await preview.waitFor({ state: 'hidden' })
  await resizeWindow(application, page, 1440, 900)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('Texture Bake cage: real glTF mesh scoping, finite-ray misses and hits, obsolete preview invalidation and diagnostic pixels verified.')
}

/** Bake a four-sided relief into mirrored UV1, apply its material binding, and
 * compare the exact GLB normal pixels and handedness with the edit preview. */
async function exerciseTextureNormalBake(application, page, profile, screenshot, previousProject) {
  const name = 'Relief normal bake'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'NormalLow', textureNormalBakeFixture(), false)
  await go('Modeling')
  const treeSearch = page.getByRole('searchbox', { name: 'Search 3D scene' })
  await treeSearch.fill('Normal High')
  const hideHigh = page.getByRole('button', { name: 'Hide Normal High', exact: true })
  await hideHigh.waitFor()
  if (screenshot) {
    const notices = page.getByTitle('Dismiss', { exact: true })
    for (let count = 0; count < 10 && await notices.count(); count++)
      await notices.first().click({ timeout: 1000 }).catch(() => {})
    await page.screenshot({ path: join(desktopOutput, '3d-bake-normal-high-relief.png'), animations: 'disabled' })
  }
  await hideHigh.click()
  await pickPatch()
  await go('Texture Edit')
  const set = page.getByRole('region', { name: 'Texture Set', exact: true })
  await set.getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  await set.getByRole('combobox', { name: 'Texture set UV channel', exact: true }).selectOption('uv_source1')
  for (const axis of ['width', 'height'])
    await enterNumber(set.getByRole('textbox', { name: `Texture set ${axis}`, exact: true }), 512)
  const bake = page.locator('details[aria-label="Texture Bake"]')
  await bake.locator('summary').click()
  await bake.getByRole('combobox', { name: 'Bake source mesh', exact: true }).selectOption({ label: 'Normal High' })
  await enterNumber(bake.getByRole('textbox', { name: 'Cage outward distance', exact: true }), .8)
  const lowCanvas = page.locator('canvas[aria-label="3D model view"]').first()
  const readSurface = () => lowCanvas.evaluate(canvas => canvas.toDataURL())
  const before = await readSurface()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-bake-normal-low-before.png'), animations: 'disabled' })
  await bake.getByRole('button', { name: 'Bake normal map', exact: true }).click()
  const preview = page.getByRole('region', { name: 'Texture bake preview', exact: true })
  const img = preview.getByRole('img', { name: 'Baked normal map', exact: true })
  const samples = [
    [[40, 40], [128, 128, 255, 255]],
    [[256, 256], [128, 128, 255, 255]],
    [[370, 256], [218, 128, 218, 255]],
    [[140, 256], [37, 128, 218, 255]],
    [[256, 140], [128, 218, 218, 255]],
    [[256, 370], [128, 37, 218, 255]],
  ]
  const verifyPixel = async element => {
    await element.waitFor()
    await page.waitForFunction(({ canvas, samples }) => samples.every(([[x, y], expected]) =>
      Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data).join() === expected.join()),
    { canvas: await element.elementHandle(), samples })
  }
  await preview.getByText('Hit 262144', { exact: true }).waitFor()
  await verifyPixel(img)
  if (screenshot) {
    const notices = page.getByTitle('Dismiss', { exact: true })
    for (let count = 0; count < 10 && await notices.count(); count++)
      await notices.first().click({ timeout: 1000 }).catch(() => {})
    await page.screenshot({ path: join(desktopOutput, '3d-bake-normal-preview.png'), animations: 'disabled' })
  }
  await preview.getByRole('button', { name: 'Apply baked normal', exact: true }).click()
  const mapped = page.getByRole('img', { name: 'NormalLow-normal-1001.png preview', exact: true })
  await verifyPixel(mapped)
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before,
    { canvas: await lowCanvas.elementHandle(), before })
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await mapped.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
  await mapped.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, '3d-bake-normal-applied.png'), animations: 'disabled' })

  const exported = await exportPatch('p4-cage-normal-uv1.glb')
  const { glb, primitive, path, bytes } = exported
  const info = glb.materials[primitive.material].normalTexture
  assert.equal(info.texCoord, 1)
  const position = glb.accessors[primitive.attributes.POSITION]
  assert.equal(position.min[2], position.max[2])
  assert.deepEqual(await readGlbImagePixels(page, path, glb, info, samples.map(([point]) => point)), samples.map(([, pixel]) => pixel))
  const tangent = glb.accessors[primitive.attributes.TANGENT]
  const buffer = glb.bufferViews[tangent.bufferView]
  const base = 28 + bytes.readUInt32LE(12) + (buffer.byteOffset ?? 0) + (tangent.byteOffset ?? 0)
  for (let i = 0; i < tangent.count; i++) {
    const offset = base + i * (buffer.byteStride ?? 16)
    assert.equal(bytes.readFloatLE(offset), -1)
    assert.equal(bytes.readFloatLE(offset + 12), -1)
  }
  if (screenshot) await writeFile(join(desktopOutput, 'p4-cage-normal-uv1.glb'), bytes)

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const savedPath = join(profile, 'relief-normal-bake.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const [record] = saved.projectModelScenes.find(item => item.name === name).model3d.textureSets.sets[0].normalBakes
  assert.deepEqual([record.profile, record.uvChannelId, record.size, record.counts.hit], ['mikk-gltf-v1', 'uv_source1', [512, 512], 262144])
  assert.match(saved.assets.find(asset => asset.id === record.assetId).url, /^data:image\/png;base64,/)
  if (screenshot) await writeFile(join(desktopOutput, 'relief-normal-bake.chorono.json'), await readFile(savedPath))

  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, savedPath)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('Texture Edit')
  await set.getByRole('combobox', { name: 'Texture set channel', exact: true }).selectOption('normalMap')
  await verifyPixel(mapped)
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, previousProject)
  console.log('Normal bake: mirrored UV1, four beveled relief directions, viewport shading, Undo/Redo, GLB TANGENT and project reopen verified.')
}

/** Verify contact AO from the beveled high fixture on a flat low mesh.
 * Exercise the distance setting and compare linear UV1 GLB texels to the
 * real editor's generated preview, then reopen the portable source. */
async function exerciseTextureAoBake(application, page, profile, screenshot, previousProject) {
  const name = 'Relief AO bake'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'NormalLow', textureNormalBakeFixture(), false)
  await go('Modeling')
  await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill('Normal High')
  const hide = page.getByRole('button', { name: 'Hide Normal High', exact: true })
  await hide.waitFor()
  if (screenshot) {
    await page.getByTitle('Dismiss', { exact: true }).evaluateAll(buttons => buttons.forEach(button => button.click()))
    await page.screenshot({ path: join(desktopOutput, 'p4-ao-high-relief.png'), animations: 'disabled' })
  }
  await hide.click()
  await pickPatch()
  await go('Texture Edit')
  const set = page.getByRole('region', { name: 'Texture Set', exact: true })
  await set.getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  await set.getByRole('combobox', { name: 'Texture set UV channel', exact: true }).selectOption('uv_source1')
  for (const axis of ['width', 'height'])
    await enterNumber(set.getByRole('textbox', { name: `Texture set ${axis}`, exact: true }), 256)
  const bake = page.locator('details[aria-label="Texture Bake"]')
  await bake.locator('summary').click()
  await bake.getByRole('combobox', { name: 'Bake source mesh', exact: true }).selectOption({ label: 'Normal High' })
  await enterNumber(bake.getByRole('textbox', { name: 'Cage outward distance', exact: true }), .8)
  const distance = bake.getByRole('textbox', { name: 'AO distance', exact: true })
  const solve = bake.getByRole('button', { name: 'Bake AO map', exact: true })
  const preview = page.getByRole('region', { name: 'Texture bake preview', exact: true })
  const image = preview.getByRole('img', { name: 'Baked AO map', exact: true })
  const points = [[224, 128], [128, 128], [12, 12]]
  const sample = element => element.evaluate((canvas, points) => {
    const ctx = canvas.getContext('2d')
    return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
  }, points)
  const modelView = page.locator('canvas[aria-label="3D model view"]').first()
  const unbaked = await modelView.evaluate(canvas => canvas.toDataURL())
  await enterNumber(distance, .01)
  await solve.click()
  await preview.getByText('Hit 65536', { exact: true }).waitFor()
  assert.deepEqual(await sample(image), points.map(() => [255, 255, 255, 255]))
  await enterNumber(distance, .65)
  await preview.waitFor({ state: 'hidden' })
  await solve.click()
  await preview.getByText('Hit 65536', { exact: true }).waitFor()
  const expected = await sample(image)
  assert.ok(expected[0][0] < 245, `The flat foot of the bevel is occluded: ${expected[0]}.`)
  assert.deepEqual(expected[1], [255, 255, 255, 255])
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'p4-ao-preview.png'), animations: 'disabled' })
  await preview.getByRole('button', { name: 'Apply baked AO', exact: true }).click()
  const mapped = page.getByRole('img', { name: 'NormalLow-ao-1001.png preview', exact: true })
  await mapped.waitFor()
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before,
    { canvas: await modelView.elementHandle(), before: unbaked })
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await mapped.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
  await mapped.waitFor()
  await page.getByRole('button', { name: 'Remove baked AO', exact: true }).click()
  await mapped.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await mapped.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'p4-ao-applied.png'), animations: 'disabled' })

  const pathName = 'p4-cage-ao-uv1.glb'
  const { path, glb, bytes, primitive } = await exportPatch(pathName)
  const info = glb.materials[primitive.material].occlusionTexture
  assert.equal(info.texCoord, 1)
  assert.deepEqual(await readGlbImagePixels(page, path, glb, info, points), expected)
  const positions = glb.accessors[primitive.attributes.POSITION]
  assert.equal(positions.min[2], positions.max[2])

  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const savedPath = join(profile, 'relief-ao-bake.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const [record] = saved.projectModelScenes.find(item => item.name === name).model3d.textureSets.sets[0].aoBakes
  assert.deepEqual([record.profile, record.uvChannelId, record.radius, record.size, record.counts.hit],
    ['hemisphere-ao-v1', 'uv_source1', .65, [256, 256], 65536])
  const asset = saved.assets.find(item => item.id === record.assetId)
  assert.match(asset.url, /^data:image\/png;base64,/)
  const savedPixels = await readEncodedImagePixels(page, Buffer.from(asset.url.split(',')[1], 'base64'), 'image/png', points)
  assert.deepEqual(savedPixels, expected)
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, savedPath)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await go('Texture Edit')
  await set.getByRole('combobox', { name: 'Texture set channel', exact: true }).selectOption('aoMap')
  await mapped.waitFor()
  const reopened = await exportPatch('p4-cage-ao-reopened.glb')
  const reopenedMap = reopened.glb.materials[reopened.primitive.material].occlusionTexture
  assert.deepEqual(await readGlbImagePixels(page, reopened.path, reopened.glb, reopenedMap, points), expected)
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  if (screenshot) {
    await writeFile(join(desktopOutput, pathName), bytes)
    await writeFile(join(desktopOutput, 'relief-ao-bake.chorono.json'), await readFile(savedPath))
  }
  await openUvVerificationProject(page, previousProject)
  console.log(`AO bake: finite scene distance, viewport contact shading, UV1 GLB samples ${expected.map(pixel => pixel[0]).join('/')}, Undo/Redo, removal and portable reopen verified.`)
}

/** Transfer one painted color and one baked tangent normal to a mirrored
 * target UV on the real relief fixture. Read actual exported and reopened maps. */
async function exerciseTextureReprojection(application, page, profile, screenshot, previousProject) {
  const name = 'UV texture reprojection'
  const { mode, go, pickPatch, exportPatch } = await openUvVerificationPatch(application, page, profile, name, 'NormalLow', textureNormalBakeFixture(.125), false)
  await go('Modeling')
  await page.getByRole('searchbox', { name: 'Search 3D scene' }).fill('Normal High')
  await page.getByRole('button', { name: 'Hide Normal High', exact: true }).click()
  await pickPatch()
  await go('Texture Edit')
  const set = page.getByRole('region', { name: 'Texture Set', exact: true })
  await set.getByRole('button', { name: 'Create Texture Set', exact: true }).click()
  for (const axis of ['width', 'height'])
    await enterNumber(set.getByRole('textbox', { name: `Texture set ${axis}`, exact: true }), 128)
  const channel = set.getByRole('combobox', { name: 'Texture set channel', exact: true })
  const uv = set.getByRole('combobox', { name: 'Texture set UV channel', exact: true })
  assert.equal(await uv.inputValue(), 'uv_source0')

  await set.getByRole('button', { name: 'Edit Texture', exact: true }).click()
  const editor = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const picker = await openTextureImport(page, editor)
  await picker.setFiles(await textureImageFixture(page, 'reprojection-stripes.png', ['#d33220', '#1269d9', '#d33220', '#1269d9']))
  await verifyTextureLayer(editor, 'reprojection-stripes.png')
  await editor.getByRole('button', { name: 'Save & return', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })
  await go('Texture Edit')
  const origin = await set.getByRole('combobox', { name: 'Base color source', exact: true }).inputValue()
  assert.ok(origin)
  const originalColor = page.getByRole('img', { name: /Base Color preview$/ })
  await originalColor.waitFor()

  const controls = page.locator('details[aria-label="Texture Reprojection"]')
  const transfer = page.getByRole('region', { name: 'Texture reprojection preview', exact: true })
  const previewImage = transfer.getByRole('img', { name: 'Reprojected texture pixels', exact: true })
  const project = async () => {
    await controls.locator('summary').click()
    await controls.getByRole('combobox', { name: 'Destination UV channel', exact: true }).selectOption('uv_source1')
    await controls.getByRole('combobox', { name: 'Mip padding target', exact: true }).selectOption('0')
    await controls.getByRole('button', { name: 'Preview reprojection', exact: true }).click()
    await previewImage.waitFor()
  }
  const measure = (image, points) => image.evaluate((canvas, points) => {
    const ctx = canvas.getContext('2d')
    return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
  }, points)
  const colorPoints = [[32, 32], [96, 32], [14, 32], [12, 32]]
  const expectedColor = [[18, 105, 217, 255], [211, 50, 32, 255], [18, 105, 217, 255], [0, 0, 0, 0]]
  await project()
  assert.deepEqual(await measure(previewImage, colorPoints), expectedColor)
  await transfer.getByRole('button', { name: 'Cancel reprojection', exact: true }).click()
  await transfer.waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('button', { name: 'Remove reprojected copy', exact: true }).count(), 0)
  await controls.getByRole('button', { name: 'Preview reprojection', exact: true }).click()
  await previewImage.waitFor()
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'p4-reproject-color-preview.png'), animations: 'disabled' })
  await transfer.getByRole('button', { name: 'Apply reprojected copy', exact: true }).click()
  const color = page.getByRole('img', { name: 'NormalLow-reprojected-color.png preview', exact: true })
  await color.waitFor()
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await color.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Redo', exact: true }).last().press('Enter')
  await color.waitFor()
  assert.equal(await uv.inputValue(), 'uv_source0')
  assert.equal(await set.getByRole('combobox', { name: 'Base color source', exact: true }).inputValue(), origin)

  const bake = page.locator('details[aria-label="Texture Bake"]')
  await bake.locator('summary').click()
  await bake.getByRole('combobox', { name: 'Bake source mesh', exact: true }).selectOption({ label: 'Normal High' })
  await enterNumber(bake.getByRole('textbox', { name: 'Cage outward distance', exact: true }), .8)
  await bake.getByRole('button', { name: 'Bake normal map', exact: true }).click()
  const normalBake = page.getByRole('region', { name: 'Texture bake preview', exact: true })
  const normalSource = normalBake.getByRole('img', { name: 'Baked normal map', exact: true })
  await normalSource.waitFor()
  const normalPoints = [[42, 64], [64, 64]]
  const sourceNormals = await measure(normalSource, normalPoints.map(([x, y]) => [
    Math.floor((112 - x - .5) / .75), Math.floor((y + .5 - 16) / .75),
  ]))
  assert.ok(sourceNormals[0][0] > 200)
  await normalBake.getByRole('button', { name: 'Apply baked normal', exact: true }).click()
  assert.equal(await channel.inputValue(), 'normalMap')
  await project()
  const expectedNormal = await measure(previewImage, normalPoints)
  assert.ok(Math.abs(expectedNormal[0][0] + sourceNormals[0][0] - 255) <= 1)
  assert.deepEqual(expectedNormal[1], [128, 128, 255, 255])
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'p4-reproject-normal-preview.png'), animations: 'disabled' })
  await transfer.getByRole('button', { name: 'Apply reprojected copy', exact: true }).click()
  await page.getByRole('img', { name: 'NormalLow-reprojected-normal.png preview', exact: true }).waitFor()

  const compareGlb = async filename => {
    const result = await exportPatch(filename)
    const { glb, primitive, path, bytes } = result
    const material = glb.materials[primitive.material]
    const colorMap = material.pbrMetallicRoughness.baseColorTexture, normalMap = material.normalTexture
    assert.deepEqual([colorMap.texCoord, normalMap.texCoord], [1, 1])
    for (const map of [colorMap, normalMap]) assert.equal(glb.samplers[glb.textures[map.index].sampler].minFilter, 9987)
    assert.deepEqual(await readGlbImagePixels(page, path, glb, colorMap, colorPoints), expectedColor)
    assert.deepEqual(await readGlbImagePixels(page, path, glb, normalMap, normalPoints), expectedNormal)
    const tangent = glb.accessors[primitive.attributes.TANGENT], view = glb.bufferViews[tangent.bufferView]
    const offset = 28 + bytes.readUInt32LE(12) + (view.byteOffset ?? 0) + (tangent.byteOffset ?? 0)
    assert.equal(bytes.readFloatLE(offset), -1)
    assert.equal(bytes.readFloatLE(offset + 12), -1)
    return result
  }
  const filename = 'p4-uv-reprojection.glb'
  const output = await compareGlb(filename)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const savedPath = join(profile, 'texture-reprojection.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const texture = saved.projectModelScenes.find(item => item.name === name).model3d.textureSets.sets[0]
  assert.equal(texture.baseColorDocument, origin)
  assert.deepEqual(texture.reprojections.map(record => [record.port, record.sourceUvChannelId, record.targetUvChannelId]),
    [['map', 'uv_source0', 'uv_source1'], ['normalMap', 'uv_source0', 'uv_source1']])
  assert.equal(texture.normalBakes.length, 1)
  for (const record of texture.reprojections)
    assert.deepEqual(record.mip, { level: 0, sampledLevel: 1, requiredBorder: 3, requiredGap: 8, edgeClearance: 16 })
  await mode('2D Graphics & Animation')
  await openUvVerificationProject(page, savedPath)
  await mode('3D Modeling & Animation')
  await page.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name, exact: true }).dblclick()
  await pickPatch()
  await compareGlb('p4-uv-reprojection-reopen.glb')
  await go('UV Layout')
  const uvInspector = page.getByRole('region', { name: 'UV inspector', exact: true })
  const editChannel = uvInspector.getByRole('combobox', { name: 'Edit channel', exact: true })
  await editChannel.selectOption('uv_source1')
  await editProjectUvPoint(uvInspector, 'p0', .82, .125)
  await openSceneExport(page)
  const notices = page.getByRole('list', { name: 'GLB texture notices', exact: true })
  await notices.getByText(/Reproject again/).first().waitFor()
  assert.equal(await notices.getByText(/Reproject again/).count(), 2)
  await closeSceneExport(page)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await openSceneExport(page)
  await notices.waitFor({ state: 'hidden' })
  await closeSceneExport(page)
  await go('UV Layout')
  await editChannel.selectOption('uv_source0')
  await editProjectUvPoint(uvInspector, 'p0', .04, 0)
  await openSceneExport(page)
  await notices.getByText(/Bake again/).waitFor()
  assert.equal(await notices.getByText(/Reproject again/).count(), 2)
  if (screenshot) await page.screenshot({ path: join(desktopOutput, 'p4-reproject-output-notices.png'), animations: 'disabled' })
  await closeSceneExport(page)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().press('Enter')
  await openSceneExport(page)
  await notices.waitFor({ state: 'hidden' })
  await closeSceneExport(page)
  await page.getByRole('button', { name: /Back$/ }).click()
  await mode('2D Graphics & Animation')
  if (screenshot) {
    await writeFile(join(desktopOutput, filename), output.bytes)
    await writeFile(join(desktopOutput, 'texture-reprojection.chorono.json'), await readFile(savedPath))
  }
  await openUvVerificationProject(page, previousProject)
  console.log('UV reprojection: mirrored Base Color and tangent normals, padded trilinear UV1 GLB, stale-map notices and portable reopen verified.')
}

/** Verify the 2D rail's keyboard navigation, menu parity and left popover. */
async function exerciseDesktopChrome(application, page, screenshot) {
  const menuBar = page.getByRole('navigation', { name: 'Application menu' })
  assert.deepEqual(await menuBar.getByRole('button').allTextContents(), ['File', 'Edit', 'Create', 'Tools', 'Window', 'Help'])
  await resizeWindow(application, page, 1280, 800)
  const rail = await assertLeftRail(page, '2D viewport tools')
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const menuBounds = await menuBar.boundingBox()
  const modeBounds = await modes.boundingBox()
  assert.ok(modeBounds.x >= menuBounds.x + menuBounds.width && Math.abs(modeBounds.y - menuBounds.y) <= 1)
  const select = rail.getByRole('button', { name: 'Select tool', exact: true })
  const pan = rail.getByRole('button', { name: 'Pan tool', exact: true })
  await select.focus()
  await page.keyboard.press('Tab')
  assert.equal(await pan.evaluate(element => element === document.activeElement), true)
  await select.focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await pan.evaluate(element => element === document.activeElement), true)
  await chooseCommand(page, 'Tools', 'Move')
  assert.equal(await rail.getByRole('button', { name: 'Move tool', exact: true }).getAttribute('aria-pressed'), 'true')
  if (screenshot) {
    const ruler = page.locator('[title^="Click/drag: scrub playhead"]')
    await ruler.click({ position: { x: Math.round((await ruler.boundingBox()).width * .4), y: 10 } })
    await page.getByTitle('View / fit options').click()
    await page.getByRole('button', { name: /^Fit to view/ }).click()
    await page.screenshot({ path: join(root, 'build/desktop/editor-1280-smoke.png') })
  }
  await resizeWindow(application, page, 820, 560)
  await assertLeftRail(page, '2D viewport tools')
  const { trigger, menu } = commandMenu(page, 'File')
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await menu.getByRole('menuitem', { name: 'New Project…' }).evaluate(element => element === document.activeElement), true)
  await page.keyboard.press('Escape')
  assert.equal(await trigger.evaluate(element => element === document.activeElement), true)
  const modelButton = await modes.getByRole('button', { name: '3D Modeling & Animation' }).boundingBox()
  assert.ok(modelButton.x + modelButton.width <= 820)
  const axes = rail.getByRole('button', { name: 'Transform axes', exact: true })
  await axes.click()
  const axesPanel = await page.getByRole('menu', { name: 'Transform axes actions' }).boundingBox()
  assert.ok(axesPanel.x > (await axes.boundingBox()).x + (await axes.boundingBox()).width)
  if (screenshot) await page.screenshot({ path: join(root, 'build/desktop/editor-820-smoke.png') })
  await page.keyboard.press('Escape')
  assert.equal(await axes.evaluate(element => element === document.activeElement), true)
  await resizeWindow(application, page, 1440, 900)
  await chooseCommand(page, 'Tools', 'Select')
}

/** Open a native child and verify it retains the sandbox. */
async function openPanelWindow(application, page, label) {
  const [child] = await Promise.all([application.waitForEvent('window'), chooseCommand(page, 'Window', `Open ${label} in Window`)])
  const native = await application.browserWindow(child)
  assert.ok(await native.evaluate(window => window.getTitle().includes('Chorono')))
  assert.equal(await child.evaluate(() => typeof require), 'undefined')
  return child
}

/** Dock via the child UI and wait for the actual close signal. Electron
 * can close the window before Playwright acknowledges the completed click. */
export async function dockPanelWindow(child, parent) {
  const button = child.getByRole('button', { name: 'Dock panel' })
  await button.waitFor()
  assert.equal(child.isClosed(), false)
  await Promise.all([child.waitForEvent('close'), button.click().catch(error => {
    if (!child.isClosed() || !error.message.includes('Target page, context or browser has been closed')) throw error
  })])
  await parent.bringToFront()
}

/** Verify both 2D layouts, tab docking, live native panels and docs. */
async function exercisePanelWindows(application, page, screenshot) {
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: 'Home' }).click()
  await page.getByRole('button', { name: 'Open editor', exact: true }).click()
  await modes.getByRole('button', { name: '2D Graphics & Animation' }).click()
  await openGraphicsCanvas(page)
  await page.getByRole('tab', { name: 'Timeline', exact: true }).waitFor()
  assert.equal(await page.getByRole('tab', { name: 'Layers', exact: true }).count(), 0)

  await chooseCommand(page, 'Window', 'Hide Properties')
  assert.equal(await page.getByRole('tab', { name: 'Properties', exact: true }).count(), 0)
  await chooseCommand(page, 'Window', 'Show Properties')
  await page.getByRole('tab', { name: 'Properties', exact: true }).waitFor()
  await chooseCommand(page, 'Window', 'Reset Panel Layout')

  await chooseCommand(page, 'Window', 'Show Assets')
  const assetTab = page.getByRole('tab', { name: 'Assets', exact: true })
  await assetTab.scrollIntoViewIfNeeded()
  const asset = await assetTab.boundingBox()
  const target = await page.locator('[data-dock-leaf][data-panel="properties"]').boundingBox()
  await page.mouse.move(asset.x + asset.width / 2, asset.y + asset.height / 2)
  await page.mouse.down()
  try {
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 })
    await page.getByText('+ Add tab', { exact: true }).waitFor({ timeout: 5000 })
  } finally { await page.mouse.up() }
  await page.locator('[data-dock-leaf][data-panel="assets"]').getByRole('tab', { name: 'Properties', exact: true }).waitFor()
  await chooseCommand(page, 'Window', 'Reset Panel Layout')

  const child = await openPanelWindow(application, page, 'Timeline')
  const detachedLayers = child.getByRole('tree', { name: 'Timeline layer hierarchy' })
  await detachedLayers.getByRole('treeitem', { name: 'Desktop smoke headline', exact: true }).dblclick()
  await detachedLayers.getByRole('textbox', { name: 'Rename layer' }).fill('Headline from a panel window')
  await detachedLayers.getByRole('textbox', { name: 'Rename layer' }).press('Enter')
  await detachedLayers.getByRole('treeitem', { name: 'Headline from a panel window', exact: true }).waitFor()
  assert.equal(await page.getByRole('tab', { name: 'Timeline', exact: true }).count(), 0)
  if (screenshot) await child.screenshot({ path: join(root, 'build/desktop/detached-timeline-smoke.png') })
  const native = await application.browserWindow(child)
  await Promise.all([child.waitForEvent('close'), native.evaluate(window => window.close())])
  await page.bringToFront()
  const layers = page.getByRole('tree', { name: 'Timeline layer hierarchy' })
  await layers.getByRole('treeitem', { name: 'Headline from a panel window', exact: true }).waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await layers.getByRole('treeitem', { name: 'Desktop smoke headline', exact: true }).waitFor()

  await chooseCommand(page, 'Help', 'Helper Docs')
  const docs = page.getByRole('complementary', { name: 'Helper Docs' })
  const search = docs.getByRole('searchbox')
  await search.fill('keyframe spreadsheet')
  await docs.getByRole('button', { name: 'Keyframe Spreadsheet', exact: true }).click()
  const url = new URL(await docs.getByRole('link', { name: /^Read full guide/ }).getAttribute('href'))
  assert.equal(url.pathname, '/docs/editor/keyframes/spreadsheet')
  assert.equal(url.searchParams.get('utm_source'), 'chorono_editor')
  await search.fill('ignore backfacing')
  await docs.getByRole('button', { name: '3D mesh component selection', exact: true }).click()
  await docs.getByText(/^In Edit Mesh, use Grow Selection/).waitFor()
  const selectionUrl = new URL(await docs.getByRole('link', { name: /^Read full guide/ }).getAttribute('href'))
  assert.equal(selectionUrl.hash, '#select-mesh-components')
  assert.equal(selectionUrl.searchParams.get('utm_source'), 'chorono_editor')
  await search.fill('timeline')
  await docs.getByRole('button', { name: 'Timeline', exact: true }).click()
  await docs.getByText(/^Open the Timeline in 2D Graphics/).waitFor()
  if (screenshot) await page.screenshot({ path: join(root, 'build/desktop/helper-docs-smoke.png') })
  const [helpWindow] = await Promise.all([application.waitForEvent('window'),
    docs.getByRole('button', { name: 'Open in Window', exact: true }).click()])
  assert.equal(await helpWindow.getByRole('searchbox').inputValue(), 'timeline')
  await dockPanelWindow(helpWindow, page)
  await search.press('Escape')
  await docs.waitFor({ state: 'hidden' })
}

/** Chromium can rename provisional download files before completion. Read
 * the finished artifact rather than retaining an in-flight directory entry. */
async function waitForArtifact(folder, matches, decode) {
  for (let attempt = 0; attempt < 100; attempt++) {
    for (const name of await readdir(folder)) {
      if (!matches.test(name)) continue
      try {
        const artifact = decode(await readFile(join(folder, name)))
        if (artifact) return artifact
      } catch (error) { if (!(error instanceof SyntaxError) && error.code !== 'ENOENT') throw error }
    }
    await delay(100)
  }
  throw new Error("No finished artifact in " + folder)
}

 /** Produce a half-second PCM fixture and a small VP9 preview without external tools. */
async function addTimelineMediaFixtures(folder) {
  const video = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJrEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEyTbuMU6uEHFO7a1OsggJV7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjMuMS4xMDJXQYxMYXZmNjMuMS4xMDJEiYhAf0AAAAAAABZUrmvXrgEAAAAAAABO14EBc8WIPCh/aFv7v7acgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QE95DV4JCwgSC6gSCagQJVsIRVuYEBVe6BAOwBAAAAAAAAAgAAElTDZ/5zc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYzLjEuMTAyc3PZY8CLY8WIPCh/aFv7v7ZnyKRFo4dFTkNPREVSRIeXTGF2YzYzLjEuMTAyIGxpYnZweC12cDlnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjUwMDAwMDAwMAAfQ7Z1QJrngQCjrIEAAICCSYNCAAHwAfYAOCQcGEoAADBgAABw+f/9OAZ///79iD//9HZlgwwAo5OBAFMAhgBAkpwAUAAAAyAAAENAo5OBAKcAhgBAkpwATuAAAyAAAENAo5OBAPoAhgBAkpwAUAAAAyAAAENAo5OBAU0AhgBAkpwATUAAAyAAAENAo5OBAaEAhgBAkpwAUAAAAyAAAENAHFO7a5G7j7OBALeK94EB8YIBtfCBAw==', 'base64')
  const samples = 4000
  const wave = Buffer.alloc(44 + 2 * samples)
  wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(8000, 24); wave.writeUInt32LE(16000, 28); wave.writeUInt16LE(2, 32)
  wave.writeUInt16LE(16, 34); wave.write('data', 36); wave.writeUInt32LE(2 * samples, 40)
  for (let i = 0; i < samples; i++) wave.writeInt16LE(Math.round(12000 * Math.sin(i * .31)), 44 + 2 * i)
  await Promise.all([
    writeFile(join(folder, 'assets/raw/Timeline preview.webm'), video),
    writeFile(join(folder, 'assets/raw/Timeline waveform.wav'), wave),
  ])
}

/** Check Finder-style file operations and canvas placement in a temporary folder project. */
async function exerciseRawAssets(application, page, tree, folder, profile, screenshot) {
  const raw = tree.getByRole('button', { name: 'Raw', exact: true })
  assert.equal(await raw.locator('.desktop-project-icon').getAttribute('data-icon'), 'folder')
  const sceneFolder = tree.getByRole('button', { name: '2D Scenes', exact: true })
  const folderIcon = await sceneFolder.locator('.desktop-project-icon').boundingBox()
  const sceneIcon = await tree.locator('[data-project-2d-scene]').first().locator('.desktop-project-icon').boundingBox()
  assert.ok(folderIcon && sceneIcon && sceneIcon.x >= folderIcon.x + 12, 'A 2D scene must sit inside its parent row.')
  await tree.getByRole('button', { name: 'Assets', exact: true }).click()
  await raw.waitFor({ state: 'hidden' })
  await tree.getByRole('button', { name: 'Open Raw folder', exact: true }).click()
  await raw.waitFor()
  assert.equal(await raw.getAttribute('aria-expanded'), 'true')
  const source = join(profile, 'Raw card.png')
  await writeFile(source, await readFile(join(root, 'public/desktop/chorono-icon.png')))
  await raw.click({ button: 'right' })
  const [picker] = await Promise.all([page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: 'Add files…', exact: true }).click()])
  await picker.setFiles(source)
  const card = tree.getByRole('button', { name: 'Raw card.png', exact: true })
  await card.waitFor()
  assert.equal(await card.locator('.desktop-project-icon').getAttribute('data-icon'), 'file')

  const notes = join(profile, 'Raw notes.txt')
  await writeFile(notes, 'Source notes')
  const bounds = await raw.boundingBox()
  const cdp = await page.context().newCDPSession(page)
  const drag = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2,
    data: { items: [], files: [notes], dragOperationsMask: 1 } }
  try {
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await cdp.send('Input.dispatchDragEvent', { ...drag, type })
    }
  } finally { await cdp.detach() }
  await tree.getByRole('button', { name: 'Raw notes.txt', exact: true }).waitFor()

  await card.press('Meta+c')
  await raw.press('Meta+v')
  const copy = tree.getByRole('button', { name: 'Raw card copy.png', exact: true })
  await copy.press('F2')
  const rename = page.getByRole('dialog', { name: 'Rename asset item' })
  await rename.getByRole('textbox', { name: 'Name', exact: true }).fill('Delivery.png')
  await rename.getByRole('button', { name: 'Rename', exact: true }).click()
  const delivery = tree.getByRole('button', { name: 'Delivery.png', exact: true })
  await delivery.waitFor()

  await raw.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New Folder…', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'New asset folder' })
  await create.getByRole('textbox', { name: 'Folder name' }).fill('Sources')
  await create.getByRole('button', { name: 'Create folder' }).click()
  await create.waitFor({ state: 'hidden' })
  const sources = tree.getByRole('button', { name: 'Sources', exact: true })
  await card.press('Meta+x')
  await tree.locator('button[title="assets/raw/Raw card.png"][data-project-cut="true"]').waitFor()
  await sources.press('Meta+v')
  const moved = tree.locator('button[title="assets/raw/Sources/Raw card.png"]')
  await moved.waitFor()
  await delivery.dragTo(sources)
  await tree.locator('button[title="assets/raw/Sources/Delivery.png"]').waitFor()
  assert.deepEqual((await readdir(join(folder, 'assets/raw'))).sort(), ['Raw notes.txt', 'Sources', 'Timeline preview.webm', 'Timeline waveform.wav'])
  await application.evaluate(({ shell }) => {
    const original = shell.showItemInFolder
    shell.showItemInFolder = filename => {
      shell.showItemInFolder = original
      globalThis.choronoSmokeRevealed = filename
    }
  })
  await moved.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show in Finder', exact: true }).click()
  assert.equal(await application.evaluate(() => globalThis.choronoSmokeRevealed), join(folder, 'assets/raw/Sources/Raw card.png'))

  if (screenshot) {
    await moved.click({ button: 'right' })
    await page.screenshot({ path: join(desktopOutput, 'project-asset-menu.png') })
    await page.keyboard.press('Escape')
  }
  const viewport = page.getByTestId('canvas-viewport')
  const canvas = viewport.locator('canvas[width="1920"][height="1080"]').first()
  const blank = await canvas.boundingBox()
  assert.ok(blank)
  await moved.dragTo(canvas, { targetPosition: { x: blank.width * .13, y: blank.height * .25 } })
}

/** Exercise the native directory picker, saved source, asset mirror,
 * checkpoint and outputs. The sandbox uses the same IPC as the real UI. */
async function exerciseFolderProject(application, page, profile, screenshot) {
  const extraScreenshots = screenshot && !process.argv.includes('--asset-library')
  const home = page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Home' })
  await home.click()
  await page.getByRole('region', { name: 'Chorono Home', exact: true }).getByRole('button', { name: 'New Project', exact: true }).click()
  await page.getByRole('group', { name: 'New Project workspaces' }).getByRole('button', { name: '2D Graphics & Animation' }).click()
  const center = page.getByRole('region', { name: 'New Project', exact: true })
  await mkdir(join(profile, 'work'))
  const destination = await realpath(join(profile, 'work'))
  await application.evaluate(({ dialog }, folder) => {
    const show = dialog.showOpenDialog
    dialog.showOpenDialog = async (_owner, options) => {
      dialog.showOpenDialog = show
      if (!options.properties.includes('openDirectory')) throw new Error('Expected the native folder picker.')
      return { canceled: false, filePaths: [folder] }
    }
  }, destination)
  await center.getByRole('button', { name: 'Choose Folder…' }).click()
  await center.getByText(destination, { exact: true }).waitFor()
  assert.equal(await center.getByRole('textbox', { name: 'Project name', exact: true }).inputValue(), '')
  const acceptReplacement = dialog => dialog.accept()
  page.on('dialog', acceptReplacement)
  try {
    await center.getByRole('button', { name: 'Create Project', exact: true }).click()
    await center.waitFor({ state: 'hidden' })
  } finally { page.off('dialog', acceptReplacement) }
  const folders = await readdir(destination)
  assert.equal(folders.length, 1)
  const [directoryName] = folders
  const folder = join(destination, directoryName)
  const manifest = JSON.parse(await readFile(join(folder, 'project.chorono.json'), 'utf8'))
  const projectName = manifest.name
  assert.match(projectName, /^.+ [A-Z][0-9][A-Z][0-9]$/)
  assert.equal(directoryName.normalize('NFC'), projectName.normalize('NFC'))
  await page.getByRole('tab', { name: 'Scene Explorer', exact: true, selected: true }).waitFor()
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  const tree = page.getByRole('region', { name: 'Project tree' })
  await tree.getByRole('button', { name: 'main.chorono.json', exact: true }).waitFor()
  assert.equal(manifest.entry, 'content/main.chorono.json')
  const content = join(folder, manifest.entry)
  const initial = JSON.parse(await readFile(content, 'utf8'))
  assert.equal(initial.composition.id, projectName)

  const [assetPicker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'From File…')])
  await assetPicker.setFiles(join(root, 'public/desktop/chorono-icon.png'))
  await page.getByRole('button', { name: /^Import(?: and Add)?$/, exact: true }).click()
  await chooseCommand(page, 'Window', 'Show Assets')
  const filter = page.getByRole('combobox', { name: 'Asset category' })
  await filter.selectOption('Images')
  await page.getByRole('searchbox', { name: 'Search assets' }).fill('chorono')
  await page.locator('[aria-label="Assets"] [data-asset-id]').getByText('chorono-icon.png', { exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  const projectImages = tree.getByTitle('assets/2d/images', { exact: true })
  if (await projectImages.getAttribute('aria-expanded') !== 'true') await projectImages.click()
  await page.getByTitle('View / fit options').click()
  await page.getByRole('button', { name: /^Fit to view/ }).click()
  const canvas = page.getByTestId('canvas-viewport').locator('canvas[width="1920"][height="1080"]').first()
  const artboard = await canvas.boundingBox()
  assert.ok(artboard)
  await tree.getByRole('button', { name: 'chorono-icon.png', exact: true }).dragTo(canvas, {
    targetPosition: { x: artboard.width * .22, y: artboard.height * .71 },
  })
  await chooseCommand(page, 'File', 'Save Project Version')
  const versions = join(folder, 'versions')
  for (let count = 0; count < 60 && !(await readdir(versions)).length; count++) await delay(100)
  const [version] = await readdir(versions)
  assert.ok(version)
  const stored = JSON.parse(await readFile(join(versions, version), 'utf8'))
  assert.equal(stored.assets.length, 1)
  assert.equal(stored.layers.filter(layer => layer.type === 'image' && layer.image.assetId === stored.assets[0].id).length, 2)
  const png = await readdir(join(folder, 'assets/images'))
  assert.match(png[0], /^chorono-icon-.*[.]png$/)
  assert.deepEqual(await readFile(join(folder, 'assets/images', png[0])), await readFile(join(root, 'public/desktop/chorono-icon.png')))

  const runtimeExport = await openExportFormat(application, page, 'Runtime JSON')
  await runtimeExport.getByRole('button', { name: 'Export', exact: true }).click()
  await waitForArtifact(join(folder, 'runtime'), /^chorono-runtime-.*[.]json$/, data => JSON.parse(data.toString()))

  const imageExport = await openExportFormat(application, page, 'Image (PNG / WebP / JPEG)')
  await imageExport.getByRole('button', { name: 'Export', exact: true }).click()
  await waitForArtifact(join(folder, 'output/render'), /[.]png$/, data => data.subarray(1, 4).toString() === 'PNG')


  await addTimelineMediaFixtures(folder)
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  await tree.getByRole('button', { name: 'Project actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Refresh assets', exact: true }).click()
  await page.getByTitle('View / fit options').click()
  await page.getByRole('button', { name: /^Fit to view/ }).click()
  await exerciseRawAssets(application, page, tree, folder, profile, screenshot)
  // Keep the media destination in the visible artboard outside Quick Appearance.
  const mediaArtboard = await canvas.boundingBox()
  assert.ok(mediaArtboard)
  const videoDrop = { x: mediaArtboard.width * .74, y: mediaArtboard.height * .7 }
  await tree.getByRole('button', { name: 'Timeline preview.webm', exact: true }).dragTo(canvas, { targetPosition: videoDrop })
  const video = page.locator('[data-video-preview] video')
  await video.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-video-preview] video')?.readyState >= 2)
  const audioDrop = { x: videoDrop.x, y: mediaArtboard.height * .55 }
  await tree.getByRole('button', { name: 'Timeline waveform.wav', exact: true }).dragTo(canvas, { targetPosition: audioDrop })
  await page.waitForFunction(() => {
    const waveform = document.querySelector('[aria-label="Audio waveform"] canvas')
    const context = waveform?.getContext('2d')
    if (!context || !waveform.width) return false
    const pixels = context.getImageData(0, 0, waveform.width, waveform.height).data
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 2] > 180 && pixels[i + 3] > 120) return true
    }
    return false
  })
  if (extraScreenshots) {
    await page.locator('[data-layer-timeline]').screenshot({ path: join(root, 'build/desktop/layer-timeline-smoke.png') })
  }
  await page.getByRole('textbox', { name: 'Composition name' }).fill('Before restore')
  await chooseCommand(page, 'File', 'Save Project')
  for (let count = 0; count < 60 && JSON.parse(await readFile(content, 'utf8')).composition.id !== 'Before restore'; count++) await delay(100)
  const mediaScene = JSON.parse(await readFile(content, 'utf8'))
  assert.equal(mediaScene.composition.id, 'Before restore')
  const videoLayer = mediaScene.layers.find(layer => layer.type === 'video')
  assert.ok(videoLayer?.transform.x > 400 && videoLayer.transform.y > 250)
  assert.ok(mediaScene.layers.some(layer => layer.type === 'audio'))
  const rawImage = mediaScene.assets.find(asset => asset.name === 'Raw card.png')
  assert.ok(rawImage && mediaScene.layers.some(layer => layer.type === 'image' && layer.image.assetId === rawImage.id))
  await page.getByRole('tab', { name: 'Project', exact: true }).click()
  await tree.getByRole('button', { name: 'versions', exact: true }).click()
  await tree.getByRole('button', { name: version, exact: true }).click()
  if (screenshot) {
    await tree.getByRole('button', { name: 'Images', exact: true }).first().click()
    await tree.getByRole('button', { name: 'output', exact: true }).click()
    await tree.getByRole('button', { name: 'Render Output', exact: true }).click()
    await tree.getByRole('button', { name: version, exact: true }).click()
    await page.getByTitle('View / fit options').click()
    await page.getByRole('button', { name: /^Fit to view/ }).click()
    await page.screenshot({ path: join(desktopOutput, 'project-tree-smoke.png') })
  }
  page.once('dialog', dialog => dialog.accept())
  await tree.getByRole('button', { name: version, exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Open Version', exact: true }).click()
  await page.waitForFunction(name => document.querySelector('[aria-label="Composition name"]')?.value === name, projectName)
  assert.equal(JSON.parse(await readFile(content, 'utf8')).composition.id, 'Before restore')
  await chooseCommand(page, 'File', 'Save Project')
  for (let count = 0; count < 60 && JSON.parse(await readFile(content, 'utf8')).composition.id !== projectName; count++) await delay(100)
  assert.equal(JSON.parse(await readFile(content, 'utf8')).composition.id, projectName)

  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await createNamedScene(page, 'Folder studio')
  await page.locator('#desktop-menu-Create').getByRole('button', { name: 'Create', exact: true }).waitFor()
  await chooseCommand(page, 'Create', 'Add 3D object…')
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).click()
  await page.getByRole('button', { name: 'Add box', exact: true }).click()
  await finishNumericPrimitive(page)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()

  await tree.getByRole('button', { name: 'Expand Folder studio', exact: true }).click()
  const textures = tree.locator('[data-project-model-group="textures"]')
  if (await textures.getAttribute('aria-expanded') !== 'true') await textures.click()
  await textures.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add from project…', exact: true }).click()
  await page.getByRole('menuitem', { name: 'chorono-icon.png', exact: true }).click()
  await tree.getByRole('button', { name: 'chorono-icon.png', exact: true }).waitFor()
  const images = tree.locator('[data-project-model-group="images"]')
  if (await images.getAttribute('aria-expanded') !== 'true') await images.click()
  await images.click({ button: 'right' })
  const [folderAssetPicker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Add files…', exact: true }).click()])
  await folderAssetPicker.setFiles({
    name: 'studio-reference.png',
    mimeType: 'image/png',
    buffer: await readFile(join(root, 'public/desktop/chorono-icon.png')),
  })
  await tree.getByRole('button', { name: 'studio-reference.png', exact: true }).waitFor()
  await chooseCommand(page, 'File', 'Save Project')
  for (let count = 0; count < 60 && !JSON.parse(await readFile(content, 'utf8')).projectModelScenes?.length; count++) await delay(100)
  const saved3D = JSON.parse(await readFile(content, 'utf8'))
  const savedStudio = saved3D.projectModelScenes?.[0]
  assert.equal(savedStudio.name, 'Folder studio')
  assert.equal(savedStudio.model3d.modeling.objects[0].name, 'Box')
  assert.equal(saved3D.layers.some(layer => layer.type === 'model3d'), false)
  assert.deepEqual(Object.keys(savedStudio.assetGroups).sort(), ['images', 'textures'])
  const modelFiles = join(folder, 'assets', 'scenes', '3d')
  const [sceneDirectory] = await readdir(modelFiles)
  const path = join(modelFiles, sceneDirectory)
  const entries = await readdir(path)
  for (const name of ['images', 'index.chorono.json', 'models', 'scene.chorono.json', 'textures']) assert.ok(entries.includes(name), name)
  assert.match((await readdir(join(path, 'images')))[0], /^studio-reference-.*[.]png$/)
  assert.match((await readdir(join(path, 'textures')))[0], /^chorono-icon-.*[.]png$/)
  if (extraScreenshots) {
    await tree.locator('[data-project-model-group="models"]').click()
    const notices = page.getByTitle('Dismiss', { exact: true })
    for (let count = 0; count < 20 && await notices.count(); count++) {
      await notices.first().click({ timeout: 1000 }).catch(() => {})
    }
    await page.screenshot({ path: join(root, 'build/desktop/scene-organizer-smoke.png') })
  }
  await home.click()
  const landing = page.getByRole('region', { name: 'Chorono Home', exact: true })
  await landing.getByRole('button', { name: 'Recent projects', exact: true }).click()
  await landing.locator('.desktop-project-card').filter({ has: page.getByText(projectName, { exact: true }) }).waitFor()
  // Both smoke entry points restart here. The recent card can appear while
  // the last checkpoint is still pending and the close guard is active.
  await page.locator('[aria-label="Local recovery"]').filter({ hasText: 'Saved locally' })
    .waitFor({ state: 'attached', timeout: 15_000 })
  console.log('Folder project, asset library, render/runtime output and local version restore verified.')
  return projectName
}

/** Reopen the saved mixed project through Recent projects in a cold process.
 * Check both its on-disk hierarchy and the rendered 3D selection. */
async function checkFolderReopen(reopened, projectName, screenshot) {
  await reopened.getByRole('region', { name: 'Chorono Home', exact: true }).getByRole('button', { name: 'Recent projects', exact: true }).click()
  const recentProject = reopened.getByRole('region', { name: 'Chorono Home', exact: true }).locator('.desktop-project-card')
    .filter({ has: reopened.getByText(projectName, { exact: true }) })
  await recentProject.waitFor()
  if (screenshot) await reopened.screenshot({ path: join(root, 'build/desktop/project-center-smoke.png') })
  reopened.once('dialog', dialog => dialog.accept())
  await recentProject.click()
  await reopened.getByRole('button', { name: 'Open Project', exact: true }).click()
  const detail = reopened.getByRole('region', { name: '3D viewport 1', exact: true })
  const explorer = reopened.getByRole('tab', { name: 'Scene Explorer', exact: true })
  const tree = reopened.getByRole('region', { name: 'Project tree' })
  await detail.or(tree).or(explorer).first().waitFor()
  if (await detail.isVisible()) {
    await reopened.getByRole('treeitem', { name: 'Box', exact: true }).waitFor()
    await reopened.getByRole('button', { name: 'Cancel', exact: true }).click()
  } else if (!await tree.isVisible()) await reopened.getByRole('tab', { name: 'Project', exact: true }).click()
  await reopened.getByRole('region', { name: 'Project tree' }).getByRole('button', { name: 'main.chorono.json', exact: true }).waitFor()
  const organizer = reopened.getByRole('region', { name: 'Project tree' })
  await organizer.getByRole('button', { name: 'Expand Folder studio', exact: true }).click()
  const images = organizer.locator('[data-project-model-group="images"]')
  if (await images.getAttribute('aria-expanded') !== 'true') await images.click()
  await organizer.getByRole('button', { name: 'studio-reference.png', exact: true }).waitFor()
  await organizer.getByRole('button', { name: 'Folder studio', exact: true }).dblclick()
  await reopened.getByRole('treeitem', { name: 'Box', exact: true }).waitFor()
}

/** Use the path shown by the Asset Tree and the actual file row to select a
 * saved scene. The renderer activates the corresponding live document. */
async function assetTreeSceneFile(tree, name, kind) {
  await tree.getByRole('button', { name, exact: true }).click()
  const location = tree.locator('[aria-label="Project file path"]').filter({ hasText: 'assets/scenes/' + kind + '/' })
  await location.waitFor()
  const path = await location.textContent()
  assert.match(path, /^assets\/scenes\/(2d|3d)\/[a-f0-9]{24}\/scene\.chorono\.json$/)
  const expand = tree.getByRole('button', { name: 'Expand ' + name, exact: true })
  if (await expand.count()) await expand.click()
  const file = tree.locator(`[data-project-scene-file="${path}"]`)
  await file.waitFor()
  assert.equal(await file.getAttribute('draggable'), 'false')
  return { path, file }
}

/** Drive two native project scenes through the same Project tree, layers,
 * Timeline, Undo and File commands available in the packaged desktop editor. */
async function exerciseProject2DScenes(application, page, profile) {
  const home = page.getByRole('region', { name: 'Chorono Home', exact: true })
  await home.getByRole('button', { name: 'New Project', exact: true }).click()
  await home.getByRole('group', { name: 'New Project workspaces' }).getByRole('button', { name: '2D Graphics & Animation' }).click()
  const center = page.getByRole('region', { name: 'New Project', exact: true })
  await page.waitForFunction(() => document.activeElement?.placeholder === 'Leave blank for an automatic name')
  const destination = await realpath(profile)
  await application.evaluate(({ dialog }, folder) => {
    const show = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = show
      return { canceled: false, filePaths: [folder] }
    }
  }, destination)
  await center.getByRole('button', { name: 'Choose Folder…' }).click()
  await center.getByText(destination, { exact: true }).waitFor()
  assert.equal(await center.getByRole('list', { name: 'Project 2D viewports' }).count(), 0)
  await center.getByRole('textbox', { name: 'Project name' }).fill('Opening')
  await center.getByRole('button', { name: 'Create Project', exact: true }).click()
  await center.waitFor({ state: 'hidden' })

  const tree = page.getByRole('region', { name: 'Project tree' })
  const timeline = page.getByRole('tree', { name: 'Timeline layer hierarchy' })
  const transport = page.locator('[data-layer-timeline]')
  const graphics = page.getByRole('list', { name: 'Project 2D viewports' })
  await graphics.getByRole('button', { name: 'Opening', exact: true }).click()
  const opening = tree.getByRole('button', { name: 'Opening', exact: true })
  await opening.waitFor()
  assert.equal(await opening.getAttribute('aria-current'), 'true')
  const background = page.getByRole('textbox', { name: 'Background color', exact: true })
  await background.fill('#24689C')
  await background.press('Enter')

  await chooseCommand(page, 'Create', 'Text')
  const first = timeline.getByRole('treeitem', { name: /^Text [0-9]+$/ })
  await first.waitFor()
  const firstName = await first.getAttribute('aria-label')
  await first.getByRole('button', { name: `Layer actions for ${firstName}` }).click()
  await page.getByRole('menuitem', { name: 'Add to Timeline', exact: true }).click()
  await first.getByRole('combobox', { name: `Add animation to ${firstName}` }).selectOption('transform.rotationDeg')
  await transport.getByRole('button', { name: 'Timeline end (End)', exact: true }).click()
  await transport.getByRole('button', { name: 'Previous frame (Left)', exact: true }).click()
  await transport.getByText('1167 / 1200 ms', { exact: true }).waitFor()

  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  await modes.getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await createNamedScene(page, 'Studio', () => chooseCommand(page, 'File', 'New 3D Viewport…'))
  await page.locator('#desktop-menu-Create').getByRole('button', { name: 'Create', exact: true }).waitFor()
  await chooseCommand(page, 'Create', 'Add 3D object…')
  await page.getByRole('button', { name: 'Polygon / Primitive', exact: true }).click()
  await page.getByRole('button', { name: 'Add box', exact: true }).click()
  await finishNumericPrimitive(page)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const modeling = page.getByRole('region', { name: '3D Viewports', exact: true })
  const studioCard = modeling.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Studio', exact: true })
  await studioCard.locator('img').waitFor()
  assert.equal(await studioCard.getByText('1080 × 1080', { exact: true }).count(), 1)
  assert.ok(await studioCard.locator('img').evaluate(async image => {
    await image.decode()
    const rect = image.closest('li').getBoundingClientRect()
    return image.naturalWidth === image.naturalHeight && Math.abs(rect.width - rect.height) < 1
  }))
  await modeling.getByRole('button', { name: 'New 3D viewport', exact: true }).waitFor()
  await modeling.getByRole('button', { name: 'Open GLB / glTF', exact: true }).waitFor()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'viewport-gallery-3d.png') })
  await modeling.getByRole('button', { name: 'New Project…', exact: true }).click()
  await center.waitFor()
  await modes.getByRole('button', { name: 'Home', exact: true }).click()
  await home.waitFor()
  assert.equal(await home.getByRole('list', { name: 'Project 3D scenes' }).count(), 0)
  await home.locator('.desktop-project-card').filter({ has: page.getByText('Opening', { exact: true }) }).click()
  assert.equal(await home.getByRole('button', { name: '3D', exact: true }).getAttribute('aria-pressed'), 'true')
  await home.getByRole('button', { name: 'Open editor', exact: true }).click()
  await studioCard.waitFor()
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()

  await chooseCommand(page, 'File', 'New 2D Viewport…')
  const nameDialog = page.getByRole('region', { name: 'New 2D scene' })
  await nameDialog.getByRole('textbox', { name: 'Scene name' }).fill('Ending')
  await nameDialog.getByRole('button', { name: 'Create scene' }).click()
  const ending = tree.getByRole('button', { name: 'Ending', exact: true })
  await ending.waitFor()
  assert.equal(await ending.getAttribute('aria-current'), 'true')
  assert.equal(await first.count(), 0)
  await transport.getByText('0 / 1200 ms', { exact: true }).waitFor()
  assert.equal((await background.inputValue()).toUpperCase(), '#FFFFFF')
  await page.getByTitle('Canvas size & framerate', { exact: true }).click()
  const composition = page.getByRole('dialog', { name: 'Composition settings' })
  await composition.getByRole('combobox', { name: 'Canvas preset' }).selectOption('story')
  await composition.getByRole('button', { name: 'Apply', exact: true }).click()
  await chooseCommand(page, 'Create', 'Text')
  const second = timeline.getByRole('treeitem', { name: /^Text [0-9]+$/ })
  await second.waitFor()
  const secondName = await second.getAttribute('aria-label')
  assert.notEqual(secondName, firstName)
  const nextFrame = transport.getByRole('button', { name: 'Next frame (Right)', exact: true })
  await nextFrame.click()
  await nextFrame.click()
  await transport.getByText('67 / 1200 ms', { exact: true }).waitFor()

  await opening.press('Enter')
  await timeline.getByRole('treeitem', { name: firstName, exact: true }).waitFor()
  await transport.getByText('1167 / 1200 ms', { exact: true }).waitFor()
  assert.equal(await timeline.getByRole('treeitem', { name: secondName, exact: true }).count(), 0)
  await ending.dblclick()
  await transport.getByText('67 / 1200 ms', { exact: true }).waitFor()
  await timeline.getByRole('treeitem', { name: secondName, exact: true }).waitFor()
  await chooseCommand(page, 'Edit', 'Undo')
  await timeline.getByRole('treeitem', { name: secondName, exact: true }).waitFor({ state: 'hidden' })

  await nextFrame.click()
  await transport.getByText('100 / 1200 ms', { exact: true }).waitFor()
  await chooseCommand(page, 'File', 'Save Project Version')
  const folder = join(destination, 'Opening')
  const saved = await waitForArtifact(join(folder, 'versions'), /[.]chorono[.]json$/, data => JSON.parse(data.toString()))
  assert.equal(saved.composition.id, 'Ending')
  assert.equal(saved.layers.length, 0)
  assert.equal(saved.editorSession.history.future.length, 1)
  const inactive = saved.editorSession.workspace2D.scenes.find(entry => entry.id === 'main')
  assert.equal(inactive.present.composition.id, 'Opening')
  assert.equal(inactive.present.layers[0].name, firstName)
  assert.match(inactive.present.timelines[0].tracks[0].target, /rotationDeg$/)
  assert.ok(inactive.history.past.length >= 2)
  assert.equal(Math.round(inactive.playhead.timeMs), 1167)
  const active = saved.editorSession.workspace2D.scenes.find(entry => entry.id === saved.editorSession.workspace2D.activeId)
  assert.equal(Math.round(active.playhead.timeMs), 100)

  await page.getByRole('button', { name: 'Viewports', exact: true }).click()
  const layout = page.getByRole('group', { name: 'Viewport layout' })
  await layout.waitFor()
  assert.equal(await layout.getByRole('button', { name: 'Mosaic', exact: true }).getAttribute('aria-pressed'), 'true')
  const grid = layout.getByRole('button', { name: 'Grid', exact: true })
  await grid.press('Enter')
  assert.equal(await grid.getAttribute('aria-pressed'), 'true')
  for (const name of ['Opening', 'Ending']) {
    const card = graphics.getByRole('button', { name, exact: true })
    await card.locator('img').waitFor()
    const expected = name === 'Opening' ? [1920, 1080] : [1080, 1920]
    assert.equal(await card.getByText(expected.join(' × '), { exact: true }).count(), 1)
    const size = await card.locator('img').evaluate(async image => {
      await image.decode()
      const rect = image.closest('li').getBoundingClientRect()
      return [image.naturalWidth, image.naturalHeight, rect.width, rect.height, getComputedStyle(image).objectFit]
    })
    assert.ok(Math.max(size[0], size[1]) <= 256)
    assert.ok(Math.abs(size[0] / size[1] - expected[0] / expected[1]) < .01)
    assert.ok(Math.abs(size[2] - size[3]) < 1)
    assert.equal(size[4], 'contain')
  }
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'viewport-gallery-2d.png') })
  await graphics.getByRole('button', { name: 'Ending', exact: true }).click()
  await transport.getByText('100 / 1200 ms', { exact: true }).waitFor()

  await chooseCommand(page, 'Window', 'Show Assets')
  await page.getByRole('button', { name: 'Asset Tree', exact: true }).click()
  const openingFile = await assetTreeSceneFile(tree, 'Opening', '2d')
  const endingFile = await assetTreeSceneFile(tree, 'Ending', '2d')
  const studioFile = await assetTreeSceneFile(tree, 'Studio', '3d')
  assert.equal(new Set([openingFile.path, endingFile.path, studioFile.path]).size, 3)
  const [openingSource, endingSource, studioSource] = await Promise.all([openingFile, endingFile, studioFile].map(async entry =>
    JSON.parse(await readFile(join(folder, entry.path), 'utf8'))))
  assert.equal(openingSource.source.composition.id, 'Opening')
  assert.equal(endingSource.source.composition.id, 'Ending')
  assert.equal(studioSource.model3d.modeling.objects[0].name, 'Box')
  const filter = tree.getByRole('searchbox', { name: 'Filter project assets' })
  await filter.fill('Studio')
  await tree.getByRole('button', { name: 'Studio', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Open viewport', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await tree.getByRole('button', { name: 'Opening', exact: true }).count(), 0)
  await filter.clear()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'asset-tree-scene-files.png') })
  await resizeWindow(application, page, 820, 560)
  const pathFits = await tree.locator('[aria-label="Project file path"]').evaluate(element => element.scrollWidth <= element.clientWidth)
  assert.equal(pathFits, true)
  return { destination, firstName, secondName, endingPath: endingFile.path }
}

/** Reopen the actual saved project in a fresh profile, then check both histories. */
async function reopenProject2DScenes(application, page, { destination, firstName, secondName, endingPath }) {
  await application.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, join(destination, 'Opening'))
  await page.getByRole('region', { name: 'Chorono Home', exact: true }).getByRole('button', { name: 'Open Project Folder…' }).click()
  const tree = page.getByRole('region', { name: 'Project tree' })
  const timeline = page.getByRole('tree', { name: 'Timeline layer hierarchy' })
  const transport = page.locator('[data-layer-timeline]')
  const graphics = page.getByRole('list', { name: 'Project 2D viewports' })
  for (const name of ['Opening', 'Ending']) {
    const picture = graphics.getByRole('button', { name, exact: true }).locator('img')
    await picture.waitFor()
    assert.match(await picture.getAttribute('src'), /^blob:/)
    const sample = await picture.evaluate(async img => {
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
      const context = canvas.getContext('2d')
      context.drawImage(img, 0, 0)
      return Array.from(context.getImageData(2, 2, 1, 1).data)
    })
    const expected = name === 'Opening' ? [36, 104, 156, 255] : [255, 255, 255, 255]
    assert.ok(sample.every((channel, index) => Math.abs(channel - expected[index]) <= 8), name + ' preview background: ' + sample)
  }
  await graphics.getByRole('button', { name: 'Ending', exact: true }).click()
  await tree.getByRole('button', { name: 'Ending', exact: true }).waitFor()
  assert.equal(await tree.getByRole('button', { name: 'Ending', exact: true }).getAttribute('aria-current'), 'true')
  await transport.getByText('100 / 1200 ms', { exact: true }).waitFor()
  await chooseCommand(page, 'Edit', 'Redo')
  await timeline.getByRole('treeitem', { name: secondName, exact: true }).waitFor()
  const opening = await assetTreeSceneFile(tree, 'Opening', '2d')
  await opening.file.press('Enter')
  await timeline.getByRole('treeitem', { name: firstName, exact: true }).waitFor()
  await transport.getByText('1167 / 1200 ms', { exact: true }).waitFor()
  await tree.getByRole('button', { name: 'Ending', exact: true }).press('F2')
  const rename = page.getByRole('dialog', { name: 'Rename 2D scene' })
  await rename.getByRole('textbox', { name: 'Scene name' }).fill('Finale')
  await rename.getByRole('button', { name: 'Rename scene' }).click()
  await tree.getByRole('button', { name: 'Finale', exact: true }).waitFor()
  assert.equal(await tree.getByRole('button', { name: 'Opening', exact: true }).getAttribute('aria-current'), 'true')
  const finale = await assetTreeSceneFile(tree, 'Finale', '2d')
  assert.equal(finale.path, endingPath)
  await finale.file.dblclick()
  await transport.getByText('100 / 1200 ms', { exact: true }).waitFor()
  const studio = await assetTreeSceneFile(tree, 'Studio', '3d')
  await studio.file.press('Enter')
  await page.getByRole('treeitem', { name: 'Box', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  const returning = await assetTreeSceneFile(tree, 'Opening', '2d')
  await returning.file.press('Enter')
  await transport.getByText('1167 / 1200 ms', { exact: true }).waitFor()

  const home = page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Home', exact: true })
  await home.click()
  const center = page.getByRole('region', { name: 'Chorono Home', exact: true })
  assert.equal(await center.getByRole('list', { name: 'Project 2D viewports' }).count(), 0)
  const openingProject = center.locator('.desktop-project-card').filter({ has: page.getByText('Opening', { exact: true }) })
  await openingProject.click()
  await center.getByRole('list', { name: 'Project 2D viewports' }).getByRole('button', { name: 'Finale', exact: true }).waitFor()
  await center.getByRole('button', { name: '3D', exact: true }).click()
  const studioPicture = center.getByRole('list', { name: 'Project 3D scenes' }).getByRole('button', { name: 'Studio', exact: true }).locator('img')
  await studioPicture.waitFor()
  assert.match(await studioPicture.getAttribute('src'), /^blob:/)
  assert.ok(await studioPicture.evaluate(img => img.decode().then(() => img.naturalWidth > 0)))
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'viewport-home-3d.png') })
  await resizeWindow(application, page, 820, 560)
  assert.ok(await center.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth))
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'viewport-home-narrow.png') })
  await center.locator('.desktop-project-card').filter({ hasText: 'Opening' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate saved project', exact: true }).click()
  await center.locator('.desktop-project-card').filter({ has: page.getByText('Opening Copy', { exact: true }) }).click()
  const copiedViewports = center.getByRole('list', { name: 'Project 2D viewports' })
  const copiedEndingCard = copiedViewports.getByRole('button', { name: 'Ending', exact: true })
  await copiedEndingCard.scrollIntoViewIfNeeded()
  const copiedEnding = copiedEndingCard.locator('img')
  await copiedEnding.waitFor()
  await copiedEnding.evaluate(image => image.decode())
  assert.equal(await copiedViewports.getByRole('button', { name: 'Finale', exact: true }).count(), 0)
  await center.getByRole('button', { name: 'Rename…', exact: true }).click()
  const projectName = page.getByRole('dialog', { name: 'Rename project', exact: true })
  await projectName.getByRole('textbox', { name: 'Project name' }).fill('Viewport archive copy')
  await projectName.getByRole('button', { name: 'Rename project', exact: true }).click()
  const duplicateMenu = center.getByRole('button', { name: 'Project actions for Viewport archive copy', exact: true })
  await duplicateMenu.waitFor()
  await application.evaluate(({ dialog }) => {
    const show = dialog.showMessageBox
    dialog.showMessageBox = async (_window, options) => {
      dialog.showMessageBox = show
      if (!options.message.includes('Viewport archive copy')) throw new Error('Wrong Trash target.')
      return { response: 0 }
    }
  })
  await duplicateMenu.click()
  await page.getByRole('menuitem', { name: 'Move project to Trash…', exact: true }).click()
  await duplicateMenu.waitFor()
  await center.getByRole('button', { name: 'Remove from Recent Projects', exact: true }).click()
  await duplicateMenu.waitFor({ state: 'hidden' })
  assert.equal(JSON.parse(await readFile(join(destination, 'Opening Copy', 'project.chorono.json'), 'utf8')).name, 'Viewport archive copy')
  await center.getByRole('button', { name: 'Open editor', exact: true }).click()
  await transport.getByText('1167 / 1200 ms', { exact: true }).waitFor()
}

/** Verify the real 2D gallery with enough mixed-size scenes to spill into
 * multiple columns. The keyboard and scene commands remain the normal ones. */
async function exerciseViewportMosaic(application, page) {
  const fixtures = [
    ['Social square', 'square', '#8E527D'],
    ['Web banner', 'webhero', '#31715F'],
    ['Splash screen', 'appsplash', '#253D75'],
    ['Vertical cut', 'story', '#944C3D'],
  ]
  const createViewport = page.getByRole('region', { name: '2D Viewports', exact: true })
    .getByRole('button', { name: 'New 2D Viewport', exact: true })
  for (const [name, preset, color] of fixtures) {
    await page.getByRole('button', { name: 'Viewports', exact: true }).click()
    await createViewport.click()
    const nameDialog = page.getByRole('region', { name: 'New 2D scene', exact: true })
    await nameDialog.getByRole('textbox', { name: 'Scene name' }).fill(name)
    await nameDialog.getByRole('button', { name: 'Create scene' }).click()
    await page.getByTitle('Canvas size & framerate', { exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Composition settings', exact: true })
    await settings.getByRole('combobox', { name: 'Canvas preset', exact: true }).selectOption(preset)
    const colorInput = settings.getByRole('textbox', { name: 'Background color', exact: true })
    await colorInput.fill(color)
    await colorInput.press('Enter')
    await settings.getByRole('button', { name: 'Apply', exact: true }).click()
  }

  await page.getByRole('button', { name: 'Viewports', exact: true }).click()
  const layout = page.getByRole('group', { name: 'Viewport layout' })
  const mosaic = layout.getByRole('button', { name: 'Mosaic', exact: true })
  const grid = layout.getByRole('button', { name: 'Grid', exact: true })
  const gallery = page.getByRole('list', { name: 'Project 2D viewports' })
  assert.equal(await mosaic.getAttribute('aria-pressed'), 'true')
  assert.equal(await gallery.getByRole('listitem').count(), 6)
  assert.equal(await gallery.getByRole('button', { name: 'New 2D Viewport', exact: true }).count(), 0)
  await gallery.getByRole('button', { name: 'Vertical cut', exact: true }).locator('img').evaluate(image => image.decode())

  for (const [width, height] of [[1440, 900], [1280, 800], [820, 560]]) {
    await resizeWindow(application, page, width, height)
    const measures = await gallery.evaluate(element => {
      const cards = Array.from(element.children, card => {
        const bounds = card.getBoundingClientRect()
        return { x: Math.round(bounds.x), top: bounds.top, height: bounds.height }
      })
      return { cards, horizontalOverflow: element.scrollWidth > element.clientWidth }
    })
    const create = await createViewport.boundingBox()
    assert.ok(create.width > 2 * create.height)
    assert.ok(create.y + create.height <= Math.min(...measures.cards.map(card => card.top)))
    const columns = new Set(measures.cards.map(card => card.x)).size
    assert.ok(columns >= 2 && columns < measures.cards.length)
    assert.ok(new Set(measures.cards.map(card => Math.round(card.height))).size > 2)
    assert.ok(new Set(measures.cards.map(card => Math.round(card.top))).size > 1)
    assert.equal(measures.horizontalOverflow, false)
    const portrait = await gallery.getByRole('button', { name: 'Finale', exact: true }).locator('.desktop-viewport-image').boundingBox()
    assert.ok(Math.abs(portrait.width / portrait.height - 9 / 16) < .02)
    if (process.argv.includes('--screenshot') && width !== 1280)
      await page.screenshot({ path: join(desktopOutput, `viewport-mosaic-${width}.png`) })
  }

  await grid.press('Enter')
  await gallery.getByRole('button', { name: 'Opening', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Viewports', exact: true }).click()
  assert.equal(await grid.getAttribute('aria-pressed'), 'true')
  await mosaic.press('Space')
  assert.equal(await gallery.getAttribute('data-layout'), 'mosaic')
}

/** Check the desktop commands at the real minimum window size, including
 * mode-owned folders and a modifier preview painted through the viewport. */
async function exerciseProjectHubTools(application, page, destination) {
  const gallery = page.getByRole('list', { name: 'Project 2D viewports' })
  await gallery.getByRole('button', { name: 'Opening', exact: true }).click()
  await resizeWindow(application, page, 820, 560)
  const { trigger, menu } = commandMenu(page, 'File')
  await trigger.click()
  assert.ok(await menu.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return rect.bottom <= innerHeight - 6 && element.scrollHeight > element.clientHeight &&
      Array.from(element.querySelectorAll('button[role="menuitem"]')).every(item => item.querySelector('.toolbar-menu-icon'))
  }))
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'desktop-file-menu.png') })
  await page.keyboard.press('End')
  assert.ok(await menu.evaluate(element => element.scrollTop > 0))
  await page.keyboard.press('Escape')
  await chooseCommand(page, 'Window', 'Animation Layout')
  await page.getByRole('tab', { name: 'Motion Keys', exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Project', exact: true }).click()

  const tree = page.getByRole('region', { name: 'Project tree' })
  const sources = [['assets/2d/images', 'Shots'], ['assets/3d/images', 'Delivery']]
  for (const [parent, name] of sources) {
    const category = tree.locator(`button[title="${parent}"]`)
    await category.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'New Folder…', exact: true }).click()
    const folder = page.getByRole('dialog', { name: 'New asset folder', exact: true })
    await folder.getByRole('textbox', { name: 'Folder name', exact: true }).fill(name)
    await folder.getByRole('button', { name: 'Create folder', exact: true }).click()
    await folder.waitFor({ state: 'hidden' })
    await category.click()
  }
  await tree.getByRole('button', { name: 'Shots', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move to Folder…', exact: true }).click()
  const move = page.getByRole('dialog', { name: 'Move asset item', exact: true })
  await move.getByRole('combobox', { name: 'Destination folder', exact: true }).selectOption('assets/3d/images/Delivery')
  await move.getByRole('button', { name: 'Move', exact: true }).click()
  await move.waitFor({ state: 'hidden' })
  assert.ok((await readdir(join(destination, 'Opening/assets/3d/images/Delivery'))).includes('Shots'))

  await resizeWindow(application, page, 1440, 900)
  await chooseCommand(page, 'Create', 'Spline Rectangle')
  const viewport = page.getByTestId('canvas-viewport')
  const box = await viewport.boundingBox()
  const x = box.x + box.width * .38, y = box.y + box.height * .46
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 64, y + 52, { steps: 6 })
  await page.mouse.up()
  await page.getByRole('tab', { name: 'Edit & Modifiers', exact: true }).click()
  const edit = page.locator('[data-panel="geometry-edit"]')
  await edit.getByRole('heading', { name: 'Rectangle Spline', exact: true }).waitFor()
  const point = page.getByRole('button', { name: 'Spline point mode', exact: true })
  if (await point.getAttribute('aria-pressed') !== 'true') await point.click()
  const boundary = await viewport.locator('[data-spline-edit-boundary]').boundingBox()
  assert.ok(boundary)
  await page.mouse.click(boundary.x + boundary.width / 2, boundary.y + boundary.height / 2, { button: 'right' })
  const exit = page.getByRole('menuitem', { name: 'Exit Edit Mode', exact: true })
  await exit.waitFor()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'spline-edit-mode.png') })
  await exit.click()
  assert.equal(await point.getAttribute('aria-pressed'), 'false')
  await point.click()
  await page.getByRole('button', { name: 'Exit Edit Mode', exact: true }).click()
  assert.equal(await point.getAttribute('aria-pressed'), 'false')
  await point.click()
  await page.keyboard.press('Escape')
  assert.equal(await point.getAttribute('aria-pressed'), 'false')

  const canvas = viewport.locator('canvas').first()
  const original = await canvas.evaluate(element => element.toDataURL())
  await edit.getByRole('button', { name: 'Add Spline modifiers', exact: true }).click()
  await page.getByRole('menuitem', { name: /Repeater/ }).click()
  await page.waitForFunction(previous => document.querySelector('[data-testid="canvas-viewport"] canvas').toDataURL() !== previous, original)
  const committed = await canvas.evaluate(element => element.toDataURL())
  const count = edit.getByRole('textbox', { name: 'Repeater Count', exact: true })
  await count.fill('2')
  await count.press('Enter')
  await page.waitForFunction(previous => document.querySelector('[data-testid="canvas-viewport"] canvas').toDataURL() !== previous, committed)
  await edit.getByText('Modifier updated.', { exact: true }).waitFor()
  assert.equal(await count.inputValue(), '2')
  assert.equal(await edit.getByRole('button', { name: 'Execute stack', exact: true }).count(), 0)
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'modifier-live-settings.png') })

  await chooseCommand(page, 'File', 'Save Project')
  await page.getByText('Project saved', { exact: true }).waitFor()
  await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Home', exact: true }).click()
  const center = page.getByRole('region', { name: 'Chorono Home', exact: true })
  await center.getByRole('button', { name: 'Project actions for Opening', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Duplicate saved project', exact: true }).click()
  await center.locator('.desktop-project-card').filter({ has: page.getByText('Opening Copy 2', { exact: true }) }).click()
  await center.getByRole('list', { name: 'Project 2D viewports' }).getByRole('button', { name: 'Finale', exact: true }).click()
  await center.waitFor({ state: 'hidden' })
  await tree.getByRole('button', { name: 'Finale', exact: true }).waitFor()
  assert.equal(await tree.getByRole('button', { name: 'Finale', exact: true }).getAttribute('aria-current'), 'true')
  await page.locator('[data-layer-timeline]').getByText('100 / 1200 ms', { exact: true }).waitFor()
}

/** Reserve an OS-assigned loopback port until launching the isolated test app. */
export async function smokePort() {
  const server = createServer()
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  return String(port)
}

/** Create a real folder project in the disposable smoke profile. */
async function createRenderSmokeFolderProject(application, page, profile) {
  const folder = join(profile, 'render-projects')
  await mkdir(folder)
  await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Home', exact: true }).click()
  await page.getByRole('region', { name: 'Chorono Home', exact: true }).getByRole('button', { name: 'New Project', exact: true }).click()
  await page.getByRole('group', { name: 'New Project workspaces' }).getByRole('button', { name: '2D Graphics & Animation' }).click()
  const setup = page.getByRole('region', { name: 'New Project', exact: true })
  await application.evaluate(({ dialog }, folder) => {
    const show = dialog.showOpenDialog
    dialog.showOpenDialog = async () => { dialog.showOpenDialog = show; return { canceled: false, filePaths: [folder] } }
  }, folder)
  await setup.getByRole('button', { name: 'Choose Folder…', exact: true }).click()
  await setup.getByRole('textbox', { name: 'Project name', exact: true }).fill('Render Smoke')
  await setup.getByRole('button', { name: 'Create Project', exact: true }).click()
  await setup.waitFor({ state: 'hidden' })
  return join(folder, 'Render Smoke')
}

/** Exercise native Import, the render queue and Export against one real pose. */
async function exerciseRenderProduction(application, page, profile) {
  await chooseCommand(page, 'Help', 'Helper Docs')
  const docs = page.getByRole('complementary', { name: 'Helper Docs' })
  const search = docs.getByRole('searchbox')
  for (const [query, title, text, path, anchor] of [
    ['safe frame shortcuts', '3D render camera, Safe Frame and shortcuts', 'Settings → Shortcuts', 'render', 'set-a-render-camera'],
    ['camera sequence', 'Preview and render a camera sequence', 'Play sequence', 'render', 'preview-and-render-a-camera-sequence'],
    ['render queue compare', 'Review and compare 3D Render Queue jobs', 'Shift+Arrow', 'render', 'review-render-jobs-and-export'],
    ['temporary files trash', 'Render output sizes, temporary files and Trash', 'Move selected to Trash', 'render', 'manage-render-output-and-temporary-files'],
    ['resize still clips', 'Resize still clips in the Export timeline', 'It starts at 2 seconds', 'export', 'edit-rendered-clips-in-the-export-timeline'],
    ['video editor roadmap', 'Video Editor roadmap', 'planned for v0.10.0', 'export', 'video-editor-roadmap'],
  ]) {
    await search.fill(query)
    await docs.getByRole('button', { name: title, exact: true }).click()
    await docs.getByText(text, { exact: false }).waitFor()
    const url = new URL(await docs.getByRole('link', { name: /^Read full guide/ }).getAttribute('href'))
    assert.equal(url.pathname, '/docs/editor/3d/' + path)
    assert.equal(url.hash, '#' + anchor)
  }
  await search.press('Escape')
  await docs.waitFor({ state: 'hidden' })
  console.log('Render and Export Helper Docs: offline topics and handbook links verified.')
  const projectFolder = await createRenderSmokeFolderProject(application, page, profile)
  const model = join(profile, 'render-triangle.obj')
  await writeFile(model, 'v -1 -1 0\nv 1 -1 0\nv 0 1 0\nf 1 2 3\n')
  await application.evaluate(({ dialog }, filename) => {
    const open = dialog.showOpenDialog
    dialog.showOpenDialog = async () => { dialog.showOpenDialog = open; return { canceled: false, filePaths: [filename] } }
  }, model)
  await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
  await chooseCommand(page, 'File', '3D Model or Scene…')
  await page.getByRole('treeitem', { name: /render-triangle/ }).first().waitFor()
  const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await viewport.getByRole('button', { name: 'Add 3D object' }).click()
  await page.getByRole('button', { name: 'Add camera', exact: true }).click()
  await page.getByRole('button', { name: /^perspective$/i }).click()
  const workspace = page.getByRole('navigation', { name: '3D workspace · Beta' })
  await workspace.getByRole('button', { name: 'Animation', exact: true }).click()
  await page.getByRole('region', { name: 'Content Timeline', exact: true }).getByRole('button', { name: '+ Clip', exact: true }).click()
  const viewportHost = viewport.getByLabel('3D model view', { exact: true }).locator('..')
  await chooseCommand(page, 'Window', 'Settings…')
  const shortcuts = page.getByRole('dialog', { name: 'Settings', exact: true })
  await shortcuts.getByRole('tab', { name: 'Shortcuts', exact: true }).click()
  await shortcuts.getByRole('searchbox', { name: 'Search shortcuts' }).fill('View selected camera')
  const changeCameraKey = shortcuts.getByRole('button', { name: 'Change shortcut for View selected camera or open camera list', exact: true })
  await changeCameraKey.click()
  await changeCameraKey.press('y')
  await shortcuts.getByRole('status').filter({ hasText: 'Shortcut saved.' }).waitFor()
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('chorono.keyboardBindings.v1'))['model3d.nav.sceneCameras'].key), 'y')
  await shortcuts.getByRole('button', { name: 'Close', exact: true }).click()
  await viewportHost.press('y')
  await viewport.getByLabel('Current viewport view').filter({ hasText: /^Camera 1/ }).waitFor()
  await chooseCommand(page, 'Window', 'Settings…')
  await shortcuts.getByRole('tab', { name: 'Shortcuts', exact: true }).click()
  await shortcuts.getByRole('searchbox', { name: 'Search shortcuts' }).fill('View selected camera')
  assert.equal(await shortcuts.locator('kbd').textContent(), 'Y')
  await shortcuts.getByRole('button', { name: 'Reset shortcut for View selected camera or open camera list', exact: true }).click()
  await shortcuts.getByRole('button', { name: 'Close', exact: true }).click()
  await page.locator('[data-scene-tree-row^="instance:"]').first().click()
  await viewportHost.press('c')
  const cameraMenu = viewport.getByRole('region', { name: '3D scene cameras', exact: true })
  const addCamera = cameraMenu.getByRole('button', { name: 'Add Camera', exact: true })
  await addCamera.waitFor()
  assert.ok(await addCamera.evaluate(button => button === button.ownerDocument.activeElement))
  await cameraMenu.getByRole('button', { name: 'Create Camera from View', exact: true }).waitFor()
  await cameraMenu.getByRole('button', { name: 'Camera 1', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await cameraMenu.waitFor({ state: 'hidden' })
  const previews = viewport.getByRole('complementary', { name: 'Scene camera previews', exact: true })
  const cameraPreview = previews.getByRole('button', { name: 'View from Camera 1', exact: true })
  await page.waitForFunction(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((value, index) => index % 4 === 3 && value > 0)
  }, await cameraPreview.locator('canvas').elementHandle())
  await cameraPreview.click()
  assert.equal(await cameraPreview.getAttribute('aria-pressed'), 'true')
  await workspace.getByRole('button', { name: 'Render', exact: true }).click()
  const render = page.getByRole('region', { name: 'Chorono Render settings' })
  const renderWindowMenu = commandMenu(page, 'Window')
  await renderWindowMenu.trigger.click()
  await renderWindowMenu.menu.waitFor()
  assert.equal(await renderWindowMenu.menu.getByText('Open Properties in Window', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  const renderView = page.getByRole('group', { name: 'Render view', exact: true }).locator('..')
  const queue = renderView.getByRole('region', { name: 'Render queue', exact: true })
  const frameGuide = renderView.getByRole('img', { name: 'Render safe frame', exact: true }).first()
  await frameGuide.waitFor()
  await render.getByRole('button', { name: 'Social', exact: true }).click()
  await render.getByRole('button', { name: /Instagram Story/ }).click()
  await render.getByRole('button', { name: '0.5×', exact: true }).click()
  assert.equal(await render.getByRole('textbox', { name: 'Width (px)', exact: true }).inputValue(), '540')
  assert.equal(await render.getByRole('textbox', { name: 'Height (px)', exact: true }).inputValue(), '960')
  const ghost = viewport.locator('canvas[data-render-overscan]')
  await ghost.waitFor()
  await viewportHost.press('p')
  await viewport.getByLabel('Current viewport view').filter({ hasText: /^Perspective/ }).waitFor()
  await viewport.getByRole('complementary', { name: 'Scene camera previews', exact: true }).getByRole('button', { name: 'View from Camera 1', exact: true }).click()
  await viewport.getByLabel('Current viewport view').filter({ hasText: /^Camera 1/ }).waitFor()
  const renderWidth = render.getByRole('textbox', { name: 'Width (px)', exact: true })
  await enterNumber(renderWidth, 216)
  await page.waitForFunction(({ canvas, frame }) => {
    const width = canvas.width, height = canvas.height
    const outside = Math.floor((width - frame.getBoundingClientRect().width / canvas.getBoundingClientRect().width * width) / 2)
    if (outside < 1) return false
    const alpha = canvas.getContext('2d').getImageData(0, 0, outside, height).data
    return alpha.some((value, index) => index % 4 === 3 && value > 0)
  }, { canvas: await ghost.elementHandle(), frame: await frameGuide.elementHandle() })
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-outside-safe-frame.png') })
  await enterNumber(renderWidth, 540)
  const portrait = await frameGuide.boundingBox()
  assert.ok(Math.abs(portrait.width / portrait.height - 9 / 16) < .01)
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-camera-safe-frame.png') })
  await renderView.getByRole('button', { name: 'Render Queue', exact: true }).click()
  await queue.getByText('Start a render to see its frames here.', { exact: true }).waitFor()
  assert.equal(await renderView.locator('canvas').count(), 0)
  await render.getByText('Environment and HDRI', { exact: true }).waitFor()
  assert.equal(await render.getByRole('combobox', { name: 'Format', exact: true }).count(), 0)
  const engine = render.getByRole('combobox', { name: 'Render engine', exact: true })
  assert.deepEqual(await engine.getByRole('option').evaluateAll(options => options.map(option => option.value)),
    ['cpu-embree', 'gpu-webgl2', 'gpu-webgpu-clustered', 'gpu-webgpu-chorono'])
  await engine.selectOption('gpu-webgpu-chorono')
  await render.getByText(/Requires opaque front-sided materials/).waitFor()
  assert.equal(await render.getByRole('combobox', { name: 'Shader', exact: true }).count(), 0)
  await engine.selectOption('cpu-embree')
  await enterNumber(render.getByRole('textbox', { name: 'Width (px)', exact: true }), 64)
  await enterNumber(render.getByRole('textbox', { name: 'Height (px)', exact: true }), 64)
  await render.locator('summary').filter({ hasText: /^Quality/ }).click()
  await enterNumber(render.getByRole('textbox', { name: 'Samples per pixel', exact: true }), 2)
  const hdr = join(profile, 'render-environment.hdr')
  const rgbe = Buffer.alloc(32 * 16 * 4)
  for (let index = 0; index < rgbe.length; index += 4) rgbe.set([128, 96, 64, 128], index)
  await writeFile(hdr, Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 16 +X 32\n'), rgbe]))
  await application.evaluate(({ dialog }, filename) => {
    const open = dialog.showOpenDialog
    dialog.showOpenDialog = async () => { dialog.showOpenDialog = open; return { canceled: false, filePaths: [filename] } }
  }, hdr)
  await render.getByText('Environment and HDRI', { exact: true }).click()
  assert.equal(await render.getByLabel('Sky color', { exact: true }).inputValue(), '#8bbce8')
  await render.getByRole('button', { name: 'Choose HDRI…' }).click()
  await render.getByText('render-environment.hdr', { exact: true }).waitFor()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-settings.png') })
  await render.getByRole('combobox', { name: 'Source range', exact: true }).selectOption('animation')
  await enterNumber(render.getByRole('textbox', { name: 'Frame count', exact: true }), 10)
  await render.locator('summary').filter({ hasText: 'Render Layers' }).click()
  await render.getByRole('checkbox', { name: /Alpha · Transparent/ }).check()
  await render.getByRole('checkbox', { name: /Depth of Field · Baked color/ }).check()
  await render.getByRole('checkbox', { name: /Depth \/ Z · Camera Z/ }).check()
  await render.getByRole('button', { name: 'Render 10 frames', exact: true }).click()
  await queue.locator('[data-render-state="completed"], [data-render-state="failed"]').waitFor({ timeout: 90_000 })
  assert.equal(await queue.locator('[data-render-state="completed"]').count(), 1, await queue.innerText())
  const result = page.getByRole('region', { name: 'Render result', exact: true })
  await result.getByRole('img', { name: 'Selected rendered frame' }).waitFor()
  const outputRoot = join(projectFolder, 'output', 'render')
  const [outputScope] = await readdir(outputRoot)
  const temporaryJobs = await readdir(join(outputRoot, outputScope, 'temporary'))
  assert.equal(temporaryJobs.length, 1)
  await queue.getByRole('button', { name: /^10 frames Completed/ }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Save to project', exact: true }).click()
  await queue.getByText('Completed · Saved', { exact: true }).waitFor()
  const [savedJob] = temporaryJobs
  assert.equal(JSON.parse(await readFile(join(outputRoot, outputScope, savedJob, 'render.json'), 'utf8')).id, savedJob)
  const frameSlider = result.getByRole('slider', { name: 'Preview frame', exact: true })
  await frameSlider.press('End')
  assert.equal(await frameSlider.inputValue(), '10')
  if (process.argv.includes('--screenshot')) {
    await result.getByRole('img').waitFor()
    await page.screenshot({ path: join(desktopOutput, 'render-viewport.png') })
  }
  await resizeWindow(application, page, 1280, 800)
  assert.equal(await renderView.evaluate(element => element.scrollWidth <= element.clientWidth), true)
  await resizeWindow(application, page, 820, 560)
  const panels = page.getByRole('tablist', { name: '3D panels' })
  await panels.getByRole('tab', { name: 'Properties', exact: true }).click()
  const viewportTab = panels.getByRole('tab', { name: 'Render View', exact: true })
  await viewportTab.press('Enter')
  await result.getByRole('img').waitFor()
  assert.equal(await viewportTab.getAttribute('aria-selected'), 'true')
  assert.equal(await viewportTab.evaluate(element => document.activeElement === element), true)
  assert.equal(await frameSlider.inputValue(), '10')
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-viewport-compact.png') })
  const firstPanel = application.waitForEvent('window')
  await result.getByRole('button', { name: 'Open Export', exact: true }).click()
  const firstExport = await firstPanel
  await firstExport.getByRole('region',{name:'Render export composition',exact:true}).waitFor()
  assert.equal(await firstExport.evaluate(()=>typeof require),'undefined')
  assert.equal(await page.getByRole('region',{name:'Render export composition'}).count(),0)
  await dockPanelWindow(firstExport,page)
  const output = page.getByRole('region', { name: 'Rendered outputs', exact: true })
  await output.getByRole('combobox', { name: 'Render output', exact: true }).waitFor()
  assert.equal(await output.getByRole('textbox', { name: 'Output frame', exact: true }).inputValue(), '10')
  assert.equal(await page.getByRole('img', { name: 'Selected rendered frame' }).count(), 0)
  assert.equal(await output.evaluate(element => element.scrollWidth <= element.clientWidth), true)
  await resizeWindow(application, page, 1440, 900)
  const layersCard = page.locator('details').filter({hasText:'Show layers (4)'})
  await layersCard.locator(':scope > summary').click()
  const files = layersCard.locator('details').filter({hasText:'Separate layer files'})
  await files.locator('summary').click()
  await files.getByRole('checkbox',{name:/Alpha · F32/}).check()
  await files.getByRole('checkbox',{name:/Depth \/ Z · F32/}).check()
  await files.getByRole('checkbox',{name:/Depth of Field · F32/}).check()
  await files.getByRole('textbox',{name:'Folder name'}).fill('Originals')
  await enterNumber(files.getByRole('textbox',{name:'First frame'}),9)
  await application.evaluate(({dialog},folder)=>{
    const original=dialog.showOpenDialog
    dialog.showOpenDialog=async()=>{dialog.showOpenDialog=original;return {canceled:false,filePaths:[folder]}}
  },profile)
  await files.getByRole('button',{name:'Export layers (3)…'}).click()
  await files.getByText('Saved Originals',{exact:true}).waitFor()
  const separate=JSON.parse(await readFile(join(profile,'Originals','layers.json'),'utf8'))
  assert.deepEqual(separate.files.map(file=>[file.index,file.pass,file.bytes]),
    [8,9].flatMap(i=>[[i,'alpha',16384],[i,'depth',16384],[i,'dof',65536]]))
  assert.equal(separate.rendererVersion,'1')
  await layersCard.locator(':scope > summary').click()
  console.log('Original Alpha, Depth and DOF frames 9 and 10 delivered separately from the timeline.')
  for (const [format, extension] of [['png', 'png'], ['raw', 'rgba32f'], ['mp4', 'mp4'], ['webp', 'webp'], ['webm', 'webm'], ['sequence', 'zip']]) {
    const filename = join(profile, `render-delivery.${extension}`)
    await application.evaluate(({ dialog }, filePath) => {
      const save = dialog.showSaveDialog
      dialog.showSaveDialog = async () => { dialog.showSaveDialog = save; return { canceled: false, filePath } }
    }, filename)
    await output.getByRole('combobox', { name: 'Output type', exact: true }).selectOption(
      format==='sequence'?'sequence':['mp4','webm'].includes(format)?'video':'still')
    await output.getByRole('combobox', { name: 'Delivery format', exact: true }).selectOption(format)
    await output.getByRole('button', { name: 'Export output…', exact: true }).click()
    await output.getByText(`Saved render-delivery.${extension}.`, { exact: true }).waitFor({ timeout: 40_000 })
    const bytes = await readFile(filename)
    if (format === 'png') assert.equal(bytes.toString('ascii', 1, 4), 'PNG')
    if (format === 'raw') assert.equal(bytes.length, 64 * 64 * 16)
    if (format === 'mp4') assert.equal(bytes.toString('ascii', 4, 8), 'ftyp')
    if (format === 'webp') assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
    if (format === 'webm') assert.equal(bytes.readUInt32BE(0), 0x1a45dfa3)
    if (format === 'sequence') assert.equal(bytes.toString('ascii', 0, 2), 'PK')
  }
  if (process.argv.includes('--screenshot')) {
    await page.screenshot({ path: join(desktopOutput, 'render-output-export.png') })
  }
  console.log('Application OBJ import, HDRI, CPU sequence and PNG, RAW, MP4, WebP, WebM and ZIP delivery verified.')
  await workspace.getByRole('button', { name: 'Render', exact: true }).click()
  await render.getByRole('combobox', { name: 'Render engine', exact: true }).selectOption('gpu-webgl2')
  await render.getByRole('combobox', { name: 'Shader', exact: true }).selectOption('toon')
  await render.getByRole('combobox', { name: 'Source range', exact: true }).selectOption('frame')
  await render.getByRole('button', { name: 'Render frame', exact: true }).click()
  await queue.locator('[data-render-state="completed"], [data-render-state="failed"]').nth(1).waitFor({ timeout: 90_000 })
  assert.equal(await queue.locator('[data-render-state="completed"]').count(), 2, await queue.innerText())
  await result.getByRole('img').waitFor()
  const tiles = queue.getByRole('list', { name: 'Render jobs', exact: true })
  assert.deepEqual(await tiles.getByRole('listitem').evaluateAll(items => items.map(item => item.dataset.frameCount)), ['10', '1'])
  const single = tiles.getByRole('button', { name: /^1 frame Completed/ })
  const sequence = tiles.getByRole('button', { name: /^10 frames Completed/ })
  assert.equal(await single.getAttribute('aria-pressed'), 'true')
  assert.equal(await result.getByRole('slider').count(), 0)
  await sequence.press('Enter')
  await result.getByRole('img').waitFor()
  assert.equal(await frameSlider.inputValue(), '10')
  await Promise.all([sequence.locator('img').waitFor(), single.locator('img').waitFor()])
  if (process.argv.includes('--screenshot')) {
    await page.screenshot({ path: join(desktopOutput, 'render-queue.png') })
    await resizeWindow(application, page, 820, 560)
    await result.getByRole('img').waitFor()
    await page.screenshot({ path: join(desktopOutput, 'render-queue-compact.png') })
  }
  console.log('WebGL2 Toon frame from OBJ without an authored material and separate queue groups verified.')

  await resizeWindow(application, page, 1440, 900)
  await engine.selectOption('cpu-embree')
  await render.getByRole('combobox', { name: 'Objects', exact: true }).selectOption('only')
  const openExplorer = render.getByRole('button', { name: 'Open Scene Explorer', exact: true })
  if (await openExplorer.isVisible()) await openExplorer.click()
  const importedModel = page.locator('[data-scene-tree-row^="instance:"]').first()
  await importedModel.waitFor().catch(async failure => {
    if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-layer-selection.png') })
    throw failure
  })
  await importedModel.click()
  const maskPass = render.getByRole('checkbox', { name: /Mask · Selected model only/ })
  if (!await maskPass.isVisible()) await render.locator('summary').filter({ hasText: 'Render Layers' }).click()
  await render.getByRole('checkbox', { name: /Alpha · Transparent/ }).check()
  await maskPass.check()
  await render.getByRole('button', { name: 'Render frame', exact: true }).click()
  await queue.locator('[data-render-state="completed"], [data-render-state="failed"]').nth(2).waitFor({ timeout: 90_000 })
  assert.equal(await queue.locator('[data-render-state="completed"]').count(), 3, await queue.innerText())
  const isolated = result.getByRole('img', { name: 'Selected rendered frame' })
  await page.waitForFunction(img => {
    if (!img.complete || !img.naturalWidth) return false
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')
    context.drawImage(img, 0, 0)
    const alpha = context.getImageData(0, 0, canvas.width, canvas.height).data
      .filter((_value, index) => index % 4 === 3)
    return alpha.some(value => value === 0) && alpha.some(value => value > 0)
  }, await isolated.elementHandle())
  await result.getByRole('button', { name: 'Open Export', exact: true }).click()
  const nextPanel = application.waitForEvent('window')
  await page.getByRole('button',{name:'Open in window',exact:true}).click()
  const exportWindow = await nextPanel
  await exportWindow.getByRole('region',{name:'Render export composition',exact:true}).waitFor()
  assert.equal(await exportWindow.evaluate(()=>typeof require),'undefined')
  assert.equal(await page.getByRole('region',{name:'Render export composition'}).count(),0)
  const windowCount=application.windows().length
  await workspace.getByRole('button',{name:'Export',exact:true}).click()
  assert.equal(application.windows().length,windowCount)
  await exportWindow.getByRole('combobox',{name:'Render output view'}).selectOption('details')
  if(process.argv.includes('--screenshot'))await exportWindow.screenshot({path:join(desktopOutput,'export3d-window.png')})
  await dockPanelWindow(exportWindow,page)
  const composition = page.getByRole('region', { name: 'Render export composition', exact: true })
  assert.equal(await composition.getByRole('combobox',{name:'Render output view'}).inputValue(),'details')
  await composition.getByRole('combobox',{name:'Render output view'}).selectOption('thumbnails')
  assert.ok(await composition.evaluate(element => element.clientWidth >= element.parentElement.clientWidth - 2))
  await composition.getByRole('button', { name: 'Add Scene render to timeline', exact: true }).last().click()
  const timeline = composition.getByRole('region', { name: 'Composition timeline', exact: true })
  const options = composition.locator('details').filter({ hasText: 'Show layers (3)' })
  await options.locator(':scope > summary').click()
  const all = options.getByRole('checkbox', { name: 'Select all' })
  assert.equal(await all.evaluate(input => input.indeterminate), true)
  await all.press('Space')
  await options.getByRole('button', { name: 'Mask', exact: true }).click()
  const maskDialog = page.getByRole('dialog', { name: 'Render output', exact: true })
  const maskPreview = maskDialog.getByRole('img', { name: 'Render channel Mask' })
  await maskPreview.waitFor()
  assert.equal(await maskPreview.evaluate(async image => {
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
    const values = new Set()
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i] !== rgba[i + 1] || rgba[i] !== rgba[i + 2] || rgba[i + 3] !== 255) return false
      values.add(rgba[i])
    }
    return values.has(0) && values.has(255) && values.size > 2
  }), true)
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'mask-preview.png') })
  await maskDialog.getByRole('button', { name: 'Close', exact: true }).click()
  await options.getByRole('button', { name: 'Add selected (3)' }).click()
  const showMask = timeline.getByRole('button', { name: 'Show Mask', exact: true })
  assert.equal(await showMask.getAttribute('aria-pressed'), 'false')
  await composition.getByRole('button', { name: 'Undo timeline' }).click()
  await showMask.waitFor({ state: 'detached' })
  await composition.getByRole('button', { name: 'Redo timeline' }).click()
  await showMask.waitFor()
  await composition.getByRole('button', { name: 'Undo timeline' }).click()
  await showMask.waitFor({ state: 'detached' })
  console.log('Verified channel selection by keyboard, derived mask pixels, hidden coverage and single-step Undo/Redo.')
  await options.locator(':scope > summary').click()
  await composition.getByRole('button', { name: /^Add (?!Scene render).+ to timeline$/ }).click()
  assert.equal(await timeline.getByRole('button', { name: 'Scene render', exact: true }).count(), 1)
  const durationField = composition.getByRole('textbox', { name: 'Still duration (frames)', exact: true })
  assert.equal(await durationField.inputValue(), '60')
  if (process.argv.includes('--screenshot')) {
    await durationField.scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(desktopOutput, 'render-still-timeline.png') })
  }
  const resizeStill = timeline.getByRole('button', { name: /^Resize (?!Scene render).+ end$/ })
  await resizeStill.scrollIntoViewIfNeeded()
  const edge = await resizeStill.boundingBox()
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('aria-label'),
    { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 })
  assert.match(hit ?? '', /^Resize .+ end$/)
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2)
  await page.mouse.down()
  await page.mouse.move(edge.x + edge.width / 2 + 40, edge.y + edge.height / 2)
  await page.mouse.up()
  await page.waitForFunction(input => Number(input.value) > 60, await durationField.elementHandle())
  await enterNumber(durationField, 10)
  const canvas = composition.getByRole('img', { name: 'Composited render frame', exact: true })
  await page.waitForFunction(canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    .some((value, index) => index % 4 === 3 && value > 0), await canvas.elementHandle())
  const layered = await canvas.evaluate(element => element.toDataURL())
  const objectVisibility = timeline.getByRole('button', { name: 'Show Object', exact: true })
  await objectVisibility.click()
  await page.waitForFunction(({ canvas, layered }) => canvas.toDataURL() !== layered, { canvas: await canvas.elementHandle(), layered })
  await objectVisibility.click()
  await page.waitForFunction(({ canvas, layered }) => canvas.toDataURL() === layered, { canvas: await canvas.elementHandle(), layered })
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-layered-export.png') })
  const delivery = join(profile, 'layered-composition.mp4')
  await application.evaluate(({ dialog }, filename) => {
    const save = dialog.showSaveDialog
    dialog.showSaveDialog = async () => { dialog.showSaveDialog = save; return { canceled: false, filePath: filename } }
  }, delivery)
  await composition.getByRole('button', { name: 'Export composition…', exact: true }).click()
  await composition.getByText('Saved layered-composition.mp4.', { exact: true }).waitFor({ timeout: 60_000 })
  assert.equal((await readFile(delivery)).toString('ascii', 4, 8), 'ftyp')
  const ffmpeg = join(desktopOutput, 'mac-arm64/Chorono Editor.app/Contents/Resources/chorono-render/native/ffmpeg')
  const decoded = execFileSync(ffmpeg, ['-v', 'error', '-i', delivery, '-progress', 'pipe:1', '-f', 'null', '-'], { encoding: 'utf8' })
  assert.match(decoded, /^frame=10$/m)
  const kind=composition.getByRole('combobox',{name:'Output type',exact:true})
  const format=composition.getByRole('combobox',{name:'Delivery format',exact:true})
  const source=composition.getByRole('combobox',{name:'Source',exact:true})
  await source.selectOption('layer')
  await kind.selectOption('sequence')
  await format.selectOption('folder')
  await enterNumber(composition.getByRole('textbox',{name:'First frame',exact:true}),3)
  await enterNumber(composition.getByRole('textbox',{name:'Last frame',exact:true}),6)
  const outputName=composition.getByRole('textbox',{name:'File name',exact:true})
  await outputName.fill('Layer frames')
  await application.evaluate(({dialog},parent)=>{
    const open=dialog.showOpenDialog
    dialog.showOpenDialog=async()=>{dialog.showOpenDialog=open;return {canceled:false,filePaths:[parent]}}
  },profile)
  await composition.getByRole('button',{name:'Export composition…',exact:true}).click()
  await composition.getByText('Saved Layer frames.',{exact:true}).waitFor({timeout:30000})
  assert.deepEqual((await readdir(join(profile,'Layer frames'))).sort(),[0,1,2,3].map(i=>'frame_00000'+i+'.png'))
  await source.selectOption('composition')
  await kind.selectOption('video')
  await format.selectOption('mov')
  const codec=composition.getByRole('combobox',{name:'Video codec',exact:true})
  await codec.selectOption('hevc')
  await kind.selectOption('sequence')
  assert.equal(await format.inputValue(),'folder')
  await kind.selectOption('video')
  assert.equal(await format.inputValue(),'mov')
  assert.equal(await codec.inputValue(),'hevc')
  await codec.scrollIntoViewIfNeeded()
  if(process.argv.includes('--screenshot'))await page.screenshot({path:join(desktopOutput,'delivery-video.png')})
  const movie=join(profile,'layered.mov')
  await application.evaluate(({dialog},filePath)=>{
    const save=dialog.showSaveDialog
    dialog.showSaveDialog=async()=>{dialog.showSaveDialog=save;return {canceled:false,filePath}}
  },movie)
  await composition.getByRole('button',{name:'Export composition…',exact:true}).click()
  await composition.getByText('Saved layered.mov.',{exact:true}).waitFor({timeout:60000})
  const header=await readFile(movie)
  assert.equal(header.toString('ascii',8,12),'qt  ')
  assert.ok(header.includes(Buffer.from('hvc1')))
  console.log('D2 selected layer PNG folder, trimmed inclusive range and visible layers MOV HEVC verified.')
  await workspace.getByRole('button', { name: 'Render', exact: true }).click()
  await workspace.getByRole('button', { name: 'Export', exact: true }).click()
  await timeline.getByRole('button', { name: 'Scene render', exact: true }).waitFor()
  if (process.argv.includes('--screenshot')) {
    const dialog = await openSceneExport(page)
    await dialog.getByRole('button', { name: 'Export GLB', exact: true }).and(page.locator(':enabled')).waitFor()
    await dialog.screenshot({ path: join(desktopOutput, 'render-scene-export.png') })
  }
  const glb = await saveModelGlb(application, page, join(profile, 'original-scene.glb'))
  assert.ok(glb.meshes.length > 0)
  console.log('Transparent model render, saved timeline, ten-frame layered MP4 and separate GLB delivery verified.')

  const library = composition.getByRole('complementary', { name: 'Render Outputs', exact: true })
  const libraryView = library.getByRole('combobox', { name: 'Render output view', exact: true })
  await libraryView.selectOption('list')
  assert.equal(await library.locator('li img').count(), 0)
  await libraryView.selectOption('details')
  await library.getByText(/64 × 64 · 30 fps/).first().waitFor()
  await libraryView.selectOption('thumbnails')
  const previewSize = library.getByRole('slider', { name: 'Render preview size', exact: true })
  const grid = library.locator('[data-output-view="thumbnails"]')
  await previewSize.press('End')
  const largeTile = (await grid.locator('li').first().boundingBox()).width
  await previewSize.press('Home')
  assert.ok((await grid.locator('li').first().boundingBox()).width < largeTile)
  await previewSize.press('ArrowRight')
  const splitter = library.getByRole('separator', { name: 'Resize Render Outputs', exact: true })
  const narrowLibrary = (await library.boundingBox()).width
  await splitter.press('Shift+ArrowRight')
  assert.ok((await library.boundingBox()).width > narrowLibrary)
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-output-library.png') })

  await libraryView.selectOption('details')
  await workspace.getByRole('button', { name: 'Render', exact: true }).click()
  await engine.selectOption('gpu-webgl2')
  await enterNumber(render.getByRole('textbox', { name: 'Width (px)', exact: true }), 128)
  await workspace.getByRole('button', { name: 'Export', exact: true }).click()
  await page.waitForFunction(select => select.value === 'details', await libraryView.elementHandle())
  const archivedSequence = library.locator('li').filter({ hasText: /10 frames/ }).getByRole('button', { name: /^Scene render/ })
  await archivedSequence.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rerender…', exact: true }).click()
  await render.getByText('Render settings restored.', { exact: true }).waitFor()
  assert.equal(await engine.inputValue(), 'cpu-embree')
  assert.equal(await render.getByRole('combobox', { name: 'Render camera', exact: true }).locator('option:checked').textContent(), 'Camera 1')
  assert.equal(await render.getByRole('combobox', { name: 'Source range', exact: true }).inputValue(), 'animation')
  assert.equal(await render.getByRole('textbox', { name: 'Frame count', exact: true }).inputValue(), '10')
  assert.equal(await render.getByRole('textbox', { name: 'Frames per second', exact: true }).inputValue(), '30')
  assert.equal(await render.getByRole('textbox', { name: 'Width (px)', exact: true }).inputValue(), '64')
  await render.getByText('Environment and HDRI', { exact: true }).click()
  await render.getByText('render-environment.hdr', { exact: true }).waitFor()
  assert.equal(await render.getByRole('button', { name: 'Render 10 frames', exact: true }).isEnabled(), true)
  await renderView.getByRole('button', { name: 'Render Queue', exact: true }).click()
  assert.equal(await queue.locator('[data-render-state]').count(), 3, 'Recalling settings must not queue a render')
  const hash = createHash('sha256').update(await readFile(hdr)).digest('hex')
  const cachedHdr = join(profile, 'render-environments', `chorono-hdr-${hash}.hdr`)
  await rm(cachedHdr)
  await render.getByRole('button', { name: 'Render 10 frames', exact: true }).click()
  await queue.locator('[data-render-state="completed"], [data-render-state="failed"]').nth(3).waitFor({ timeout: 90_000 })
  assert.equal(await queue.locator('[data-render-state="completed"]').count(), 4, await queue.innerText())
  assert.deepEqual(await readFile(cachedHdr), await readFile(hdr))
  console.log('Library display modes, thumbnail slider, panel resizing and archived render settings verified.')

  // A camera cut must select real cameras at capture time and survive the
  // output archive. Move one camera to the top view so the pixels differ.
  const protectedOutput = queue.getByRole('button', { name: /^10 frames Completed/ }).first()
  await protectedOutput.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move output to Trash', exact: true }).click()
  await queue.getByRole('alert').filter({ hasText: /Timeline layers/ }).waitFor()
  const queueButtons = queue.locator('button[data-queue-select]')
  await queueButtons.first().click()
  await queueButtons.first().press('Shift+ArrowRight')
  await queue.getByRole('region', { name: 'Selected render previews', exact: true }).getByRole('button').nth(1).waitFor()
  await queueButtons.last().click({ modifiers: ['Shift'] })
  await queue.getByText(/4 selected · .* images/).waitFor()
  await queueButtons.nth(2).click({ modifiers: ['Meta'] })
  await queue.getByText(/3 selected · .* images/).waitFor()
  await queueButtons.nth(2).click({ modifiers: ['Meta'] })
  await queue.getByText(/4 selected · .* images/).waitFor()
  await queue.getByText(/Temporary files · [0-9]/).waitFor()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-queue-compare.png') })
  await queue.getByRole('button', { name: 'Move selected to Trash', exact: true }).click()
  const removal = page.getByRole('dialog', { name: 'Move render outputs to Trash', exact: true })
  await removal.getByText(/Timeline layers/).first().waitFor()
  await removal.getByRole('button', { name: 'Move to Trash', exact: true }).click()
  await queue.getByRole('status').filter({ hasText: '2 moved to Trash.' }).waitFor()
  await queueButtons.nth(2).waitFor({ state: 'detached' })
  await renderView.getByRole('button', { name: 'Scene View', exact: true }).click()
  await viewportHost.press('t')
  await viewport.getByLabel('Current viewport view').filter({ hasText: /^Top/ }).waitFor()
  await viewportHost.press('Shift+c')
  await render.getByRole('combobox', { name: 'Source range', exact: true }).selectOption('camera-sequence')
  const range = render.getByRole('region', { name: 'Render range', exact: true })
  await range.getByRole('textbox', { name: 'Shot 1 start frame', exact: true }).waitFor()
  await enterNumber(range.getByRole('textbox', { name: 'Shot 1 end frame', exact: true }), 10)
  await range.getByRole('button', { name: 'Add shot', exact: true }).click()
  await range.getByRole('combobox', { name: 'Shot 2 camera', exact: true }).selectOption({ label: 'Camera 2' })
  await enterNumber(range.getByRole('textbox', { name: 'Shot 2 end frame', exact: true }), 20)
  await range.getByText('21 output frames', { exact: true }).waitFor()
  await range.getByRole('button', { name: 'Move shot 2 up', exact: true }).click()
  assert.equal(await range.getByRole('combobox', { name: 'Shot 1 camera', exact: true }).locator('option:checked').textContent(), 'Camera 2')
  await range.getByRole('button', { name: 'Move shot 1 down', exact: true }).click()
  const shotPreview = range.getByRole('group', { name: 'Camera sequence preview', exact: true })
  await shotPreview.getByRole('button', { name: 'Play sequence', exact: true }).click()
  await shotPreview.getByText(/21\/21 · Camera 2 · Source frame 20/).waitFor()
  await viewport.getByLabel('Current viewport view').filter({ hasText: /^Camera 2/ }).waitFor()
  if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(desktopOutput, 'render-camera-sequence.png') })
  await shotPreview.getByRole('slider').press('Home')
  await viewport.getByLabel('Current viewport view').filter({ hasText: /^Camera 1/ }).waitFor()
  await shotPreview.getByRole('button', { name: 'Exit preview', exact: true }).click()
  await render.getByRole('checkbox', { name: 'Save outputs to project automatically', exact: true }).check()
  await render.getByRole('button', { name: 'Render camera sequence', exact: true }).click()
  const shotTile = queue.locator('[data-frame-count="21"][data-render-state="completed"]')
  await shotTile.waitFor({ timeout: 90_000 })
  await shotTile.getByText('Completed · Saved', { exact: true }).waitFor()
  const published = await readdir(join(outputRoot, outputScope), { withFileTypes: true })
  const manifests = await Promise.all(published
    .filter(entry => entry.isDirectory() && entry.name !== 'temporary')
    .map(async entry => JSON.parse(await readFile(join(outputRoot, outputScope, entry.name, 'render.json'), 'utf8'))))
  const savedSequence = manifests.find(state => state.frameCount === 21)
  assert.ok(savedSequence, 'The completed sequence must be saved into the project')
  assert.deepEqual(savedSequence.shots.map(({ cameraName, firstFrame, lastFrame, frameCount }) => [cameraName, firstFrame, lastFrame, frameCount]), [
    ['Camera 1', 0, 10, 10],
    ['Camera 2', 10, 20, 11],
  ])
  assert.notEqual(savedSequence.frames[9].png.sha256, savedSequence.frames[10].png.sha256)
  await frameSlider.press('Home')
  for (let i = 0; i < 9; i++) await frameSlider.press('ArrowRight')
  await result.getByText('Camera 1 · Source frame 9', { exact: true }).waitFor()
  const pixels = async () => result.getByRole('img').evaluate(async image => {
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.toDataURL()
  })
  const firstShotFrame = await result.getByRole('img').getAttribute('src')
  const firstShotPixels = await pixels()
  await frameSlider.press('ArrowRight')
  await result.getByText('Camera 2 · Source frame 10', { exact: true }).waitFor()
  await page.waitForFunction(previous => {
    const image = document.querySelector('img[alt="Selected rendered frame"]')
    return image?.complete && image.src !== previous
  }, firstShotFrame)
  assert.ok(await pixels() !== firstShotPixels, 'The camera cut must change rendered pixels')
  await frameSlider.press('End')
  await result.getByText('Camera 2 · Source frame 20', { exact: true }).waitFor()
  await shotTile.locator('button[data-queue-select]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rerender…', exact: true }).click()
  await range.getByText('21 output frames', { exact: true }).waitFor()
  await renderView.getByRole('button', { name: 'Render Queue', exact: true }).click()
  await shotTile.getByRole('button', { name: 'Move 21 frames render to Trash', exact: true }).click()
  await removal.getByRole('button', { name: 'Move to Trash', exact: true }).click()
  await shotTile.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  const tree = page.getByRole('region', { name: 'Project tree', exact: true })
  await tree.getByRole('button', { name: 'output', exact: true }).click()
  await tree.getByRole('button', { name: 'Render Output', exact: true }).click()
  await tree.getByRole('button', { name: /^render-triangle · / }).click()
  await tree.getByRole('button', { name: 'Camera 1', exact: true }).click()
  await tree.getByRole('button', { name: 'Render output · 10 frames', exact: true }).dblclick()
  const outputDialog = page.getByRole('dialog', { name: 'Render output', exact: true })
  await outputDialog.getByRole('img', { name: 'Render channel Beauty', exact: true }).waitFor()
  await outputDialog.getByRole('button', { name: 'Alpha', exact: true }).click()
  await outputDialog.getByRole('img', { name: 'Render channel Alpha', exact: true }).waitFor()
  await outputDialog.getByRole('checkbox',{name:'Add Depth of Field',exact:true}).check()
  await outputDialog.getByText(/8-bit PNG copies/).waitFor()
  await outputDialog.getByRole('button', { name: 'Send to Image Editor', exact: true }).click()
  const layers = outputDialog.getByRole('region', { name: 'Texture Mode editor', exact: true }).getByRole('group', { name: 'Layer stack, bottom to top', exact: true })
  await layers.getByRole('button', { name: 'Beauty', exact: true }).waitFor()
  await layers.getByRole('button', { name: 'Alpha', exact: true }).waitFor()
  await layers.getByRole('button', { name: 'Depth of Field', exact: true }).waitFor()
  console.log('Safe Frame, camera cuts and recall, saved hierarchy, Alpha and DOF Image Editor copies verified.')

}

/** Playwright skips its default Chromium switches for a packaged executable.
 * Keep macOS tests on a mock keychain, including the relaunched test window. */
export function smokeProfileArgs(profile, platform = process.platform) {
  return [`--user-data-dir=${profile}`, ...(platform === 'darwin' ? ['--use-mock-keychain'] : [])]
}

/** Exercise the packaged executable with an isolated profile and an actual
 * portable project. An optional regression callback gets only this test's
 * application, profile and port. Cleanup also runs when the callback fails.
 */
export async function smoke(exercise) {
  await verifyRenderBridge(join(appContents, 'Resources/chorono-render'))
  const profile = await mkdtemp(join(tmpdir(), 'chorono-electron-smoke-'))
  const start = performance.now()
  const launchOptions = { executablePath, timeout: 30_000, args: smokeProfileArgs(profile),
    env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: await smokePort() } }
  let application
  let origin
  try {
    application = await electron.launch(launchOptions)
    const page = await application.firstWindow({ timeout: 30_000 })
    const errors = []
    /** Monitor both the initial renderer and any cold restart in this profile. */
    const observe = window => {
      window.on('pageerror', error => errors.push(error.message))
      window.on('crash', () => errors.push('Renderer crashed'))
    }
    if (process.argv.includes('--document-lifecycle')) exercise = ctx => exerciseDocuments(ctx, desktopOutput, resizeWindow)
    if (exercise) observe(page)
    page.setDefaultTimeout(12_000)
    assert.equal(await application.evaluate(({ app }) => app.isPackaged), true)
    assert.equal(await application.evaluate(({ app }) => app.getVersion()), JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8')).version)
    assert.equal(await realpath(await application.evaluate(({ app }) => app.getPath('userData'))), await realpath(profile))
    await page.waitForFunction(() => window.choronoDesktop === true)
    assert.equal(await page.evaluate(() => window.choronoAnalyticsEnvironment), 'test')
    assert.equal(await page.evaluate(() => typeof require), 'undefined')
    origin = new URL(page.url()).origin
    assert.equal((await fetch(origin)).status, 403)

    if (exercise) {
      const context = { application, page, profile, port: launchOptions.env.CHORONO_DESKTOP_SMOKE_PORT }
      /** Reopen the exact same isolated user data after the old server has stopped. */
      context.restart = async () => {
        await application.close()
        application = undefined
        await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }), error => error.cause?.code === 'ECONNREFUSED')
        application = await electron.launch(launchOptions)
        context.application = application
        context.page = await application.firstWindow({ timeout: 30_000 })
        observe(context.page)
        context.page.setDefaultTimeout(12_000)
        assert.equal(await realpath(await application.evaluate(({ app }) => app.getPath('userData'))), await realpath(profile))
        await context.page.waitForFunction(() => window.choronoDesktop === true)
        assert.equal(new URL(context.page.url()).origin, origin)
      }
      await exercise(context)
      assert.deepEqual(errors, [])
      return
    }

    if (process.argv.includes('--mcp')) {
      const { exerciseDesktopMCP } = await import('./mcp-smoke.mjs')
      await beginFolder({ application, page, profile }, 'Desktop MCP')
      await exerciseDesktopMCP(page, profile, desktopOutput, launchOptions.env.CHORONO_DESKTOP_SMOKE_PORT)
      return
    }

    if (process.argv.includes('--scene-wire')) {
      // New 3D viewports require a project folder. Loading the standalone
      // JSON fixture first would route the test to the project setup page.
      await beginFolder({ application, page, profile }, 'Wire checks')
      await openGraphicsCanvas(page)
      await exerciseSceneWire(application, page, profile, process.argv.includes('--screenshot'))
      return
    }
    if (process.argv.includes('--modeling-interactions')) {
      // Creating an additional viewport requires an adopted folder. Opening
      // the generic JSON fixture below would detach that project.
      await beginFolder({ application, page, profile }, 'Modeling interactions')
      await openGraphicsCanvas(page)
      const { exerciseModelingInteractions } = await import('./modeling-interactions-smoke.mjs')
      await exerciseModelingInteractions(page, {
        resize: (width, height) => resizeWindow(application, page, width, height),
        createModel: () => createNamedScene(page, 'Modeling interactions'),
        addBox: async () => { await chooseCommand(page, 'Create', 'Box'); await finishNumericPrimitive(page) },
        execute: (menu, command) => chooseCommand(page, menu, command),
        openToolWindow: async action => {
          const [child] = await Promise.all([application.waitForEvent('window'), action()])
          return child
        },
        screenshot: process.argv.includes('--screenshot') ? (name, target = page) => target.screenshot({ path: join(desktopOutput, name) }) : undefined,
      })
      return
    }
    if (process.argv.includes('--manual-rig')) {
      await exerciseManualRig(application, page, profile)
      return
    }
    if (process.argv.includes('--first-image') || process.argv.includes('--first-model')) {
      const image = process.argv.includes('--first-image')
      const path = await beginFolder({ application, page, profile }, 'First', image ? 'Image Editor' : '3D Modeling & Animation')
      const data = JSON.parse(await readFile(path, 'utf8'))
      assert.equal(data.choronoSource.start.kind, image ? 'image' : '3d')
      assert.deepEqual(data.choronoSource.documents, [data.choronoSource.start])
      await page.getByRole('region', { name: image ? 'Texture Mode editor' : '3D viewport 1', exact: true }).waitFor()
      return
    }
    const outputs = process.argv.includes('--texture-bakes') ? exerciseBakeOutputs
      : process.argv.includes('--texture-outputs') ? exerciseTextureOutputs
      : process.argv.includes('--uv-outputs') ? exerciseUvOutputs : undefined
    if (outputs) {
      await beginFolder({ application, page, profile }, 'UV outputs')
      const original = join(profile, 'saved.chorono.json')
      await saveProject(application, page, original)
      await outputs(application, page, profile, process.argv.includes('--screenshot'), original)
      return
    }
    if (process.argv.includes('--primitive-uv')) {
      await beginFolder({ application, page, profile })
      await exercisePrimitiveUv(application, page, profile, process.argv.includes('--screenshot'), true)
      return
    }
    if (process.argv.includes('--round2')) {
      await beginFolder({ application, page, profile }, '2D panel checks')
      const { exerciseRoundTwo } = await import('./round2-smoke.mjs')
      await exerciseRoundTwo(application, page, chooseCommand, process.argv.includes('--screenshot') ? desktopOutput : undefined)
      return
    }
    if (process.argv.includes('--settings')) {
      await beginFolder({ application, page, profile }, 'Settings verification')
      await exerciseDesktopSettings(page, {
        resize: (width, height) => resizeWindow(application, page, width, height),
        open: () => chooseCommand(page, 'Window', 'Settings…'),
        createModel: async () => {
          await page.getByRole('button', { name: 'New 3D viewport', exact: true }).click()
          await page.getByRole('region', { name: '3D viewport 1', exact: true }).waitFor()
        },
        openPanel: async button => {
          const [child] = await Promise.all([application.waitForEvent('window'), button.click()])
          return child
        },
        screenshot: process.argv.includes('--screenshot') ? name => page.screenshot({ path: join(desktopOutput, name) }) : undefined,
      })
      return
    }
    if (process.argv.includes('--startup-pages')) {
      await exerciseStartupPages(application, page, profile, desktopOutput, process.argv.includes('--screenshot'))
      return
    }

    if (process.argv.includes('--2d-scenes')) {
      const fixture = await exerciseProject2DScenes(application, page, profile)
      await application.close()
      application = undefined
      const reopenedProfile = join(profile, 'reopened-profile')
      await mkdir(reopenedProfile)
      application = await electron.launch({ ...launchOptions, args: smokeProfileArgs(reopenedProfile) })
      const reopened = await application.firstWindow()
      reopened.setDefaultTimeout(12_000)
      await reopenProject2DScenes(application, reopened, fixture)
      if (process.argv.includes('--screenshot')) await reopened.screenshot({ path: join(desktopOutput, 'project-2d-scenes.png') })
      await exerciseViewportMosaic(application, reopened)
      await exerciseProjectHubTools(application, reopened, fixture.destination)
      await application.close()
      application = undefined
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }))
      console.log('Project Center, viewport layouts, asset folders, desktop menus, spline exit and modifier preview verified.')
      return
    }

    await page.getByRole('button', { name: 'Open editor', exact: true }).click()
    if (process.argv.includes('--asset-library')) {
      let fixture = application
      try {
        const projectName = await exerciseFolderProject(fixture, page, profile, process.argv.includes('--screenshot'))
        await fixture.close()
        fixture = await electron.launch(launchOptions)
        await checkFolderReopen(await fixture.firstWindow({ timeout: 30_000 }), projectName, false)
      } finally {
        // The profile is disposable. Exit it after disk assertions even when
        // Chromium's recovery guard is still holding the window open.
        application = undefined
        const child = fixture.process()
        if (child.exitCode === null && child.signalCode === null) {
          const exited = once(child, 'exit')
          await fixture.evaluate(({ app }) => { setImmediate(() => app.exit(0)) }).catch(() => undefined)
          await exited
        }
      }
      return
    }
    if (process.argv.includes('--render-3d')) {
      await exerciseRenderProduction(application, page, profile)
      return
    }
    if (process.argv.includes('--simulation')) {
      const empty = join(profile, '3d-simulation.chorono.json')
      await writeFile(empty, JSON.stringify({
        formatVersion: '1.0.0', mode: '2danimation',
        composition: { id: '3D Particle Simulation', width: 1920, height: 1080, durationMs: 10000, frameRate: 60, backgroundColor: '#0b1220' },
        assets: [], layers: [], timelines: [], triggers: [], bindings: [], parameters: [], initialState: {},
      }))
      await openUvVerificationProject(page, empty)
      await chooseCommand(page, 'Help', 'Helper Docs')
      const docs = page.getByRole('complementary', { name: 'Helper Docs' })
      const search = docs.getByRole('searchbox')
      await search.fill('3d particle bake')
      await docs.getByRole('button', { name: 'Bake and render 3D particle playback', exact: true }).click()
      await docs.getByText(/^Select Bake in the Simulation Inspector/).waitFor()
      const url = new URL(await docs.getByRole('link', { name: /^Read full guide/ }).getAttribute('href'))
      assert.equal(url.pathname, '/docs/editor/3d/helpers')
      assert.equal(url.hash, '#bake-and-render-3d-particle-playback')
      await search.press('Escape')
      await docs.waitFor({ state: 'hidden' })
      await exerciseSimulationWorkspaces(application, page, profile, process.argv.includes('--screenshot'))
      await openUvVerificationProject(page, join(root, 'packages/desktop/fixtures/particle-bounce.chorono.json'))
      await exerciseModelSimulation(application, page, profile, process.argv.includes('--screenshot'))
      await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
      await application.close()
      application = undefined
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }))
      return
    }
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
    await picker.setFiles(fixture)
    const layers = page.getByRole('tree', { name: 'Timeline layer hierarchy' })
    const headline = layers.getByRole('treeitem', { name: 'Editable headline', exact: true })
    await headline.waitFor()
    if (process.argv.includes('--viewport-helpers')) {
      await exerciseViewportHelpers(application, page, profile, desktopOutput, process.argv.includes('--screenshot'))
      return
    }
    if (process.argv.includes('--texture-home')) {
      await beginFolder({ application, page, profile })
      await exerciseTextureHome(application, page, process.argv.includes('--screenshot'))
      console.log('Packaged texture library, draft protection, Apply and asset double-click verified.')
      return
    }
    if (process.argv.includes('--uvw-modifiers')) {
      const original = join(profile, 'uvw-modifier-source.chorono.json')
      await saveProject(application, page, original)
      await exerciseUvModifierAuthoring(application, page, profile, original)
      return
    }
    if (process.argv.includes('--imported-assembly')) {
      await exerciseImportedAssemblyTransform(application, page, profile)
      return
    }
    if (process.argv.includes('--uvw-tools')) {
      const original = join(profile, 'uv-tools-source.chorono.json')
      const screenshot = process.argv.includes('--screenshot')
      await saveProject(application, page, original)
      await exerciseUvTransforms(application, page, profile, screenshot, original)
      await exerciseUvProjectionFrames(application, page, profile, screenshot)
      return
    }
    if (process.argv.includes('--uvw-inspection')) {
      await exerciseUvInspectionViewport(page, process.argv.includes('--screenshot') ? desktopOutput : undefined)
      return
    }
    if (process.argv.includes('--scene-card-actions')) {
      await exerciseSceneCardActions(application, page, profile)
      return
    }
    if (process.argv.includes('--model-creation-menu')) {
      await resizeWindow(application, page, 1440, 900)
      await exerciseModelMenuRender(application, page, profile)
      return
    }
    if (process.argv.includes('--pose-driver')) {
      await exercisePoseDriver(application, page, profile, process.argv.includes('--screenshot'))
      return
    }
    if (process.argv.includes('--scene-camera')) {
      await resizeWindow(application, page, 1440, 900)
      await page.getByRole('navigation', { name: 'Editor mode', exact: true }).getByRole('button', { name: '3D Modeling & Animation', exact: true }).click()
      await createNamedScene(page, 'Camera and light pivot acceptance')
      await chooseCommand(page, 'Create', 'Box')
      await finishNumericPrimitive(page)
      const viewport = page.getByRole('region', { name: '3D viewport 1', exact: true })
      await viewport.getByRole('button', { name: 'Add 3D object', exact: true }).click()
      await page.getByRole('button', { name: 'Add camera', exact: true }).click()
      await page.getByRole('button', { name: /^perspective$/i }).click()
      const cameraCanvas = viewport.getByLabel('3D model view', { exact: true })
      for (const name of ['Move camera in view', 'Camera target']) {
        const marker = viewport.getByRole('button', { name, exact: true })
        await marker.waitFor()
        await page.waitForFunction(({ marker, canvas }) => {
          const a = marker.getBoundingClientRect(), b = canvas.getBoundingClientRect()
          return a.width > 0 && a.height > 0 && a.x >= b.x && a.y >= b.y && a.right <= b.right && a.bottom <= b.bottom
        }, { marker: await marker.elementHandle(), canvas: await cameraCanvas.elementHandle() })
      }
      await exerciseSceneCameraLights(page, viewport, process.argv.includes('--screenshot'))
      console.log('Camera lens, Safe Frame, camera and light axis moves, aim pivots, rotation, Undo/Redo, and Area coverage verified.')
      return
    }
    if (process.argv.includes('--material-graph')) {
      const screenshot = process.argv.includes('--screenshot')
      await exerciseMaterialReference(application, page, profile, screenshot)
      await exerciseTextureGraph(application, page, profile, screenshot)
      return
    }
    if (process.argv.includes('--imported-uv-texture')) {
      const original = join(profile, 'imported-uv-texture-source.chorono.json')
      await saveProject(application, page, original)
      await exerciseImportedUvTexture(application, page, profile, original)
      return
    }
    if (process.argv.includes('--texture-bindings') || process.argv.includes('--uvw-texture')) {
      const original = join(profile, 'texture-bindings-source.chorono.json')
      const screenshot = process.argv.includes('--screenshot')
      await saveProject(application, page, original)
      await exerciseUvTextureDocument(application, page, profile, screenshot, original)
      if (process.argv.includes('--texture-bindings')) {
        await exerciseTextureDocument(application, page, profile, screenshot, original)
        await exerciseTextureSurfaceUdim(application, page, profile, screenshot, original)
      }
      return
    }
    assert.equal(await page.locator('script[src*="googletagmanager.com"]').count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Allow usage analytics', exact: true }).count(), 0)
    if (process.argv.includes('--imported-skeleton-loops')) {
      await exerciseImportedSkeletonLoops(application, page, profile, process.argv.includes('--screenshot'))
      await application.close()
      application = undefined
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }))
      return
    }
    if (process.argv.includes('--skeleton-loops')) {
      await exerciseSkeletonLoops(application, page, profile, process.argv.includes('--screenshot'))
      await application.close()
      application = undefined
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }))
      return
    }
    if (process.argv.includes('--animation')) {
      await exerciseProductionDesigns(application, page, profile, process.argv.includes('--screenshot'))
      await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
      await application.close()
      application = undefined
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }))
      console.log('Packaged Animation tasks, rig previews, persisted wiring and clip editing verified.')
      return
    }
    await exerciseIntegratedVideo(application, page, profile)
    await exerciseLottie(application,page,profile)
    await exerciseDotLottie(application, page, profile, process.argv.includes('--screenshot'))
    await exerciseAfterEffects(application, page, profile, process.argv.includes('--screenshot'))
    await headline.dblclick()
    await layers.getByRole('textbox', { name: 'Rename layer' }).fill('Desktop smoke headline')
    await layers.getByRole('textbox', { name: 'Rename layer' }).press('Enter')
    const renamed = layers.getByRole('treeitem', { name: 'Desktop smoke headline', exact: true })
    await renamed.waitFor()
    await chooseCommand(page, 'Edit', 'Undo')
    await headline.waitFor()
    await chooseCommand(page, 'Edit', 'Redo')
    await renamed.waitFor()
    const row = page.locator('[data-timeline-layer="text_3"]')
    const lane = row.locator('..')
    assert.equal(Math.round((await row.boundingBox()).height), 32)
    assert.ok(await row.locator('[data-key-range]').count())
    const key = row.getByRole('button', { name: 'Keyframe at 950 milliseconds', exact: true })
    await key.click()
    assert.equal(await key.getAttribute('aria-pressed'), 'true')
    assert.equal(await row.locator('[data-key-shape="rectangle"]').count(), 1)
    const end = row.getByRole('button', { name: 'Scale transform.y end', exact: true })
    await end.press('ArrowRight')
    await row.getByRole('button', { name: 'Keyframe at 958 milliseconds', exact: true }).waitFor()
    await row.getByRole('button', { name: 'Keyframe at 900 milliseconds', exact: true }).waitFor()
    await chooseCommand(page, 'Edit', 'Undo')
    await key.waitFor()
    const firstKeyControl = row.getByRole('button', { name: 'Keyframe at 150 milliseconds', exact: true })
    const [grip, firstKey, lastKey] = await Promise.all([end.boundingBox(), firstKeyControl.boundingBox(), key.boundingBox()])
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - (lastKey.x - firstKey.x) / 4, y, { steps: 6 })
    await row.getByText('75%', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await key.waitFor()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - (lastKey.x - firstKey.x) / 4, y, { steps: 6 })
    await page.mouse.up()
    await row.getByRole('button', { name: /^Keyframe at 7(?:4[5-9]|5[0-5]) milliseconds$/ }).waitFor()
    await firstKeyControl.waitFor()
    await chooseCommand(page, 'Edit', 'Undo')
    await key.waitFor()
    await row.getByRole('button', { name: 'Expand properties of Desktop smoke headline' }).click()
    const opacity = page.getByRole('group', { name: 'layers.text_3.opacity keyframes', exact: true })
    await opacity.locator('..').getByRole('button', { name: 'Scale opacity start', exact: true }).press('ArrowRight')
    await opacity.getByRole('button', { name: 'Keyframe at 931 milliseconds', exact: true }).waitFor()
    await opacity.getByRole('button', { name: 'Keyframe at 4000 milliseconds', exact: true }).waitFor()
    await chooseCommand(page, 'Edit', 'Undo')
    await row.getByRole('button', { name: 'Collapse properties of Desktop smoke headline' }).click()
    await renamed.click()
    const motionPath = page.getByTestId('motion-path-preview')
    await motionPath.waitFor()
    await page.getByTitle('View / fit options').click()
    await page.getByRole('button', { name: 'Hide motion path', exact: true }).click()
    await motionPath.waitFor({ state: 'hidden' })
    await page.getByTitle('View / fit options').click()
    await page.getByRole('button', { name: 'Show motion path', exact: true }).click()
    await motionPath.waitFor()
    if (process.argv.includes('--screenshot')) await page.screenshot({ path: join(root, 'build/desktop/key-groups-motion-smoke.png') })
    await row.getByRole('combobox', { name: 'Add animation to Desktop smoke headline' }).selectOption('transform.rotationDeg')
    assert.equal(Math.round((await lane.boundingBox()).height), 32)
    await chooseCommand(page, 'Edit', 'Undo')
    const sourceRow = layers.getByRole('treeitem', { name: 'Workflow caption', exact: true })
    await sourceRow.dragTo(renamed, { targetPosition: { x: 25, y: 3 } })
    assert.deepEqual(await layers.getByRole('treeitem').evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')).slice(0, 5)),
      ['Motion card', 'Chorono label', 'Workflow caption', 'Desktop smoke headline', 'Motion dot 1'])
    await chooseCommand(page, 'Edit', 'Undo')
    const screenshot = process.argv.includes('--screenshot')
    await exerciseDesktopChrome(application, page, screenshot)
    await exercisePanelWindows(application, page, screenshot)
    await chooseCommand(page, 'File', 'Save as Folder Project…')
    await finishSetup({ application, page, profile }, 'Integrated modes', 'Save Project Copy')
    await exerciseModes(application, page, profile, screenshot)
    await exerciseProductionDesigns(application, page, profile, screenshot)
    await exerciseMaterialReference(application, page, profile, screenshot)
    await exerciseTextureGraph(application, page, profile, screenshot)
    await exerciseMaskAndNormal(application, page, profile, screenshot)
    await exerciseProceduralMaps(application, page, profile, screenshot)
    await exerciseMaterialPresets(application, page, profile, screenshot)
    await exercisePrimitiveUv(application, page, profile, screenshot)
    // Reopening a portable scene releases its previous folder association.
    await chooseCommand(page, 'File', 'Save as Folder Project…')
    await finishSetup({ application, page, profile }, 'Reopened masks', 'Save Project Copy')
    await exerciseImportedUv(application, page, profile, screenshot)
    await exerciseUvProjection(application, page, profile, screenshot)
    await exerciseAngularUvProjection(application, page, profile, screenshot)
    await exerciseUvSeams(application, page, profile, screenshot)
    await exerciseUvProjectionFrames(application, page, profile, screenshot)
    await exerciseUvLscm(application, page, profile, screenshot)
    await exerciseImportedUvLscm(application, page, profile, screenshot)
    await exerciseUvLiveUnwrap(application, page, profile, screenshot)
    const output = await saveProject(application, page, join(profile, 'saved.chorono.json'))
    assert.ok(output.layers.some(layer => layer.name === 'Desktop smoke headline'))
    assert.equal(output.layers.some(layer => layer.type === 'model3d'), false)
    assert.deepEqual(output.projectModelScenes.map(model => model.model3d.modeling?.objects[0]?.name), ['Box', 'Sphere'],
      'Unexpected saved models: ' + output.projectModelScenes.map(model => model.name).join(', '))
    const boxModeling = output.projectModelScenes[0].model3d.modeling
    const [faceSlot] = Object.values(boxModeling.objects[0].faceSlots)
    assert.equal(boxModeling.materials[boxModeling.objects[0].materialSlots[faceSlot]].name, 'Face Material 1')
    const authored = output.projectModelScenes[0].model3d.sceneObjects.objects
    assert.equal(authored.find(object => object.kind === 'camera').aim, 'free')
    const areaCoverage = authored.find(object => object.lightType === 'area').area
    assert.equal(areaCoverage.spread, 68)
    assert.ok(Math.abs(areaCoverage.width - 1.4) < .001 && Math.abs(areaCoverage.range - 3.75) < .001)

    if (screenshot) {
      await page.screenshot({ path: join(root, 'build/desktop/editor-smoke.png') })
    }
    await exerciseUvJoining(application, page, profile, screenshot, join(profile, 'saved.chorono.json'))
    await exerciseUvTransforms(application, page, profile, screenshot, join(profile, 'saved.chorono.json'))
    await exerciseUvQuality(application, page, profile, screenshot, join(profile, 'saved.chorono.json'))
    await exerciseUvBrush(application, page, profile, screenshot, join(profile, 'saved.chorono.json'))
    await exerciseUvPack(application, page, profile, screenshot, join(profile, 'saved.chorono.json'))
    await exerciseUvPack(application, page, profile, screenshot, join(profile, 'saved.chorono.json'), true)
    await exerciseUvOutputs(application, page, profile, screenshot, join(profile, 'saved.chorono.json'))
    await page.getByRole('status', { name: 'Local recovery' }).filter({ hasText: 'Saved locally' }).waitFor()
    await application.close()
    application = undefined
    await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }))

    application = await electron.launch(launchOptions)
    const restored = await application.firstWindow({ timeout: 30_000 })
    await restored.getByRole('button', { name: 'Resume last session', exact: true }).click()
    await restored.getByRole('tree', { name: 'Timeline layer hierarchy' }).getByRole('treeitem', { name: 'Desktop smoke headline', exact: true }).waitFor()
    const projectName = await exerciseFolderProject(application, restored, profile, screenshot)
    await application.close()
    application = await electron.launch(launchOptions)
    const reopened = await application.firstWindow({ timeout: 30_000 })
    await checkFolderReopen(reopened, projectName, screenshot)
    console.log(`Packaged editor edited, saved and recovered a portable project in ${Math.round(performance.now() - start)} ms.`)
  } catch (error) {
    // Capture only the disposable test profile when screenshots are requested.
    if (process.argv.includes('--screenshot')) {
      await application?.windows()[0]?.screenshot({ path: join(desktopOutput, 'smoke-failure.png'), timeout: 4000 }).catch(() => {})
    }
    // Preserve the failure when a packaged process stalls during cleanup.
    console.error(error)
    throw error
  } finally {
    // The isolated Electron process may remain on a native sheet after a failed assertion.
    const child = application?.process()
    const cleanup = setTimeout(() => child?.kill('SIGTERM'), 8_000).unref()
    try { await application?.close() }
    finally {
      clearTimeout(cleanup)
      await rm(profile, { recursive: true, force: true })
    }
    if (exercise && origin) {
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }), error => error.cause?.code === 'ECONNREFUSED')
    }
  }
  await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(2000) }))
  console.log('The packaged loopback service stopped with the editor.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await smoke()
