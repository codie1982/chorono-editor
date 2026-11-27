'use client'

import { useMemo } from 'react'
import type { ModelSelection } from '@/lib/model3d/inspection/types'
import { primitiveMeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import styles from './SculptWorkspace.module.css'

const profiles = [
  { id: 'soft', name: 'Soft', description: 'Feathered edge' },
  { id: 'smooth', name: 'Smooth', description: 'Gradual falloff' },
  { id: 'hard', name: 'Hard', description: 'Even footprint' },
] as const

/** Screen-space brush preview settings. Radius is CSS pixels and strength is a percentage. */
export interface SculptBrush {
  profile: (typeof profiles)[number]['id']
  radius: number
  strength: number
}

export const DEFAULT_SCULPT_BRUSH: SculptBrush = { profile: 'smooth', radius: 64, strength: 50 }

/** Identifies the visible mesh eligible for the read-only surface preview. */
export interface SculptTarget {
  selection: ModelSelection
  name: string
  primitive?: PrimitiveObject
}

export interface SculptPreviewControls {
  brush: SculptBrush
  target?: SculptTarget
  onChange(patch: Partial<SculptBrush>): void
}

/** Preset shelf for the same falloff shown in the viewport, independent of source Undo. */
export function SculptBrushShelf({ brush, onChange }: SculptPreviewControls) {
  return <section aria-label="Sculpt brush presets" className={styles.section}>
    <h2 className={styles.heading}>Brush Falloff</h2>
    <div className={styles.presets}>
      {profiles.map(profile => <button key={profile.id} type="button" aria-label={profile.name} aria-pressed={brush.profile === profile.id}
        onClick={() => onChange({ profile: profile.id })}>
        <span aria-hidden="true" className={styles.swatch} data-falloff={profile.id} />
        <span><strong>{profile.name}</strong><small>{profile.description}</small></span>
      </button>)}
    </div>
  </section>
}

/** Keep the target and the most-used preview settings inside each viewport. */
export function SculptViewportControls({ preview, viewName }: { preview: SculptPreviewControls; viewName: string }) {
  const { brush, target, onChange } = preview
  return <div className={styles.viewportControls}>
    <div className={styles.brushBar} role="group" aria-label="Sculpt brush controls">
      <label className={styles.profile}>Falloff
        <select value={brush.profile} onChange={event => {
          const profile = profiles.find(item => item.id === event.target.value)
          if (profile) onChange({ profile: profile.id })
        }}>
          {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        </select>
      </label>
      <label className={styles.range}>Radius
        <input type="range" min={16} max={160} value={brush.radius} aria-valuetext={`${brush.radius} pixels`}
          onChange={event => onChange({ radius: event.target.valueAsNumber })} />
        <span aria-hidden="true">{brush.radius} px</span>
      </label>
      <label className={styles.range}>Strength
        <input type="range" min={0} max={100} value={brush.strength} aria-valuetext={`${brush.strength} percent`}
          onChange={event => onChange({ strength: event.target.valueAsNumber })} />
        <span aria-hidden="true">{brush.strength}%</span>
      </label>
    </div>
    <div className={styles.surfaceLabel}>
      <span aria-label="Current viewport view">{viewName}</span>
      <strong aria-label="Sculpt target" title={target?.name}>{target?.name ?? 'Select a visible mesh'}</strong>
      {target && <span className={styles.previewLabel}>Brush preview</span>}
    </div>
  </div>
}

/** Inspect real authored topology where the source exposes a mesh snapshot. */
export function SculptInspector({ target }: { target?: SculptTarget }) {
  const geometry = target?.primitive?.geometry
  const mesh = useMemo(() => geometry && primitiveMeshSnapshot(geometry), [geometry])
  return <section aria-label="Sculpt surface" className={styles.section}>
    <header className={styles.target}><h2>{target?.name ?? 'No mesh selected'}</h2>
      <span>{target ? 'Brush preview' : 'Select a visible, unlocked mesh'}</span></header>
    {mesh && <div>
      <h3 className={styles.heading}>Base Mesh</h3>
      <dl className={styles.stats}>
        <dt>Vertices</dt><dd>{mesh.vertices.length.toLocaleString()}</dd>
        <dt>Edges</dt><dd>{mesh.edges.length.toLocaleString()}</dd>
        <dt>Faces</dt><dd>{mesh.faces.length.toLocaleString()}</dd>
      </dl>
    </div>}
    {target && <p className={styles.note}>Hover over the surface to preview the brush footprint. Preview only.</p>}
  </section>
}
