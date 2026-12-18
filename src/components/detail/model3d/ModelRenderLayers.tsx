import { estimatedFrameBytes, passNames, supportedPasses, type RenderPass } from '@/lib/model3d/render/renderPasses'
import styles from './ModelRenderWorkspace.module.css'

/** Choose channels for a future job. A changed engine never silently discards
 * a selection. An incompatible box remains enabled solely to clear it. */
export function ModelRenderLayers({ passes, onChange, cpu, transparentToon = false, isolated = false, frames = 1, pixels }: {
  passes: readonly RenderPass[]
  onChange(passes: RenderPass[]): void
  cpu: boolean
  transparentToon?: boolean
  isolated?: boolean
  frames?: number
  pixels: number
}) {
  const available = supportedPasses(cpu || transparentToon, isolated)
  return <details className={styles.group}>
    <summary>Render Layers <small>{passes.map(pass => passNames[pass]).join(' + ')}</small></summary>
    <div className={styles.fields}>
      {supportedPasses(true, true).map(pass => {
        const checked = passes.includes(pass)
        return <label key={pass} className={styles.check}>
          <input type="checkbox" checked={checked} disabled={pass === 'beauty' || !checked && !available.includes(pass)}
            onChange={event => onChange(event.target.checked ? [...passes, pass] : passes.filter(item => item !== pass))} />
          {passNames[pass]}{pass === 'alpha' ? ' · Transparent' : pass === 'mask' ? ' · Selected model only' : ' · RGBA'}
        </label>
      })}
      {passes.some(pass => !available.includes(pass)) && <p role="alert">Clear unavailable layers or choose a compatible transparent scope.</p>}
      <p className={styles.hint}>{frames} {frames === 1 ? 'frame' : 'frames'} · Estimated frame data {(estimatedFrameBytes(pixels, frames, cpu) / 1048576).toFixed(1)} MiB</p>
      <p className={styles.hint}>Alpha and isolated masks share the transparent image. They add no render pass or extra frame files.</p>
    </div>
  </details>
}
