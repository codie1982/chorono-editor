import { flushSync } from 'react-dom'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { MeshComponentSelection } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import { Mesh2DTopologyHasher } from '@/lib/geometry/mesh2d/Mesh2DTopologyHasher'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { makeBakeModifierStackCmd } from '@/lib/editor/modifiers/commands'
import { current, reset, fixture, frames, click, key, canvas, client, pointer, assert, equal, raster } from './splineHarness'

/** Actual panel/viewport/keyboard/transaction acceptance for logical quad faces.
 * Uses a private Mesh, native history and portable loader; never a user scene. */
export async function checkMeshFaceEditing(keepScene = false): Promise<string> {
  await checkMeshTriangleFlip()
  await reset()
  const mesh = newStructuredGridMesh2DLayer(); mesh.id = 'face-qa'
  mesh.mesh2d = new StructuredGridMesh2DGenerator().generate({ width: 240, height: 160, columns: 4, rows: 3 })
  mesh.transform = { ...mesh.transform, x: 150, y: 120, rotationDeg: 8, anchorX: 0, anchorY: 0 }
  const texture = document.createElement('canvas')
  texture.width = texture.height = 32
  const paint = texture.getContext('2d')!
  paint.fillStyle = '#39b574'
  paint.fillRect(0, 0, 16, 32)
  paint.fillStyle = '#8b4dad'
  paint.fillRect(16, 0, 16, 32)
  const url = texture.toDataURL()
  mesh.mesh2d = { ...mesh.mesh2d, appearance: { schemaVersion: 1, kind: 'texture', sampling: 'nearest', textureAssetId: 'grid-texture' } }
  const source = { ...fixture(), layers: [mesh], timelines: [], assets: [
    { id: 'grid-texture', type: 'image' as const, name: 'Grid UV check', url, width: 32, height: 32 },
  ] }
  flushSync(() => { current().editor.resetScene(source); current().select(mesh.id); current().setTool('select') }); await frames()
  const layer = () => current().editor.getScene().layers[0]
  const model = () => new MeshComponentSelection(layer().mesh2d!.geometry, resolveLayerWorldMatrix(layer(), current().editor.getScene()))
  assert(document.querySelector('[aria-label="Mesh face mode"]'), 'Face entry is missing outside Edit')
  assert(!current().geometryEdit.active, 'Selecting Mesh automatically entered Edit')
  const before = structuredClone(current().editor.getScene())
  const vertexMode = document.querySelector<HTMLButtonElement>('[aria-label="Mesh vertex mode"]')
  assert(vertexMode && vertexMode.querySelector('svg') && !vertexMode.textContent?.trim(), 'Mesh Vertex is missing its icon-only action')
  assert(vertexMode.getAttribute('aria-keyshortcuts') === '1', 'Mesh Vertex lost its keyboard shortcut')
  flushSync(() => vertexMode.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })))
  await frames()
  assert(Array.from(document.querySelectorAll('[role="tooltip"]')).some(hint => hint.textContent?.includes('Mesh vertex mode')), 'Mesh Vertex hover help is missing')
  flushSync(() => vertexMode.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' })))
  await click('Mesh vertex mode')
  assert(document.querySelector('[aria-label="Viewport geometry edit mode"]')?.textContent?.includes('MESH EDIT · Vertex'), 'Mesh viewport uses the wrong component name')
  const summary = () => document.querySelector('[aria-label="Mesh component summary"]')?.textContent
  const pick = async (point: { x: number; y: number }, shiftKey = false) => {
    const pos = client(point)
    pointer(canvas(), 'pointerdown', pos, { shiftKey })
    pointer(window, 'pointerup', pos, { shiftKey })
    await frames()
  }
  const edgeMidpoint = (a: number, b: number) => {
    const points = model().points
    return { x: (points[a].x + points[b].x) / 2, y: (points[a].y + points[b].y) / 2 }
  }
  await click('Soft Selection')
  assert(document.querySelector('[aria-label^="Soft Selection falls to zero"] polyline'), 'Soft Selection curve is missing')
  assert(document.querySelector('[aria-label="Soft Selection Pinch"]') && document.querySelector('[aria-label="Soft Selection Bubble"]'),
    'Soft Selection curve controls are missing')
  await click('Soft Selection')
  key('4'); await frames()
  await pick(edgeMidpoint(0, 1))
  const selectedBorder = document.querySelector('[data-mesh-selected-edges]')?.getAttribute('d')
  assert(selectedBorder?.match(/M/g)?.length === 14 && summary()?.includes('Border selection · 1 selected'),
    'Border picking did not select the outer loop')
  key('5'); await frames()
  await pick(edgeMidpoint(0, 6))
  assert(summary()?.includes('Object selection · 1 selected'), 'Object mode missed the mesh')
  await click('Mesh face mode')
  assert(current().geometryEdit.active && current().geometryEdit.mode === 'face', 'Panel Face did not enter the correct level')
  equal(current().editor.getScene(), before, 'Entering Face changed source')
  assert(model().faces.length === 12 && model().edges.length === 31, '4x3 Grid did not expose 12 quad faces / 31 logical edges')
  assert(document.querySelector('[data-mesh-vertices]')?.getAttribute('d'), 'Vertex markers are missing in Face')
  const first = model().faces[0], selectedIds = new Set(model().vertices('face', [first.id]))
  const center = first.vertices.reduce((p, i) => ({ x: p.x + model().points[i].x / 4, y: p.y + model().points[i].y / 4 }), { x: 0, y: 0 })
  const start = client(center), end = { x: start.x + 2, y: start.y + 1 }
  pointer(canvas(), 'pointerdown', start, { shiftKey: true }); pointer(window, 'pointerup', start, { shiftKey: true }); await frames()
  equal(current().editor.getScene(), before, 'Face pick wrote source/history')
  assert(!current().editor.canUndo, 'Face selection created Undo')
  assert(document.querySelector('[data-mesh-selected-faces]')?.getAttribute('fill') === '#ef4444', 'Selected face lacks red fill')
  assert(document.querySelector('[aria-label="Mesh component summary"]')?.textContent?.includes('Face selection · 1 selected'), 'Panel selection count did not follow the viewport')
  await click('Add Mesh modifiers')
  const scopedMenu = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'))
  assert(scopedMenu.length === 1 && scopedMenu[0].textContent?.trim() === 'Smooth', 'Face modifier menu offered a mesh-wide operation')
  flushSync(() => scopedMenu[0].click()); await frames()
  const smoothed = layer().mesh2d!.geometry, original = before.layers[0].mesh2d!.geometry
  assert(current().geometryEdit.mode === 'face' && smoothed.topology.topologyHash === original.topology.topologyHash,
    'Scoped Smooth changed Face mode or topology')
  assert(Math.abs(smoothed.positions[0] - 7.5) < 1e-10 && Math.abs(smoothed.positions[1] - 20 / 3) < 1e-10,
    'The selected Smooth corner did not move by one quarter of its boundary-neighbor mean')
  smoothed.topology.vertexIds.forEach((id, index) => {
    if (!selectedIds.has(id)) equal(smoothed.positions.slice(index * 2, index * 2 + 2), original.positions.slice(index * 2, index * 2 + 2),
      'Scoped Smooth moved an unselected vertex')
  })
  equal(smoothed.uvs, original.uvs, 'Scoped Smooth changed UVs')
  await click('Undo'); equal(current().editor.getScene(), before, 'Scoped Smooth was not one Undo')
  flushSync(() => canvas().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
    clientX: canvas().getBoundingClientRect().left + 10, clientY: canvas().getBoundingClientRect().top + 10 }))); await frames()
  const menu = document.querySelector('[role="menu"]')?.textContent
  assert(menu?.includes('Edit Mesh Face') && menu.includes('Delete Face') && !menu.includes('Group'), 'Mesh context menu escaped to root layer actions')
  key('Escape'); await frames(); assert(current().geometryEdit.active, 'Closing Mesh menu exited Edit')
  key('2'); await frames()
  const edge = model().edges[0], a = model().points[edge.a], b = model().points[edge.b]
  const edgePoint = client({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  pointer(canvas(), 'pointerdown', edgePoint, { shiftKey: true }); pointer(window, 'pointerup', edgePoint, { shiftKey: true }); await frames()
  assert(document.querySelector('[data-mesh-selected-edges]')?.getAttribute('stroke') === '#ef4444', 'Selected Mesh edge is not red')
  assert(document.querySelector('[data-mesh-vertices]')?.getAttribute('d'), 'Mesh vertices disappeared in Edge mode')
  key('3'); await frames()
  const ghost = document.querySelector('[data-edit-ghost]')?.getAttribute('d')
  pointer(canvas(), 'pointerdown', start); pointer(window, 'pointermove', end); await frames(); pointer(window, 'pointerup', end); await frames()
  const edited = structuredClone(current().editor.getScene()), geometry = layer().mesh2d!.geometry
  geometry.topology.vertexIds.forEach((id, i) => {
    const changed = geometry.positions[i * 2] !== before.layers[0].mesh2d!.geometry.positions[i * 2] || geometry.positions[i * 2 + 1] !== before.layers[0].mesh2d!.geometry.positions[i * 2 + 1]
    assert(changed === selectedIds.has(id), 'Face drag changed the wrong vertices')
  })
  equal(layer().transform, before.layers[0].transform, 'Face movement changed real layer TRS')
  equal(geometry.uvs, before.layers[0].mesh2d!.geometry.uvs, 'Face movement changed UVs')
  assert(layer().modifierStack?.modifiers.filter(r => r.type === 'meshTransform').length === 1, 'Face movement did not use one Edit Mesh')
  await click('Undo'); equal(current().editor.getScene(), before, 'Face movement is not one Undo')
  await click('Redo'); equal(current().editor.getScene(), edited, 'Face Redo differs')
  assert(document.querySelector('[data-edit-ghost]')?.getAttribute('d') === ghost, 'Face edit reset the session ghost')
  const editPixels = await raster()
  key('a', { metaKey: true }); await frames()
  assert(document.querySelector('[aria-label="Mesh component summary"]')?.textContent?.includes('Face selection · 12 selected'), 'Ctrl/Cmd+A did not select faces')
  assert(current().selected === mesh.id, 'Face Select All escaped to root layers')
  key('Escape'); await frames(); assert(current().geometryEdit.active, 'Escape with selected faces exited Edit instead of clearing')
  key('Escape'); await frames(); assert(!current().geometryEdit.active, 'Second Escape did not leave Mesh Edit')
  const layerPixels = await raster()
  assert(editPixels.every((v, i) => v === layerPixels[i]), 'Mesh Edit overlays leaked into final PNG')
  const loaded = parseSceneJson(JSON.stringify(current().editor.getScene()), true)
  assert(new MeshComponentSelection(loaded.layers[0].mesh2d!.geometry, resolveLayerWorldMatrix(loaded.layers[0], loaded)).faces.length === 12, 'Portable lost quad faces')
  const baked = makeBakeModifierStackCmd(current().editor.getScene(), mesh.id).execute(current().editor.getScene())
  assert(!baked.layers[0].modifierStack && baked.layers[0].mesh2d!.geometry.topology.quadIndices?.length === 48, 'Bake lost logical cells')
  key('3')
  await frames()
  const toggleAt = async (x: number, y: number) => {
    const p = client({ x, y })
    pointer(canvas(), 'pointerdown', p, { metaKey: true })
    pointer(window, 'pointerup', p, { metaKey: true })
    await frames()
  }
  const hole = model().faces[5].vertices
  const middle = hole.reduce(
    (sum, id) => ({ x: sum.x + model().points[id].x / 4, y: sum.y + model().points[id].y / 4 }),
    { x: 0, y: 0 },
  )
  await toggleAt(middle.x, middle.y)
  const deleteFace = document.querySelector<HTMLButtonElement>('[aria-label="Delete Face"]')
  assert(deleteFace?.querySelector('svg') && !deleteFace.textContent?.trim() && !deleteFace.disabled, 'Selected face is missing its enabled icon-only Delete action')
  await click('Delete Face')
  await click('Apply Delete Face')
  assert(model().faces.length === 11, 'Delete Face left the center cell')
  const pixelAt = (pixels: Uint8ClampedArray, x: number, y: number) => {
    const index = (Math.floor(y) * source.composition.width + Math.floor(x)) * 4
    return Array.from(pixels.slice(index, index + 3))
  }
  // Sample inside one triangle, clear of the antialiased render diagonal.
  const interior = hole.slice(0, 3).map((index) => model().points[index])
  const sampleX = interior.reduce((sum, point) => sum + point.x / 3, 0)
  const sampleY = interior.reduce((sum, point) => sum + point.y / 3, 0)
  const texel = pixelAt(layerPixels, sampleX, sampleY)
  assert(
    Math.abs(texel[0] - 57) < 3 && Math.abs(texel[1] - 181) < 3 && Math.abs(texel[2] - 116) < 3,
    'Export did not sample the green half of the grid texture: ' + texel,
  )
  const materialSample = canvas().getContext('2d')!.getImageData(Math.floor(sampleX), Math.floor(sampleY), 1, 1).data
  // This face is deleted in the live viewport, even while the first export
  // still owns the pre-deletion texture sampled above.
  assert(Math.abs(materialSample[1] - texel[1]) > 20, 'Viewport still shows deleted material')
  const holePixels = await raster()
  assert(
    pixelAt(holePixels, sampleX, sampleY).some((v, i) => v !== texel[i]),
    'Deleted face still shows the texture',
  )
  const holeScene = current().editor.getScene()
  const adjacentFaces = model().faces.filter(face => face.vertices.filter(index => hole.includes(index)).length === 2)
  assert(adjacentFaces.length === 4, 'The interior hole must have four surrounding quads')
  for (const [index, face] of Array.from(adjacentFaces.entries())) {
    const center = face.vertices.reduce((sum, id) => ({ x: sum.x + model().points[id].x / 4, y: sum.y + model().points[id].y / 4 }), { x: 0, y: 0 })
    await toggleAt(center.x, center.y)
    if (index === 0) {
      const fill = document.querySelector<HTMLButtonElement>('[data-panel="geometry-edit"] [aria-label="Fill"]')
      assert(fill?.disabled, 'Face Fill accepted a partial hole boundary')
    }
  }
  await click('Fill')
  await click('Apply Fill')
  assert(model().faces.length === 12, 'Face Fill missed the completely surrounded hole')
  await click('Undo')
  equal(current().editor.getScene(), holeScene, 'Face Fill was not one Undo')
  key('4')
  await frames()
  await pick(edgeMidpoint(0, 1))
  assert(document.querySelector<HTMLButtonElement>('[data-panel="geometry-edit"] [aria-label="Fill"]')?.disabled,
    'Border Fill accepted the exterior boundary')
  await pick(edgeMidpoint(hole[0], hole[1]))
  assert(document.querySelector('[data-mesh-selected-edges]')?.getAttribute('d')?.match(/M/g)?.length === 4,
    'Border picking did not select the inner loop')
  await click('Fill')
  await click('Apply Fill')
  assert(model().faces.length === 12, 'Border Fill missed the inner loop')
  await click('Undo')
  equal(current().editor.getScene(), holeScene, 'Border Fill was not one Undo')
  key('2')
  await frames()
  for (let i = 0; i < 4; i++) {
    const a = model().points[hole[i]],
      b = model().points[hole[(i + 1) % 4]]
    await toggleAt((a.x + b.x) / 2, (a.y + b.y) / 2)
  }
  await click('Fill')
  await click('Apply Fill')
  assert(model().faces.filter((f) => f.kind === 'quad').length === 12, 'Fill missed the quad')
  const restoredPixels = await raster()
  const viewportTexel = canvas().getContext('2d')!.getImageData(Math.floor(sampleX), Math.floor(sampleY), 1, 1).data
  assert(texel.every((value, index) => Math.abs(value - viewportTexel[index]) <= 4), 'Viewport Fill lost the decoded texture')
  const width = before.composition.width
  const offset = (Math.floor(middle.y) * width + Math.floor(middle.x)) * 4
  const differences = restoredPixels.reduce((n, v, i) => n + (Math.abs(v - layerPixels[i]) > 4 ? 1 : 0), 0)
  assert(
    differences < restoredPixels.length * 0.001 &&
      restoredPixels.slice(offset, offset + 4).every((v, i) => Math.abs(v - layerPixels[offset + i]) <= 4),
    'Fill changed the rendered grid: ' +
      differences +
      ' differing channels; center ' +
      restoredPixels.slice(offset, offset + 4) +
      ' vs ' +
      layerPixels.slice(offset, offset + 4),
  )
  const edgeToSplit = model().edges.find((e) => e.a === 6 && e.b === 7)!
  const left = model().points[edgeToSplit.a],
    right = model().points[edgeToSplit.b]
  const pos = client({ x: left.x * 0.75 + right.x * 0.25, y: left.y * 0.75 + right.y * 0.25 })
  flushSync(() =>
    canvas().dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: pos.x, clientY: pos.y }),
    ),
  )
  await frames()
  const split = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
    (e) => e.textContent?.trim() === 'Split Edge',
  )
  assert(split, 'Missing context Split Edge')
  flushSync(() => split.click())
  await frames()
  assert(
    model().points.length === 21 && model().faces.length === 14,
    'Split did not create the shared vertex and two local triangles',
  )
  await click('Undo')
  await click('Undo')
  await click('Undo')
  key('Escape')
  await frames()
  key('1'); await frames()
  const weldInput = current().editor.getScene()
  const sourceVertex = model().points[0], targetVertex = model().points[1]
  await click('Target Weld')
  await pick(sourceVertex)
  assert(document.querySelector('[aria-label="Viewport geometry edit mode"]')?.textContent?.includes('Pick target'),
    'Target Weld did not use the first picked vertex')
  await pick(targetVertex)
  assert(model().points.length === 19 && model().points.some(point => point.id === targetVertex.id) &&
    model().points.every(point => point.id !== sourceVertex.id), 'Target Weld did not preserve the second vertex')
  await click('Undo')
  equal(current().editor.getScene(), weldInput, 'Target Weld is not one Undo')
  if (keepScene) {
    key('3'); await frames()
    pointer(canvas(), 'pointerdown', start, { shiftKey: true }); pointer(window, 'pointerup', start, { shiftKey: true }); await frames()
    const row = document.querySelector<HTMLButtonElement>('[data-modifier-id] button[aria-pressed]')
    if (row) { flushSync(() => row.click()); await frames() }
  } else await reset()
  return 'Delete Face and Edge/Border/Face Fill, textured PNG, context Split Edge and native Flip Edge, scoped Face Smooth, Mesh panel/1–5, outer and inner Border, Object, Soft Selection controls, Target Weld, 12 quad faces/31 edges, visible vertices, red face, native face drag with one Edit Mesh/Undo, fixed TRS/UV/ghost, component Select All, portable/Bake'
}

/** Flip an authored two-triangle mesh through the real viewport and Edit panel. */
async function checkMeshTriangleFlip() {
  await reset()
  const layer = newStructuredGridMesh2DLayer()
  const generated = new StructuredGridMesh2DGenerator().generate({ width: 120, height: 80, columns: 1, rows: 1 })
  const topology = { ...generated.geometry.topology, quadIndices: undefined }
  layer.mesh2d = { ...generated, source: { kind: 'authored', schemaVersion: 1 }, geometry: {
    ...generated.geometry, topology: { ...topology, topologyHash: new Mesh2DTopologyHasher().hash(topology) },
  } }
  layer.transform = { ...layer.transform, x: 150, y: 120, anchorX: 0, anchorY: 0 }
  flushSync(() => { current().editor.resetScene({ ...fixture(), layers: [layer] }); current().select(layer.id); current().setTool('select') })
  await frames()
  const before = current().editor.getScene()
  const model = () => {
    const scene = current().editor.getScene(), layer = scene.layers[0]
    return new MeshComponentSelection(layer.mesh2d!.geometry, resolveLayerWorldMatrix(layer, scene))
  }
  const selectEdge = async (a: number, b: number) => {
    const points = model().points
    const position = client({ x: (points[a].x + points[b].x) / 2, y: (points[a].y + points[b].y) / 2 })
    pointer(canvas(), 'pointerdown', position)
    pointer(window, 'pointerup', position)
    await frames()
  }
  await click('Mesh edge mode')
  await selectEdge(0, 1)
  const flipButton = () => document.querySelector<HTMLButtonElement>('[data-panel="geometry-edit"] [aria-label="Flip Edge"]')
  assert(flipButton()?.disabled, 'Flip accepted an exterior edge')
  await selectEdge(0, 3)
  assert(flipButton() && !flipButton()!.disabled, 'Flip did not admit the shared triangle diagonal')
  await click('Flip Edge')
  await click('Apply Flip Edge')
  const changed = current().editor.getScene()
  assert(model().faces.length === 2 && model().edges.some(edge => edge.a === 1 && edge.b === 2) &&
    model().edges.every(edge => edge.a !== 0 || edge.b !== 3), 'Flip did not replace exactly the shared diagonal')
  equal(changed.layers[0].mesh2d!.geometry.uvs, generated.geometry.uvs, 'Flip changed UVs')
  await click('Undo'); equal(current().editor.getScene(), before, 'Flip was not one Undo')
  await click('Redo'); equal(current().editor.getScene(), changed, 'Flip Redo differs')
}
