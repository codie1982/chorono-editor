import { flushSync } from 'react-dom'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { assert, canvas, click, client, current, equal, fixture, frames, key, pointer, reset } from './splineHarness'

/** Exercise the viewport gestures and dock in a private, transformed grid.
 * The center-to-center probes and quartic displacement values are calculated
 * from the grid dimensions, independently of the selection and weight code. */
export async function checkMeshSelection(): Promise<string> {
  await reset()
  const mesh = newStructuredGridMesh2DLayer()
  mesh.id = 'mesh-selection-qa'
  mesh.mesh2d = new StructuredGridMesh2DGenerator().generate({ width: 80, height: 120, columns: 4, rows: 3 })
  mesh.transform = { ...mesh.transform, x: 180, y: 140, rotationDeg: 18, scaleX: 1.4, scaleY: .75, anchorX: 0, anchorY: 0 }
  const source = { ...fixture(), layers: [mesh], timelines: [] }
  flushSync(() => {
    current().editor.resetScene(source)
    current().select(mesh.id)
    current().setTool('select')
  })
  await frames()
  const before = current().editor.getScene()
  const matrix = resolveLayerWorldMatrix(mesh, before)
  const toClient = (x: number, y: number) => client(matrix.applyToPoint({ x, y }))
  const pick = async (x: number, y: number, modifiers: Partial<PointerEventInit> = {}) => {
    const position = toClient(x, y)
    pointer(canvas(), 'pointerdown', position, modifiers)
    pointer(window, 'pointerup', position, modifiers)
    await frames()
  }
  const requireSelection = (mode: string, count: number) => {
    const summary = document.querySelector('[aria-label="Mesh component summary"]')?.textContent
    assert(summary?.includes(`${mode} selection · ${count} selected`), `Expected ${count} selected ${mode} components, got ${summary}`)
  }
  const hasWarning = (message: string) => Array.from(document.querySelectorAll('[role="status"]')).some(node => node.textContent?.includes(message))

  await click('Mesh edge mode')
  await pick(0, 60)
  await pick(80, 60, { shiftKey: true })
  requireSelection('Edge', 5)
  key('Escape'); await frames()
  await pick(10, 40)
  await pick(70, 40, { shiftKey: true })
  requireSelection('Edge', 4)
  key('Escape'); await frames()
  await pick(30, 40)
  await pick(40, 60, { shiftKey: true })
  requireSelection('Edge', 1)
  assert(hasWarning('No Ring or Loop connects those edges.'), 'The invalid Auto edge route was not reported')
  await pick(40, 60, { metaKey: true })
  requireSelection('Edge', 2)
  assert(!hasWarning('No Ring or Loop connects those edges.'), 'Individual picking left a stale route warning')
  key('Escape'); await frames()
  await pick(30, 40)
  const split = document.querySelector<HTMLInputElement>('input[aria-label="Split position (%)"]')
  assert(split, 'The selected edge lost the Split form')
  flushSync(() => {
    split.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(split, '25')
    split.dispatchEvent(new Event('input', { bubbles: true }))
  })
  flushSync(() => split.blur())
  await frames()
  assert(split.value === '25', 'The Split form did not commit its percentage')
  const quickSplit = document.querySelector<HTMLButtonElement>('[aria-label="Mesh viewport tools"] [aria-label="Split Edge"]')
  assert(quickSplit && !quickSplit.disabled, 'The viewport Split action did not accept the selected edge')
  flushSync(() => quickSplit.click())
  await frames()
  const geometry = () => current().editor.getScene().layers[0].mesh2d!.geometry
  const sourceIds = new Set(mesh.mesh2d.geometry.topology.vertexIds)
  const newIndex = geometry().topology.vertexIds.findIndex(id => !sourceIds.has(id))
  equal(geometry().positions.slice(newIndex * 2, newIndex * 2 + 2), [25, 40], 'Quick Split did not use the dock percentage')
  await click('Undo')
  equal(current().editor.getScene(), before, 'Quick Split did not undo to the exact source')

  await click('Mesh face mode')
  await pick(10, 20)
  await pick(70, 20, { shiftKey: true })
  requireSelection('Face', 4)
  key('Escape'); await frames()
  await pick(10, 20)
  await pick(30, 60, { shiftKey: true })
  requireSelection('Face', 1)
  assert(hasWarning('No quad strip connects those faces.'), 'The invalid Face strip was not reported')
  equal(current().editor.getScene(), before, 'Selection wrote the document')

  await click('Mesh vertex mode')
  await click('Soft Selection')
  await pick(0, 0)
  assert(document.querySelector('[aria-label^="Soft Selection falls to zero"] polyline'), 'No visible Soft Selection curve')
  assert(document.querySelector('[data-mesh-soft-weight]'), 'The neighbor has no weighted viewport marker')
  const start = toClient(0, 0)
  const checkWeighted = (deltaY: number) => {
    // At R=40, the vertex at d=20 has (1−.5²)²=.5625 and d=40 has zero influence.
    const expected = [0, deltaY, 20, deltaY * .5625, 40, 0]
    const actual = geometry().positions.slice(0, 6)
    assert(actual.every((value, index) => Math.abs(value - expected[index]) < 1e-5),
      `Expected frozen weighted drag ${expected}, got ${actual}`)
  }
  pointer(canvas(), 'pointerdown', start)
  pointer(window, 'pointermove', toClient(0, -8)); await frames(); checkWeighted(-8)
  pointer(window, 'pointermove', toClient(0, -16)); await frames(); checkWeighted(-16)
  pointer(window, 'pointercancel', toClient(0, -16)); await frames()
  equal(current().editor.getScene(), before, 'Cancel did not restore the weighted preview')
  assert(!current().editor.canUndo, 'Selection and canceled drag wrote Undo history')
  pointer(canvas(), 'pointerdown', start)
  pointer(window, 'pointermove', toClient(0, -16)); await frames()
  pointer(window, 'pointerup', toClient(0, -16)); await frames()
  checkWeighted(-16)
  equal(geometry().uvs, mesh.mesh2d.geometry.uvs, 'Soft Selection changed the texture coordinates')
  equal(geometry().topology, mesh.mesh2d.geometry.topology, 'Soft Selection changed stable topology')
  await click('Undo')
  equal(current().editor.getScene(), before, 'Weighted drag did not undo in one step')
  await reset()
  return 'Mesh selection: 5-edge Ring, 4-edge Loop and 4-Face strip, invalid route stops, Quick Split 25%, affine frozen Soft Selection drag, cancellation and exact Undo'
}
