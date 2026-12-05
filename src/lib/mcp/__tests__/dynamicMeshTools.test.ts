import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { prepareAddModifier } from '../../editor/modifiers/commands'
import { dynamicMeshBinding } from '../../mesh2d/surfaceMask/dynamicBake'
import { newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { fakeEditor } from './support/fakeEditor'

it.each(['MCP', 'SceneAPI'] as const)('edits Dynamic Mesh targets and schedules a document job through %s', async surface => {
  const editor = fakeEditor()
  const receiver = { ...newStructuredGridMesh2DLayer(), id: 'receiver' }
  const scene = { ...emptyScene(), layers: [receiver, { ...newRectLayer(), id: 'writer' }, { ...newRectLayer(), id: 'writer2' }] }
  const added = prepareAddModifier(scene, receiver.id, 'dynamicMesh')
  const configured = added.command.execute(scene)
  const { modifierId } = added
  const request = { layerId: receiver.id, modifierId }
  const settings = { modifierId, targets: [{ layerId: 'writer', radiusPx: 3 }, { layerId: 'writer2' }],
    startMs: 0, endMs: scene.composition.durationMs + 1, resolution: 128 }
  editor.replaceDocument(configured)
  try {
    if (surface === 'MCP') await editor.call('set_dynamic_mesh', { layerId: receiver.id, ...settings })
    else await editor.call('run_script', { code: 'scene.get("receiver").geometry2d("set_dynamic_mesh",' + JSON.stringify(settings) + ')' })
    const before = editor.host.editor.getScene()
    expect(dynamicMeshBinding(before, request).recipe).toEqual({
      targets: settings.targets, startMs: settings.startMs, endMs: settings.endMs, resolution: settings.resolution,
    })
    const start = surface === 'MCP'
      ? await editor.call('prepare_dynamic_mesh_bake', request)
      : await editor.call('run_script', { code: 'scene.prepareDynamicMeshBake(' + JSON.stringify(request) + ')' })
    const { jobId } = start.bakeJob
    try {
      let status = start.bakeJob
      for (let i = 0; i < 100 && status.status !== 'failed'; i++) {
        await new Promise(resolve => setTimeout(resolve, 0))
        status = (await editor.call('get_bake_job', { jobId })).bakeJob
      }
      expect(status).toMatchObject({ mode: 'dynamicMesh', status: 'failed', error: expect.stringContaining('inside the composition') })
      await expect(editor.call('commit_bake_job', { jobId })).rejects.toThrow()
      expect(editor.host.editor.getScene()).toBe(before)
    } finally {
      await editor.call('discard_bake_job', { jobId })
    }
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(configured)
  } finally {
    await editor.close()
  }
})
