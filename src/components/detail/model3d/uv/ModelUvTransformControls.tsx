'use client'

import { useMemo, useState } from 'react'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { inspectUvWinding } from '@/lib/model3d/uv/uvWinding'
import type { UvAxis, UvPivot, UvTransformUnits } from '@/lib/model3d/uv/transform/uvAffine'
import type { UvAlignOptions } from '@/lib/model3d/uv/transform/uvAlign'
import type { UvTransformOperation } from '@/lib/model3d/uv/transform/planUvTransform'
import type { UvSnapTarget } from '@/lib/model3d/uv/transform/uvSnap'
import type { useModelUvProjection } from './useModelUvProjection'
import type { useModelUvSelection } from './useModelUvSelection'
import { ModelNumber } from '../ModelNumber'
import { ModelUvAction } from './ModelUvAction'
import styles from '../ModelTaskWorkspace.module.css'

const labels = { affine: 'Transform', align: 'Align', mirror: 'Mirror', snap: 'Snap' } as const

/** Numerical UV edits share the source-scoped worker, preview and atomic history
 * with projection. All pivot coordinates are authored U/V. */
export function ModelUvTransformControls({ topology, selection, projection, disabled }: {
  topology: UvTopology
  selection: ReturnType<typeof useModelUvSelection>
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
}) {
  const [tool, setTool] = useState<UvTransformOperation['kind']>('affine')
  const [units, setUnits] = useState<UvTransformUnits>('texels')
  const [pivotKind, setPivotKind] = useState<'bounds' | 'centroid' | 'origin' | 'custom'>('bounds')
  const [pivotUv, setPivotUv] = useState<UvPoint>([.5, .5])
  const [offset, setOffset] = useState<UvPoint>([0, 0]), [scale, setScale] = useState<UvPoint>([1, 1])
  const [angle, setAngle] = useState(0), [mirror, setMirror] = useState<UvAxis>('u')
  const [direction, setDirection] = useState<UvAlignOptions['direction']>('line')
  const [spacing, setSpacing] = useState<UvAlignOptions['spacing']>('relative')
  const [keepEnds, setKeepEnds] = useState(false)
  const [target, setTarget] = useState<UvSnapTarget>('pixel-edge')
  const [tile, setTile] = useState<UvPoint>([0, 0]), [lockTile, setLockTile] = useState(true)
  const [reach, setReach] = useState(8), [divisions, setDivisions] = useState(8)
  const winding = useMemo(() => inspectUvWinding(topology), [topology])
  const { transform, frame } = projection
  const locked = disabled || projection.blocked || !!projection.data
  const label = labels[transform.result?.operation ?? tool]
  const resolution = frame.aspect ?? [1024, 1024]
  const canAlign = selection.mode === 'edge' || selection.mode === 'point'
  const pivot: UvPivot = pivotKind === 'custom' ? pivotUv : pivotKind

  /** Submit current settings with explicit component identities and units. */
  const preview = () => {
    const operations: Record<typeof tool, UvTransformOperation> = {
      affine: { kind: 'affine', options: { pivot, units, offset, scale, angle } },
      mirror: { kind: 'mirror', axis: mirror, pivot },
      align: { kind: 'align', options: { direction, spacing, keepEnds } },
      snap: { kind: 'snap', options: { target, tile, lockTile, reach, divisions } },
    }
    return transform.preview({ mode: selection.mode, ids: selection.atlas }, operations[tool])
  }
  const lengthLabel = units === 'texels' ? 'px' : 'UV'
  return <section aria-label="UV Transform" className={styles.section}>
    <details>
      <summary className={styles.muted}>UV Transform</summary>
      <label className={styles.field}>UV tool
        <select value={tool} disabled={locked} onChange={event => setTool(event.target.value as typeof tool)}>
          {Object.entries(labels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>

      {(tool === 'snap' || tool === 'align' || tool === 'affine' && units === 'texels') && <div className={styles.uvActions}>
        <ModelNumber label="Edit texture width" value={resolution[0]} min={1} max={32768} step={1} disabled={locked}
          onChange={width => projection.onFrame({ ...frame, aspect: [Math.round(width), resolution[1]] })} />
        <ModelNumber label="Edit texture height" value={resolution[1]} min={1} max={32768} step={1} disabled={locked}
          onChange={height => projection.onFrame({ ...frame, aspect: [resolution[0], Math.round(height)] })} />
      </div>}

      {(tool === 'affine' || tool === 'mirror') && <>
        <label className={styles.field}>Pivot
          <select value={pivotKind} disabled={locked} onChange={event => setPivotKind(event.target.value as typeof pivotKind)}>
            <option value="bounds">Bounds center</option><option value="centroid">Point centroid</option>
            <option value="origin">Origin</option><option value="custom">Custom U/V</option>
          </select>
        </label>
        {pivotKind === 'custom' && <div className={styles.uvActions}>
          <ModelNumber label="Pivot U" value={pivotUv[0]} min={-4096} max={4096} step={.01} disabled={locked} onChange={u => setPivotUv([u, pivotUv[1]])} />
          <ModelNumber label="Pivot V" value={pivotUv[1]} min={-4096} max={4096} step={.01} disabled={locked} onChange={v => setPivotUv([pivotUv[0], v])} />
        </div>}
      </>}

      {tool === 'affine' && <>
        <label className={styles.field}>Transform units
          <select value={units} disabled={locked} onChange={event => setUnits(event.target.value as UvTransformUnits)}>
            <option value="texels">Pixels</option><option value="uv">UV units</option>
          </select>
        </label>
        <div className={styles.uvActions}>
          <ModelNumber label={`Move U (${lengthLabel})`} value={offset[0]} step={units === 'texels' ? 1 : .01} disabled={locked}
            onChange={value => setOffset([value, offset[1]])} />
          <ModelNumber label={`Move V (${lengthLabel})`} value={offset[1]} step={units === 'texels' ? 1 : .01} disabled={locked}
            onChange={value => setOffset([offset[0], value])} />
        </div>
        <ModelNumber label="Rotate (°)" value={angle} step={1} disabled={locked} onChange={setAngle} />
        <div className={styles.uvActions}>
          <ModelNumber label="Scale U" value={scale[0]} min={.0001} max={10000} step={.01} disabled={locked}
            onChange={value => setScale([value, scale[1]])} />
          <ModelNumber label="Scale V" value={scale[1]} min={.0001} max={10000} step={.01} disabled={locked}
            onChange={value => setScale([scale[0], value])} />
        </div>
      </>}

      {tool === 'mirror' && <label className={styles.field}>Mirror coordinate
        <select value={mirror} disabled={locked} onChange={event => setMirror(event.target.value as UvAxis)}>
          <option value="u">Flip U</option><option value="v">Flip V</option>
        </select>
      </label>}

      {tool === 'align' && <>
        <label className={styles.field}>Align direction
          <select value={direction} disabled={locked} onChange={event => setDirection(event.target.value as UvAlignOptions['direction'])}>
            <option value="line">Between endpoints</option><option value="u">Along U</option><option value="v">Along V</option>
          </select>
        </label>
        {direction !== 'line' && <label className="flex items-center gap-2"><input type="checkbox" checked={keepEnds}
          disabled={locked} onChange={event => setKeepEnds(event.target.checked)} />Keep endpoints</label>}
        <label className={styles.field}>Chain spacing
          <select value={spacing} disabled={locked} onChange={event => setSpacing(event.target.value as typeof spacing)}>
            <option value="relative">Relative</option><option value="equal">Equal</option>
          </select>
        </label>
        {!canAlign && <p className={styles.muted}>Select an open chain of UV points or edges.</p>}
      </>}

      {tool === 'snap' && <>
        <label className={styles.field}>Snap target
          <select value={target} disabled={locked} onChange={event => setTarget(event.target.value as UvSnapTarget)}>
            <option value="pixel-edge">Pixel edge</option><option value="texel-center">Texel center</option>
            <option value="grid">Grid</option><option value="point">UV point</option><option value="edge">UV edge</option>
          </select>
        </label>
        <div className={styles.uvActions}>
          <ModelNumber label="Tile U" value={tile[0]} min={-4096} max={4095} step={1} disabled={locked} onChange={u => setTile([Math.round(u), tile[1]])} />
          <ModelNumber label="Tile V" value={tile[1]} min={-4096} max={4095} step={1} disabled={locked} onChange={v => setTile([tile[0], Math.round(v)])} />
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={lockTile} disabled={locked}
          onChange={event => setLockTile(event.target.checked)} />Keep inside target tile</label>
        <ModelNumber label="Snap reach (px)" value={reach} min={.01} max={32768} step={1} disabled={locked} onChange={setReach} />
        {target === 'grid' && <ModelNumber label="Grid divisions" value={divisions} min={1} max={256} step={1} disabled={locked}
          onChange={value => setDivisions(Math.round(value))} />}
      </>}

      <output aria-label="UV winding" className={styles.muted}>
        {winding.mirrored.length} mirrored · {winding.folded.length} folded · {winding.collapsed.length} collapsed
      </output>
      {transform.error && <p role="alert">{transform.error}</p>}
      {transform.solving && <div role="status" className={styles.muted}>Checking UV edit…</div>}
      {transform.result && <div role="status" className={styles.muted}>{transform.result.pointCount} UV points changed</div>}
      <div className={styles.uvActions}>
        {transform.dragging ? null : transform.result ? <>
          <ModelUvAction label={`Apply ${label}`} icon="apply" hint="Commit the UV transform." onClick={projection.apply} />
          <ModelUvAction label={`Cancel ${label}`} icon="cancel" hint="Discard the UV transform preview." onClick={projection.cancel} />
        </> : transform.solving ? <ModelUvAction label="Stop UV edit" icon="stop" hint="Stop preparing the UV transform." onClick={transform.stop} />
          : <ModelUvAction label={`Preview ${label}`} icon="eye" hint="Preview the selected transform using the numeric settings."
            disabled={locked || !selection.atlas.length || tool === 'align' && !canAlign} onClick={preview} />}
      </div>
    </details>
  </section>
}
