import { flushSync } from 'react-dom'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { assert, canvas, click, client, current, equal, fixture, frames, key, pointer, raster } from './splineHarness'

/** Validate native Vertex actions on a disposable grid. Use known grid spacing
 * and affine UVs as independent oracles for the source command and final PNG. */
export async function checkMeshVertexTools(): Promise<string> {
  const layer = newStructuredGridMesh2DLayer()
  layer.mesh2d = new StructuredGridMesh2DGenerator().generate({ width: 160, height: 120, columns: 4, rows: 3 })
  layer.transform = { ...layer.transform, x: 150, y: 120, anchorX: 0, anchorY: 0 }
  const scene = { ...fixture(), layers: [layer], timelines: [] }
  flushSync(() => { current().editor.resetScene(scene); current().select(layer.id); current().setTool('select') })
  await frames()
  const original = structuredClone(current().editor.getScene())
  const initial = original.layers[0].mesh2d!.geometry
  const ids = initial.topology.vertexIds
  const geometry = () => current().editor.getScene().layers[0].mesh2d!.geometry
  const screen = (index: number) => {
    const matrix = resolveLayerWorldMatrix(original.layers[0], original)
    return client(matrix.applyToPoint({ x: initial.positions[index * 2], y: initial.positions[index * 2 + 1] }))
  }
  const pick = async (index: number, metaKey = false) => {
    const position = screen(index)
    pointer(canvas(), 'pointerdown', position, { metaKey })
    pointer(window, 'pointerup', position, { metaKey })
    await frames()
  }
  const panel = '[aria-label="Mesh topology tools"]'
  const quick = '[aria-label="Mesh viewport tools"]'
  const button = (scope: string, label: string) => {
    const control = document.querySelector<HTMLButtonElement>(`${scope} button[aria-label="${label}"]`)
    assert(control, `Missing ${label} in ${scope}`)
    return control
  }
  const setValue = async (label: string, value: number) => {
    const input = document.querySelector<HTMLInputElement>(`${panel} input[aria-label="${label}"]`)
    assert(input, `Missing ${label} input`)
    input.focus()
    flushSync(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, String(value))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    flushSync(() => input.blur())
    await frames()
  }
  const checkVertex = (id: string, x: number, y: number) => {
    const mesh = geometry(), offset = 2 * mesh.topology.vertexIds.indexOf(id)
    assert(offset >= 0, `Missing vertex ${id}`)
    assert(Math.abs(mesh.positions[offset] - x) < 1e-8 && Math.abs(mesh.positions[offset + 1] - y) < 1e-8,
      `Incorrect position for ${id}`)
    assert(Math.abs(mesh.uvs[offset] - x / 160) < 1e-8 && Math.abs(mesh.uvs[offset + 1] - y / 120) < 1e-8,
      `Incorrect UV for ${id}`)
  }
  const undo = async (name: string) => {
    await click('Undo')
    equal(current().editor.getScene(), original, `${name} was not one exact Undo`)
  }

  await click('Mesh vertex mode')
  await pick(6)
  for (const label of ['Extrude', 'Chamfer']) {
    for (const scope of [panel, quick]) {
      const control = button(scope, label)
      assert(control.disabled && control.getAttribute('aria-description')?.includes('boundary vertex'),
        `${label} did not identify the interior selection`)
    }
  }
  const interior = screen(6)
  flushSync(() => canvas().dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, clientX: interior.x, clientY: interior.y,
  })))
  await frames()
  for (const label of ['Extrude', 'Chamfer']) {
    const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find(node => node.textContent?.includes(label))
    assert(item?.getAttribute('aria-disabled') === 'true', `Context ${label} accepted an interior vertex`)
  }
  key('Escape')
  await frames()

  await pick(0)
  await pick(1, true)
  await pick(18, true)
  await pick(19, true)
  await click('Weld')
  await setValue('Weld radius (px)', 41)
  await click('Apply Weld')
  assert(geometry().topology.vertexIds.length === 18, 'Weld did not merge the two nearby groups')
  checkVertex(ids[0], 20, 0)
  checkVertex(ids[18], 140, 120)
  await undo('Weld')

  await click('Target Weld')
  await pick(0)
  pointer(canvas(), 'pointermove', screen(1), { buttons: 0 })
  await frames()
  assert(document.querySelector('[aria-label="Target Weld guide"] line[stroke-dasharray]'), 'Target Weld omitted the pick guide')
  key('Escape')
  await frames()
  assert(!document.querySelector('[aria-label="Target Weld guide"]'), 'Escape left the Target Weld guide')
  equal(current().editor.getScene(), original, 'Cancelling Target Weld changed the scene')
  await click('Target Weld')
  await pick(0)
  await pick(1)
  assert(!geometry().topology.vertexIds.includes(ids[0]), 'Target Weld retained the moving vertex')
  checkVertex(ids[1], 40, 0)
  await undo('Target Weld')

  const beforePixels = await raster()
  await pick(0)
  await click('Extrude')
  await setValue('Extrude distance (px)', 10)
  flushSync(() => button(quick, 'Extrude').click())
  await frames()
  const tip = geometry().topology.vertexIds.filter(id => !ids.includes(id))
  assert(tip.length === 1, 'Extrude did not create a single tip')
  checkVertex(tip[0], -10 * Math.SQRT1_2, -10 * Math.SQRT1_2)
  assert((await raster()).some((channel, index) => channel !== beforePixels[index]), 'Extrude did not change the final PNG')
  await undo('Extrude')

  await pick(0)
  await click('Chamfer')
  await setValue('Chamfer distance (px)', 10)
  await click('Apply Chamfer')
  assert(!geometry().topology.vertexIds.includes(ids[0]), 'Chamfer retained the uncut vertex')
  const cut = geometry().topology.vertexIds.filter(id => !ids.includes(id))
  assert(cut.length === 3, 'Chamfer did not split both sides and their diagonal')
  for (const id of cut) {
    const offset = 2 * geometry().topology.vertexIds.indexOf(id)
    const x = geometry().positions[offset]
    checkVertex(id, x, 10 - x)
  }
  assert((await raster()).some((channel, index) => channel !== beforePixels[index]), 'Chamfer did not change the final PNG')
  const edited = structuredClone(current().editor.getScene())
  equal(parseSceneJson(JSON.stringify(edited)).layers[0].mesh2d!.geometry, geometry(), 'Portable load changed the Chamfer result')
  await undo('Chamfer')
  await click('Redo')
  equal(current().editor.getScene(), edited, 'Chamfer redo changed the prepared result')
  await click('Mesh edge mode')
  assert(!document.querySelector(`${panel} button[aria-label="Weld"], ${quick} button[aria-label="Target Weld"]`),
    'Vertex tools leaked into Edge mode')
  return 'Mesh Vertex tools share boundary admission; grouped Weld, Target Weld guide/cancel, Extrude and Chamfer preserve native IDs, UV, raster and Undo/Redo'
}
