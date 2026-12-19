import { expect, it } from 'vitest'
import { newRectLayer } from '../../defaults'
import type { Layer } from '../../types'
import { fakeEditor } from '../__tests__/support/fakeEditor'

/** Use a real script transaction against the same committed hierarchy as MCP. */
it('pages retained ancestors, rejects unsafe scripts atomically and applies a reviewed rename', async () => {
  const bridge = fakeEditor()
  const editor = bridge.host.editor
  const group = (id: string, parentId?: string): Layer => ({
    ...newRectLayer(), id, parentId, name: id, type: 'group', shape: undefined, style: undefined, size: undefined,
  })
  const singular = group('zero')
  singular.transform.scaleX = 0
  editor.getScene().layers = [group('g'), group('inner', 'g'), { ...newRectLayer(), id: 'mark', name: 'Logo', parentId: 'inner' },
    { ...group('lock'), locked: true }, singular]
  const read = (fields = {}) => bridge.rawCall('query_scene_explorer', fields)
  const script = (code: string) => bridge.call('run_script', { code, dryRun: true })
  try {
    expect(await read({ search: 'type:rect name:logo', parentId: 'g', recursive: true, includeAncestors: true, offset: 1, limit: 1 }))
      .toMatchObject({ total: 3, offset: 1, nodes: [{ id: 'inner', parentId: 'g', childIds: ['mark'] }] })
    expect((await read({ parentId: null })).nodes.map((node: Layer) => node.id)).toEqual(['g', 'lock', 'zero'])
    await expect(read({ timelineId: 'missing' })).rejects.toThrow('timeline')
    await expect(read({ parentId: 'missing' })).rejects.toThrow('not found')
    await expect(script("scene.explorer.reparent('g','inner')")).rejects.toThrow(/cycle/)
    await expect(script("scene.explorer.reparent('mark','lock')")).rejects.toThrow(/Unlock/)
    await expect(script("scene.explorer.reorder('mark',1)")).rejects.toThrow(/bounds/)
    await expect(script("scene.explorer.reparent('mark','zero')")).rejects.toThrow(/singular/)
    expect(bridge.historyLength()).toBe(0)
    const plan = await script("scene.explorer.rename(scene.explorer.query('name:logo')[0].id, 'Ada')")
    await bridge.rawCall('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
    expect(await read({ search: 'name:ada' })).toMatchObject({ total: 1, nodes: [{ id: 'mark', ancestorIds: ['g', 'inner'] }] })
    await bridge.call('undo')
    expect((await read({ search: 'name:logo' })).total).toBe(1)
  } finally { await bridge.close() }
})
