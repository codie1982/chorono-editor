'use client'

import { useId } from 'react'
import { defaultReferenceGI, defaultToonGI, type ReferenceGI, type ToonGISettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

/** Probe presets preserve their authored strength. Only the reference model accepts ray settings. */
export function ToonLightingSettings({ device, value = defaultToonGI, integrated, server, embedded, onChange }: {
  embedded?: boolean
  server?: boolean
  integrated?: boolean
  device: 'cpu' | 'gpu'
  value?: ToonGISettings; onChange(next: ToonGISettings): void
}) {
  const id = useId()
  const reference=value.quality==='reference'
  const params=value.reference??defaultReferenceGI
  const update=(patch:Partial<ReferenceGI>)=>onChange({...value,reference:{...params,...patch}})
  return <section className={styles.group} aria-label="Toon lighting">
    {!embedded && <div className={styles.fields}>
      <label className={styles.check}>
        <input type="checkbox" checked={value.enabled} aria-controls={id} aria-describedby={id + '-help'}
          onChange={event => onChange({ ...value, enabled: event.target.checked })} />
        Indirect light (GI)
      </label>
      <p id={id + '-help'} className={styles.hint}>{device === 'gpu'
          ? 'WebGL2 Toon · The CPU calculates one light bounce per frame. The GPU applies the reflected color.'
          : 'CPU Toon · One bounce of light softens shadows and adds reflected color.'}</p>
    </div>}
    <div id={id} hidden={!value.enabled}>
      {value.enabled && <div className={styles.fields}>
        {!(embedded && reference) && <label className={styles.field}>GI quality
          <select value={value.quality} onChange={event => {
            const quality=event.target.value as ToonGISettings['quality']
            onChange({enabled:true,quality,strength:quality==='reference'?Math.min(4,value.strength):Math.max(.1,value.strength)})
          }}>
            <option value="eco">Eco</option>
            <option value="balanced">Balanced</option>
            <option value="high">High</option>
            {device==='cpu'&&!embedded&&(!server || reference)&&<option value="reference" disabled={server}>Reference · {server ? 'local CPU' : 'single bounce'}</option>}
          </select>
        </label>}
        {server && reference ? <p role="alert" className={styles.warning}>
          Reference is available locally. Choose a server preset or turn GI off. Local settings will stay unchanged.
        </p> : <>
          <ModelNumber label="Strength" unit="×" min={reference&&integrated?0:.1} max={reference?4:12} step={.1} resetValue={1} value={value.strength}
            onChange={strength => onChange({ ...value, strength })} />
          {reference?<><p className={styles.hint}>Requires one directional key and no other lights. Each camera sample traces extra rays.</p>
            {integrated&&<details><summary>Reference settings</summary>
              <ModelNumber label="Bounce rays" integer min={1} max={256} step={1} resetValue={8} value={params.samples} onChange={samples=>update({samples})}/>
              <ModelNumber label="Seed" integer min={0} max={4294967295} step={1} resetValue={0} value={params.seed} onChange={seed=>update({seed})}/>
              <ModelNumber label="Distance" min={.001} max={1000000} unit="scene units" step={.1} resetValue={10} value={params.maxDistance} onChange={maxDistance=>update({maxDistance})}/>
              <ModelNumber label="Saturation" min={0} max={1} step={.01} resetValue={1} value={params.saturation} onChange={saturation=>update({saturation})}/>
              <ModelNumber label="Shadow mix" min={0} max={1} step={.01} resetValue={.5} value={params.shadowMix} onChange={shadowMix=>update({shadowMix})}/>
            </details>}</>:<p className={styles.hint}>Higher quality samples more directions and takes longer to render.</p>}
        </>}
      </div>}
    </div>
  </section>
}
