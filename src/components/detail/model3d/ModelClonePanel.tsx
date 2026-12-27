'use client'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import { ModelNumber } from './ModelNumber'
import { detailButton } from '../DetailWorkspaceShell'
import styles from './ModelTaskWorkspace.module.css'
import { copyDelta, defaultCopySteps, type CopySteps } from '@/lib/model3d/modeling/object-tools/repeatCopies'

/** Docked Clone tool. The workspace owns the settings so that changing
 * selection, docking or applying the next batch never resets the step.
 * The last group, not the original, is selected after each application. */
export function ModelClonePanel({
  settings,
  update,
  capacity,
  width,
  imported,
  reference,
  reason,
  continuous,
  setContinuous,
  onApply,
  onClose,
}: {
  settings: CopySteps
  update(next: CopySteps): void
  capacity: number
  width: number
  imported: boolean
  reference: boolean
  continuous: boolean
  setContinuous(value: boolean): void
  reason?: string
  onApply(): void
  onClose(): void
}) {
  const last = copyDelta(settings, settings.count)
  const blocked =
    reason || (settings.count > capacity ? 'Reduce the count or remove unused objects.' : undefined)
  return (
    <section
      className={styles.panel + ' p-3'}
      aria-label="Clone options"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <h3>
        {imported ? 'Whole model' : 'Object selection'} · {width}
      </h3>
      <p className={styles.muted}>
        {imported
          ? 'Editable rig, pose and materials. Original GLB stays shared.'
          : 'Steps start from the current selection.'}
      </p>
      {reference && (
        <label className="flex items-center gap-2">
          <CheckboxControl
            checked={settings.cloneMode === 'reference'}
            onChange={(e) => update({ ...settings, cloneMode: e.target.checked ? 'reference' : 'copy' })}
          />
          Link geometry to source
        </label>
      )}
      <label className="flex items-center gap-2">
        <CheckboxControl checked={continuous} onChange={(e) => setContinuous(e.currentTarget.checked)} />
        Repeat while holding ⌘/Ctrl D
      </label>
      <ModelNumber
        label="New copies"
        integer
        min={1}
        max={Math.max(1, capacity)}
        step={1}
        resetValue={1}
        value={settings.count}
        onChange={(count) => update({ ...settings, count })}
      />
      <p className={styles.muted}>Excludes original · {capacity} groups available</p>
      {(['offset', 'rotation'] as const).map((field) => (
        <div key={field} className="space-y-1">
          <h3>{field === 'offset' ? 'Move per copy' : 'Rotate per copy'}</h3>
          {(['x', 'y', 'z'] as const).map((axis) => (
            <ModelNumber
              key={axis}
              label={axis.toUpperCase()}
              min={-1e5}
              max={1e5}
              value={settings[field][axis]}
              unit={field === 'offset' ? 'm' : '°'}
              step={field === 'offset' ? 0.01 : 1}
              resetValue={0}
              onChange={(v) => update({ ...settings, [field]: { ...settings[field], [axis]: v } })}
            />
          ))}
        </div>
      ))}
      <ModelNumber
        label="Scale per copy"
        value={settings.scaleFactor}
        min={0.001}
        max={1000}
        step={0.01}
        resetValue={1}
        unit="×"
        onChange={(scaleFactor) => update({ ...settings, scaleFactor })}
      />
      {blocked ? (
        <p role="alert" className="text-amber-200">
          {blocked}
        </p>
      ) : (
        <p role="status" className={styles.muted}>
          {width * settings.count} new · Last offset{' '}
          {Object.values(last.position)
            .map((x) => +x.toFixed(4))
            .join(', ')}{' '}
          m
        </p>
      )}
      {!blocked && Object.values(settings.offset).every((v) => v === 0) && (
        <p className={styles.muted}>
          The copies will share the same origin. Set a move step to space them apart.
        </p>
      )}
      <div className="flex flex-wrap gap-1">
        <button type="button" className={detailButton} onClick={onApply} disabled={!!blocked}>
          Create copies
        </button>
        <button
          type="button"
          className={detailButton}
          onClick={() => {
            update(defaultCopySteps)
            setContinuous(false)
          }}
        >
          Reset
        </button>
        <button type="button" className={detailButton} onClick={onClose}>
          Close
        </button>
      </div>
      <p className={styles.muted}>
        Create again from the last group. Shift-drag on a move handle sets a new step. ⌘/Ctrl D for one step,
        add Alt for a batch or Shift for options.
      </p>
    </section>
  )
}
