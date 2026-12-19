import { useId, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { assetKinds, dates, projectModes, type CloudFilters, type CloudScope } from './model'
import styles from './CloudSearch.module.css'

type Props = { scope: CloudScope; filters: CloudFilters; change: (value: CloudFilters) => void }
const units = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 }

/** Explicit checkboxes distinguish an unbounded size from zero bytes. Unit
 * changes only affect presentation. Scrubbing commits on release in whole bytes. */
function SizeRange({ filters, change }: Pick<Props, 'filters' | 'change'>) {
  const [unit, setUnit] = useState<keyof typeof units>('MiB')
  const factor = units[unit]
  return <>
    {(['minBytes', 'maxBytes'] as const).map(key => {
      const label = key === 'minBytes' ? 'Minimum size' : 'Maximum size'
      const bytes = filters[key]
      const enabled = bytes !== undefined
      return <div className={styles.bound} key={key}>
        <label><input type="checkbox" checked={enabled} onChange={event => change({
          [key]: event.target.checked ? (key === 'minBytes' ? 0 : 64 * 1024 ** 2) : undefined,
        })} />{label}</label>
        {enabled ? <ScrubInput value={bytes / factor} min={0} max={Number.MAX_SAFE_INTEGER / factor}
          fieldLabel={label + ' in ' + unit} step={unit === 'B' ? 1 : 0.25} integer={unit === 'B'} commitScrubOnRelease
          onChange={value => change({ [key]: Math.round(value * factor) })} />
          : <span>Any size</span>}
      </div>
    })}
    <label>Size unit<select value={unit} onChange={event => setUnit(event.target.value as keyof typeof units)}>
      {Object.keys(units).map(key => <option key={key}>{key}</option>)}</select></label>
  </>
}

/** Shared search fields for Home and the import dialog. Dates use inclusive
 * UTC boundaries. An asset's update date is the containing project's edit time. */
export function AdvancedFilters({ scope, filters, change }: Props) {
  const assets = scope === 'assets'
  const id = useId()
  return <div className={styles.filters} role="group" aria-label="Advanced filters">
    <div className={styles.grid}>
      <label>{assets ? 'File name' : scope === 'projects' ? 'Project name' : 'Name contains'}
        <input placeholder="Any name" maxLength={120} value={filters.name ?? ''} onChange={event => change({ name: event.target.value })} />
      </label>
      <label>Project mode<select value={filters.mode ?? ''} onChange={event => change({ mode: event.target.value })}>
        <option value="">Any mode</option>
        {Object.entries(projectModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Favorites<select value={filters.favorite ?? ''} onChange={event => change({ favorite: event.target.value })}>
        <option value="">All projects</option><option value="true">Favorites only</option><option value="false">Not in favorites</option>
      </select></label>
      {assets && <>
        <label>Project name<input value={filters.projectName ?? ''} maxLength={120} placeholder="Any project"
          onChange={event => change({ projectName: event.target.value })} /></label>
        <label>File type<select value={filters.kind ?? ''} onChange={event => change({ kind: event.target.value })}>
          <option value="">Any type</option>
          {Object.entries(assetKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Extension<input value={filters.extension ?? ''} maxLength={33} placeholder="png, mp4…"
          onChange={event => change({ extension: event.target.value })} /></label>
        <label className={styles.wide}>Path contains<input value={filters.path ?? ''} maxLength={768} placeholder="assets/images"
          onChange={event => change({ path: event.target.value })} /></label>
      </>}
      <SizeRange filters={filters} change={change} />
    </div>
    <div className={styles.dates}>
      {(Object.keys(dates) as (keyof typeof dates)[]).map(key =>
        <label key={key}>{dates[key]}<input type="date" value={filters[key] ?? ''} aria-describedby={id}
          onChange={event => change({ [key]: event.target.value })} /></label>)}
    </div>
    <p id={id}>Dates include the full day in UTC. Updated dates refer to the project.</p>
    <details open={Boolean(filters.projectId || filters.assetId)}>
      <summary>Exact IDs</summary>
      <div className={styles.ids}>
        <label>Project ID<input value={filters.projectId ?? ''} maxLength={36} placeholder="Project UUID"
          onChange={event => change({ projectId: event.target.value })} /></label>
        {assets && <label>Asset ID<input value={filters.assetId ?? ''} maxLength={36} placeholder="Asset UUID"
          onChange={event => change({ assetId: event.target.value })} /></label>}
      </div>
    </details>
  </div>
}
