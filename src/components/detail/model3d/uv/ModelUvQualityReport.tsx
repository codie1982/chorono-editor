'use client'

import { useState } from 'react'
import type { UvAreaTotals } from '@/lib/model3d/uv/quality/uvMeasuredSurface'
import type { UvQualityReport } from '@/lib/model3d/uv/quality/inspectUvQuality'
import { qualityDensityUnit, uvQualityLayers, uvQualityLegend, type UvQualityLayer } from './uvQualityColors'
import styles from '../ModelTaskWorkspace.module.css'

/** Present scoped measurements with selectable concrete face pairs, per-face
 * values and complete-island totals. */
export function ModelUvQualityReport({ report, layer, onLayer, selectFaces }: {
  report: UvQualityReport
  layer: UvQualityLayer
  onLayer(layer: UvQualityLayer): void
  selectFaces(ids: readonly string[]): void
}) {
  const [currentFace, setCurrentFace] = useState('')
  const issues = report.faces.filter(face => face.issues.length)
  const problemIds = Array.from(new Set([...issues.map(face => face.id), ...report.overlap.faceIds]))
  const face = report.faces.find(entry => entry.id === currentFace) ?? report.faces[0]
  const legend = uvQualityLegend(layer, report)
  const unit = qualityDensityUnit(report.units)
  return <>
    <label className={styles.field}>Atlas overlay
      <select value={layer} onChange={event => onLayer(event.target.value as UvQualityLayer)}>
        {Object.entries(uvQualityLayers).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {legend.length > 0 && <div className={styles.uvActions} aria-label="UV overlay legend">
      {legend.map(({ color, label }) => <span key={label} className={styles.muted}>
        <span aria-hidden="true" className="mr-1 inline-block size-2 rounded-sm" style={{ backgroundColor: color }} />{label}
      </span>)}
    </div>}
    <p className={styles.muted}>{report.faces.length} {report.faces.length === 1 ? 'face' : 'faces'}
      {' · '}{report.islands.length} {report.islands.length === 1 ? 'island' : 'islands'}</p>
    <UvAreaFacts totals={report.totals} unit={unit} label="UV totals" />
    <dl className={styles.facts}>
      {report.anisotropy && <>
        <dt>Anisotropy median</dt><dd>{report.anisotropy.median.toFixed(3)}×</dd>
        <dt>Anisotropy P95</dt><dd>{report.anisotropy.p95.toFixed(3)}×</dd>
        <dt>Anisotropy maximum</dt><dd>{report.anisotropy.max.toFixed(3)}×</dd>
        <dt>Faces above limit</dt><dd>{report.anisotropy.aboveLimit}</dd>
      </>}
      {report.areaDistortion && <>
        <dt>Area distortion median</dt><dd>{report.areaDistortion.median.toFixed(3)}×</dd>
        <dt>Area distortion P95</dt><dd>{report.areaDistortion.p95.toFixed(3)}×</dd>
        <dt>Area distortion maximum</dt><dd>{report.areaDistortion.max.toFixed(3)}×</dd>
      </>}
      {report.targetDensity !== undefined && report.totals.density !== undefined && <>
        <dt>Density deviation</dt><dd>{(100 * (report.totals.density / report.targetDensity - 1)).toFixed(1)}%</dd>
      </>}
      <dt>Face issues</dt><dd>{issues.length}</dd>
      <dt>Overlap pairs</dt><dd>{report.overlap.pairs.length}{report.overlap.complete ? '' : ' (partial scan)'}</dd>
      <dt>Pairwise overlap</dt><dd>{report.overlap.area.toFixed(6)} UV²</dd>
    </dl>
    {!!report.stacks?.length && <details>
      <summary className={styles.muted}>Stack validation</summary>
      {report.stacks.map(item => <div key={item.id} className={styles.muted}>
        <p>{item.id} · {item.members} islands · {item.valid ? 'Approved overlap' : 'Stale stack'}</p>
        {item.valid && <dl className={styles.facts}>
          <dt>Paint layout</dt><dd>Shared UV placement</dd>
          <dt>Bake policy</dt><dd>{item.bake === 'master' ? `Master island ${item.master}` : 'Unstack for unique bakes'}</dd>
        </dl>}
      </div>)}
    </details>}
    {problemIds.length > 0 && <button type="button" className={styles.listButton} onClick={() => selectFaces(problemIds)}>Select problem faces</button>}
    {report.overlap.pairs.length > 0 && <details>
      <summary className={styles.muted}>Overlapping face pairs</summary>
      <div className="max-h-40 overflow-auto">
        {report.overlap.pairs.map(({ a, b, area }) => <button type="button" key={`${a}/${b}`}
          className={styles.listButton} onClick={() => selectFaces(Array.from(new Set([a, b])))}>
          {a} / {b} · {area.toFixed(5)} UV²
        </button>)}
      </div>
    </details>}
    {face && <details>
      <summary className={styles.muted}>Face and island measurements</summary>
      <label className={styles.field}>Report face<select value={face.id} onChange={event => setCurrentFace(event.target.value)}>
        {report.faces.map(item => <option key={item.id} value={item.id}>{item.id}{item.issues.length ? ' · Issue' : ''}</option>)}
      </select></label>
      <UvAreaFacts totals={face} unit={unit} label="Face areas" />
      <dl className={styles.facts}>
        <dt>Island</dt><dd>{face.island}</dd>
        <dt>Minimum signed UV area</dt><dd>{face.minimumSignedUvArea.toPrecision(5)} UV²</dd>
        {face.anisotropy !== undefined && <><dt>Maximum anisotropy</dt><dd>{face.anisotropy.toFixed(3)}×</dd></>}
        {face.areaRatio !== undefined && <><dt>Worst area ratio</dt><dd>{face.areaRatio.toFixed(3)}×</dd></>}
        {face.mirrored && <><dt>Winding</dt><dd>Intentional mirror</dd></>}
        {face.issues.length > 0 && <><dt>Issues</dt><dd>{face.issues.join(', ')}</dd></>}
      </dl>
      <button type="button" className={styles.listButton} onClick={() => selectFaces([face.id])}>Select report face</button>
      {report.islands.filter(item => item.id === face.island).map(island =>
        <UvAreaFacts key={island.id} totals={island} unit={unit} label="Island areas" />)}
    </details>}
  </>
}

/** Show both source and texture dimensions without converting authored UVs. */
function UvAreaFacts({ totals, unit, label }: { totals: UvAreaTotals; unit: string; label: string }) {
  return <dl className={styles.facts} aria-label={label}>
    <dt>Surface area</dt><dd>{totals.surfaceArea.toFixed(4)} {unit === 'px/m' ? 'm²' : unit === 'px/normalized unit' ? 'normalized units²' : 'local units²'}</dd>
    <dt>UV area</dt><dd>{totals.uvArea.toFixed(5)} UV²</dd>
    <dt>{totals.incompletePixels ? 'Known pixel area' : 'Pixel area'}</dt><dd>{totals.pixelArea.toFixed(2)} px²</dd>
    <dt>Texel density</dt><dd>{totals.density === undefined ? 'Unavailable' : `${totals.density.toFixed(2)} ${unit}`}</dd>
  </dl>
}
