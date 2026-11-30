import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import type { GlbMaterialCapability, ModelGlbReport as Report } from '@/lib/model3d/render/modelGlbReport'
import styles from './ModelTaskWorkspace.module.css'

const labels: Record<GlbMaterialCapability, string> = {
  native: 'Native', baked: 'Baked on export', approximate: 'Approximate', 'needs-bake': 'Bake required', unsupported: 'Unsupported',
}

/** Present each visible material’s GLB mapping and expose blockers before
 * a download. Rows stay readable when the export inspector is narrow. */
export function ModelGlbReport({ report, error, waiting, onSave }: {
  report?: Report; error?: string; waiting: string; onSave(): void
}) {
  return <section aria-label="GLB material report" className={styles.section}>
    <div className={styles.reportHeading}>
      <h3>GLB material report</h3>
      {report && <button type="button" className={styles.listButton} onClick={onSave}>Save report</button>}
    </div>
    {error ? <p role="alert">{error}</p> : report ? <>
      {report.blockers.length > 0 && <ul className={styles.reportBlockers} aria-label="GLB export blockers">
        {report.blockers.map((message, index) => <li key={index}>{message}</li>)}
      </ul>}
      {!!report.geometryNotes?.length && <ul className={styles.reportBlockers} aria-label="GLB geometry conversion">
        {report.geometryNotes.map((message, index) => <li key={index}>{message}</li>)}
      </ul>}
      {!!report.textureNotices?.length && <ul className={styles.reportBlockers} aria-label="GLB texture notices">
        {report.textureNotices.map(({ object, port, action, tile, detail }, index) => <li key={index}>
          {object} · {MODEL_TEXTURE_INPUTS.find(([id]) => id === port)?.[1]} · Tile {tile}.
          {' '}{action === 'rebake' ? 'Bake again.' : 'Reproject again.'} {detail}
        </li>)}
      </ul>}
      <p className={styles.muted}>{report.materials.length
        ? `${report.materials.length} visible materials · ${report.timeMs} ms`
        : 'No visible mesh materials at this frame.'}</p>
      {!!report.geometryNotes?.length && <ul aria-label="GLB geometry conversion" className={styles.muted}>{report.geometryNotes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
      {!!report.uvLayouts?.length && <details>
        <summary>UDIM export mapping</summary>
        <p className={styles.muted}>GLB keeps the mesh UV coordinates and applies the material texture’s wrapping mode. Tile dimensions and pack locks stay in the Chorono project.</p>
        <ul className={styles.muted}>{report.uvLayouts.map(({ object, channel, texCoord, tiles }, index) => <li key={index}>
          {object} · {channel} · TEXCOORD_{texCoord} · {tiles.map(({ tile, resolution }) => `${tile} ${resolution.join(' × ')} px`).join(', ')}
        </li>)}</ul>
      </details>}
      <div className={styles.reportMaterials}>
        {report.materials.map((material, index) => <details key={index}>
          <summary><span>{material.name}</span><span>{material.meshCount} {material.meshCount === 1 ? 'mesh' : 'meshes'}</span></summary>
          <dl>
            {material.entries.map(entry => <div key={entry.feature}>
              <dt>{entry.feature}</dt>
              <dd><strong data-capability={entry.status}>{labels[entry.status]}</strong> {entry.detail}</dd>
            </div>)}
          </dl>
        </details>)}
      </div>
    </> : <p className={styles.muted}>{waiting}</p>}
  </section>
}
