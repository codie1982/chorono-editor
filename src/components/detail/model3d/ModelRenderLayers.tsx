import { estimatedFrameBytes, isDataPass, passNames, supportedPasses, type RenderPass } from '@/lib/model3d/render/renderPasses'
import styles from './ModelRenderWorkspace.module.css'

/** Choose channels for a future job. A changed engine never silently discards
 * a selection. An incompatible box remains enabled solely to clear it. */
export function ModelRenderLayers({ passes, onChange, cpu, transparentToon = false, isolated = false, visibleTarget, frames = 1, pixels }: {
  passes: readonly RenderPass[]
  onChange(passes: RenderPass[]): void
  cpu: boolean
  transparentToon?: boolean
  isolated?: boolean
  visibleTarget?: string
  frames?: number
  pixels: number
}) {
  const available = supportedPasses(cpu, isolated, transparentToon, !!visibleTarget)
  return <details className={styles.group}>
    <summary>Render Layers <small>{passes.map(pass => passNames[pass]).join(' + ')}</small></summary>
    <div className={styles.fields}>
      {supportedPasses(true, true, false, true).map(pass => {
        const checked = passes.includes(pass)
        return <label key={pass} className={styles.check}>
          <input type="checkbox" checked={checked} disabled={pass === 'beauty' || !checked && !available.includes(pass)}
            onChange={event => onChange(event.target.checked ? [...passes, pass] : passes.filter(item => item !== pass))} />
          {passNames[pass]} · {pass === 'beauty' ? 'RGBA' : pass === 'alpha' ? 'Transparent' : pass === 'mask' ? 'Selected model only'
            : !cpu ? 'CPU only' : pass === 'visibleMask' ? visibleTarget ?? 'Select a model in full scene'
            : pass === 'depth' ? 'Camera Z · float32' : pass === 'normal' ? 'World XYZ · float32' : 'uint32'}
        </label>
      })}
      {passes.some(pass => !available.includes(pass)) && <p role="alert">Clear unavailable layers or choose a compatible engine and model scope.</p>}
      <p className={styles.hint}>{frames} {frames === 1 ? 'frame' : 'frames'} · Estimated frame data {(estimatedFrameBytes(pixels, frames, cpu, passes) / 1048576).toFixed(1)} MiB</p>
      {passes.some(isDataPass) && <p className={styles.hint}>Raw data stays with the render job. ID, Depth and Normal sample the pixel center. Visible Mask follows the selected model through occlusion.</p>}
      <p className={styles.hint}>Alpha and isolated masks share the transparent image. They add no render pass or extra frame files.</p>
    </div>
  </details>
}
