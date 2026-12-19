import { expect, it } from 'vitest'
import { projectModifierLayer } from "@/lib/modifiers/scene"
import { emptyScene } from '@/lib/defaults'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { projectMeshSkins } from '@/lib/mesh2d/skin2d'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import type { ChronoScene } from '@/lib/types'
import { runSafeScript } from '../sandbox'
import { fakeEditor } from './support/fakeEditor'

const layerId = 'mesh'
const grid = { width: 160, height: 120, columns: 4, rows: 3 }
const meshFixture = (): ChronoScene => ({ ...emptyScene(), layers: [{ ...newStructuredGridMesh2DLayer(), id: layerId }] })
const readData = (result: { content: string }) => JSON.parse(result.content)

it('regenerates the real Structured Grid, discovers stable routes and preserves exact Undo through MCP and QuickJS', async () => {
  const editor = fakeEditor()
  try {
    const base = meshFixture()
    editor.replaceDocument(base)
    await editor.call('set_mesh2d_grid', { layerId, grid })
    const native = editor.host.editor.getScene()
    const get = async (query: object) => readData(await editor.call('get_mesh2d_selection', { layerId, query }))
    const edges = await get({ kind: 'all', mode: 'edge' })
    const faces = await get({ kind: 'all', mode: 'face' })
    expect(native.layers[0].size).toEqual({ width: 160, height: 120 })
    expect(native.layers[0].transform).toMatchObject({ anchorX: 80, anchorY: 60 })
    expect(native.layers[0].mesh2d!.geometry.topology.vertexIds).toHaveLength(20)
    expect(native.layers[0].mesh2d!.geometry.topology.triangleIndices).toHaveLength(72)
    expect(edges.ids).toHaveLength(31)
    expect(faces.ids).toHaveLength(12)

    const edge = (a: string, b: string) => JSON.stringify([a, b])
    const route = { kind: 'range', mode: 'edge', path: 'ring',
      fromId: edge('grid:0:0', 'grid:0:1'), toId: edge('grid:3:0', 'grid:3:1') }
    const nativeRoute = await get(route)
    expect(nativeRoute).toMatchObject({ status: 'found', ids: [0, 1, 2, 3].map(row => edge(`grid:${row}:0`, `grid:${row}:1`)) })
    expect((await get({ kind: 'all', mode: 'border' })).borders[0]).toMatchObject({ role: 'outer' })
    const scripted = await runSafeScript(`
      const m = scene.get('${layerId}');
      m.geometry2d('set_mesh2d_grid', { grid: ${JSON.stringify(grid)} });
      scene.log(JSON.stringify(m.geometry2d('get_mesh2d_selection', { query: ${JSON.stringify(route)} })));
    `, base)
    expect(scripted.scene.layers[0].mesh2d).toEqual(native.layers[0].mesh2d)
    expect(JSON.parse(scripted.logs[0])).toEqual(nativeRoute)
    expect(parseSceneJson(JSON.stringify(native), true).layers[0].mesh2d).toEqual(native.layers[0].mesh2d)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(base)
  } finally { await editor.close() }
})

it('applies native Soft Selection weights and corner topology from both entry points', async () => {
  const editor = fakeEditor()
  try {
    editor.replaceDocument(meshFixture())
    await editor.call('set_mesh2d_grid', { layerId, grid })
    const scene = editor.host.editor.getScene()
    const source = scene.layers[0].mesh2d!.geometry
    const vertexIds = ['grid:0:0'], softSelection = { falloff: 80 }
    const weightsQuery = { kind: 'resolve', mode: 'vertex', ids: vertexIds, softSelection }
    const soft = readData(await editor.call('get_mesh2d_selection', { layerId, query: weightsQuery }))
    expect(soft.weights).toContainEqual(['grid:0:1', .5625])
    expect(soft.weights.some(([id]: [string]) => id === 'grid:0:2')).toBe(false)
    const transform = { topologyHash: source.topology.topologyHash, vertexIds, softSelection, transform: { x: -8 } }
    await editor.call('transform_mesh2d_vertices', { layerId, ...transform })
    const native = editor.host.editor.getScene().layers[0].mesh2d!.geometry
    expect(native.positions.slice(0, 6)).toEqual([-8, 0, 35.5, 0, 80, 0])
    expect(native.uvs).toEqual(source.uvs)
    expect(native.topology).toEqual(source.topology)
    const scripted = await runSafeScript(
      `scene.get('${layerId}').geometry2d('transform_mesh2d_vertices', ${JSON.stringify(transform)})`, scene)
    expect(scripted.scene.layers[0].mesh2d!.geometry).toEqual(native)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(scene)

    const chamfer = { action: 'chamferVertex', ids: vertexIds, distance: 8, topologyHash: source.topology.topologyHash }
    await editor.call('edit_mesh2d_topology', { layerId, ...chamfer })
    const clipped = editor.host.editor.getScene().layers[0].mesh2d!.geometry
    const scriptedClip = await runSafeScript(
      `scene.get('${layerId}').geometry2d('edit_mesh2d_topology', ${JSON.stringify(chamfer)})`, scene)
    expect(clipped.topology.vertexIds).not.toContain(vertexIds[0])
    expect(scriptedClip.scene.layers[0].mesh2d!.geometry.positions).toEqual(clipped.positions)
    expect(scriptedClip.scene.layers[0].mesh2d!.geometry.uvs).toEqual(clipped.uvs)
    await expect(editor.call('edit_mesh2d_topology', { layerId, ...chamfer })).rejects.toThrow(/topology changed/i)
  } finally { await editor.close() }
})

it('edits typed UV Map settings and preserves texture assignment, blend and topology across both protocols', async () => {
  const editor = fakeEditor()
  try {
    const scene = meshFixture()
    scene.assets.push({ id: 'pattern', type: 'image', name: 'Pattern', url: 'memory:pattern', width: 16, height: 8 })
    editor.replaceDocument(scene)
    const texture = { textureAssetId: 'pattern', sampling: 'nearest', transform: { fit: 'cover' } }
    const uv = { settings: { flipX: true, tile: true } }
    await editor.call('set_mesh2d_texture', { layerId, ...texture })
    await editor.call('set_mesh2d_uv_map', { layerId, ...uv })
    await editor.call('replace_layer_fields', { layerId, patch: { blendMode: 'multiply' } })
    const native = editor.host.editor.getScene().layers[0]
    const scripted = await runSafeScript(`
      const m = scene.get('${layerId}');
      m.geometry2d('set_mesh2d_texture', ${JSON.stringify(texture)});
      m.geometry2d('set_mesh2d_uv_map', ${JSON.stringify(uv)});
      m.blendMode = 'multiply';
    `, scene)
    expect(native.blendMode).toBe('multiply')
    expect(native.mesh2d!.appearance).toMatchObject({ textureAssetId: 'pattern', sampling: 'nearest', textureTransform: { fit: 'cover' } })
    expect(native.modifierStack!.modifiers[0].settings).toMatchObject(uv.settings)
    expect(native.mesh2d!.geometry.topology).toEqual(scene.layers[0].mesh2d!.geometry.topology)
    expect(native.mesh2d!.geometry.uvs.slice(0, 4)).toEqual([1, 0, 0, 0])
    expect(scripted.scene.layers[0].mesh2d).toEqual(native.mesh2d)
    expect(scripted.scene.layers[0].blendMode).toEqual(native.blendMode)
    const modifierId = native.modifierStack!.modifiers[0].id
    await editor.call('set_mesh2d_uv_map', { layerId, modifierId, settings: { tile: false, offsetX: 4 } })
    expect(editor.host.editor.getScene().layers[0].modifierStack!.modifiers[0].settings).toMatchObject({ flipX: true, tile: false, offsetX: 4 })
    await editor.call('set_mesh2d_grid', { layerId, grid })
    const reopened = parseSceneJson(JSON.stringify(editor.host.editor.getScene()), true).layers[0]
    expect(reopened.blendMode).toBe('multiply')
    expect(reopened.modifierStack!.modifiers[0].id).toBe(modifierId)
    expect(reopened.mesh2d!.geometry.topology.vertexIds).toHaveLength(20)
  } finally { await editor.close() }
})

it('creates and auto-binds a native bone chain, reads Skin, and advances the same mesh point by 40 px', async () => {
  const editor = fakeEditor()
  try {
    const scene = meshFixture(), options = { joints: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }
    editor.replaceDocument(scene)
    await editor.call('create_mesh2d_bone_chain', { layerId, ...options })
    const bound = editor.host.editor.getScene()
    const bone = bound.layers.find(layer => layer.bone2d?.kind === 'segment')!
    const diagnostics = readData(await editor.call('get_mesh2d_skin', { layerId }))
    expect(diagnostics.diagnostic).toEqual({ status: 'ready', unweighted: 0 })
    expect(diagnostics.binding.vertices.every((vertex: { influences: { weight: number }[] }) => vertex.influences[0].weight === 1)).toBe(true)
    await editor.call('update_layer', { layerId: bone.id, x: 40 })
    const scripted = await runSafeScript(`
      const m = scene.get('${layerId}');
      m.geometry2d('create_mesh2d_bone_chain', ${JSON.stringify(options)});
      scene.log(JSON.stringify(m.geometry2d('get_mesh2d_skin').diagnostic));
      const b = scene.layers.find(l => l.data.bone2d?.kind === 'segment');
      b.pos = [40,0];
    `, scene)
    expect(JSON.parse(scripted.logs[0])).toEqual(diagnostics.diagnostic)
    const native = projectMeshSkins(editor.host.editor.getScene()).layers[0].mesh2d!.geometry
    const projected = projectMeshSkins(scripted.scene).layers[0].mesh2d!.geometry
    expect(native.positions[0]).toBeCloseTo(scene.layers[0].mesh2d!.geometry.positions[0] + 40)
    expect(projected.positions).toEqual(native.positions)
    expect(projected.uvs).toEqual(scene.layers[0].mesh2d!.geometry.uvs)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(bound)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(scene)
  } finally { await editor.close() }
})

it('connects a quad through MCP and SceneAPI, then reopens the authored recipe and undoes it exactly', async () => {
  const editor = fakeEditor()
  try {
    editor.replaceDocument(meshFixture())
    await editor.call('set_mesh2d_grid', { layerId, grid:{ width:400,height:200,columns:1,rows:1 } })
    const scene = editor.host.editor.getScene()
    const source = scene.layers[0].mesh2d!.geometry
    const ids = [0,1].map(row=>JSON.stringify(['grid:'+row+':0','grid:'+row+':1']))
    const params = { action:'connectEdges', segments:3, ids, topologyHash:source.topology.topologyHash }
    await editor.call('edit_mesh2d_topology', {layerId,...params})
    const result = editor.host.editor.getScene()
    const actual = result.layers[0].mesh2d!.geometry
    expect(actual.topology.vertexIds).toHaveLength(10)
    const scripted = await runSafeScript("scene.get('mesh').geometry2d('edit_mesh2d_topology',"+JSON.stringify(params)+")",scene)
    expect(scripted.scene.layers[0].mesh2d!.geometry.positions).toEqual(actual.positions)
    expect(scripted.scene.layers[0].mesh2d!.geometry.uvs).toEqual(actual.uvs)
    const reopened = parseSceneJson(JSON.stringify(result),true)
    expect(reopened.layers[0].mesh2d!.geometry).toEqual(actual)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(scene)
    await editor.call('redo')
    expect(editor.host.editor.getScene().layers[0].mesh2d!.geometry).toEqual(actual)
  } finally { await editor.close() }
})

it('routes border and face construction through the same native commands, keeping portable ordinary layers', async () => {
  const editor = fakeEditor()
  try {
    editor.replaceDocument(meshFixture())
    await editor.call('set_mesh2d_grid',{layerId,grid:{width:200,height:100,columns:2,rows:1}})
    const scene = editor.host.editor.getScene(), original = scene.layers[0]
    const get = async (mode:string) => readData(await editor.call('get_mesh2d_selection',{layerId,query:{kind:'all',mode}})).ids[0]
    const face = await get('face'), border = await get('border')
    const topologyHash = original.mesh2d!.geometry.topology.topologyHash
    for (const params of [
      {action:'createBorderShape',ids:[border]},
      {action:'assignFaceMaterial',ids:[face],color:'#3971aa'},
      {action:'insetFace',ids:[face],distance:8},
    ]) {
      const args = {...params,topologyHash}
      await editor.call('edit_mesh2d_topology',{...args,layerId})
      const next = editor.host.editor.getScene()
      const restored = parseSceneJson(JSON.stringify(next),true)
      const scripted = await runSafeScript("scene.get('mesh').geometry2d('edit_mesh2d_topology',"+JSON.stringify(args)+")",scene)
      expect(scripted.scene.layers.map(l=>l.type)).toEqual(next.layers.map(l=>l.type))
      expect(restored.layers[0].mesh2d!.geometry).toEqual(next.layers[0].mesh2d!.geometry)
      if (params.action === 'insetFace') expect(restored.layers[0].mesh2d!.geometry.topology.vertexIds).toHaveLength(10)
      else {
        expect(restored.layers[1].transform).toEqual(original.transform)
        if (params.action === 'assignFaceMaterial') {
          expect(restored.layers[1].style!.fill).toMatchObject({color:'#3971aa'})
          expect(restored.layers[1].mesh2d!.geometry.topology.vertexIds).toHaveLength(4)
          expect(restored.layers[0].mesh2d!.geometry.topology.vertexIds).toHaveLength(4)
        } else expect(restored.layers[1].spline).toBeDefined()
      }
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(scene)
    }
    await expect(editor.call('edit_mesh2d_topology',{layerId,action:'assignFaceMaterial',ids:[face],topologyHash,textureAssetId:'unknown'})).rejects.toThrow()
  } finally { await editor.close() }
})

it('routes FFD and modifier copies through MCP and QuickJS with the same UV-preserving result', async () => {
  const editor = fakeEditor()
  try {
    editor.replaceDocument(meshFixture())
    const call = (operation: Record<string,unknown>) => editor.call('edit_2d_modifier_stack', {layerId,operation})
    await call({kind:'add',type:'meshFFD'})
    const base = editor.host.editor.getScene(), modifierId = base.layers[0].modifierStack!.modifiers[0].id
    const operation = {kind:'settings',modifierId,values:{columns:6,rows:6,p0_0X:12}}
    await call(operation)
    const changed = editor.host.editor.getScene()
    const scripted = await runSafeScript("scene.get('mesh').geometry2d('edit_2d_modifier_stack',"+JSON.stringify({operation})+")",base)
    const actual = projectModifierLayer(changed.layers[0],true,false).mesh2d!.geometry
    expect(projectModifierLayer(scripted.scene.layers[0],true,false).mesh2d!.geometry).toEqual(actual)
    expect(actual.positions[0]).toBe(base.layers[0].mesh2d!.geometry.positions[0]+12)
    expect(actual.uvs).toEqual(base.layers[0].mesh2d!.geometry.uvs)
    await expect(call({kind:'settings',modifierId,values:{p7_7X:1}})).rejects.toThrow(/outside/)
    await call({kind:'duplicate',modifierId})
    const instances = editor.host.editor.getScene().layers[0].modifierStack!.modifiers
    expect(instances).toHaveLength(2)
    expect(instances[0].settings).toEqual(instances[1].settings)
    expect(instances[0].id).not.toBe(instances[1].id)
  } finally { await editor.close() }
})
