import { describe, expect, it } from 'vitest'
import { actionRegistry } from '../../ai/ActionRegistry'
import { getCallableTool, getCapabilities, getToolCatalog, SCRIPT_HELP, validateToolCall } from '../catalog'
import { implementationToolName, parseToolCatalogProfile, TOOL_ALIASES } from '../tools/ToolCatalogPolicy'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { emptyScene } from '../../defaults'

describe('versioned MCP discovery and callable compatibility', () => {
  it('distinguishes an unlisted spelling from an operation missing from the list', async () => {
    expect(await getCapabilities('standard', { toolName: 'create_object' })).toMatchObject({
      advertised: false, advertisedName: 'create_layer', route: 'direct', callableInBatch: true,
    })
    expect(await getCapabilities('legacy', { toolName: 'create_layer' })).toMatchObject({
      advertised: false, advertisedName: 'create_object', route: 'direct',
    })
    expect(await getCapabilities('standard', { toolName: 'add_audio_clip' })).toMatchObject({
      advertisedName: 'add_audio_clip', route: 'direct', callableInBatch: true, batchInputSchema: expect.any(Object),
    })
    for (const toolName of ['get_scene_json', 'evaluate_at_time']) {
      const detail = await getCapabilities('standard', { toolName })
      expect(detail).toMatchObject({ advertisedName: null, route: 'legacy', callableInBatch: false })
      expect(detail).not.toHaveProperty('batchInputSchema')
      expect(await getCapabilities('legacy', { toolName })).toMatchObject({ advertisedName: toolName, route: 'direct' })
    }
  })

  it('gives schema-valid native 3D examples while preserving the QuickJS boundary', async () => {
    const context = { ownerId: 'projectModel', expectedRevision: 0, readToken: 'a'.repeat(64) }
    const edits = {
      edit_model3d_object: { operation: 'add_primitive', objectId: 'Cube', kind: 'box' },
      edit_model3d_animation: { operation: 'create_clip', clipId: 'intro', durationMs: 1000 },
    }
    for (const [name, edit] of Object.entries(edits)) {
      expect(SCRIPT_HELP).toContain(`${name}({ownerId,edit:{operation:'${edit.operation}'`)
      await expect(validateToolCall(name, { ...context, edit })).resolves.toMatchObject({ name })
    }
    expect(SCRIPT_HELP).toContain('outside SceneAPI')
  })

  it('publishes focused workflows while retaining the historical discovery profile', async () => {
    const standard = await getToolCatalog(), legacy = await getToolCatalog('legacy')
    expect(standard).toHaveLength(205)
    expect(legacy).toHaveLength(213)
    expect(new Set(standard.map(tool => tool.name)).size).toBe(standard.length)
    expect(standard.map(tool => tool.name)).toEqual(expect.arrayContaining([
      'get_handoff_context', 'get_scene', 'select_layers', 'get_layer', 'create_layer', 'upsert_keyframes', 'edit_timeline_keys', 'offset_layer_position', 'render_preview',
      'clone_timeline', 'delete_timeline', 'update_track', 'remove_track', 'add_modifier', 'bake_track',
      'add_path', 'assign_motion_path', 'trim_path', 'add_spline',
      'edit_timeline_item',
      'edit_motion_blur_bake',
      'preview_expression_bake',
      'apply_expression_bake',
      'export_2d',
      'edit_project_3d_scene', 'get_project_dependencies', 'edit_project_assets', 'query_scene_explorer',
      'add_rig_bone_2d', 'add_rig_ik_target_2d',
      'evaluate_frame', 'batch_actions', 'import_asset', 'render_2d', 'bake_rigid_bodies',
      'bake_voronoi_fracture', 'prepare_rigid_body_bake', 'prepare_voronoi_fracture_bake',
      'get_bake_job', 'preview_bake_job', 'cancel_bake_job', 'discard_bake_job',
      'commit_bake_job', 'inspect_physics_bake', 'clear_physics_bake', 'update_model3d', 'export_audio', 'undo',
      'edit_particle_graph', 'get_mesh2d_skin', 'configure_depth25d', 'edit_model3d_modifier_stack', 'transfer_model3d_mesh',
      'get_model3d_character', 'edit_model3d_character', 'export_model3d_character',
      'inspect_model3d_face', 'inspect_model3d_ik', 'set_model3d_ik', 'list_model3d_render_jobs', 'export_model3d_glb', 'export_model3d_layers', 'start_model3d_render', 'get_model3d_render_job', 'cancel_model3d_render', 'apply_model3d_render',
      'create_model3d_scene', 'get_model3d_mesh', 'edit_model3d_object', 'get_model3d_animation', 'edit_model3d_animation',
      'get_model3d_native_rig', 'edit_model3d_native_rig', 'get_model3d_wires', 'edit_model3d_wire',
      'clone_layers', 'mirror_layers', 'edit_2d_effect_stack', 'edit_2d_masks',
      'assign_layer_image', 'measure_2d', 'edit_viewport_helpers', 'set_spline_dimension',
      'set_mesh2d_grid', 'get_mesh2d_selection', 'set_mesh2d_uv_map', 'create_mesh2d_bone_chain',
      'set_dynamic_mesh', 'prepare_dynamic_mesh_bake', 'get_physics_world', 'edit_physics_world', 'prepare_physics_world_bake',
      'set_particle_appearance', 'measure_particle_geometry', 'prepare_fracture_geometry', 'apply_fracture_geometry',
      'discard_fracture_geometry', 'inspect_fracture_geometry', 'prepare_applied_fracture_bake',
      'edit_physics_simulation', 'prepare_physics_simulation_bake', 'list_wire_parameters', 'add_parameter_wire',
    ]))
    expect(standard.some(tool => tool.name === 'get_scene_json')).toBe(false)
    expect(legacy.map(tool => tool.name)).toEqual(expect.arrayContaining([
      'add_layer', 'create_object', 'get_scene_json', 'evaluate_at_time',
      'add_keyframes', 'set_keyframes', 'patch_object', 'add_sm_state',
    ]))
    for (const tool of legacy) expect((await getCallableTool(tool.name)).name).toBe(tool.name)
  })

  it('aliases preserve exact argument schemas and implementation behavior boundaries', async () => {
    const access = { expectedRevision: 0, readToken: 'a'.repeat(64) }
    for (const [name, old] of Object.entries(TOOL_ALIASES)) {
      expect((await getCallableTool(name)).inputSchema).toEqual((await getCallableTool(old)).inputSchema)
      expect(implementationToolName(name)).toBe(old)
    }
    await expect(validateToolCall('create_layer', { kind: 'rect', patch: { name: 'Clock face' }, ...access })).resolves.toMatchObject({ name: 'create_layer' })
    await expect(validateToolCall('create_object', { kind: 'rect', patch: { name: 'Clock face' }, ...access })).resolves.toMatchObject({ name: 'create_object' })
    await expect(validateToolCall('create_layer', { kind: 'rect', unknown: true, ...access })).rejects.toThrow('Invalid arguments')
    await expect(validateToolCall('constructor', {})).rejects.toThrow('Unknown tool')
    expect(implementationToolName('constructor')).toBe('constructor')
  })

  it('separates lightweight and exact-schema discovery from the old full response', async () => {
    const full = await getCapabilities() as any
    expect(full.tools).toHaveLength(213)
    expect(full.scripting).toContain('scene.add')
    expect(full.catalog).toMatchObject({ version: 1, profile: 'standard' })
    expect(full.catalog.advertisedToolNames).toHaveLength(205)
    expect(await getCapabilities('standard', { toolName: 'start_model3d_render' })).toMatchObject({ callableInBatch: false, advertised: true })
    await expect(validateToolCall('start_model3d_render', { layerId: 'model', timeMs: 250 })).resolves.toBeDefined()
    await expect(validateToolCall('start_model3d_render', { layerId: 'model', settings: { width: 64 } })).rejects.toThrow('Invalid arguments')
    expect(await getCapabilities('standard', { toolName: 'select_layers' })).toMatchObject({
      advertised: true, callableInBatch: false, tool: { inputSchema: { required: ['documentEpoch', 'layerIds'] },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
    })
    const summary = await getCapabilities('standard', { summary: true }) as any
    expect(summary.tools).toBeUndefined()
    expect(summary.scripting).toBeUndefined()
    expect(summary.scriptAuthoring.rigBoneMethods).toEqual(['addRigBone', 'addRigIKTarget'])
    expect(summary.objectKinds.every((kind: any) => kind.properties === undefined)).toBe(true)
    expect(summary.objectKinds).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'mesh2d', category: 'Mesh & Surface' }),
    ]))
    const detail = await getCapabilities('standard', { toolName: 'replace_layer_fields' }) as any
    expect(detail).toMatchObject({ implementationName: 'patch_object', canonicalName: 'replace_layer_fields', advertised: false, callableInBatch: true })
    expect(detail.tool.description.toLowerCase()).toContain('replac')
    expect(await getCapabilities('standard', { toolName: 'list_wire_parameters' })).toMatchObject({ advertised: true, callableInBatch: false })
    expect(await getCapabilities('standard', { toolName: 'evaluate_timeline_values' })).toMatchObject({ callableInBatch: false })
    expect(await getCapabilities('standard', { toolName: 'run_script' })).toMatchObject({ callableInBatch: false })
    expect(await getCapabilities('standard', { toolName: 'export_audio' })).toMatchObject({ callableInBatch: false })
    await expect(getCapabilities('standard', { toolName: 'invented' })).rejects.toThrow('Unknown tool')
    await expect(getCapabilities('standard', { summary: true, toolName: 'get_scene' })).rejects.toThrow('either')
  })

  it('publishes face inspection as a read and binds node pages to the imported asset', async () => {
    const toolName = 'inspect_model3d_face'
    const address = { ownerId: 'box', instanceId: 'primary' }
    expect(await getCapabilities('standard', { toolName })).toMatchObject({
      domain: '3d', category: 'rig', access: 'read', route: 'direct', target: 'boxedOrProject3d', callableInBatch: false,
      scriptAuthoring: { hostMethods: { model: expect.arrayContaining(['face']) } },
      tool: {
        inputSchema: { required: ['ownerId', 'instanceId'] },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true, idempotentHint: true },
      },
    })
    expect(SCRIPT_HELP).toContain('scene.model.face(')
    for (const invalid of [{ offset: 1 }, { offset: -1 }, { assetRevision: 'old' }, { limit: 0 },
      { limit: 101 }, { limit: 0.5 }, { timeMs: -1 }, { timeMs: 3_600_001 }, { values: {} }]) {
      await expect(validateToolCall(toolName, { ...address, ...invalid })).rejects.toThrow(/Invalid arguments/)
    }
    await expect(validateToolCall(toolName, { ...address, offset: 0, timeMs: 3_600_000 })).resolves.toBeDefined()
    await expect(validateToolCall(toolName, { ...address, offset: 1, limit: 100, assetRevision: 'a'.repeat(64) }))
      .resolves.toBeDefined()
  })

  it('validates source counters independently of geometry/time workload limits', async () => {
    const access = { expectedRevision: 8_000_000, readToken: 'a'.repeat(64) }
    await expect(validateToolCall('create_layer', { kind: 'rect', ...access })).resolves.toMatchObject({ name: 'create_layer' })
    await expect(validateToolCall('update_layer', { layerId: 'rect', x: 8_000_000, ...access })).rejects.toThrow('Numeric input limit exceeded')
    await expect(validateToolCall('create_layer', { kind: 'rect', ...access, expectedRevision: Number.MAX_SAFE_INTEGER + 1 })).rejects.toMatchObject({ code: 'EXPECTED_REVISION_REQUIRED' })
  })

  it('discovers and applies a bounded model edit without losing sibling camera fields or asset identity', async () => {
    const access = { expectedRevision: 2, readToken: 'a'.repeat(64) }
    const importTool = await getCallableTool('import_asset')
    expect(importTool.inputSchema.properties.data.maxLength).toBe(4 * Math.ceil(16 * 1024 ** 2 / 3))
    const info = await getCapabilities('standard', { toolName: 'update_model3d' }) as any
    expect(info).toMatchObject({ advertised: true, callableInBatch: true })
    await expect(validateToolCall('update_model3d', { layerId: 'model', patch: { camera: { yaw: 55 } }, box: { width: 600 }, ...access })).resolves.toBeDefined()
    await expect(validateToolCall('update_model3d', { layerId: 'model', patch: { assetId: 'other' }, ...access })).rejects.toThrow('Invalid arguments')
    await expect(validateToolCall('update_model3d', { layerId: 'model', box: { width: 4097 }, ...access })).rejects.toThrow('Invalid arguments')
    const layer = newModelLayer('model', 'original'), scene = { ...emptyScene(), layers: [layer] }
    const edit = actionRegistry.get('update_model3d')!.toCommand!({ layerId: 'model', patch: { camera: { yaw: 55 } }, box: { width: 600 } }, scene)!
    const changed = edit.execute(scene)
    expect(changed.layers[0].model3d).toMatchObject({ assetId: 'original', camera: { yaw: 55, pitch: 15, distance: 3.5 } })
    expect(changed.layers[0].size).toEqual({ width: 600, height: 400 })
    expect(changed.layers[0].transform).toEqual(layer.transform)
    expect(edit.undo(changed)).toEqual(scene)
    expect(() => actionRegistry.get('update_model3d')!.toCommand!({ layerId: 'model', patch: { camera: { pitch: 90.1 } } }, scene)).toThrow('outside supported ranges')
  })

  it('keeps discovery immutable without freezing the owning native registry', async () => {
    const tool = await getCallableTool('add_layer')
    expect(Object.isFrozen(tool.inputSchema.properties)).toBe(true)
    expect(Object.isFrozen(actionRegistry.get('add_layer')!.parameters.properties)).toBe(false)
    expect(() => { tool.inputSchema.properties.injected = { type: 'string' } }).toThrow()
    expect((await getCallableTool('add_layer')).inputSchema.properties.injected).toBeUndefined()
  })

  it('requires deliberate valid discovery configuration', () => {
    expect(parseToolCatalogProfile()).toBe('standard')
    expect(parseToolCatalogProfile('legacy')).toBe('legacy')
    expect(() => parseToolCatalogProfile('standrad')).toThrow('CHORONO_MCP_TOOL_PROFILE')
  })
})
