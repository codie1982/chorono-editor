import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useEditorState } from '@/app/hooks/useEditorState'
import { emptyScene } from '@/lib/defaults'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { editPolyModifierStack } from '@/lib/model3d/modeling/stack/polyStackActions'
import { makeModel3DStackCommand } from '@/lib/editor/geometryAuthoring/Model3DStackActions'
import { useModelCommandPreview } from './useModelCommandPreview'
import '@/lib/registry/bootstrap'

let dispose: (() => void) | undefined
afterEach(() => { dispose?.(); vi.unstubAllGlobals() })

/** Minimal DOM input boundary for the real hook's window listener. Native
 * focus/blur and rendered components are separately exercised in Chrome. */
class InputBoundary {
  value = '0'
  onBlur = () => {}
  inDialog = false
  closest(selector: string) {
    const inPreview = selector === '[data-model-command-preview]'
    const inDialog = this.inDialog && selector.includes('[role="dialog"]')
    return inPreview || inDialog ? this : null
  }
  blur() { this.onBlur() }
}

/** Real editor transaction/history and production native command, without a
 * browser/GPU dependency. Enter dispatches before blur creates a preview. */
function mount(field: 'translation' | 'scale' = 'translation') {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('HTMLElement', InputBoundary)
  vi.stubGlobal('HTMLInputElement', InputBoundary)
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const layer = newModelLayer('model', 'asset')
  layer.model3d = editPolyModifierStack(addPrimitive(layer.model3d!, inventory, 'plane', 'shape'), 'shape', { kind: 'add', type: 'xform', id: 'xf' })
  const scene = { ...emptyScene(), layers: [layer] }
  function Host() {
    const editor = useEditorState(scene)
    const tool = useModelCommandPreview<number>(editor, {
      editor, playback: { handlePause() {} }, setError(message) { throw new Error(message) },
      commandForLayer() { return { label: 'Validate', execute: value => value, undo: value => value } },
    }, true, 'shape', (basis, value) => makeModel3DStackCommand(basis, 'model', 'shape', { kind: 'update', id: 'xf',
      settings: { [field]: field === 'scale' ? { x: value, y: 1, z: 1 } : { x: 0, y: value, z: 0 } } }), undefined, true)
    const record = editor.scene.layers[0].model3d!.modeling!.objects[0].modifierStack!.modifiers[0]
    return <section><input onBlur={(event: { target: { value: string } }) => tool.update(Number(event.target.value))} />
      <output>{JSON.stringify({ active: tool.active, history: editor.committedHistory.past.length, settings: record.settings, error: tool.error })}</output>
      <button onClick={editor.undo}>Undo</button><button disabled={!!tool.error} onClick={tool.commit}>Commit</button>
    </section>
  }
  let renderer: ReturnType<typeof create>
  act(() => { renderer = create(<Host />) })
  const input = new InputBoundary()
  input.onBlur = () => renderer.root.findByType('input').props.onBlur({ target: input })
  dispose = () => act(() => renderer.unmount())
  return { input, state: () => JSON.parse(renderer.root.findByType('output').children.join('')),
    undo: () => act(() => renderer.root.findAllByType('button')[0].props.onClick()),
    commitDisabled: () => renderer.root.findAllByType('button')[1].props.disabled,
    key(key: string) { act(() => { const event = new Event('keydown', { cancelable: true }); Object.defineProperties(event, { key: { value: key }, target: { value: input } }); window.dispatchEvent(event) }) } }
}

it('flushes the first numeric edit and commits once on Enter without a prior preview render', () => {
  const host = mount(); host.input.value = '2'; host.key('Enter')
  expect(host.state()).toMatchObject({ active: false, history: 1, settings: { translation: { y: 2 } } })
  host.undo()
  expect(host.state()).toMatchObject({ history: 0, settings: { translation: { y: 0 } } })
})

it('cancels a numeric preview with Escape and retains the source/history', () => {
  const host = mount(); host.input.value = '3'
  act(() => host.input.blur())
  expect(host.state()).toMatchObject({ active: true, history: 0, settings: { translation: { y: 0 } } })
  host.key('Escape')
  expect(host.state()).toMatchObject({ active: false, history: 0, settings: { translation: { y: 0 } } })
})

it('lets a focused slider dialog consume Enter and Escape during a modifier preview', () => {
  const host = mount()
  host.input.value = '3'
  act(() => host.input.blur())
  host.input.inDialog = true
  host.key('Escape')
  host.key('Enter')
  expect(host.state()).toMatchObject({ active: true, history: 0 })
  host.input.inDialog = false
  host.key('Enter')
  expect(host.state()).toMatchObject({ active: false, history: 1, settings: { translation: { y: 3 } } })
})

it('retains the last good source and blocks Commit for a singular preview', () => {
  const host = mount('scale'); host.input.value = '0'; host.key('Enter')
  expect(host.state()).toMatchObject({ active: true, history: 0, settings: { scale: { x: 1 } } })
  expect(host.state().error).toContain('Singular')
  expect(host.commitDisabled()).toBe(true)
})
