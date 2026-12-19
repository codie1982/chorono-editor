import { describe, expect, it } from 'vitest'
import { emptyScene, newCircleLayer, newPathStrokeLayer, newTimeline } from '../../defaults'
import type { ChronoScene } from '../../types'
import { getCapabilities } from '../catalog'
import { runSafeScript } from '../sandbox'
import { fakeEditor } from './support/fakeEditor'

/** A selected follower and a pre-existing custom stroke with its own visual trim. */
function fixture(): ChronoScene {
  const guide = newPathStrokeLayer()
  guide.pathStroke!.path = { shapeType: 'custom', customPath: 'M0 0 C0 60 80 60 80 0' }
  return { ...emptyScene(), timelines: [{ ...newTimeline(), id: 'main' }],
    layers: [{ ...guide, id: 'guide' }, { ...newCircleLayer(), id: 'ball' }] }
}

describe('Follow Path authoring parity', () => {
  it('advertises all follower options and binds a Path Stroke without changing its geometry', async () => {
    const properties = { offsetX: { type: 'number' }, offsetY: { type: 'number' }, orientToNormal: { type: 'boolean' } }
    await expect(getCapabilities('standard', { toolName: 'assign_motion_path' })).resolves.toMatchObject({
      callableInBatch: true, tool: { inputSchema: { properties } }, batchInputSchema: { properties },
    })
    const editor = fakeEditor()
    try {
      const scene = fixture()
      editor.replaceDocument(scene)
      const bind = { layerId: 'ball', pathLayerId: 'guide', offsetX: 12.5, offsetY: -4,
        orientToNormal: true, perpendicularOffset: 6, timelineId: 'main', seedIfEmpty: true }
      await editor.call('batch_actions', { actions: [{ name: 'assign_motion_path', arguments: bind }] })
      const after = editor.host.editor.getScene()
      expect(after.layers).toHaveLength(2)
      expect(after.layers[0]).toEqual(scene.layers[0])
      expect(after.layers[1].followPath).toMatchObject({ pathLayerId: 'guide', attachment: 'pivot', offsetX: 12.5,
        offsetY: -4, perpendicularOffset: 6, orientToPath: true, orientToNormal: true })
      expect(after.timelines[0].tracks[0].keyframes.map(key => key.value)).toEqual([0, 1])
      const { content } = await editor.call('get_layer', { layerId: 'ball' })
      expect(content).toContain('followPath.offsetX')
      expect(content).toContain('followPath.offsetY')
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(scene)
    } finally { await editor.close() }
  })

  it('checks axis types in MCP assignment, replacements and key upserts without publishing bad edits', async () => {
    const editor = fakeEditor()
    try {
      editor.replaceDocument(fixture())
      const bind = { layerId: 'ball', pathLayerId: 'guide' }
      await expect(editor.call('assign_motion_path', { ...bind, offsetX: '12' })).rejects.toThrow(/Invalid arguments/)
      const key = { timelineId: 'main', layerId: 'ball', property: 'followPath.offsetX' }
      await expect(editor.call('upsert_keyframes', { ...key, keyframes: [{ timeMs: 0, value: 3 }] })).rejects.toThrow(/Bind/)
      await editor.call('assign_motion_path', bind)
      await editor.call('upsert_keyframes', { ...key, keyframes: [{ timeMs: 0, value: -8 }] })
      const saved = editor.host.editor.getScene()
      expect(saved.timelines[0].tracks[0].keyframes[0].value).toBe(-8)
      await expect(editor.call('upsert_keyframes', { ...key, keyframes: [{ timeMs: 0, value: true }] })).rejects.toThrow(/finite/)
      await expect(editor.call('add_keyframes', { timelineId: 'main', target: 'layers.ball.followPath.offsetY',
        keyframes: [{ timeMs: 0, value: '8' }] })).rejects.toThrow(/finite/)
      await expect(editor.call('replace_layer_fields', { layerId: 'ball', patch: {
        followPath: { pathLayerId: 'guide', offsetY: true },
      } })).rejects.toThrow(/finite/)
      expect(editor.host.editor.getScene()).toEqual(saved)
      expect(editor.historyLength()).toBe(2)
    } finally { await editor.close() }
  })

  it('lets QuickJS read, set and animate each follower axis and switch normal alignment off', async () => {
    const scene = fixture()
    const result = await runSafeScript(`
      const ball = scene.get('ball'), guide = scene.get('guide');
      ball.followPath(guide.id, {orientToNormal:true, offsetX:6});
      scene.log(ball.get('followPath.offsetX'), ball.get('followPath.offsetY'), ball.get('followPath.orientToPath'));
      ball.followPath(guide.id, {orientToNormal:false, offsetY:-7});
      scene.timeline('main').key(ball, 'followPath.offsetX', 0, 6);
      ball.key('followPath.offsetY', 0, -7);
    `, scene)
    expect(result.logs[0]).toBe('6 0 true')
    expect(result.scene.layers[0]).toEqual(scene.layers[0])
    expect(result.scene.layers[1].followPath).toMatchObject({ pathLayerId: 'guide', offsetX: 6, offsetY: -7,
      attachment: 'pivot', orientToPath: true, orientToNormal: false })
    expect(result.scene.timelines[0].tracks.map(track => [track.target, track.keyframes[0].value])).toEqual([
      ['layers.ball.followPath.offsetX', 6], ['layers.ball.followPath.offsetY', -7],
    ])
    await expect(runSafeScript("scene.get('ball').followPath('guide', {offsetX: 'bad'})", scene)).rejects.toThrow(/finite/)
    await expect(runSafeScript("scene.get('ball').key('followPath.offsetY', 0, 5)", scene)).rejects.toThrow(/Bind/)
  })
})
