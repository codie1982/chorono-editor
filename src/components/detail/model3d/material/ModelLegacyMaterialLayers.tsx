'use client'

import type { MaterialNode } from '@/lib/model3d/material/materialStack'
import { ModelNumber } from '../ModelNumber'
import styles from './ModelMaterialNodes.module.css'

const labels = { surface: 'Surface Layer', color: 'Color Layer', roughness: 'Roughness Layer', metalness: 'Metallic Layer' }

/** Preserve authoring of pre-graph layers at their existing place in Base Material evaluation. */
export function ModelLegacyMaterialLayers({ stack, onChange }: { stack: readonly MaterialNode[]; onChange(stack: readonly MaterialNode[]): void }) {
  return <details><summary>Existing layers ({stack.length})</summary>
    {stack.map((node, index) => {
      /** Keep the legacy layer's stable identity and only edit its typed fields. */
      const update = (change: { enabled?: boolean; mix?: number; color?: string; roughness?: number; metalness?: number }) =>
        onChange(stack.map(layer => layer.id === node.id ? { ...layer, ...change } : layer))
      /** Reorder an existing layer in its base-surface chain. */
      const move = (offset: number) => {
        const next = [...stack], position = index + offset
        if (position < 0 || position >= next.length) return
        next[index] = next[position]; next[position] = node; onChange(next)
      }
      return <fieldset key={node.id}><legend>{index + 1} · {labels[node.kind]}</legend>
        <label className={styles.enabled}><input type="checkbox" checked={node.enabled} onChange={event => update({ enabled: event.target.checked })} />Enabled</label>
        <ModelNumber label="Mix (%)" min={0} max={100} step={1} value={node.mix * 100} onChange={mix => update({ mix: mix / 100 })} />
        {'color' in node && <label className={styles.color}>Layer color<input type="color" value={node.color} onChange={event => update({ color: event.target.value })} /></label>}
        {'roughness' in node && <ModelNumber label="Layer roughness" min={0} max={1} value={node.roughness} onChange={roughness => update({ roughness })} />}
        {'metalness' in node && <ModelNumber label="Layer metallic" min={0} max={1} value={node.metalness} onChange={metalness => update({ metalness })} />}
        <div className={styles.actions}>
          <button type="button" disabled={index === 0} onClick={() => move(-1)}>Move earlier</button>
          <button type="button" disabled={index === stack.length - 1} onClick={() => move(1)}>Move later</button>
          <button type="button" onClick={() => onChange(stack.filter(layer => layer.id !== node.id))}>Remove layer</button>
        </div>
      </fieldset>
    })}
  </details>
}
