'use client'

import { keyedPropertyProps, useNumericPropertyInput } from '@/components/inputs/expressions/NumericPropertyContext'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import { sameKeyTime } from '@/lib/timeline/authoring/keyTimePolicy'
import { makeDeleteKfCmd } from '@/lib/editor/commands-keyframe'
import type { Keyframe } from '@/lib/types'
import { toast } from '@/lib/toast/toast'
import ContextMenu, { useContextMenu, type MenuItem } from '@/components/ui/ContextMenu'
import { EditIconButton } from '@/components/editorGeometry/EditIconButton'

/** Resolve neighbours on one channel without rounding authored local ms. */
function channelNeighbours(keys: readonly Keyframe[], timeMs: number, durationMs: number) {
  const exact: Keyframe[] = []
  let previous: Keyframe | undefined, next: Keyframe | undefined
  for (const key of keys) {
    if (key.timeMs < 0 || key.timeMs > durationMs) continue
    if (sameKeyTime(key.timeMs, timeMs)) exact.push(key)
    else if (key.timeMs < timeMs && (!previous || key.timeMs > previous.timeMs)) previous = key
    else if (key.timeMs > timeMs && (!next || key.timeMs < next.timeMs)) next = key
  }
  return { exact, previous, next }
}

/** Add or delete the exact active-Timeline key. Menu navigation targets only
 * this channel and keeps fractional authored times. Resolve commands against
 * a fresh source snapshot so an old menu cannot touch another channel. */
export function TimelinePropertyKey({ path, label, value, sampled, disabled }: {
  path: string
  label: string
  value: number | string | boolean
  sampled?: number | string | boolean
  disabled?: boolean
}) {
  const host = useNumericPropertyInput(path, label)
  const menu = useContextMenu()
  if (!host?.layer) return null
  const track = host.keyedTracks?.get(path)
  const timelineId = host.timelineId, timeMs = host.keyTimeMs
  const timeline = host.scene.timelines.find(item => item.id === timelineId)
  const target = `layers.${host.layerId}.${path}`
  const pose = host.poseDraft?.get(target)
  const neighbours = channelNeighbours(track?.keyframes ?? [], timeMs ?? NaN, timeline?.durationMs ?? 0)
  const keyProps = keyedPropertyProps(host)
  const hint = [keyProps['aria-description'], pose !== undefined ? `Pending value: ${pose}` : sampled === undefined ? undefined : `At playhead: ${sampled}`]
    .filter(Boolean).join(' · ') || 'Set the edited value at the current playhead'
  const blocked = disabled || host.keyAuthoring?.blocked || !timeline || timeMs === undefined || host.isTransactionActive?.()
  /** Recheck the addressed channel before deleting or seeking. Deleting a
   * legacy pair of coincident keys requires disambiguation in the Timeline. */
  function act(action: 'toggle' | 'delete' | 'previous' | 'next') {
    if (!host || disabled || host.keyAuthoring?.blocked || !timelineId || timeMs === undefined || host.isTransactionActive?.()) return
    const scene = host.getScene()
    const current = scene.timelines.find(item => item.id === timelineId)
    if (!current) return
    const keys = current.tracks.find(item => item.target === target)?.keyframes ?? []
    const around = channelNeighbours(keys, timeMs, current.durationMs)
    if (action === 'previous' || action === 'next') {
      const key = around[action]
      if (key) host.seekKeyTime?.(key.timeMs)
      return
    }
    try {
      if (around.exact.length > 1) throw new Error('Multiple keys share this time. Select the exact key in the Timeline.')
      if (around.exact.length === 1) {
        host.dispatch(makeDeleteKfCmd(timelineId, target, around.exact[0]))
        return
      }
      if (action === 'delete') return
      const plan = prepareSetKey(scene, { timelineId, layerIds: [host.layerId],
        timeMs, keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, pose ?? value]]) })
      if (!plan.command) toast.warning('Key not added', { detail: plan.diagnostics.map(item => item.reason).join(' ') })
      else host.dispatch(plan.command)
    } catch (error) {
      toast.warning('Key edit cancelled', { detail: (error as Error).message })
    }
  }
  const items: MenuItem[] = [
    { kind: 'action', label: 'Previous key', disabled: !neighbours.previous || !host.seekKeyTime, onSelect: () => act('previous') },
    { kind: 'action', label: 'Next key', disabled: !neighbours.next || !host.seekKeyTime, onSelect: () => act('next') },
    ...(neighbours.exact.length ? [{ kind: 'action' as const, label: 'Delete key', disabled: neighbours.exact.length !== 1, onSelect: () => act('delete') }] : []),
  ]
  return <><EditIconButton label={`${neighbours.exact.length ? 'Delete' : 'Set'} key for ${label}`} hint={hint}
    style={keyProps.style} data-keyframe-state={keyProps['data-keyframe-state']}
    disabled={blocked} aria-haspopup="menu" aria-expanded={menu.isOpen}
    icon={<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14">
      <path d="M8 2.5 13.5 8 8 13.5 2.5 8z" stroke="currentColor"
        fill={keyProps['data-keyframe-state'] === 'key-at-playhead' ? 'currentColor' : 'none'} />
    </svg>}
    onClick={() => act('toggle')}
    onContextMenu={event => { event.stopPropagation(); menu.open(event) }}
    onKeyDown={event => {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
      event.preventDefault(); event.stopPropagation()
      const box = event.currentTarget.getBoundingClientRect()
      menu.open({ clientX: box.left, clientY: box.bottom })
    }} />
    {menu.state && !blocked && <ContextMenu {...menu.state} items={items} label={`Keys for ${label}`}
      onClose={menu.close} autoFocus />}
  </>
}
