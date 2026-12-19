import { expect, it, vi } from 'vitest'
import type { Keyframe } from '@/lib/types'
import type { MenuItem } from '@/components/ui/ContextMenu'
import { buildKeyframeMenu, buildOutOfRangeSubmenu, buildPropertyRowMenu } from './keyframeMenuItems'

/** Find a named command, ignoring padding used for inactive checkmarks. */
function command(items: MenuItem[], label: string) {
  const row = items.find(item => item.kind === 'action' && item.label.trim() === label)
  if (row?.kind !== 'action') throw Error('Missing command ' + label)
  return row
}

/** Require a menu group and expose its children for keyboard-equivalent selection. */
function group(item: MenuItem | undefined) {
  if (item?.kind !== 'submenu') throw Error('Missing submenu')
  return item
}

const key: Keyframe = { id: 'x1', timeMs: 120, value: 9, easing: { type: 'customBezier' } }

it('targets the selected key for editing, interpolation, tangent and cross-view commands', () => {
  const editValue = vi.fn(), editTime = vi.fn(), setEasing = vi.fn(), setTangentMode = vi.fn()
  const duplicateKf = vi.fn(), convertToHold = vi.fn(), showInOther = vi.fn()
  const menu = buildKeyframeMenu(key, { editValue, editTime, setEasing, setTangentMode,
    duplicateKf, convertToHold, showInOther, mirrorTiming: vi.fn(), reverseValues: vi.fn() })
  for (const label of ['Edit Value…', 'Edit Time…', 'Duplicate', 'Convert to Hold', 'Show in Other View']) {
    const row = command(menu, label)
    expect(row.disabled).toBe(false)
    row.onSelect()
  }
  for (const handler of [editValue, editTime, duplicateKf, convertToHold]) expect(handler).toHaveBeenCalledExactlyOnceWith(key)
  expect(showInOther).toHaveBeenCalledOnce()
  expect(command(menu, 'Mirror Timing').disabled).toBe(true)
  expect(command(menu, 'Reverse Values').disabled).toBe(true)
  const [easing, tangents] = menu.filter(item => item.kind === 'submenu')
  command(easing.items, 'Ease In/Out').onSelect()
  expect(setEasing).toHaveBeenCalledExactlyOnceWith(key, 'easeInOut')
  expect(tangents.disabled).toBe(false)
  command(tangents.items, 'Aligned').onSelect()
  expect(setTangentMode).toHaveBeenCalledExactlyOnceWith(key, 'aligned')
  expect(command(tangents.items, 'Auto (soon)').disabled).toBe(true)
})

it('enables selection operations and prevents single-key edits on a multi-selection', () => {
  const menu = buildKeyframeMenu({ ...key, easing: { type: 'linear' } }, {
    editValue: vi.fn(), editTime: vi.fn(), mirrorTiming: vi.fn(), reverseValues: vi.fn(),
    showInOther: vi.fn(), showInOtherLabel: 'Show in Dope Sheet',
  }, 3)
  for (const label of ['Edit Value (3)…', 'Edit Time (3)…', 'Duplicate']) expect(command(menu, label).disabled).toBe(true)
  for (const label of ['Mirror Timing', 'Reverse Values', 'Show in Dope Sheet']) expect(command(menu, label).disabled).toBe(false)
  expect(group(menu.find(row => row.kind === 'submenu' && row.label === 'Tangent Mode')).disabled).toBe(true)
})

it('changes one range boundary at a time and preserves authored timing when upgrading legacy modes', () => {
  const set = vi.fn()
  const initial = group(buildOutOfRangeSubmenu(undefined, set))
  expect(command(group(initial.items[0]).items, '✓ Constant').disabled).toBe(false)
  command(group(initial.items[1]).items, 'Ping Pong').onSelect()
  expect(set).toHaveBeenCalledWith({ version: 2, before: 'constant', after: 'pingPong' })
  const legacy = Object.freeze({ before: 'linear', after: 'loop', rangeStartMs: 120, loopBlendMs: 30 } as const)
  const edited = group(buildOutOfRangeSubmenu(legacy, set))
  command(group(edited.items[0]).items, 'Relative Repeat').onSelect()
  expect(set).toHaveBeenLastCalledWith({ ...legacy, version: 2, before: 'relativeRepeat' })
  command(group(edited.items[1]).items, 'Cycle').onSelect()
  expect(set).toHaveBeenLastCalledWith({ ...legacy, version: 2, after: 'cycle' })
})

it('offers the opposite curve visibility action without enabling unavailable track commands', () => {
  const handlers = { showInCurveEditor: vi.fn(), hideFromCurveEditor: vi.fn() }
  const hidden = buildPropertyRowMenu(handlers, false)
  command(hidden, 'Show in Curve Editor').onSelect()
  expect(handlers.showInCurveEditor).toHaveBeenCalledOnce()
  expect(handlers.hideFromCurveEditor).not.toHaveBeenCalled()
  expect(command(hidden, 'Delete All Keyframes').disabled).toBe(true)
  command(buildPropertyRowMenu(handlers, true), 'Hide from Curve Editor').onSelect()
  expect(handlers.hideFromCurveEditor).toHaveBeenCalledOnce()
})
