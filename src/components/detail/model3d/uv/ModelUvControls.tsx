'use client'

import { useState } from 'react'
import { MAX_UV_COORDINATE, MODEL_UV_ATTRIBUTES, type ModelUvChannel, type ModelUvEdit, type UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Present stable mesh-local channels. Selection of an edit target is view
 * state. Only the explicit channel and coordinate actions emit source patches. */
export function ModelUvControls({ channels, channel, pointId, pointIds, disabled, previewing, onChannel, onPoint, onEdit }: {
  channels: readonly ModelUvChannel[]
  channel: ModelUvChannel
  pointId: string
  pointIds: readonly string[]
  disabled?: boolean
  previewing?: boolean
  onChannel(id: string): void
  onPoint(id: string): void
  onEdit(edit: ModelUvEdit): void
}) {
  const index = channels.indexOf(channel)
  const point = channel.points[pointId]
  return <div className={styles.uvControls}>
    <div className={styles.section}>
      <h3>UV channels</h3>
      <label className={styles.field}>Edit channel
        <select value={channel.id} disabled={previewing} onChange={event => onChannel(event.target.value)}>
          {channels.map(item => <option key={item.id} value={item.id}>
            {item.name === `UV${item.set}` ? item.name : `UV${item.set} · ${item.name}`}
          </option>)}
        </select>
      </label>
      <div className={styles.uvActions}>
        <button type="button" className={styles.listButton} disabled={disabled || channels.length >= MODEL_UV_ATTRIBUTES.length}
          onClick={() => onEdit({ kind: 'duplicate', channelId: channel.id, id: `uv_${crypto.randomUUID().replaceAll('-', '')}` })}>Duplicate UV channel</button>
        <button type="button" className={styles.listButton} disabled={disabled || index === 0}
          onClick={() => onEdit({ kind: 'reorder', channelId: channel.id, offset: -1 })}>Move up</button>
        <button type="button" className={styles.listButton} disabled={disabled || index === channels.length - 1}
          onClick={() => onEdit({ kind: 'reorder', channelId: channel.id, offset: 1 })}>Move down</button>
      </div>
      <ChannelName key={`${channel.id}:${channel.name}`} channel={channel} disabled={disabled} onEdit={onEdit} />
      <dl className={styles.facts}><dt>Render attribute</dt><dd>UV{channel.set}</dd></dl>
    </div>
    <div className={styles.section}>
      <h3>UV point</h3>
      <label className={styles.field}>Point
        <select value={pointId} disabled={previewing} onChange={event => onPoint(event.target.value)}>
          {pointIds.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
      </label>
      {point && <PointCoordinates key={`${channel.id}:${pointId}:${point.join(',')}`} point={point} disabled={disabled}
        apply={uv => onEdit({ kind: 'point', channelId: channel.id, pointId, uv })} />}
    </div>
  </div>
}

/** Keep a pending name local until the user confirms it. */
function ChannelName({ channel, disabled, onEdit }: {
  channel: ModelUvChannel; disabled?: boolean; onEdit(edit: ModelUvEdit): void
}) {
  const [name, setName] = useState(channel.name)
  return <form className={styles.uvControls} onSubmit={event => {
    event.preventDefault()
    if (!disabled && name.trim() && name.trim() !== channel.name) onEdit({ kind: 'rename', channelId: channel.id, name })
  }}>
    <label className={styles.field}>Channel name
      <input value={name} maxLength={60} onChange={event => setName(event.target.value)} disabled={disabled} />
    </label>
    <button type="submit" className={styles.listButton} disabled={disabled || !name.trim() || name.trim() === channel.name}>Rename channel</button>
  </form>
}

/** Preview a finite coordinate pair locally and commit it as one Undo step. */
function PointCoordinates({ point, disabled, apply }: {
  point: UvPoint; disabled?: boolean; apply(point: UvPoint): void
}) {
  const [uv, setUv] = useState<UvPoint>(point)
  const dirty = uv[0] !== point[0] || uv[1] !== point[1]
  return <div className={styles.uvControls}>
    <ModelNumber label="U" step={.01} min={-MAX_UV_COORDINATE} max={MAX_UV_COORDINATE} value={uv[0]}
      onChange={value => setUv(current => [value, current[1]])} disabled={disabled} />
    <ModelNumber label="V" step={.01} min={-MAX_UV_COORDINATE} max={MAX_UV_COORDINATE} value={uv[1]}
      onChange={value => setUv(current => [current[0], value])} disabled={disabled} />
    <div className={styles.uvActions}>
      <button type="button" className={styles.primary} disabled={disabled || !dirty} onClick={() => apply(uv)}>Apply UV point</button>
      {dirty && <button type="button" className={styles.listButton} onClick={() => setUv(point)}>Cancel point edit</button>}
    </div>
  </div>
}
