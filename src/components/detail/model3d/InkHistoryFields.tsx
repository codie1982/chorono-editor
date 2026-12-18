'use client'
import { useId } from 'react'
import { defaultInkHistory, type InkHistorySettings, type ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

/** Optional per-shot coverage filter. A single still always starts with empty history. */
export function InkHistoryFields({value,onChange}:{value:ModelRenderSettings;onChange:(next?:InkHistorySettings)=>void}) {
  const id=useId(),v=value.history
  const pixels=value.width*value.height
  const blocked=value.samples<2||pixels>2048**2
  return <section className={styles.group} aria-label="Temporal stabilization">
    <div className={styles.fields}>
      <label className={styles.check}>
        <input type="checkbox" checked={!!v} aria-describedby={id} disabled={!v&&blocked}
          onChange={e=>onChange(e.target.checked?{...defaultInkHistory}:undefined)}/>
        Stabilize contours
      </label>
      <p className={styles.hint} id={id}>{blocked?'Choose at least 2 samples and up to 4,194,304 pixels.':
        `CPU Toon · History resets at each cut. Two coverage buffers use `+Math.ceil(pixels*48/2**20)+' MiB, plus mesh and working memory.'}</p>
      {v&&<>
        {value.samples<4&&<p className={styles.hint}>Fine lines may still flicker. For final output, try 4 or more samples.</p>}
        <ModelNumber label="History weight" min={0} max={.95} step={.01} value={v.weight} resetValue={.6}
          onChange={weight=>onChange({...v,weight})}/>
        <ModelNumber label="Depth tolerance" min={0} max={10} step={.1} unit="%" value={100*v.relativeDepth} resetValue={1}
          onChange={percent=>onChange({...v,relativeDepth:percent/100})}/>
        <ModelNumber label="Normal tolerance" min={0} max={90} step={1} unit="deg" value={v.normalDegrees} resetValue={20}
          onChange={normalDegrees=>onChange({...v,normalDegrees})}/>
        <p className={styles.hint}>Only affects sequences. Resume rebuilds history from the start of the interrupted shot. Switching device or shader clears this option.</p>
      </>}
    </div>
  </section>
}
