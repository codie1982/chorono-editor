import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useEditorState } from '@/app/hooks/useEditorState'
import { emptyScene, newTimeline } from '@/lib/defaults'
import { evaluateModelDetailFrame } from '@/lib/model3d/animation/evaluateModelDetailFrame'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { editPolyModifierStack } from '@/lib/model3d/modeling/stack/polyStackActions'
import { ModelModifierStackPanel, type UvModifierGizmo } from './ModelModifierStackPanel'
import { ModelArrayFields } from './ModelArrayFields'
import { ModelPrimitiveInspector } from './ModelPrimitiveInspector'
import { ModelNumber } from './ModelNumber'
import { ModelScenePlacementInspector } from './ModelScenePlacementInspector'
import { DEFAULT_MODEL_MEASUREMENT } from '@/lib/model3d/measurement/modelMeasurement'
import { usePolyStackEditor } from './usePolyStackEditor'
import type { ModelClipEditor } from '../ModelContentTimeline'
import '@/lib/registry/bootstrap'

afterEach(() => vi.unstubAllGlobals())

it('keeps the sampled box placement through an invalid projection, a gizmo preview and Undo', () => {
  vi.stubGlobal('window', new EventTarget())
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const layer = newModelLayer('model', 'asset')
  layer.model3d = editPolyModifierStack(addPrimitive(layer.model3d!, inventory, 'box', 'shape'), 'shape', { kind: 'add', type: 'uvwMap', id: 'mapping' })
  const clip = { ...newTimeline(), id: 'preview', layerIds: [layer.id], durationMs: 1000, tracks: [{
    target: `layers.${layer.id}.model3d.modeling.objectsById.shape.position.x`,
    keyframes: [{ id: 'start', timeMs: 0, value: 1, easing: { type: 'linear' as const } },
      { id: 'end', timeMs: 1000, value: 1.5, easing: { type: 'linear' as const } }],
  }] }
  const scene = { ...emptyScene(), layers: [layer], timelines: [clip] }
  const reportGizmo = vi.fn<(gizmo?: UvModifierGizmo) => void>()
  function Host() {
    const editor = useEditorState(scene), previewLayer = evaluateModelDetailFrame(editor.scene, layer.id, 500).layer
    const model = { editor, previewLayer, playback: { handlePause() {} }, setError: vi.fn(),
      commandForLayer: () => ({ label: 'Validate', execute: (value: typeof scene) => value, undo: (value: typeof scene) => value }) } as unknown as ModelClipEditor
    const tool = usePolyStackEditor(editor, model, 'shape', true), data = previewLayer.model3d!
    const object = data.modeling!.objects[0]
    return <><ModelModifierStackPanel data={data} object={object} selection={null} tool={tool} onUvGizmoChange={reportGizmo} />
      <output>{JSON.stringify({ history: editor.committedHistory.past.length,
        object: editor.scene.layers[0].model3d!.modeling!.objects[0], visibleX: (tool.data ?? data).modeling!.objects[0].position.x })}</output>
      <button onClick={editor.undo}>Test Undo</button></>
  }
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(<Host />) })
  try {
    const select = (name: string) => renderer.root.findAllByType('select').find(control => control.props['aria-label'] === name)!
    const button = (name: string) => renderer.root.findAllByType('button').find(control => control.children.join('') === name)!
    const state = () => JSON.parse(renderer.root.findByType('output').children.join(''))
    const change = (name: string, value: string) => act(() => select(name).props.onChange({ target: { value } }))
    const original = state().object
    expect(original.position.x).toBe(0)
    expect(state().visibleX).toBe(1.25)
    change('UVW mapping', 'planar')
    expect(select('UVW mapping').props.value).toBe('planar')
    expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('edge-on to Planar')
    expect(state().visibleX).toBe(1.25)
    expect(button('Commit modifier').props.disabled).toBe(true)
    expect(select('Modifier submode').props.disabled).toBe(false)
    change('UVW mapping', 'box')
    change('Modifier submode', 'Gizmo')
    const gizmo = reportGizmo.mock.lastCall?.[0]!
    expect(gizmo.mapping).toEqual({ kind: 'box' })
    act(() => gizmo.update({ ...gizmo.frame, origin: { ...gizmo.frame.origin, y: .125 } }))
    expect(state()).toMatchObject({ history: 0, visibleX: 1.25 })
    expect(button('Commit modifier').props.disabled).toBeFalsy()
    act(() => button('Commit modifier').props.onClick())
    expect(state()).toMatchObject({ history: 1, visibleX: 1.25, object: { ...original, modifierStack: {
      modifiers: [{ settings: { mapping: { kind: 'box' }, frame: { origin: { y: .125 } } } }],
    } } })
    const committed = state()
    const activeGizmo = reportGizmo.mock.lastCall?.[0]!
    act(() => activeGizmo.update({ ...activeGizmo.frame, origin: { ...activeGizmo.frame.origin, y: .25 } }))
    expect(state()).toEqual(committed)
    act(() => button('Cancel modifier').props.onClick())
    expect(state()).toEqual(committed)
    act(() => button('Test Undo').props.onClick())
    expect(state()).toEqual({ history: 0, object: original, visibleX: 1.25 })
  } finally { act(() => renderer.unmount()) }
})

it('keeps Pattern, Count and Center in one real native preview/Undo and cancels the whole next preview', () => {
  vi.stubGlobal('window', new EventTarget())
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const layer = newModelLayer('model', 'asset')
  layer.model3d = editPolyModifierStack(addPrimitive(layer.model3d!, inventory, 'box', 'shape'), 'shape', { kind: 'add', type: 'array', id: 'array' })
  const scene = { ...emptyScene(), layers: [layer] }
  function Host() {
    const editor = useEditorState(scene), model = { editor, previewLayer: editor.scene.layers[0], playback: { handlePause() {} }, setError: vi.fn(),
      commandForLayer: () => ({ label: 'Validate', execute: (value: typeof scene) => value, undo: (value: typeof scene) => value }) } as unknown as ModelClipEditor
    const tool = usePolyStackEditor(editor, model, 'shape', true), data = editor.scene.layers[0].model3d!
    return <><ModelModifierStackPanel data={data} object={data.modeling!.objects[0]} selection={null} tool={tool} />
      <output>{JSON.stringify({ history: editor.committedHistory.past.length, settings: data.modeling!.objects[0].modifierStack!.modifiers[0].settings })}</output>
      <button onClick={editor.undo}>Test Undo</button></>
  }
  let renderer: ReturnType<typeof create>
  act(() => { renderer = create(<Host />) })
  try {
    const change = (patch: Record<string, unknown>) => act(() => renderer.root.findByType(ModelArrayFields).props.onChange(patch))
    const state = () => JSON.parse(renderer.root.findByType('output').children.join(''))
    change({ pattern: 'radial' }); change({ count: 4 }); change({ centerX: -2 })
    expect(state().history).toBe(0)
    act(() => renderer.root.findAllByType('button').find(button => button.children.join('') === 'Commit modifier')!.props.onClick())
    expect(state()).toMatchObject({ history: 1, settings: { pattern: 'radial', count: 4, centerX: -2 } })
    change({ count: 5 }); change({ centerX: -3 })
    act(() => renderer.root.findAllByType('button').find(button => button.children.join('') === 'Cancel modifier')!.props.onClick())
    expect(state()).toMatchObject({ history: 1, settings: { pattern: 'radial', count: 4, centerX: -2 } })
    act(() => renderer.root.findAllByType('button').find(button => button.children.join('') === 'Test Undo')!.props.onClick())
    expect(state()).toMatchObject({ history: 0, settings: { pattern: 'linear', count: 3, centerX: 0 } })
  } finally { act(() => renderer.unmount()) }
})

it('keeps Array Count in the descriptor range before preview and stops the stepper at both bounds', () => {
  const onChange = vi.fn(), measure = DEFAULT_MODEL_MEASUREMENT
  const settings = { pattern: 'linear', mode: 'incremental', count: 3, stepX: 2, stepY: 0, stepZ: 0 }
  const render = (count: number) => <ModelArrayFields settings={{ ...settings, count }} measure={measure} onChange={onChange} />
  let renderer: ReturnType<typeof create>
  act(() => { renderer = create(render(3)) })
  try {
    const count = () => renderer.root.findAllByType('input').find(input => input.props['aria-label'] === 'Count (includes source)')!
    const button = (direction: string) => renderer.root.findAllByType('button')
      .find(control => control.props['aria-label'] === direction + ' Count (includes source)')!
    const enter = (value: string) => {
      act(() => count().props.onChange({ currentTarget: { value } }))
      act(() => count().props.onBlur())
    }
    expect(count().props.type).toBe('text')
    enter('-133')
    expect(onChange).toHaveBeenLastCalledWith({ count: 1 })
    act(() => renderer.update(render(1)))
    expect(button('Decrease').props.disabled).toBe(true)
    enter('129')
    expect(onChange).toHaveBeenLastCalledWith({ count: 128 })
    act(() => renderer.update(render(128)))
    expect(button('Increase').props.disabled).toBe(true)
    enter('12cats')
    expect(count().props.value).toBe('128')
    expect(onChange).toHaveBeenCalledTimes(2)
    act(() => button('Decrease').props.onClick())
    expect(onChange).toHaveBeenLastCalledWith({ count: 127 })
  } finally { act(() => renderer.unmount()) }
})

it('renders the primitive length unit outside the field and converts decimal input to metres', () => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape')
  const object = data.modeling!.objects[0]
  const onChange = vi.fn()
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(<ModelPrimitiveInspector data={data} object={object} onChange={onChange} />) })
  try {
    const field = renderer.root.findAllByType(ModelNumber).find(control => control.props.label === 'Width (X)')!
    const input = field.findByType('input')
    const suffix = field.findAllByType('span')
      .find(span => span.props['aria-hidden'] && span.children.join('') === 'cm')
    expect(suffix).toBeDefined()
    expect(input.props.value).not.toContain('cm')
    act(() => input.props.onChange({ currentTarget: { value: '140,5' } }))
    act(() => input.props.onBlur())
    expect(onChange.mock.lastCall![0].modeling!.objects[0].geometry.width).toBeCloseTo(1.405)
  } finally { act(() => renderer.unmount()) }
})

it('writes a whole-number Box segment edit from the Geometry inspector', () => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape')
  const onChange = vi.fn()
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(<ModelPrimitiveInspector data={data} object={data.modeling!.objects[0]} onChange={onChange} />) })
  try {
    const fields = renderer.root.findAllByType(ModelNumber).filter(control => control.props.label.startsWith('Segments '))
    expect(fields.map(field => field.props.label)).toEqual(['Segments X', 'Segments Y', 'Segments Z'])
    const input = fields[2].findByType('input')
    expect(input.props.inputMode).toBe('numeric')
    act(() => input.props.onChange({ currentTarget: { value: '4' } }))
    act(() => input.props.onBlur())
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange.mock.lastCall![0].modeling.objects[0].geometry.segments).toEqual({ z: 4 })
  } finally { act(() => renderer.unmount()) }
})

it('moves Scene Placement units beside the input while preserving the accessible field name', () => {
  const data = newModelLayer('model', 'asset').model3d!
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(<ModelScenePlacementInspector data={data} onChange={vi.fn()} />) })
  try {
    const position = renderer.root.findAllByType(ModelNumber).find(control => control.props.label === 'Position X (cm)')!
    const input = position.findByType('input')
    const captions = position.findAllByType('span').map(span => ({ text: span.children.join(''), decorative: span.props['aria-hidden'] }))
    expect(input.props['aria-label']).toBe('Position X (cm)')
    expect(input.props.value).toBe('0')
    expect(captions).toContainEqual({ text: 'Position X', decorative: undefined })
    expect(captions).toContainEqual({ text: 'cm', decorative: 'true' })
  } finally { act(() => renderer.unmount()) }
})
