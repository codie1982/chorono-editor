import { useId } from 'react'
import { chooseGI, rememberedGI, defaultDiffuseGI, type DiffuseGI, type GIChoice } from '@/lib/model3d/renderSettings/giPreferences'
import { type ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ModelNumber } from './ModelNumber'
import { ToonLightingSettings } from './ToonLightingSettings'
import styles from './ModelRenderWorkspace.module.css'

/** Desktop CPU has three mutually exclusive methods. Keep the old probe
 * controls for legacy devices. Only authored changes migrate preferences. */
export function IndirectLightingFields({ settings, onChange, integrated, server }: {
  server?: boolean; settings: ModelRenderSettings; integrated: boolean; onChange(value: ModelRenderSettings): void
}) {
  const id = useId()
  const cpu = settings.device === 'cpu'
  const toon = settings.shader === 'toon'
  const selected = !toon ? 'diffuse' : rememberedGI(settings).selected
  const diffuse = settings.gi
  const legacy = settings.toonGI
  const enabled = !!diffuse || (toon && !!legacy?.enabled)
  const select = (method: GIChoice, active = true) => onChange(chooseGI(settings, method, active))
  const patch = (delta: Partial<DiffuseGI>) => onChange({ ...settings, gi: { ...(diffuse ?? defaultDiffuseGI), ...delta } })
  if (!cpu || !integrated) {
    if (diffuse) return <p role="alert" className={styles.warning}>Use Desktop CPU to edit Diffuse GI.</p>
    return <ToonLightingSettings device={settings.device} integrated={integrated} value={legacy}
      onChange={toonGI => onChange({ ...settings, toonGI })}/>
  }
  return <section className={styles.group} aria-label="Indirect lighting">
    <div className={styles.fields}>
      <label className={styles.check}>
        <input type="checkbox" checked={enabled} aria-controls={id}
          onChange={event => select(selected, event.target.checked)} />
        Indirect light (GI)
      </label>
      <div id={id} hidden={!enabled}>
        {enabled && <div className={styles.fields}>
          {toon && <label className={styles.field}>Method
            <select value={selected} onChange={event => select(event.target.value as GIChoice)}>
              <option value="probe">Fast · Probes</option>
              {!server && <option value="reference">Reference · One bounce</option>}
              <option value="diffuse">Diffuse · Path tracing</option>
            </select>
          </label>}
          {diffuse ? <>
            <p className={styles.hint}>CPU Diffuse · {settings.antiAliasing === 'high' ? Math.max(64, settings.samples) : settings.samples} samples per pixel · up to {diffuse.bounces} {diffuse.bounces === 1 ? 'bounce' : 'bounces'}. More bounces take longer.</p>
            <ModelNumber label="Diffuse bounces" min={1} max={4} step={1} integer resetValue={2}
              value={diffuse.bounces} onChange={bounces => patch({bounces})}/>
            <ModelNumber label="Intensity" unit="×" min={0} max={3} step={.05} resetValue={1}
              value={diffuse.intensity} onChange={intensity => patch({intensity})}/>
            <ModelNumber label="Color bleed" min={0} max={1} step={.01} resetValue={1}
              value={diffuse.colorBleed} onChange={colorBleed => patch({colorBleed})}/>
            {toon && <ModelNumber label="Toon cap" min={0} max={2} step={.01} resetValue={.15}
              value={diffuse.toonCap} onChange={toonCap => patch({toonCap})}/>}
            <details><summary>Advanced</summary>
              <ModelNumber label="GI seed" integer min={0} max={4294967295} step={1} resetValue={42}
                value={diffuse.seed} onChange={seed => patch({seed})}/>
              <p className={styles.hint}>This seed changes indirect paths only. Use opaque or alpha-tested surfaces.</p>
            </details>
          </> : <ToonLightingSettings embedded integrated device="cpu" value={legacy}
              onChange={toonGI => onChange({...settings, toonGI})}/>}
        </div>}
      </div>
    </div>
  </section>
}
