import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { emptyScene, newSplineLayerFromData, newTimeline } from '@/lib/defaults'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeSetModifierSettingsCmd, prepareAddModifier } from '@/lib/editor/modifiers/commands'
import { geometryModifierRegistry } from '@/lib/modifiers'
import { modifierParameterPath } from '@/lib/modifiers/parameterAnimation'
import { createPolylineSpline } from '@/lib/spline'
import { NumericPropertyProvider } from '../inputs/expressions/NumericPropertyContext'
import ContextMenu from '../ui/ContextMenu'
import { ModifierSettingsForm } from './ModifierSettingsForm'

it('toggles the exact inspector key on the active Timeline and restores it with Undo', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const layer = newSplineLayerFromData(createPolylineSpline([{ x: 0, y: 0 }, { x: 100, y: 0 }], false))
  const timeline = newTimeline()
  const base = { ...emptyScene(), layers: [layer], timelines: [timeline] }
  const added = prepareAddModifier(base, layer.id, 'zigZag')
  const path = modifierParameterPath(added.modifierId, 'amplitudePx')
  const nearKey = { id: 'near', timeMs: 300.25, value: 9, easing: { type: 'linear' as const } }
  const previousKey = { ...nearKey, id: 'before', timeMs: 100.125 }
  const otherKey = { ...nearKey, id: 'other', timeMs: 300 }
  const target = `layers.${layer.id}.${path}`
  const other = { ...newTimeline(), tracks: [{ target, keyframes: [otherKey] }] }
  const modified = { ...added.command.execute(base), timelines: [
    { ...timeline, tracks: [{ target, keyframes: [previousKey, nearKey] }] }, other,
  ] }
  let source = makeSetModifierSettingsCmd(modified, layer.id, added.modifierId, { amplitudePx: 14 }).execute(modified)
  let renderer: ReactTestRenderer | undefined
  const dispatch = vi.fn((command: EditorCommand) => {
    source = command.execute(source)
  })
  const seekKeyTime = vi.fn()
  const host = (timeMs: number) => {
    const current = source.layers[0], record = current.modifierStack!.modifiers[0]
    return <NumericPropertyProvider scene={source} layerId={layer.id} timelineId={timeline.id}
      dispatch={dispatch} timeMs={timeMs} getScene={() => source} seekKeyTime={seekKeyTime}>
      <ModifierSettingsForm layer={current} modifierId={record.id} settings={record.settings}
        descriptor={geometryModifierRegistry.get(record.type).descriptor} assets={[]}
        onChange={settings => dispatch(makeSetModifierSettingsCmd(source, current.id, record.id, settings))} />
    </NumericPropertyProvider>
  }
  try {
    act(() => { renderer = create(host(300)) })
    const button = () => renderer!.root.findAllByType('button').find(node => /^(Set|Delete) key for Zig Zag Amplitude$/.test(node.props['aria-label']))!
    const input = () => renderer!.root.findAllByType('input').find(node => node.props['aria-label'] === 'Zig Zag Amplitude')!
    expect(button()).toBeDefined()
    act(() => button().props.onClick())
    const addedKey = source.timelines[0].tracks[0].keyframes[1]
    expect(addedKey).toMatchObject({ timeMs: 300, value: 14 })
    act(() => renderer!.update(host(300)))
    expect(button().props['data-keyframe-state']).toBe('key-at-playhead')
    expect(input().props['data-keyframe-state']).toBe('key-at-playhead')
    expect(button().props['aria-description']).toContain('At playhead: 14')
    expect(button().props['aria-label']).toBe('Delete key for Zig Zag Amplitude')
    act(() => button().props.onContextMenu({ stopPropagation() {}, preventDefault() {}, clientX: 20, clientY: 30 }))
    const menu = renderer!.root.findByType(ContextMenu)
    const [previous, next, remove] = menu.props.items
    expect([previous.label, next.label, remove.label]).toEqual(['Previous key', 'Next key', 'Delete key'])
    act(() => previous.onSelect())
    act(() => next.onSelect())
    expect(seekKeyTime.mock.calls).toEqual([[100.125], [300.25]])
    expect(dispatch).toHaveBeenCalledTimes(1)
    act(() => menu.props.onClose())
    act(() => button().props.onClick())
    expect(source.timelines[0].tracks[0].keyframes).toEqual([previousKey, nearKey])
    expect(source.timelines[1]).toEqual(other)
    const deletion = dispatch.mock.calls.at(-1)![0]
    source = deletion.undo(source)
    expect(source.timelines[0].tracks[0].keyframes).toEqual([previousKey, addedKey, nearKey])
    act(() => renderer!.update(host(350)))
    expect(button().props['data-keyframe-state']).toBe('animated')
    expect(input().props['data-keyframe-state']).toBe('animated')
  } finally {
    if (renderer) act(() => renderer!.unmount())
    vi.unstubAllGlobals()
  }
})
