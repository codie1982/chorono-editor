'use client'

import { useMemo } from 'react'
import type { ModelUvEditableMesh, ModelUvLayout } from '@/lib/model3d/inspection/modelUvLayout'
import type { ReactNode } from 'react'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import type { ModelUvChannel } from '@/lib/model3d/uv/modelUvChannels'
import type { PrimitiveUvChannel } from '@/lib/model3d/uv/primitiveUvChannels'
import styles from '../ModelTaskWorkspace.module.css'

/** Display imported triangles or a native primitive's logical face corners.
 * U increases right and V up. The guide square is the source unit tile. */
export function ModelUvAtlas({ layout, mesh, imported, channel, pointId, onPoint }: {
  layout?: ModelUvLayout; mesh?: MeshSnapshot; imported?: ModelUvEditableMesh; channel?: ModelUvChannel; pointId?: string; onPoint(id: string): void
}) {
  const paths = useMemo(() => {
    if (imported && channel) {
      const result: string[] = [], vertices = imported.triangles, points = channel.points
      for (let i = 0; i < vertices.length; i += 3) {
        const a = points[`p${vertices[i]}`], b = points[`p${vertices[i + 1]}`], c = points[`p${vertices[i + 2]}`]
        if (a && b && c) result.push(`M${point(...a)}L${point(...b)}L${point(...c)}Z`)
      }
      return result.join('')
    }
    if (layout) {
      const result: string[] = [], data = layout.triangles
      for (let i = 0; i < data.length; i += 6) {
        if (!data.subarray(i, i + 6).every(Number.isFinite)) continue
        result.push(`M${point(data[i], data[i + 1])}L${point(data[i + 2], data[i + 3])}L${point(data[i + 4], data[i + 5])}Z`)
      }
      return result.join('')
    }
    if (!mesh || !channel || !('corners' in channel)) return ''
    const { corners, points } = channel as PrimitiveUvChannel
    return mesh.faces.map(face => `M${face.corners.map(corner => point(...points[corners[corner.halfEdgeId]])).join('L')}Z`).join('')
  }, [layout, mesh, imported, channel])
  const active = pointId && channel?.points[pointId]
  return <section aria-label="UV layout" className={styles.preview}>
    <div className={styles.previewBar}><strong>{channel?.name ?? layout?.name ?? 'UV layout'}</strong><span className={styles.muted}>U / V</span></div>
    <div className={styles.previewStage}>{paths ? <svg role="img" aria-label="Source UV outlines" viewBox="0 0 320 320">
      <path d="M20 20H300V300H20Z" fill="#132236" stroke="#6580a4" />
      <path d="M20 90H300M20 160H300M20 230H300M90 20V300M160 20V300M230 20V300" stroke="#344966" />
      <svg x="20" y="20" width="280" height="280" viewBox="20 20 280 280" overflow="hidden">
        <path d={paths} fill="none" stroke="#82ccff" strokeWidth="1.4" strokeLinejoin="round" />
        {channel && Object.entries(channel.points).map(([id, [u, v]]) => <circle key={id} data-uv-point={id}
          cx={20 + u * 280} cy={300 - v * 280} r={id === pointId ? 5 : 3} fill={id === pointId ? '#fbbf24' : '#82ccff'}
          className={styles.uvPoint} onClick={() => onPoint(id)}><title>{id}</title></circle>)}
      </svg>
      <g fontSize="10" fill="#b4c7df"><text x="7" y="23">1</text><text x="7" y="305">0</text><text x="299" y="314">1</text></g>
    </svg> : <p>Select a mesh with UV coordinates in the Scene Explorer.</p>}</div>
    {paths && <div className={styles.previewFooter}>Unit tile · {active ? `${pointId} · U ${active[0].toFixed(3)} · V ${active[1].toFixed(3)}` : 'source coordinates'}</div>}
  </section>
}

/** Select the active imported chart for inspection. This is viewport state. */
export function ModelUvInspector({ target, layouts, layout, children, onSelect }: {
  target?: string; layouts: readonly ModelUvLayout[]; layout?: ModelUvLayout; children?: ReactNode; onSelect(name: string): void
}) {
  return <section aria-label="UV inspector" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No mesh selected'}</h2><p>UV coordinates</p></header>
    {children ?? <div className={styles.section}><h3>UV Sets</h3>
      {layout ? <><label className={styles.field}>Displayed set<select value={layout.name} onChange={event => onSelect(event.target.value)}>
        {layouts.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
      </select></label><dl className={styles.facts}>
        <dt>Source triangles</dt><dd>{layout.triangleCount.toLocaleString()}</dd>
        {layout.triangles.length / 6 < layout.triangleCount && <><dt>Preview triangles</dt><dd>{(layout.triangles.length / 6).toLocaleString()}</dd></>}
      </dl></> : <p className={styles.muted}>No UV set is available for the selection.</p>}
    </div>}
    {layout && <p className={styles.muted}>Imported UVs shown inside the 0–1 tile.</p>}
  </section>
}

/** Convert a U/V coordinate to atlas pixels, rotating V into browser orientation. */
function point(u: number, v: number) { return `${(20 + u * 280).toFixed(2)} ${(300 - v * 280).toFixed(2)}` }
