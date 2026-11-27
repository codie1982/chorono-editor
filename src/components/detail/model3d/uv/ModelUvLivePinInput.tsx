'use client'

import { useState } from 'react'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { LiveUvPinHandle } from '@/lib/model3d/uv/unwrap/uvLivePinHandles'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Keyboard-accessible alternative to dragging an atlas pin. Field edits
 * stay local until the user requests a validated final-quality preview. */
export function ModelUvLivePinInput({ handle, target, disabled, onMove }: {
  handle: LiveUvPinHandle
  target: UvPoint
  disabled: boolean
  onMove(id: string, point: UvPoint): void
}) {
  const [uv, setUv] = useState(target)
  return <>
    <ModelNumber label="Live pin U" value={uv[0]} min={-4096} max={4096} step={.01} disabled={disabled}
      onChange={u => setUv([u, uv[1]])} />
    <ModelNumber label="Live pin V" value={uv[1]} min={-4096} max={4096} step={.01} disabled={disabled}
      onChange={v => setUv([uv[0], v])} />
    <button type="button" className={styles.listButton} disabled={disabled || uv.every((value, axis) => value === target[axis])}
      onClick={() => onMove(handle.id, uv)}>Preview pin move</button>
  </>
}
