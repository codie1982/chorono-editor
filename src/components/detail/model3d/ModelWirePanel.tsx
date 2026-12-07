'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import { modelWireChannels, type ModelWireConnection } from '@/lib/model3d/wiring/modelWireSource'
import { detailButton } from '../DetailWorkspaceShell'
import { ModelNumber } from './ModelNumber'
import styles from './ModelTaskWorkspace.module.css'

type Channel = ReturnType<typeof modelWireChannels>[number]
type Endpoint = { groupKey: string; path: string }
type Draft = Omit<ModelWireConnection, 'id' | 'source' | 'target'> & {
  id?: string
  source: Endpoint
  target: Endpoint
}

interface ChannelGroup {
  key: string
  label: string
  channels: Channel[]
}

interface WirePanelProps {
  data: Model3DData
  targetHint?: string
  disabled?: boolean
  unavailableTargets: ReadonlySet<string>
  onSave(connection: ModelWireConnection): string | undefined
  onRemove(id: string): string | undefined
}

/** Keep the source/target pickers on stable owner IDs even when names repeat. */
function groupChannels(channels: readonly Channel[]): ReadonlyMap<string, ChannelGroup> {
  const groups = new Map<string, ChannelGroup>()
  for (const channel of channels) {
    let group = groups.get(channel.groupKey)
    if (!group) {
      group = { key: channel.groupKey, label: channel.group, channels: [] }
      groups.set(group.key, group)
    }
    group.channels.push(channel)
  }
  const names = new Map<string, number>()
  for (const group of Array.from(groups.values())) names.set(group.label, (names.get(group.label) ?? 0) + 1)
  for (const group of Array.from(groups.values())) {
    if ((names.get(group.label) ?? 0) > 1) group.label += ` · ${group.key}`
  }
  return groups
}

/** Scope each channel picker to one owner to keep large glTF scenes usable. */
function WireEndpoint({ kind, value, groups, blocked, onChange }: {
  kind: 'Source' | 'Target'
  value: Endpoint
  groups: ReadonlyMap<string, ChannelGroup>
  blocked(path: string): boolean
  onChange(value: Endpoint): void
}) {
  const group = groups.get(value.groupKey)
  const prefix = `Wire ${kind.toLowerCase()}`
  return <div className="grid min-w-0 gap-2"
    style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))' }}>
    <label className={styles.field}>{kind} object
      <select aria-label={`${prefix} object`} className="w-full" value={group?.key ?? ''}
        onChange={event => onChange({ groupKey: event.target.value, path: '' })}>
        <option value="">Choose an object</option>
        {Array.from(groups.values(), item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>
    </label>
    <label className={styles.field}>{kind} channel
      <select aria-label={`${prefix} channel`} className="w-full" value={value.path} disabled={!group}
        onChange={event => onChange({ ...value, path: event.target.value })}>
        <option value="">Choose a channel</option>
        {group?.channels.map(channel => {
          const unavailable = blocked(channel.path)
          return <option key={channel.path} value={channel.path} disabled={unavailable}>
            {channel.label}{channel.unit ? ` · ${channel.unit}` : ''}{unavailable ? ' · Unavailable' : ''}
          </option>
        })}
      </select>
    </label>
  </div>
}

/** Initialize an editor-only form from an optional contextual endpoint. */
function wireDraft(channels: ReadonlyMap<string, Channel>, hint?: string, wire?: ModelWireConnection): Draft {
  const endpoint = (path?: string): Endpoint => {
    const channel = path ? channels.get(path) : undefined
    return channel ? { path: channel.path, groupKey: channel.groupKey } : { path: '', groupKey: '' }
  }
  return wire ? { ...wire, source: endpoint(wire.source), target: endpoint(wire.target) }
    : { source: endpoint(), target: endpoint(hint), multiplier: 1, offset: 0, enabled: true }
}

/** Edit scene-owned 3D connections as a local form. Each successful action is
 * handed to the owner once for validation and Undo. A failed save keeps the
 * entire form so the user can correct the connection. */
export function ModelWirePanel({ data, targetHint, disabled = false, unavailableTargets, onSave, onRemove }: WirePanelProps) {
  const channels = useMemo(() => modelWireChannels(data), [data])
  const byPath = useMemo(() => new Map(channels.map(channel => [channel.path, channel])), [channels])
  const groups = useMemo(() => groupChannels(channels), [channels])
  const connections = data.wires?.connections ?? []
  const hintedDraft = useMemo(() => wireDraft(byPath, targetHint,
    targetHint ? data.wires?.connections.find(connection => connection.target === targetHint) : undefined),
  [byPath, data.wires, targetHint])
  const [draft, setDraft] = useState(hintedDraft)
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>()
  const errorRef = useRef<HTMLParagraphElement>(null)
  const lastHint = useRef(targetHint)
  // A contextual command can repoint an already open dock. Regular scene
  // refreshes and selection changes keep the user's in-progress Wire form.
  useEffect(() => {
    if (lastHint.current === targetHint) return
    lastHint.current = targetHint
    if (targetHint) {
      setDraft(hintedDraft)
      setFeedback(undefined)
    }
  }, [targetHint, hintedDraft])
  useEffect(() => {
    if (feedback?.error) errorRef.current?.focus()
  }, [feedback])
  const activeId = connections.some(connection => connection.id === draft.id) ? draft.id : undefined
  const targetBlocked = (path: string) => path === draft.source.path || draft.enabled && (
    unavailableTargets.has(path) || connections.some(connection => connection.id !== activeId && connection.enabled && connection.target === path)
  )
  const target = byPath.get(draft.target.path)
  const source = byPath.get(draft.source.path)
  const staleEdit = !!draft.id && !activeId
  const canSave = !staleEdit && !!source && !!target && !targetBlocked(target.path)
  const update = (edit: Partial<Draft>) => { setDraft(previous => ({ ...previous, ...edit })); setFeedback(undefined) }
  const reset = () => { setDraft(wireDraft(byPath)); setFeedback(undefined) }
  const describe = (path: string) => {
    const channel = byPath.get(path)
    return channel ? `${groups.get(channel.groupKey)?.label ?? channel.group} · ${channel.label}` : path
  }
  const save = () => {
    if (!source || !target || !canSave || disabled) return
    const { multiplier, offset, enabled } = draft
    const error = onSave({ id: activeId ?? `wire_${crypto.randomUUID().replaceAll('-', '')}`,
      source: source.path, target: target.path, multiplier, offset, enabled })
    if (error) { setFeedback({ message: error, error: true }); return }
    setDraft(wireDraft(byPath))
    setFeedback({ message: activeId ? 'Wire updated.' : 'Wire added.' })
  }
  const remove = () => {
    if (!activeId || disabled) return
    const error = onRemove(activeId)
    if (error) { setFeedback({ message: error, error: true }); return }
    setDraft(wireDraft(byPath))
    setFeedback({ message: 'Wire removed.' })
  }

  return <section aria-label="3D Wire Parameters" className={`${styles.panel} p-3`}>
    {connections.length > 0 && <ul aria-label="Scene wires" className={styles.list}>
      {connections.map(connection => <li key={connection.id}>
        <button type="button" className={`${styles.listButton} w-full flex-wrap justify-between`} aria-pressed={connection.id === activeId}
          aria-label={`Edit wire from ${describe(connection.source)} to ${describe(connection.target)}`}
          onClick={() => { setDraft(wireDraft(byPath, undefined, connection)); setFeedback(undefined) }}>
          <span className="min-w-0 break-words">
            {describe(connection.source)} <span aria-hidden="true">→</span> <span className="sr-only">to </span>{describe(connection.target)}
          </span>
          <span className={styles.muted}>{connection.enabled ? 'Enabled' : 'Disabled'}</span>
        </button>
      </li>)}
    </ul>}
    {groups.size ? <form onSubmit={event => { event.preventDefault(); save() }}>
      <fieldset className="min-w-0 space-y-3" disabled={disabled}>
        <legend className="mb-2 font-medium">{draft.id ? 'Edit wire' : 'New wire'}</legend>
        <WireEndpoint kind="Source" value={draft.source} groups={groups} blocked={path => path === draft.target.path}
          onChange={source => update({ source })} />
        <WireEndpoint kind="Target" value={draft.target} groups={groups} blocked={targetBlocked}
          onChange={target => update({ target })} />
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <ModelNumber layout="column" label="Multiplier" value={draft.multiplier} onChange={multiplier => update({ multiplier })}
            min={-1000} max={1000} step={.05} disabled={disabled} />
          <ModelNumber layout="column" label="Offset" value={draft.offset} onChange={offset => update({ offset })}
            min={-1e6} max={1e6} step={.05} disabled={disabled} unit={target?.unit || undefined} />
        </div>
        <label className="flex min-h-8 items-center gap-2">
          <input type="checkbox" checked={draft.enabled} onChange={event => update({ enabled: event.target.checked })} />
          Enable wire
        </label>
        {staleEdit && <p className={styles.muted}>This wire has been removed from the scene.</p>}
        {target && targetBlocked(target.path) && <p className={styles.muted}>Choose an available target channel.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={styles.primary} disabled={!canSave}>{activeId ? 'Save wire' : 'Add wire'}</button>
          {draft.id && <button type="button" className={detailButton} onClick={reset}>New wire</button>}
          {activeId && <button type="button" className={detailButton} onClick={remove}>Remove wire</button>}
        </div>
      </fieldset>
    </form> : <p className={styles.muted}>Add a model, camera, or light to create a wire.</p>}
    {feedback?.error ? <p ref={errorRef} role="alert" tabIndex={-1} className="break-words text-amber-200">{feedback.message}</p>
      : feedback && <p role="status" className={styles.muted}>{feedback.message}</p>}
  </section>
}
