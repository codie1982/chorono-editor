'use client'

import type { SnapSettingsHook } from '@/app/hooks/useSnapSettings'
import { ViewportGridSettings } from '@/components/canvas/controls/ViewportGridSettings'
import type { CanvasViewPreferences } from '@/components/canvas/controls/useCanvasViewPreferences'
import type { TextureViewSettings } from '@/components/imageEditor/useTextureViewSettings'
import ScrubInput from '@/components/inputs/ScrubInput'
import { defaultViewportCalibration, type ViewportCalibration } from '@/lib/geometry/guides/ViewportMeasurement'
import { DEFAULT_SNAP_PREFERENCES, SNAP_LIMITS, type SnapPreferences } from '@/lib/snap/SnapPreferences'
import type { ViewportGalleryLayout } from '../DesktopViewportGallery'
import type { SettingsSection } from './desktopSettingsModel'
import { SettingsRow } from './SettingsRow'

interface CanvasSettings {
  snap: SnapSettingsHook
  viewport: CanvasViewPreferences
  quickAppearance: boolean
  setQuickAppearance(value: boolean): void
  resetQuickAppearance?(): void
  motionPath: boolean
  setMotionPath(value: boolean): void
  resetMotionPath?(): void
  resetLayout(): void
  animationLayout(): void
  containment?: { mode: 'touching' | 'inside'; onChange(value: 'touching' | 'inside'): void; onReset?(): void }
  calibration?: { value: ViewportCalibration; disabled?: boolean; onChange(value: ViewportCalibration): void }
  gallery?: { layout: ViewportGalleryLayout; onChange(value: ViewportGalleryLayout): void; onReset?(): void }
  timing?: { frameRate: number; durationMs?: number; openComposition(): void; openTimeline(): void }
}

/** Contribute the live 2D application and source controls. The shell can
 * remount a section without losing preferences or changing project history. */
export function settings2DSections(settings: CanvasSettings): SettingsSection[] {
  const { viewport, calibration, timing, gallery, snap, containment } = settings
  return [
    { id: 'general', content: <>
      <Toggle id="settings-2d-quick-appearance" label="Quick appearance" checked={settings.quickAppearance}
        onChange={settings.setQuickAppearance} onReset={settings.resetQuickAppearance} />
      {containment && <SettingsRow id="settings-2d-containment" label="Area selection" onReset={containment.onReset ?? (() => containment.onChange('touching'))}>
        <select id="settings-2d-containment" value={containment.mode} onChange={event => containment.onChange(event.target.value as typeof containment.mode)}>
          <option value="touching">Touching</option><option value="inside">Fully inside</option>
        </select>
      </SettingsRow>}
    </> },
    { id: 'units', content: <>
      <p>Composition geometry and grid spacing use pixels. Measurement helpers can display calibrated units for this scene.</p>
      {calibration && <Calibration settings={calibration} />}
    </> },
    { id: 'snap', content: <SnapAndGrid snap={snap} /> },
    { id: 'viewport', content: <>
      <OverlayToggles scope="2d" overlay={viewport} />
      <Toggle id="settings-2d-selection-gaps" label="Selection gaps" checked={viewport.values.selectionGaps}
        onChange={value => viewport.set('selectionGaps', value)} onReset={() => viewport.set('selectionGaps', viewport.defaults.selectionGaps)} />
      <Toggle id="settings-2d-measurement-guides" label="Measurement guides" checked={viewport.values.measurementGuides}
        onChange={value => viewport.set('measurementGuides', value)} onReset={() => viewport.set('measurementGuides', viewport.defaults.measurementGuides)} />
      <Toggle id="settings-2d-motion-path" label="Motion path" checked={settings.motionPath}
        onChange={settings.setMotionPath} onReset={settings.resetMotionPath} />
    </> },
    { id: 'layout', content: <>
      {gallery && <SettingsRow id="settings-2d-gallery" label="Viewport gallery layout" onReset={gallery.onReset ?? (() => gallery.onChange('mosaic'))}>
        <select id="settings-2d-gallery" value={gallery.layout} onChange={event => gallery.onChange(event.target.value as ViewportGalleryLayout)}>
          <option value="mosaic">Mosaic</option><option value="grid">Grid</option>
        </select>
      </SettingsRow>}
      <div className="desktop-preferences-actions">
        <button className="desktop-project-button" type="button" onClick={settings.resetLayout}>Reset Panel Layout</button>
        <button className="desktop-project-button" type="button" onClick={settings.animationLayout}>Animation Layout</button>
      </div>
    </> },
    ...(timing ? [{ id: 'animation' as const, content: <>
      <dl className="desktop-preferences-shortcuts">
        <div><dt>Composition frame rate</dt><dd>{timing.frameRate} fps</dd></div>
        {timing.durationMs !== undefined && <div><dt>Timeline duration</dt><dd>{timing.durationMs} ms</dd></div>}
      </dl>
      <div className="desktop-preferences-actions">
        <button className="desktop-project-button" type="button" onClick={timing.openComposition}>Composition Settings…</button>
        <button className="desktop-project-button" type="button" onClick={timing.openTimeline}>Open Timeline</button>
      </div>
    </> }] : []),
  ]
}

/** Texture presents the supported subset of the shared snapping model and its
 * own overlays. Raster selections and grid coordinates use document pixels. */
export function settingsTextureSections(settings: TextureViewSettings): SettingsSection[] {
  return [
    { id: 'units', content: <p>Texture geometry, rulers and grid spacing use document pixels.</p> },
    { id: 'snap', content: <SnapAndGrid snap={settings.snap} texture /> },
    { id: 'viewport', content: <OverlayToggles scope="texture" overlay={settings.overlay} /> },
  ]
}

/** A checkbox keeps the feature owner's value and default action together. */
function Toggle({ id, label, checked, onChange, onReset }: {
  id: string; label: string; checked: boolean; onChange(value: boolean): void; onReset?(): void
}) {
  return <SettingsRow id={id} label={label} onReset={onReset}>
    <input id={id} type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
  </SettingsRow>
}

/** Both pixel editors share ruler and guide semantics. Each viewport retains
 * its own defaults, visibility and source-owned guide positions. */
function OverlayToggles({ scope, overlay }: { scope: string; overlay: TextureViewSettings['overlay'] }) {
  const names = { rulers: 'Rulers', guides: 'Guides' } as const
  return <>{(['rulers', 'guides'] as const).map(id => <Toggle key={id} id={`settings-${scope}-${id}`} label={names[id]}
    checked={overlay.values[id]} onChange={value => overlay.set(id, value)} onReset={() => overlay.set(id, overlay.defaults[id])} />)}</>
}

/** The existing calibration command applies one document edit for a changed
 * unit or scale. Default actions follow the same command and Undo path. */
function Calibration({ settings }: { settings: NonNullable<CanvasSettings['calibration']> }) {
  const { value, disabled, onChange } = settings
  const edit = (patch: Partial<ViewportCalibration>) => {
    const next = { ...value, ...patch }
    if (disabled || (next.unit === value.unit && next.pixelsPerInch === value.pixelsPerInch)) return
    onChange(next)
  }
  return <div className="space-y-2">
    <SettingsRow id="settings-2d-unit" label="Measurement display unit"
      onReset={disabled ? undefined : () => edit({ unit: defaultViewportCalibration.unit })}>
      <select id="settings-2d-unit" value={value.unit} disabled={disabled} onChange={event => edit({ unit: event.target.value as ViewportCalibration['unit'] })}>
        <option value="px">Pixels</option><option value="cm">Centimeters</option><option value="in">Inches</option>
      </select>
    </SettingsRow>
    <SettingsRow id="settings-2d-ppi" label="Pixels per inch" hint="Used for centimeter and inch measurements."
      onReset={disabled ? undefined : () => edit({ pixelsPerInch: defaultViewportCalibration.pixelsPerInch })}>
      <ScrubInput id="settings-2d-ppi" fieldLabel="Pixels per inch" value={value.pixelsPerInch} min={1} max={100000}
        resetValue={defaultViewportCalibration.pixelsPerInch}
        disabled={disabled} onChange={pixelsPerInch => edit({ pixelsPerInch })} />
    </SettingsRow>
  </div>
}

const targetLabels = { objects: 'Object edges', points: 'Points', parent: 'Parent edges', guides: 'Guides', grid: 'Grid', pixel: 'Pixels', vertex: 'Vertices' } as const
const canvasTargets = ['objects', 'points', 'parent', 'guides', 'grid', 'pixel', 'vertex'] as const
const textureTargets = ['guides', 'grid', 'pixel'] as const

/** Embed the same grid controls used by the viewport. Only the active
 * workspace's implemented snap targets and transform steps are offered. */
function SnapAndGrid({ snap, texture = false }: { snap: SnapSettingsHook; texture?: boolean }) {
  const { enabled, targets, radiusPx, angle, scale, grid } = snap.settings
  const renderTarget = (key: Exclude<keyof SnapPreferences['targets'], 'segment'>) => <label key={key} className="flex items-center gap-2 py-1">
    <input type="checkbox" checked={targets[key]} disabled={!enabled || (key === 'grid' && !grid.visible)}
      onChange={event => snap.setTarget(key, event.target.checked)} />{targetLabels[key]}
  </label>
  return <>
    <fieldset className="space-y-2">
      <legend>Snap</legend>
      <Toggle id="settings-snap-enabled" label={texture ? 'Enable snapping' : 'Enable move snapping'} checked={enabled} onChange={snap.setEnabled}
        onReset={() => snap.setEnabled(DEFAULT_SNAP_PREFERENCES.enabled)} />
      <fieldset>
        <legend>Targets</legend>
        <div className="grid grid-cols-2 gap-x-3">{(texture ? textureTargets : canvasTargets).map(renderTarget)}</div>
      </fieldset>
      <SettingsRow id="settings-snap-radius" label="Snap radius" hint="Measured in screen pixels."
        onReset={() => snap.setRadiusPx(DEFAULT_SNAP_PREFERENCES.radiusPx)}>
        <ScrubInput id="settings-snap-radius" fieldLabel="Snap radius (screen px)" value={radiusPx} min={1} max={SNAP_LIMITS.radiusPx}
          resetValue={DEFAULT_SNAP_PREFERENCES.radiusPx} onChange={snap.setRadiusPx} />
      </SettingsRow>
      {!texture && <>
        <Toggle id="settings-snap-rotation" label="Enable rotation snapping" checked={angle.enabled} onChange={snap.setAngleEnabled} />
        <SettingsRow id="settings-snap-degrees" label="Rotation step (°)" onReset={() => snap.setAngleStep(DEFAULT_SNAP_PREFERENCES.angle.stepDeg)}>
          <ScrubInput id="settings-snap-degrees" fieldLabel="Rotation step (°)" value={angle.stepDeg} min={1} max={SNAP_LIMITS.stepDeg}
            resetValue={DEFAULT_SNAP_PREFERENCES.angle.stepDeg}
            disabled={!angle.enabled} onChange={snap.setAngleStep} />
        </SettingsRow>
        <Toggle id="settings-snap-scale" label="Enable scale snapping" checked={scale.enabled} onChange={snap.setScaleEnabled} />
        <SettingsRow id="settings-snap-percent" label="Scale step (%)" onReset={() => snap.setScaleStep(DEFAULT_SNAP_PREFERENCES.scale.stepPercent)}>
          <ScrubInput id="settings-snap-percent" fieldLabel="Scale step (%)" value={scale.stepPercent} min={1} max={SNAP_LIMITS.stepPercent}
            resetValue={DEFAULT_SNAP_PREFERENCES.scale.stepPercent}
            disabled={!scale.enabled} onChange={snap.setScaleStep} />
        </SettingsRow>
      </>}
      <button type="button" className="desktop-project-button" onClick={snap.resetSnap}>Reset Snap</button>
    </fieldset>
    <fieldset className="space-y-3">
      <legend>Grid</legend>
      <ViewportGridSettings embedded wholePixels={texture} showGrid={grid.visible} onToggleGrid={() => snap.setGridVisible(!grid.visible)}
        gridInFront={grid.inFront} onToggleGridFront={() => snap.setGridInFront(!grid.inFront)} gridColor={grid.color} onGridColorChange={snap.setGridColor}
        gridSize={texture ? Math.round(grid.sizePx) : grid.sizePx} onGridSizeChange={snap.setGridSize} />
      <button type="button" className="desktop-project-button" onClick={snap.resetGrid}>Reset Grid</button>
    </fieldset>
  </>
}
