import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptyScene, newRectLayer, newTextLayer, newTimeline } from '../../defaults'
import { assertDepth25DEditView, type Depth25DView } from '../../depth25d'
import type { EditorCommand } from '../../editor/commands-keyframe'
import type { Keyframe } from '../../types'
import { fakeEditor } from './support/fakeEditor'

describe('native MCP and isolated scripts share authored scene commands', () => {
  it('preserves native 2.5D viewport intent and applies source-only QuickJS depth with exact Undo', async () => {
    const editor = fakeEditor()
    const source = { ...emptyScene(), layers: [{ ...newRectLayer(), id: 'card' }], timelines: [{ ...newTimeline(), id: 'depth' }] }
    editor.replaceDocument(source)
    const dispatch = editor.host.editor.dispatchCommand
    let view: Depth25DView = 'flat2d'
    editor.host.editor.dispatchCommand = (command: EditorCommand) => {
      const before = editor.host.editor.getScene(), next = command.execute(before)
      assertDepth25DEditView(before, next, command.viewportProjection ?? view)
      if (command.viewportProjection) view = command.viewportProjection
      if (next !== before) dispatch(command)
    }
    try {
      await editor.call('configure_depth25d', { viewportMode: 'perspective' })
      expect(view).toBe('perspective')
      expect(editor.host.editor.getScene()).toBe(source)
      expect(editor.historyLength()).toBe(0)

      await editor.call('run_script', { code: `
        scene.configureDepth25D({ enabled: true, layerZRange: { min: -50, max: 80 }, layerId: 'card', z: 30 });
        scene.configureDepth25D({ layerId: 'card', z: 60, timelineId: 'depth', timeMs: 175.125 });
      ` })
      const applied = editor.host.editor.getScene()
      expect(applied.composition.depth25d).toMatchObject({ enabled: true, layerZRange: { min: -50, max: 80 } })
      expect(applied.layers.find(layer => layer.id === 'card')?.depth25d).toEqual({ z: 30 })
      expect(applied.layers.filter(layer => layer.camera25d)).toHaveLength(1)
      expect(applied.timelines[0].tracks).toMatchObject([{ target: 'layers.card.depth25d.z', keyframes: [{ timeMs: 175.125, value: 60 }] }])
      expect(editor.historyLength()).toBe(1)

      await expect(editor.call('run_script', { code: "scene.configureDepth25D({ viewportMode: 'flat2d' })" })).rejects.toThrow(/Invalid 2.5D source options/)
      await expect(editor.call('run_script', { code: "scene.configureDepth25D({ layerId: 'card', z: 81 })" })).rejects.toThrow(/within -50 to 80/)
      expect(editor.host.editor.getScene()).toBe(applied)

      await editor.call('configure_depth25d', { viewportMode: 'flat2d' })
      expect(view).toBe('flat2d')
      expect(editor.host.editor.getScene()).toBe(applied)
      expect(editor.historyLength()).toBe(1)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toBe(source)
    } finally { await editor.close() }
  }, 15000)

  it('updates stored Text bounds for native and QuickJS edits, including empty content', async () => {
    const editor = fakeEditor()
    const text = { ...newTextLayer(), id: 'text', size: { width: 3, height: 5 } }
    const source = { ...emptyScene(), layers: [text] }
    editor.replaceDocument(source)
    try {
      await editor.call('update_layer', { layerId: 'text', text: 'AB\nC', fontSize: 40 })
      let current = editor.host.editor.getScene().layers[0]
      expect(current.size).toEqual({ width: 44, height: 96 })
      expect(current.transform).toEqual(text.transform)

      await editor.call('update_layer', { layerId: 'text', text: '' })
      current = editor.host.editor.getScene().layers[0]
      expect(current.text?.value).toBe('')
      expect(current.size).toEqual({ width: 1, height: 48 })

      await editor.call('run_script', { code: `const layer = scene.get('text'); layer.text = 'AB\\nC'; layer.font({ size: 50 });` })
      expect(editor.host.editor.getScene().layers[0].size).toEqual({ width: 56, height: 120 })
      await editor.call('undo')
      expect(editor.host.editor.getScene().layers[0]).toEqual(current)
      await editor.call('undo')
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(source)
    } finally { await editor.close() }
  })

  it('moves, deletes and toggles exact keys through both transports without replacing tracks', async () => {
    const editor = fakeEditor()
    const layer = { ...newRectLayer(), id: 'card' }
    const target = 'layers.card.transform.x'
    const first: Keyframe = { id: 'first', timeMs: 102.25, value: 10, easing: { type: 'easeOut' }, tangentMode: 'aligned' }
    const neighbour: Keyframe = { id: 'next', timeMs: 102.5, value: 20, easing: { type: 'linear' } }
    const track = { target, keyframes: [first, neighbour] }
    const active = { ...newTimeline(), id: 'active', durationMs: 600, tracks: [track] }
    const sibling = { ...active, id: 'sibling' }
    const source = { ...emptyScene(), layers: [layer], timelines: [active, sibling] }
    editor.replaceDocument(source)
    const edit = (payload: object) => editor.call('edit_timeline_keys', { timelineId: 'active', edit: payload })
    const read = () => editor.host.editor.getScene().timelines[0].tracks[0].keyframes
    try {
      await expect(edit({ operation: 'move', keys: [{ target, keyId: 'first', fromMs: 102.25, timeMs: 102.5 }] })).rejects.toThrow(/already exists/)
      expect(editor.historyLength()).toBe(0)
      const swapped = [
        { target, keyId: 'first', fromMs: 102.25, timeMs: 102.5 },
        { target, keyId: 'next', fromMs: 102.5, timeMs: 102.25 },
      ]
      await edit({ operation: 'move', keys: swapped })
      expect(read()).toEqual([{ ...neighbour, timeMs: 102.25 }, { ...first, timeMs: 102.5 }])
      expect(editor.host.editor.getScene().timelines[1]).toBe(sibling)

      const afterMove = read()
      const toggle = { operation: 'toggle', layerId: 'card', property: 'transform.x', timeMs: 102.5 }
      await editor.call('run_script', { code: `scene.timeline('active').editKeys(${JSON.stringify(toggle)});` })
      expect(read()).toEqual([afterMove[0]])
      await edit(toggle)
      const newKey = read()[1]
      expect(newKey).toMatchObject({ timeMs: 102.5, value: 20, easing: { type: 'linear' } })
      expect(newKey.id).not.toBe(first.id)
      const deleteNewKey = { operation: 'delete', keys: [{ target, keyId: newKey.id }] }
      await editor.call('run_script', { code: `scene.timeline('active').editKeys(${JSON.stringify(deleteNewKey)});` })
      expect(read()).toEqual([afterMove[0]])
      await expect(edit({ operation: 'delete', keys: [{ target, keyId: 'next' }, { target, keyId: 'missing' }] })).rejects.toThrow(/missing/)
      expect(read()).toEqual([afterMove[0]])
      expect(editor.host.editor.getScene().timelines[1]).toEqual(sibling)
      expect(editor.historyLength()).toBe(4)
      for (let i = 0; i < 4; i++) await editor.call('undo')
      expect(editor.host.editor.getScene()).toBe(source)
    } finally { await editor.close() }
  })

  it('applies Manual movement to source position and existing owned X/Y keys in one history step', async () => {
    const editor = fakeEditor()
    const layer = { ...newRectLayer(), id: 'card' }
    const key: Keyframe = { id: 'x', timeMs: 125.75, value: 18, easing: { type: 'easeIn' }, tangentMode: 'aligned' }
    const timeline = { ...newTimeline(), id: 'position', tracks: [{ target: 'layers.card.transform.x', keyframes: [key] }] }
    const source = { ...emptyScene(), layers: [layer], timelines: [timeline, { ...newTimeline(), id: 'foreign' }] }
    editor.replaceDocument(source)
    try {
      const args = { timelineId: 'position', layerId: 'card', delta: { x: 9, y: -4 } }
      await expect(editor.call('offset_layer_position', { ...args, timelineId: 'foreign' })).rejects.toThrow(/another timeline/)
      await editor.call('offset_layer_position', args)
      let current = editor.host.editor.getScene()
      expect(current.layers[0].transform).toMatchObject({ x: layer.transform.x + 9, y: layer.transform.y - 4 })
      expect(current.timelines[0].tracks).toEqual([{ ...timeline.tracks[0], keyframes: [{ ...key, value: 27 }] }])
      expect(editor.historyLength()).toBe(1)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toBe(source)
      await editor.call('run_script', { code: `scene.timeline('position').offsetLayerPosition('card',{x:-3,y:0});` })
      current = editor.host.editor.getScene()
      expect(current.layers[0].transform).toMatchObject({ x: layer.transform.x - 3, y: layer.transform.y })
      expect(current.timelines[0].tracks).toEqual([{ ...timeline.tracks[0], keyframes: [{ ...key, value: 15 }] }])
      expect(editor.historyLength()).toBe(1)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toBe(source)
    } finally { await editor.close() }
  })

  it('preserves calibrated viewport helpers through native portable save and load', async () => {
    const root = await mkdtemp(join(tmpdir(), 'chorono-viewport-helpers-'))
    vi.stubEnv('CHORONO_MCP_PROJECT_DIR', root)
    const editor = fakeEditor()
    const points = [{ x: 0, y: 0 }, { x: 300, y: 400 }]
    try {
      await editor.call('edit_viewport_helpers', { operation: { kind: 'calibrate', calibration: { unit: 'cm', pixelsPerInch: 254 } } })
      await editor.call('edit_viewport_helpers', { operation: { kind: 'add',
        helper: { id: 'reference', kind: 'distance', points, locked: true, color: '#ffffff' } } })
      const result = await editor.call('measure_2d', { kind: 'distance', points })
      expect(JSON.parse(result.content)).toMatchObject({ length: { pixels: 500, value: 5, unit: 'cm' } })
      const guides = editor.host.editor.getScene().editorGuides
      const saved = await editor.call('save_project', { name: 'measured-project' })
      expect(JSON.parse(await readFile(saved.path, 'utf8')).editorGuides).toEqual(guides)
      editor.replaceDocument(emptyScene())
      await editor.call('load_project', { name: 'measured-project' })
      expect(editor.host.editor.getScene().editorGuides).toEqual(guides)
      expect(editor.historyLength()).toBe(1)
      await editor.call('undo')
      expect(editor.host.editor.getScene().editorGuides).toBeUndefined()
    } finally {
      await editor.close()
      vi.unstubAllEnvs()
      await rm(root, { recursive: true, force: true })
    }
  })
})
