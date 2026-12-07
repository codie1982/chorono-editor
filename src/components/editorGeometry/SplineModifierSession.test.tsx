import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newSplineLayerFromData } from '@/lib/defaults'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { createPolylineSpline, createRectangleSpline, mergeSplineData } from '@/lib/spline'
import { modifierOutputReadOnly, projectModifierLayer } from '@/lib/modifiers'
import { useSplineEditSelection, type SplineEditController } from '@/components/splineEdit/useSplineEditSelection'
import { SplineModeControls } from '@/components/splineEdit/SplineModeControls'
import { useGeometryEditMode, type GeometryEditMode } from './useGeometryEditMode'
import GeometryEditPanel from './GeometryEditPanel'
import { useModifierStackSession } from './useModifierStackSession'
import { makeEditLayerEffectCmd } from '@/lib/editor/appearance/appearanceCommands'
import ScrubInput from '@/components/inputs/ScrubInput'
import { TextInput } from '@/components/inputs/TextInput'
import type { MenuItem } from '@/components/ui/ContextMenu'

let items: MenuItem[] = [], root: ReactTestRenderer | undefined
vi.mock('@/components/ui/ContextMenu', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/ui/ContextMenu')>()),
  default: ({ items: value }: { items: MenuItem[] }) => { items = value; return null },
}))
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; items = []; vi.unstubAllGlobals() })

/** Production editor/selection/session/panel with renderer refs left null. The
 * menu transport is captured; every source write uses actual native commands. */
function mount(kind: 'spline' | 'mesh2d' = 'spline') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const noise = createPolylineSpline(Array.from({ length: 21 }, (_, i) => ({ x: i * 5, y: Math.sin(i) * .1 })), false), rectangle = createRectangleSpline({ width: 20, height: 10 })
  Object.values(noise.subShapes)[0].name = 'Noise'; Object.values(rectangle.subShapes)[0].name = 'Rectangle'
  const layer = kind === 'mesh2d' ? newStructuredGridMesh2DLayer() : newSplineLayerFromData(mergeSplineData(noise, rectangle)), scene = emptyScene(); scene.layers = [layer]
  let live: { editor: EditorStateReturn; controller: SplineEditController; mode: GeometryEditMode }
  function Host() {
    const editor = useEditorState(scene), current = editor.scene.layers[0], controller = useSplineEditSelection(current, editor.getDocumentSignal()), mode = useGeometryEditMode(current, controller, editor.getDocumentSignal())
    const [view, setView] = useState<'tools' | 'combined'>('combined')
    const [quickSelection, selectQuick] = useState<{ kind: 'effect' | 'geometry'; id: string }>()
    const session = useModifierStackSession(current.id, editor.getDocumentSignal())
    live = { editor, controller, mode }
    return <><button type="button" onClick={() => setView(view === 'tools' ? 'combined' : 'tools')}>Swap tab</button>
    <GeometryEditPanel key={view} view={view} onShowSource={() => { if (!mode.active) mode.enter('point') }} modifierSession={session} quickSelection={quickSelection} onQuickSelect={selectQuick}
      onEditEffect={(id, operation) => editor.dispatchCommand(makeEditLayerEffectCmd(editor.getScene(), id, operation))}
      layer={current} editMode={mode} selectedPointId={controller.mode === 'point' ? controller.ids[0] ?? null : null} selectedIds={[layer.id]}
      selectedSegmentIds={controller.mode === 'edge' ? controller.bank.edge : []}
      selectedPointIds={controller.mode === 'point' ? controller.bank.point : []}
      selectedContourIds={controller.mode === 'object' ? controller.bank.object.flatMap(id => current.spline?.subShapes[id]?.contourIds ?? []) : []}
      selectedObjectIds={controller.mode === 'object' ? controller.bank.object : []} onSplineSourceBaked={id => controller.focusResult({ layerId: id, mode: 'object' })}
      splineModeControls={<SplineModeControls controller={controller} disabled={modifierOutputReadOnly(current)} />}
      splineSourceSettings={controller.layerId === current.id ? <p>Native source controls</p> : undefined}
      getScene={editor.getScene} getRevision={editor.getRevision} getDocumentSignal={editor.getDocumentSignal} isTransactionActive={editor.isTransactionActive}
      dispatchCommand={editor.dispatchCommand} onSelectLayer={() => {}} onClearPoint={controller.clear} onLayerChange={() => {}} /></>
  }
  act(() => { root = create(<Host />) })
  const button = (label: string) => root!.root.findAllByType('button').find(node => node.props['aria-label'] === label || node.children.join('') === label)!
  const click = (label: string) => act(() => { const node = button(label); expect(node).toBeDefined(); node.props.onClick({ currentTarget: { getBoundingClientRect: () => ({ left: 0, bottom: 20 }) } }) })
  const add = (label: string) => { click(`Add ${kind === 'mesh2d' ? 'Mesh' : 'Spline'} modifiers`); act(() => { const item = items.find(item => item.kind === 'action' && item.label === label)!; expect(item).toBeDefined(); if (item.kind === 'action') item.onSelect() }) }
  const input = (label: string) => root!.root.findAllByType(ScrubInput).find(node => node.props.fieldLabel === label)!
  const toggle = (label: string, checked: boolean) => act(() => {
    root!.root.findAllByType('input').find(node => node.props['aria-label'] === label)!.props.onChange({ target: { checked }, currentTarget: { checked } })
  })
  return { get: () => live!, scene, noise, rectangle, click, add, button, input, toggle }
}

describe('live modifier workspace', () => {
  it.each([
    ['spline', 'Spline', 'point', 'Path Simplify'], ['mesh2d', 'Mesh', 'vertex', 'Smooth'],
  ] as const)('keeps %s source controls outside the modifier keyboard scope', (kind, label, mode, modifier) => {
    const host = mount(kind)
    host.add(modifier)
    host.click(`Edit ${label} · Source`)
    // Match the DOM ancestry checked by both the geometry and global key handlers.
    const inputScope = (control: ReactTestInstance) => {
      for (let node: ReactTestInstance | null = control; node; node = node.parent) {
        if (typeof node.type === 'string' && node.props['data-editor-input-scope'] !== undefined) return node
      }
    }
    const sourceMode = host.button(`${label} ${mode} mode`)
    expect(sourceMode).toBeDefined()
    expect(inputScope(sourceMode)).toBeUndefined()
    expect(inputScope(host.button(`Edit ${label} · Source`))).toBeUndefined()
    expect(inputScope(host.button(`Add ${label} modifiers`))).toBeDefined()
    expect(inputScope(host.button(`Remove ${modifier} modifier 1`))).toBeDefined()
  })

  it.each([
    ['spline', 'Path Simplify', 'Path Simplify Tolerance', .01, 'tolerancePx'],
    ['mesh2d', 'Smooth', 'Smooth Amount', .5, 'strength'],
  ] as const)('%s adds, updates and collapses live with exact Undo outside Edit', (kind, label, field, value, setting) => {
    const host = mount(kind)
    host.add(label)
    const added = host.get().editor.getScene()
    expect(added.layers[0].modifierStack!.modifiers).toHaveLength(1)
    expect(host.button('Execute stack')).toBeUndefined()
    act(() => host.input(field).props.onChange(value))
    const updated = host.get().editor.getScene()
    expect(updated.layers[0].modifierStack!.modifiers[0].settings[setting]).toBe(value)
    expect(host.get().mode.active).toBe(false)
    act(() => host.get().editor.undo())
    expect(host.get().editor.getScene()).toEqual(added)
    act(() => host.get().editor.redo())
    expect(host.get().editor.getScene()).toEqual(updated)
    host.toggle(`Enable ${label} 1`, false)
    host.toggle(`Enable ${label} 1`, true)
    const before = host.get().editor.getScene()
    host.click('Collapse stack')
    expect(host.get().editor.getScene().layers[0].modifierStack).toBeUndefined()
    expect(host.get().mode.active).toBe(false)
    act(() => host.get().editor.undo())
    expect(host.get().editor.getScene()).toEqual(before)
  })

  it('keeps the selected modifier and its source settings when the source Edit session changes', () => {
    const host = mount()
    host.add('Path Simplify')
    act(() => host.input('Path Simplify Tolerance').props.onChange(.001))
    const updated = host.get().editor.getScene()
    act(() => { host.get().mode.enter('object') })
    host.click('Swap tab')
    expect(host.input('Path Simplify Tolerance')).toBeUndefined()
    host.click('Swap tab')
    act(() => host.get().mode.exit())
    expect(host.input('Path Simplify Tolerance').props.value).toBe(.001)
    expect(host.get().editor.getScene()).toBe(updated)
    expect(root!.root.findAllByProps({ 'data-panel': 'geometry-edit' })).toHaveLength(1)
  })

  it('starts with editable source, filters Edge targets, and opens the new modifier in place', () => {
    const host = mount()
    host.click('Edit Spline · Source')
    expect(host.get().controller.mode).toBe('point')
    act(() => host.get().controller.enter('edge', Object.keys(host.rectangle.segments).slice(0, 1)))
    host.add('Zig Zag')
    expect(items.filter(item => item.kind === 'action').map(item => item.label)).toEqual(['Zig Zag', 'Noise'])
    const scene = host.get().editor.getScene()
    const record = scene.layers[0].modifierStack!.modifiers[0]
    expect(record.settings.segmentIds).toEqual(Object.keys(host.rectangle.segments).slice(0, 1))
    expect(host.get().controller.active).toBe(true)
    expect(host.get().controller.mode).toBe('edge')
    expect(host.input('Zig Zag Amplitude')).toBeDefined()
    expect(projectModifierLayer(scene.layers[0]).spline).not.toEqual(scene.layers[0].spline)
    expect(scene.layers[0].spline).toEqual(host.scene.layers[0].spline)
    host.click('Edit Spline · Source')
    expect(host.get().controller.mode).toBe('edge')
    expect(host.get().controller.ids).toEqual(record.settings.segmentIds)
    expect(root!.root.findAllByType('p').some(node => node.children.join('') === 'Native source controls')).toBe(true)
  })

  it('edits the selected effect inline without leaving source mode', () => {
    const host = mount()
    act(() => { host.get().mode.enter('edge') })
    const { editor } = host.get(), { id } = editor.getScene().layers[0]
    act(() => editor.dispatchCommand(makeEditLayerEffectCmd(editor.getScene(), id, { kind: 'add', id: 'blur', type: 'blur' })))
    host.click('Effect · Blur')
    const fieldset = root!.root.findByProps({ 'aria-label': 'Blur settings' })
    expect(host.button('Effect · Blur').props['aria-expanded']).toBe(true)
    act(() => fieldset.findByType(ScrubInput).props.onChange(19))
    expect(host.get().editor.getScene().layers[0].effectsChain?.[0].params.radius).toBe(19)
    expect(host.get().controller.mode).toBe('edge')
  })

  it('expands the added modifier inside its row and keeps Result after effects', () => {
    const host = mount()
    host.add('Noise')
    host.add('Zig Zag')
    const { editor } = host.get(), layer = editor.getScene().layers[0]
    const [noise, zigzag] = layer.modifierStack!.modifiers
    const row = (id: string) => root!.root.findByProps({ 'data-modifier-id': id })
    const rowButton = (id: string) => row(id).findAllByType('button').find(button => 'aria-expanded' in button.props)!
    const opened = rowButton(zigzag.id)
    expect(opened.props['aria-expanded']).toBe(true)
    expect(row(zigzag.id).findByProps({ id: opened.props['aria-controls'] }).findAllByType(ScrubInput)).not.toHaveLength(0)
    expect(rowButton(noise.id).props['aria-expanded']).toBe(false)
    act(() => rowButton(noise.id).props.onClick())
    expect(row(zigzag.id).findAllByType(ScrubInput)).toHaveLength(0)
    expect(rowButton(noise.id).props['aria-expanded']).toBe(true)
    act(() => { host.get().mode.enter('edge') })
    act(() => editor.dispatchCommand(makeEditLayerEffectCmd(editor.getScene(), layer.id, { kind: 'add', id: 'end-blur', type: 'blur' })))
    host.click('Effect · Blur')
    expect(rowButton(noise.id).props['aria-expanded']).toBe(false)
    const buttons = root!.root.findAllByType('button')
    expect(buttons.indexOf(host.button('Result'))).toBeGreaterThan(buttons.indexOf(host.button('Effect · Blur')))
    expect(host.get().mode.active).toBe(true)
    host.click('Result')
    expect(host.button('Result').props['aria-pressed']).toBe(true)
    expect(host.get().mode.active).toBe(false)
    expect(host.input('Radius (px)')).toBeUndefined()
  })

  it('uses the renamed modifier in the same row and preserves identity over JSON and Undo', () => {
    const host = mount()
    host.add('Zig Zag')
    const before = host.get().editor.getScene()
    const name = root!.root.findAllByType(TextInput).find(input => input.props.fieldLabel === 'Modifier name')!
    act(() => name.props.onChange('Electric Border'))
    const after = host.get().editor.getScene()
    const record = after.layers[0].modifierStack!.modifiers[0]
    expect(record).toEqual({ ...before.layers[0].modifierStack!.modifiers[0], name: 'Electric Border' })
    expect(JSON.parse(JSON.stringify(after)).layers[0].modifierStack.modifiers[0]).toEqual(record)
    expect(root!.root.findAllByType('h4').some(node => node.children.join('') === 'Electric Border')).toBe(true)
    act(() => host.get().editor.undo())
    expect(host.get().editor.getScene()).toEqual(before)
  })

  it('keeps an invalid draft local and restores writable settings on correction', () => {
    const host = mount()
    host.add('Path Simplify')
    const before = host.get().editor.getScene()
    act(() => host.input('Path Simplify Tolerance').props.onChange(-1))
    expect(host.get().editor.getScene()).toBe(before)
    expect(root!.root.findByProps({ role: 'alert' }).children.join('')).toContain('tolerancePx')
    act(() => host.input('Path Simplify Tolerance').props.onChange(.01))
    expect(host.get().editor.getScene().layers[0].modifierStack!.modifiers[0].settings.tolerancePx).toBe(.01)
    expect(root!.root.findAllByProps({ role: 'alert' })).toHaveLength(0)
  })
})
