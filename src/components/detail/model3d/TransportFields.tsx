import { defaultTransport, type TransportSettings } from '@/lib/model3d/renderSettings/transport'
import { chooseGI } from '@/lib/model3d/renderSettings/giPreferences'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ModelNumber } from './ModelNumber'
import type { RenderSlotSelection } from './material/RenderMaterialLink'
import styles from './ModelRenderWorkspace.module.css'

/** Author one CPU PBR job profile. Reuse the current selection only on
 * explicit binding, so moving the selection never retargets a saved map. */
export function TransportFields({ settings, selection, onChange }: {
  settings: ModelRenderSettings
  selection?: RenderSlotSelection
  onChange(value: ModelRenderSettings): void
}) {
  const t = settings.transport
  const patch = (change: Partial<TransportSettings>) => {
    const transport = { ...defaultTransport, ...t, ...change }
    if (!transport.adaptive || transport.glossyMinSamples === undefined) delete transport.glossyMinSamples
    if (!transport.temporal || !transport.denoise) delete transport.temporal
    if (!transport.contact) delete transport.contact
    onChange({ ...settings, transport })
  }
  const toggle = () => {
    if (t) {
      const next = { ...settings }
      delete next.transport
      onChange(next)
    } else onChange({ ...chooseGI(settings,'diffuse',false), transport: { ...defaultTransport } })
  }
  const target = selection?.contactTarget
  return <section className={styles.group} aria-label="PBR transport">
    <div className={styles.fields}>
      <label className={styles.check}><input type="checkbox" checked={!!t} onChange={toggle}/>HDRI + Specular GI</label>
      {t && <>
        <p className={styles.hint}>CPU path tracing · Choose an HDRI below or use scene lights alone. The studio sky is disabled.</p>
        <ModelNumber label="Surface bounces" min={0} max={4} integer step={1} resetValue={2}
          value={t.maxBounces} onChange={maxBounces => patch({ maxBounces })}/>
        <ModelNumber label="HDRI samples" min={1} max={64} integer step={1} resetValue={2}
          value={t.environmentSamples} onChange={environmentSamples => patch({ environmentSamples })}/>
        <ModelNumber label="Area light samples" min={1} max={64} integer step={1} resetValue={1}
          value={t.lightSamples} onChange={lightSamples => patch({ lightSamples })}/>
        <label className={styles.check}><input type="checkbox" checked={t.sobol}
          onChange={e => patch({ sobol: e.target.checked })}/>Owen-scrambled Sobol</label>
        <label className={styles.check}><input type="checkbox" checked={!!t.adaptive}
          onChange={e => patch({ adaptive: e.target.checked })}/>Adaptive sampling</label>
        {t.adaptive && <>
          <p className={styles.hint}>Four pilot rays per pixel. Noisy pixels use up to four times the camera samples before any glossy minimum.</p>
          <label className={styles.check}><input type="checkbox" checked={t.glossyMinSamples !== undefined}
            onChange={e => patch({ glossyMinSamples: e.target.checked ? 1024 : undefined })}/>Extra samples for glossy surfaces</label>
          {t.glossyMinSamples !== undefined && <>
            <ModelNumber label="Glossy minimum" min={1} max={4096} integer step={1} resetValue={1024}
              value={t.glossyMinSamples} onChange={glossyMinSamples => patch({ glossyMinSamples })}/>
            <p className={styles.hint}>Applies at roughness ≤ 0.2. Can exceed the fourfold limit and substantially increase render time.</p>
          </>}
        </>}
        <label className={styles.check}><input type="checkbox" checked={t.denoise > 0}
          onChange={e => patch({ denoise: e.target.checked ? .8 : 0 })}/>Full-frame denoise · OIDN</label>
        {t.denoise > 0 && <>
          <ModelNumber label="Denoise strength" value={t.denoise} min={0} max={1} step={.05} resetValue={.8}
            onChange={denoise => patch({ denoise })}/>
          <label className={styles.check}><input type="checkbox" checked={!!t.temporal}
            onChange={e => patch({ temporal: e.target.checked })}/>Temporal denoise</label>
          {t.temporal && <p className={styles.hint}>Reuses earlier frames in each shot. Cuts and stills use full-frame denoise alone. Maximum 2048 × 2048.</p>}
          <label className={styles.field}>Guides
            <select value={t.guides} onChange={e => patch({ guides: e.target.value as TransportSettings['guides'] })}>
              <option value="prefilter">Albedo + normal · prefiltered</option>
              <option value="preview">Albedo + normal · fast</option>
              <option value="none">Color only</option>
            </select>
          </label>
          <p className={styles.hint}>Choose Raw Beauty in Render Layers to keep the original frame.</p>
        </>}
        <details><summary>Contact AO · material map</summary>
          <div className={styles.fields}>
            <p className={styles.hint}>Select an imported slot with an occlusion map. Extra shading affects indirect diffuse only and can darken existing shadows.</p>
            <button className={styles.button} type="button" disabled={!target || selection?.blocked}
              onClick={() => target && patch({ contact: { ...target, strength: t.contact?.strength ?? 0 } })}>Bind selected slot</button>
            {t.contact && <>
              <p className={styles.hint}>{t.contact.instanceId} · {t.contact.nodeId} · {t.contact.slotId}</p>
              <ModelNumber label="Contact strength" min={0} max={1} step={.05} resetValue={0}
                value={t.contact.strength} onChange={strength => patch({contact: { ...t.contact!, strength }})}/>
              <button type="button" className={styles.button} onClick={() => patch({contact:undefined})}>Remove binding</button>
            </>}
          </div>
        </details>
      </>}
    </div>
  </section>
}
