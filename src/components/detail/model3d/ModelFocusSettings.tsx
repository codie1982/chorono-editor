import type { RenderFocus } from '@/lib/model3d/render/renderComposition'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

export const defaultFocus: RenderFocus = { distance: 3, radius: 6, protectEdges: true }

/** Share the same axial distance, blur limit and edge rule before and after capture. */
export function ModelFocusSettings({ value, change }: { value: RenderFocus; change(next: RenderFocus): void }) {
  return <>
    <ModelNumber label="Focus distance" unit="scene units" min={.001} max={1e6} step={.01} resetValue={3}
      value={value.distance} onChange={distance => change({ ...value, distance })} />
    <ModelNumber label="Max blur" unit="px" min={1} max={24} step={1} integer resetValue={6}
      value={value.radius} onChange={radius => change({ ...value, radius })} />
    <label className={styles.check}><input type="checkbox" checked={value.protectEdges}
      onChange={event => change({ ...value, protectEdges: event.target.checked })} />Protect foreground edges</label>
    <p className={styles.hint}>Uses camera Z. Blur can spread across edges. Hidden surfaces cannot be recovered.</p>
  </>
}
