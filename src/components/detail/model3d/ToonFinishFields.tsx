'use client'
import { useId } from 'react'
import { defaultToonFinish, type ToonFinish } from '@/lib/model3d/renderSettings/toonFinish'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

/** Desktop CPU Toon output only. Numeric inputs use the inspector's shared
 * scrub/reset contract. Switching looks never edits the authored materials. */
export function ToonFinishFields({value,onChange}:{value:ModelRenderSettings;onChange:(next?:ToonFinish)=>void}) {
  const hint=useId(),v=value.toonFinish
  const blocked=value.samples<2 || value.width*value.height>2048**2
  const update=(patch:Partial<ToonFinish>)=>onChange({...defaultToonFinish,...v,...patch})
  return <section className={styles.group} aria-label="Toon finish">
    <div className={styles.fields}>
      <label className={styles.check}>
        <input type="checkbox" checked={!!v} disabled={blocked && !v} aria-describedby={hint}
          onChange={e=>onChange(e.target.checked?{...defaultToonFinish}:undefined)}/> Toon finish
      </label>
      <p id={hint} className={styles.hint}>{blocked?'Choose two or more samples and up to 4,194,304 pixels.':
        'Local CPU output only. Use the final frame size to judge fine lines.'}</p>
      {v && <>
        <label className={styles.check}>
          <input type="checkbox" checked={!!v.compactBeauty} onChange={e=>update({compactBeauty:e.target.checked})}/>
          Compact Beauty
        </label>
        <p className={styles.hint}>Save PNG only for Beauty, Alpha and Mask. Selecting a data layer keeps linear RAW.</p>
        <label>Lighting and materials
          <select value={v.look} onChange={e=>update({look:e.target.value==='studio'?'studio':'authored'})}>
            <option value="authored">Use scene settings</option>
            <option value="studio">Soft cel studio</option>
          </select>
        </label>
        {v.look==='studio' && <p className={styles.hint}>Overrides the directional key, ambient light and Cel bands for this render.
          Key shadows, painted regions and face SDF are bypassed. Point lights remain active.</p>}
        <ModelNumber label="Shadow transition" unit="px" min={1} max={2} step={.1} value={v.shadowWidthPx}
          resetValue={defaultToonFinish.shadowWidthPx} onChange={shadowWidthPx=>update({shadowWidthPx})}/>
        <label className={styles.check}><input type="checkbox" checked={v.outline}
          onChange={e=>update({outline:e.target.checked})}/> Adaptive outlines</label>
        <ModelNumber label="Smooth shading normals" min={0} max={1} step={.05} resetValue={0}
          value={v.normalBlend} onChange={normalBlend=>update({normalBlend})}/>
        <label className={styles.check}><input type="checkbox" checked={v.terminator}
          onChange={e=>update({terminator:e.target.checked})}/> Correct shadow terminators</label>
        {value.gi ? <>
          <label className={styles.check}><input type="checkbox" checked={v.giSamples>0}
            onChange={e=>update({giSamples:e.target.checked?defaultToonFinish.giSamples:0})}/> Adaptive GI sampling</label>
          {v.giSamples>0 && <ModelNumber label="GI paths per pixel" integer min={2} max={32} step={1} resetValue={8}
            value={v.giSamples} onChange={giSamples=>update({giSamples})}/>}
          <ModelNumber label="GI denoising" min={0} max={1} step={.05} resetValue={.8}
            value={v.denoise} onChange={denoise=>update({denoise})}/>
          {v.denoise>0 && value.history && <ModelNumber label="GI variance history" min={0} max={.8} step={.05}
            resetValue={0} value={v.giHistory} onChange={giHistory=>update({giHistory})}/>}
          <p className={styles.hint}>Extra paths increase render time. History requires stabilized contours and resets at each cut.</p>
        </>:<p className={styles.hint}>Enable Diffuse GI to adjust sampling and denoising.</p>}
      </>}
    </div>
  </section>
}
