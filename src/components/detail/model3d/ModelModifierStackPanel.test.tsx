import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useEditorState } from '@/app/hooks/useEditorState'
import { emptyScene } from '@/lib/defaults'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { editPolyModifierStack } from '@/lib/model3d/modeling/stack/polyStackActions'
import { ModelModifierStackPanel } from './ModelModifierStackPanel'
import { ModelArrayFields } from './ModelArrayFields'
import { usePolyStackEditor } from './usePolyStackEditor'
import type { ModelClipEditor } from '../ModelContentTimeline'
import '@/lib/registry/bootstrap'

afterEach(() => vi.unstubAllGlobals())

it('keeps Pattern, Count and Center in one real native preview/Undo and cancels the whole next preview', () => {
  vi.stubGlobal('window', new EventTarget())
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const layer = newModelLayer('model', 'asset')
  layer.model3d = editPolyModifierStack(addPrimitive(layer.model3d!, inventory, 'box', 'shape'), 'shape', { kind: 'add', type: 'array', id: 'array' })
  const scene = { ...emptyScene(), layers: [layer] }
  function Host() {
    const editor = useEditorState(scene), model = { editor, playback: { handlePause() {} }, setError: vi.fn(),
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
