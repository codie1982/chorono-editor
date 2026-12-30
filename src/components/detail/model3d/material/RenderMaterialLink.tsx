import { shaderReport, type ToonSurface } from '@/lib/model3d/material/toonSurface'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import styles from '../ModelRenderWorkspace.module.css'

export interface RenderSlotSelection {
  name: string
  slotId: string
  contactTarget?: {instanceId:string;nodeId:string;slotId:string}
  surface?: ToonSurface
  blocked: boolean
  openOutput(): void
}

const names: Record<string,string> = {
  inherit: 'From source', softToon: 'Soft Toon', celToon: 'Cel Toon',
  pbr: 'PBR', unlit: 'Unlit', contours: 'Contour profile', 'from GLB': 'From GLB',
}

/** Explain how the current selection will render without mutating the slot
 * or a previous job. The workspace owns navigation and draft transaction guards. */
export function RenderMaterialLink({ selection, settings, integrated }: {
  selection?: RenderSlotSelection
  settings: ModelRenderSettings
  integrated: boolean
}) {
  if (!selection) return <p className={styles.hint}>Select one mesh to inspect its material slot.</p>
  const report = shaderReport(settings, selection.surface)
  const authored = names[report.requested.family] ?? report.requested.family
  const effective = names[report.effective.family] ?? report.effective.family
  const custom = selection.surface?.family === 'celToon' || selection.surface?.family === 'softToon'
  const dormant = custom && !(integrated && settings.device === 'cpu' && settings.shader === 'toon')
  return <div className={styles.field}>
    <p className={styles.hint}>Selected slot · {selection.slotId} · {selection.name}</p>
    <p aria-live="polite" className={styles.hint}>
      Material · {authored} · Output · {integrated ? effective : 'GLB service'}
      {dormant && ' · Slot ramp inactive. Use Desktop CPU with Toon.'}
    </p>
    <button className={styles.button} type="button" disabled={selection.blocked}
      onClick={selection.openOutput}>Edit Material Output</button>
  </div>
}
