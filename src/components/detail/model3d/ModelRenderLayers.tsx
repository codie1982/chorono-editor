import { transportPasses, estimatedFrameBytes, isDataPass, passNames, supportedPasses, type RenderPass } from '@/lib/model3d/render/renderPasses'
import { ModelNumber } from './ModelNumber'
import { ModelFocusSettings } from './ModelFocusSettings'
import type { RenderFocus } from '@/lib/model3d/render/renderComposition'
import styles from './ModelRenderWorkspace.module.css'

/** Choose channels for a future job. A changed engine never silently discards
 * a selection. An incompatible box remains enabled solely to clear it. */
export function ModelRenderLayers({ transport, compactBeauty, passes, onChange, cpu, indirect, diffuse, shader, ao, onAo, focus, onFocus, transparentToon = false, isolated = false, visibleTarget, frames = 1, pixels }: {
  passes: readonly RenderPass[]
  onChange(passes: RenderPass[]): void
  cpu: boolean
  transport?: boolean
  compactBeauty?: boolean
  diffuse?: boolean
  indirect?: boolean
  shader?: string
  focus?: RenderFocus
  onFocus?(value: RenderFocus): void
  ao?: { radius: number; samples: number }
  onAo?(value: { radius: number; samples: number }): void
  transparentToon?: boolean
  isolated?: boolean
  visibleTarget?: string
  frames?: number
  pixels: number
}) {
  const available = supportedPasses(cpu, isolated, transparentToon, !!visibleTarget, shader, diffuse, transport)
  return <details className={styles.group}>
    <summary>Render Layers <small>{passes.map(pass => passNames[pass]).join(' + ')}</small></summary>
    <div className={styles.fields}>
      {[...supportedPasses(true, true, false, true, 'pbr', true), ...transportPasses, 'clean' as const, 'outline' as const,'faceShadow' as const,'indirectDiffuse' as const].map(pass => {
        const checked = passes.includes(pass)
        const transportChannel = transportPasses.some(item => item === pass)
        if (transportChannel && !transport && !checked) return null
        const diffuseChannel = ['directBeautyLinear','diffuseGiRaw','diffuseGiApplied','giEligibleCoverage','giDepthMean'].includes(pass)
        if (diffuseChannel && !diffuse && !checked) return null
        return <label key={pass} className={styles.check}>
          <input type="checkbox" checked={checked} disabled={pass === 'beauty' || !checked && (!available.includes(pass)||pass==='indirectDiffuse'&&!indirect)}
            onChange={event => onChange(event.target.checked ? [...passes, pass] : passes.filter(item => item !== pass))} />
          {passNames[pass]} · {pass === 'beauty' ? 'RGBA' : pass === 'alpha' ? 'Transparent' : pass === 'mask' ? 'Selected model only'
            : !cpu ? 'CPU only' : pass === 'visibleMask' ? visibleTarget ?? 'Select a model in full scene'
            : transportChannel ? pass === 'rawBeauty' ? 'Before filter · RGBA32F' : pass === 'sampleAO' ? 'Coverage × visibility' : pass.endsWith('Delta') ? 'Signed RGB · gray = zero' : 'Linear RGB32F'
            : diffuseChannel ? !diffuse ? 'Enable Diffuse GI' : pass === 'giEligibleCoverage' || pass === 'giDepthMean' ? 'float32' : 'Linear RGB32F'
            : pass === 'indirectDiffuse' ? indirect?'Before gain · RGB32F':'Enable CPU Toon GI'
            : pass === 'faceShadow' ? 'Toon · SDF shadow weight' : pass === 'clean' ? 'Toon · without ink' : pass === 'outline' ? 'Toon · ink only'
            : pass === 'dof' ? 'Baked color · RGBA32F' : pass === 'ao' ? 'Accessibility · float32'
            : pass === 'specular' ? 'PBR · direct light' : pass === 'reflection' ? 'PBR · environment only'
            : pass === 'depth' ? 'Camera Z · float32' : pass === 'normal' ? 'World XYZ · float32' : 'uint32'}
        </label>
      })}
      {cpu && shader==='toon' && <p className={styles.hint}>Keep Clean and Outline to edit ink on Beauty before refocusing in Export. Enable outlines in Material Output first.</p>}
      {cpu && <p className={styles.hint}>Choose Depth / Z to adjust focus later in Export. Choose Depth of Field for a fixed color layer. Beauty stays sharp.</p>}
      {passes.includes('dof') && focus && onFocus && <ModelFocusSettings value={focus} change={onFocus} />}
      {(passes.includes('ao') || passes.includes('sampleAO')) && ao && onAo && <>
        <ModelNumber label="AO radius" unit="scene units" min={.001} max={10000} step={.01} resetValue={1}
          value={ao.radius} onChange={radius => onAo({ ...ao, radius })} />
        <ModelNumber label="AO samples" integer min={1} max={128} step={1} resetValue={16}
          value={ao.samples} onChange={samples => onAo({ ...ao, samples })} />
        <p className={styles.hint}>White is open. Black is occluded or empty. AO leaves Beauty unchanged.</p>
      </>}
      {(passes.includes('specular') || passes.includes('reflection')) && <p className={styles.hint}>Linear RGB contributions already included in Beauty. Reflection uses ambient light only.</p>}
      {passes.some(pass => !available.includes(pass)) && <p role="alert">Clear unavailable layers or choose a compatible engine and model scope.</p>}
      <p className={styles.hint}>{frames} {frames === 1 ? 'frame' : 'frames'} · Estimated frame data {(estimatedFrameBytes(pixels, frames, cpu, passes, compactBeauty) / 1048576).toFixed(1)} MiB</p>
      {compactBeauty && cpu && <p className={styles.hint}>{passes.some(isDataPass) ? 'Data layers require linear RAW.' : 'Compact Beauty saves PNG with coverage. Linear RAW will be unavailable.'}</p>}
      {passes.some(isDataPass) && <p className={styles.hint}>Raw data stays with the render job. ID, Depth and Normal sample the pixel center. Visible Mask follows the selected model through occlusion.</p>}
      <p className={styles.hint}>Alpha and isolated masks share the transparent image. They add no render pass or extra frame files.</p>
    </div>
  </details>
}
