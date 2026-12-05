import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useOpenDesktopSettings } from '@/components/desktop/settings/DesktopSettingsScope'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { defaultModelSnap, modelSnapRange, type ModelSnapSettings } from '@/lib/model3d/modeling/object-tools/modelSnapSettings'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelNumber } from './ModelNumber'
import { ModelGridSpacingControls } from './ModelMeasurementControls'
import { defaultModelCursor } from './modelCursorPreferences'
import type { ModelViewportProfile } from './modelViewportPreferences'
import type { ModelViewportLayoutState } from './useModelViewportLayoutState'
import styles from './ModelSnapControls.module.css'

const tabs = ['Move', 'Rotate', 'Scale', 'Options'] as const

const moveTargets = [
  ['grid', 'Grid points'],
  ['sceneOrigin', 'Scene origin'],
  ['origins', 'Object origins'],
  ['vertices', 'Visible vertices'],
  ['midpoints', 'Visible edge midpoints'],
] as const

/** Open the Snap panel from the viewport tools and indicate the active pane's
 * snap status independently of the panel's placement. */
export function ModelSnapButton({ enabled, onOpen }: { enabled: boolean; onOpen(): void }) {
  return <button type="button" aria-label={`Snap ${enabled ? 'On' : 'Off'}`} data-enabled={enabled}
    title={`Open 3D Snap settings · Snap is ${enabled ? 'on' : 'off'}`} onClick={onOpen}>
    <WelcomeIcon name="magnet" size={17} />
  </button>
}

/** Edit the active pane whether the viewport is visible, tabbed away, or in
 * another window. Settings and the dock share the same pane preference owner. */
export function ModelSnapPanel({ state, measurement, defaults, onDefaultsChange, onMeasurementChange, disabled, sceneGridDisabled,
  creationOwner, docked = false }: {
  state: ModelViewportLayoutState; measurement: ModelMeasurementSettings; defaults: ModelViewportProfile
  onDefaultsChange(patch: ModelViewportProfile): void
  onMeasurementChange(patch: Partial<ModelMeasurementSettings>): void
  disabled: boolean; sceneGridDisabled: boolean; creationOwner?: number; docked?: boolean
}) {
  const { preferences, active } = useSyncExternalStore(state.subscribe, state.getSnapshot, state.getSnapshot)
  const pane = preferences.panes[active]
  const settings = pane.snap ?? defaultModelSnap, cursor = defaults.cursor ?? defaultModelCursor
  const root = useRef<HTMLFieldSetElement>(null)
  const id = useId()
  const [tab, setTab] = useState<typeof tabs[number]>('Move')
  const openSettings = useOpenDesktopSettings()
  const realtime = (pane.display ?? defaults.display) === 'realtime'
  const blocked = disabled || (creationOwner !== undefined && creationOwner !== active) || realtime
  const update = (patch: Partial<ModelSnapSettings>) => state.patchPane(active, { snap: { ...settings, ...patch } })
  const hasMoveTargets = moveTargets.some(([key]) => settings[key])
  useEffect(() => {
    if (root.current && root.current.ownerDocument !== document) {
      root.current.querySelector<HTMLElement>('[data-snap-master]:not(:disabled)')?.focus({ preventScroll: true })
    }
  }, [])
  return <fieldset ref={root} aria-label="3D Snap" className={styles.panel} data-docked={docked}>
    <div role="tablist" aria-label="Snap settings sections" className={styles.tabs} onKeyDown={event => {
      const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : offset ? (tabs.indexOf(tab) + offset + tabs.length) % tabs.length : undefined
      if (next === undefined) return
      event.preventDefault()
      event.stopPropagation()
      setTab(tabs[next])
      event.currentTarget.querySelectorAll('button')[next]?.focus()
    }}>
      {tabs.map(item => <button type="button" key={item} id={`${id}-${item}`} role="tab" aria-controls={`${id}-panel`}
        tabIndex={item === tab ? 0 : -1} aria-selected={item === tab} onClick={() => setTab(item)}>{item}</button>)}
    </div>
    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`} className={styles.body}>
      {blocked && <p role="status" className={styles.notice}>{realtime
        ? 'Switch to a modeling display to edit Snap settings.'
        : 'Snap settings are unavailable during the current edit.'}</p>}
      <fieldset disabled={blocked} className={styles.controls}>
        {tab === 'Move' && <>
          <SnapCheckbox label="Enable move snapping" checked={settings.move !== false} onChange={move => update({ move })} />
          <fieldset disabled={settings.move === false} className={styles.section}>
            <legend>Move targets</legend>
            <div className={styles.targets}>{moveTargets.map(([key, label]) =>
              <SnapCheckbox key={key} label={label} checked={!!settings[key]} onChange={checked => update({ [key]: checked })} />)}</div>
            <p>Axis moves use the nearest eligible target on screen. Placement uses targets on the work plane.</p>
          </fieldset>
        </>}
        {tab === 'Rotate' && <SnapTransformFields kind="rotation" enabled={settings.angle} value={settings.angleDegrees}
          onToggle={angle => update({ angle })} onStep={angleDegrees => update({ angleDegrees })} />}
        {tab === 'Scale' && <SnapTransformFields kind="scale" enabled={settings.scale} value={settings.scalePercent}
          onToggle={scale => update({ scale })} onStep={scalePercent => update({ scalePercent })} />}
        {tab === 'Options' && <>
          <SnapSection title="Viewport display">
            <SnapCheckbox label="Show viewport grid" checked={pane.showGrid ?? defaults.showGrid ?? true}
              onChange={showGrid => state.patchPane(active, { showGrid })} />
            <SnapCheckbox label="Show snap markers" checked={cursor.snapMarks}
              onChange={snapMarks => onDefaultsChange({ cursor: { ...cursor, snapMarks } })} />
            <p>Grid visibility applies to this viewport. Snap markers apply to all 3D viewports.</p>
          </SnapSection>
          <SnapSection title="Snap precision">
            <ModelNumber label="Snap radius" unit="px" min={modelSnapRange.radiusPx.min} max={modelSnapRange.radiusPx.max}
              step={1} value={settings.radiusPx ?? modelSnapRange.radiusPx.fallback} onChange={radiusPx => update({ radiusPx })} />
            <ModelNumber key={`${measurement.unit}-${measurement.pixelsPerInch}`} label="Grid step" unit={measurement.unit}
              value={fromModelMeters(settings.gridStepMeters ?? measurement.gridBaseMeters, measurement)}
              min={fromModelMeters(modelSnapRange.gridStepMeters.min, measurement)} max={fromModelMeters(modelSnapRange.gridStepMeters.max, measurement)}
              onChange={value => update({ gridStepMeters: Math.min(modelSnapRange.gridStepMeters.max,
                Math.max(modelSnapRange.gridStepMeters.min, toModelMeters(value, measurement))) })} />
            {settings.gridStepMeters === undefined ? <p>Grid snap follows the scene grid spacing.</p>
              : <button type="button" className={styles.button} onClick={() => update({ gridStepMeters: undefined })}>Use scene grid spacing</button>}
          </SnapSection>
          <SnapSection title="Scene grid">
            <ModelGridSpacingControls settings={measurement} onChange={onMeasurementChange} disabled={sceneGridDisabled} />
          </SnapSection>
          <div className={styles.actions}>
            <button type="button" className={styles.button} onClick={() => state.patchPane(active, { snap: defaultModelSnap })}>Reset Snap settings</button>
            {docked && openSettings && <button type="button" className={styles.button} onClick={() => {
              window.focus()
              openSettings('snap')
            }}>Open Snap &amp; Grid Settings…</button>}
          </div>
        </>}
      </fieldset>
    </div>
    <div className={styles.footer}>
      <label className={styles.check}><input data-snap-master="" type="checkbox" checked={settings.enabled}
        disabled={blocked} onChange={event => update({ enabled: event.target.checked })} />Enable 3D Snap</label>
      {tab === 'Move' && <button type="button" className={styles.button} aria-label="Clear move targets" disabled={blocked || !hasMoveTargets}
        onClick={() => update(Object.fromEntries(moveTargets.map(([key]) => [key, false])))}>Clear all</button>}
      <DocumentationHelp topic="editor/3d/modeling" compact />
    </div>
  </fieldset>
}

/** One editable switch shared by Move targets and the associated options. */
function SnapCheckbox({ label, checked, onChange }: { label: string; checked: boolean; onChange(value: boolean): void }) {
  return <label className={styles.check}>
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />{label}
  </label>
}

/** Group controls with a legend so their ownership remains visible in narrow panes. */
function SnapSection({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className={styles.section}><legend>{title}</legend>{children}</fieldset>
}

/** Rotation and Scale share precision, presets and the same pane-owned master. */
function SnapTransformFields({ kind, enabled, value, onToggle, onStep }: {
  kind: 'rotation' | 'scale'; enabled: boolean; value?: number; onToggle(value: boolean): void; onStep(value: number): void
}) {
  const rotation = kind === 'rotation', range = rotation ? modelSnapRange.angleDegrees : modelSnapRange.scalePercent
  const step = value ?? range.fallback, unit = rotation ? '°' : '%'
  return <>
    <SnapCheckbox label={`Enable ${kind} snapping`} checked={enabled} onChange={onToggle} />
    <fieldset disabled={!enabled} className={styles.section}>
      <legend>{rotation ? 'Rotation increments' : 'Scale increments'}</legend>
      <ModelNumber label={rotation ? 'Rotation step' : 'Scale step'} unit={unit} min={range.min} max={range.max}
        step={1} value={step} onChange={onStep} />
      <div className={styles.actions}>{(rotation ? [15, 45, 90] : [5, 10, 25]).map(preset =>
        <button key={preset} type="button" className={styles.button} aria-pressed={step === preset}
          aria-label={`Set ${kind} snap step to ${preset} ${rotation ? 'degrees' : 'percent'}`}
          onClick={() => onStep(preset)}>{preset}{unit}</button>)}</div>
      <p>{rotation ? 'The angle is measured from the start of the gizmo drag.'
        : 'Each step is relative to the starting size. A 10% step gives 100%, 110%, 120%…'}</p>
    </fieldset>
  </>
}
