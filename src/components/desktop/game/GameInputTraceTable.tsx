'use client'

import { memo } from 'react'
import type { GameInputTraceRow } from '@/lib/game/input/gameInputTrace'
import styles from './gameInputSettings.module.css'

const deviceNames = { keyboard: 'Keyboard', gamepad: 'Gamepad', touch: 'Touch', system: 'System' } as const
const actions = { move: 'Move', jump: 'Jump', interact: 'Interact', pause: 'Pause', capture: 'Capture' } as const
const phases = { press: 'Press', release: 'Release', value: 'Value', clear: 'Clear', connected: 'Connected', disconnected: 'Disconnected' } as const

/** Format normalized coordinates to three decimals for the desktop diagnostic. */
export function formatGameInputVector(x: number, y: number): string {
  return `${Math.round(x * 1000) / 1000}, ${Math.round(y * 1000) / 1000}`
}

/** Present the latest bounded input trace first. Sequence remains the runtime's
 * observation order. The scroll area is keyboard-readable without live announcements. */
export const GameInputTraceTable = memo(function GameInputTraceTable({ rows, name = 'Input trace' }: {
  rows: readonly GameInputTraceRow[]
  name?: string
}) {
  if (!rows.length) return <p className={styles.hint}>No input events captured.</p>
  return <div className={styles.traceScroll} role="region" aria-label={`${name} scroll area`} tabIndex={0}>
    <table className={styles.traceTable} aria-label={name}>
      <thead><tr><th scope="col">Seq</th><th scope="col">Tick</th><th scope="col">Time (ms)</th><th scope="col">Device / Control</th>
        <th scope="col">Action</th><th scope="col">Event</th><th scope="col">Value</th><th scope="col">Consumer</th></tr></thead>
      <tbody>{rows.slice().reverse().map(row => <tr key={row.sequence} data-input-sequence={row.sequence} data-input-tick={row.tick}
        data-input-device={row.device} data-input-action={row.action} data-input-phase={row.phase}>
        <td>{row.sequence}</td><td>{row.tick}</td><td>{row.timestampMs?.toFixed(1) ?? '—'}</td>
        <td>{deviceNames[row.device]}{row.control ? ` · ${row.control}` : ''}</td><td>{actions[row.action]}</td>
        <td>{phases[row.phase]}</td><td>{row.x !== undefined && row.y !== undefined ? formatGameInputVector(row.x, row.y) :
          row.phase === 'press' ? '1' : row.phase === 'release' ? '0' : '—'}</td>
        <td>{row.context === 'transport' ? 'Transport' : 'Gameplay'}</td>
      </tr>)}</tbody>
    </table>
  </div>
})
