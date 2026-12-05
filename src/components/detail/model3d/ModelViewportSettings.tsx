'use client'
import { useId, useState, type ReactNode } from 'react'
import type { ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { fromModelMeters, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { readModelGridMode, type ModelGridMode } from '@/lib/model3d/measurement/gridSpacing'
import type { ViewportFrame } from '@/lib/model3d/inspection/viewportFrame'
import { ModelNumber } from './ModelNumber'
import { modelViewportDisplays, readViewportDisplay, type ModelViewportDisplay } from '@/lib/model3d/inspection/viewportDisplay'
import type { ModelSceneObject } from '@/lib/model3d/source/modelSceneObjects'
import { MODEL_VIEW_LABELS, type ModelViewPreset } from '@/lib/model3d/inspection/viewPresets'
import { AXIS_VIEW_PRESETS, MODEL_VIEWPORT_LAYOUTS, VIEWPORT_TOOLBAR_EDGES,
  type AxisViewPreset, type ModelViewportLayoutId, type ModelViewportPanePreferences, type ViewportToolbarEdge } from './modelViewportPreferences'

type SectionId = 'view' | 'guides' | 'frame' | 'depth' | 'units' | 'geometry'
const initialOpen = new Set<SectionId>(['view', 'guides'])
const selectClass = 'w-full min-w-0 rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-300'
const actionClass = 'w-full rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-left text-xs text-slate-100 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-40'

/** A keyboard-accessible collapsible group. Mounting only expanded controls
 * keeps focus order aligned with the visible compact overlay menu. */
function SettingsSection({ title, expanded, onToggle, children }: {
  title: string; expanded: boolean; onToggle(): void; children: ReactNode
}) {
  const contentId = useId()
  return <div className="border-t border-slate-700 pt-1">
    <h3><button type="button" aria-expanded={expanded} aria-controls={expanded ? contentId : undefined} onClick={onToggle}
      className="flex min-h-7 w-full items-center gap-2 rounded px-1 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-cyan-300">
      <span aria-hidden="true" className="w-3 text-slate-400">{expanded ? '⌄' : '›'}</span>{title}
    </button></h3>
    {expanded && <div id={contentId} className="space-y-2 px-2 pb-3 pt-2">{children}</div>}
  </div>
}

/** View-local projection, source preview, toolbar and overlay controls.
 * Sections expose only capabilities with real consumers; unavailable geometry
 * LOD is described as status rather than an inert select. */
export function ModelViewportSettings({ settings, gridMode, gridAvailable, gridShortcut, onGridMode, onChange, disabled, pane, sources, onView,
  layout, onLayout, onToolbar, onPointDirection, safeArea, onSafeArea, safeFrame, safeFrameShortcut, onSafeFrame,
  clipNear, clipFar, authoredClipping, onClipNear, onClipFar, frame, onFrame, onUseView, onFrameSelection, onSceneCameras, onDisplay }: {
  settings: ModelMeasurementSettings; gridMode: ModelGridMode; gridAvailable: boolean; gridShortcut?: string; onGridMode(value: ModelGridMode): void
  onChange(patch: Partial<ModelMeasurementSettings>): void; disabled: boolean
  pane: ModelViewportPanePreferences; sources: readonly ModelSceneObject[]; onView(value: string): void
  layout: ModelViewportLayoutId; onLayout?(value: ModelViewportLayoutId): void; onToolbar(value: ViewportToolbarEdge): void
  onPointDirection(value?: AxisViewPreset): void
  safeArea: boolean; onSafeArea(value: boolean): void
  safeFrame: boolean; safeFrameShortcut: string; onSafeFrame(value: boolean): void
  clipNear: number; clipFar: number; authoredClipping?: boolean; onClipNear(value: number): void; onClipFar(value: number): void
  frame: ViewportFrame; onFrame(value: ViewportFrame): void
  onUseView(): void; onFrameSelection(): void; onSceneCameras?(): void; onDisplay(display: ModelViewportDisplay): void
}) {
  const [open, setOpen] = useState<ReadonlySet<SectionId>>(() => new Set(initialOpen))
  const section = (id: SectionId, title: string, children: ReactNode) => <SettingsSection title={title} expanded={open.has(id)}
    onToggle={() => setOpen(current => { const next = new Set(current); next.has(id) ? next.delete(id) : next.add(id); return next })}>{children}</SettingsSection>
  const grid = fromModelMeters(settings.gridBaseMeters, settings)
  const source = sources.find(entry => entry.id === pane.sourceId)
  return <div className="p-2 text-xs">
    <h2 className="px-1 pb-2 text-xs font-semibold text-cyan-300">Viewport settings</h2>
    <div className="space-y-2 px-2 pb-3">
      {onLayout && <label className="block space-y-1"><span>Layout</span>
        <select className={selectClass} value={layout} onChange={event => onLayout(event.target.value as ModelViewportLayoutId)}>
          {(Object.keys(MODEL_VIEWPORT_LAYOUTS) as ModelViewportLayoutId[]).map(key => <option key={key} value={key}>{MODEL_VIEWPORT_LAYOUTS[key].label}</option>)}
        </select></label>}
      <label className="block space-y-1"><span>Toolbar position</span>
        <select className={selectClass} value={pane.toolbar} onChange={event => onToolbar(event.target.value as ViewportToolbarEdge)}>
          {VIEWPORT_TOOLBAR_EDGES.map(edge => <option key={edge} value={edge}>{edge[0].toUpperCase() + edge.slice(1)}</option>)}
        </select></label>
    </div>
    {section('view', 'View', <>
      <label className="block space-y-1"><span>Viewport display</span>
        <select className={selectClass} value={pane.display ?? 'material'} onChange={event => {
          const display = readViewportDisplay(event.target.value)
          if (display) onDisplay(display)
        }}>
          {Object.entries(modelViewportDisplays).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="block space-y-1"><span>View source</span>
        <select className={selectClass} value={source ? `source:${source.id}` : pane.preset ? `preset:${pane.preset}` : 'inspection'} onChange={event => onView(event.target.value)}>
          <option value="inspection">Inspection view</option>
          <optgroup label="Inspection presets">
            {(Object.keys(MODEL_VIEW_LABELS) as ModelViewPreset[]).map(key => <option key={key} value={`preset:${key}`}>{MODEL_VIEW_LABELS[key]}</option>)}
          </optgroup>
          {(['camera', 'light'] as const).filter(kind => sources.some(entry => entry.kind === kind)).map(kind => <optgroup key={kind} label={kind === 'camera' ? 'Scene cameras' : 'Light views'}>
            {sources.filter(entry => entry.kind === kind).map(entry => <option key={entry.id} value={`source:${entry.id}`}>{entry.name}</option>)}
          </optgroup>)}
        </select></label>
      {source?.kind === 'light' && source.lightType === 'point' && <label className="block space-y-1"><span>Point light direction</span>
        <select className={selectClass} value={pane.pointDirection ?? ''} onChange={event => onPointDirection((event.target.value || undefined) as AxisViewPreset | undefined)}>
          <option value="">Scene target</option>
          {AXIS_VIEW_PRESETS.map(key => <option key={key} value={key}>{MODEL_VIEW_LABELS[key]}</option>)}
        </select></label>}
      {onSceneCameras && <button type="button" className={actionClass} onClick={onSceneCameras}>Scene cameras · C</button>}
      <button type="button" disabled={disabled} className={actionClass} onClick={onUseView}>Use view for output</button>
      <button type="button" className={actionClass} onClick={onFrameSelection}>Frame selection · Z</button>
    </>)}
    {section('guides', 'Guides', <>
      <label className="block space-y-1"><span>Floor grid{gridShortcut && ` · ${gridShortcut}`}</span>
        <select className={selectClass} value={gridAvailable ? gridMode : 'hidden'} disabled={!gridAvailable}
          onChange={event => { const next = readModelGridMode(event.target.value); if (next) onGridMode(next) }}>
          <option value="infinite">Infinite</option><option value="finite">Finite</option><option value="hidden">Hidden</option>
        </select>
      </label>
      {!gridAvailable && <p className="text-[11px] text-slate-400">The Render workspace hides the editor grid.</p>}
      <fieldset disabled={disabled} className="space-y-2">
        <ModelNumber key={`grid-${settings.unit}-${settings.pixelsPerInch}`} label={`Base grid spacing (${settings.unit})`} value={grid}
          min={fromModelMeters(.0001, settings)} max={fromModelMeters(1000, settings)}
          onChange={value => onChange({ gridBaseMeters: toModelMeters(value, settings) })} />
        <ModelNumber label="Grid subdivisions" value={settings.subdivisions} step={1} min={1} max={20}
          onChange={value => { if (Number.isInteger(value)) onChange({ subdivisions: value }) }} />
      </fieldset>
      <p className="text-[11px] leading-4 text-slate-400">Major spacing grows with zoom. Subdivisions split each major square; both use real scene units.</p>
    </>)}
    {section('frame', 'Framing', <>
      <label className="flex items-center gap-2"><input type="checkbox" checked={safeFrame} onChange={event => onSafeFrame(event.target.checked)} />Show Safe Frame{safeFrameShortcut && ` · ${safeFrameShortcut}`}</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={safeArea} onChange={event => onSafeArea(event.target.checked)} />90% safe area guide</label>
      <label className="block space-y-1"><span>Viewport shape</span>
        <select className={selectClass} aria-label="Viewport shape" value={frame} onChange={event => onFrame(event.target.value as ViewportFrame)}>
          <option value="fill">Fill window</option><option value="square">Square</option><option value="output">Output aspect ratio</option>
        </select></label>
      <p className="text-[11px] leading-4 text-slate-400">Safe Frame uses the Render workspace’s output aspect ratio.</p>
    </>)}
    {section('depth', 'View depth', <>
      <div className="grid grid-cols-2 gap-2">
        <ModelNumber layout="column" label="Near clip (m)" value={clipNear} min={.001} max={clipFar - .001} step={.001}
          disabled={authoredClipping} onChange={onClipNear} />
        <ModelNumber layout="column" label="Far clip (m)" value={clipFar} min={clipNear + .001} max={100000} step={1}
          disabled={authoredClipping} onChange={onClipFar} />
      </div>
      <p className="text-[11px] leading-4 text-slate-400">{authoredClipping
        ? 'This view uses the selected camera’s output clipping planes. Edit them in the camera Inspector.'
        : 'These inspection limits apply only to this pane. For output, use the camera Inspector.'}</p>
    </>)}
    {section('units', 'Measurement units', <>
      <fieldset disabled={disabled} className="space-y-2">
        <label className="block space-y-1"><span>Display unit</span>
          <select aria-label="3D display unit" className={selectClass} value={settings.unit}
            onChange={event => onChange({ unit: event.target.value as ModelMeasurementSettings['unit'] })}>
            <option value="m">Metres (m)</option><option value="cm">Centimetres (cm)</option><option value="in">Inches (in)</option><option value="px">Design pixels (px)</option>
          </select></label>
        {settings.unit === 'px' && <ModelNumber label="Design pixels per inch" value={settings.pixelsPerInch} step={1} min={24} max={1200}
          onChange={value => { if (Number.isInteger(value)) onChange({ pixelsPerInch: value }) }} />}
      </fieldset>
      <p className="text-[11px] leading-4 text-slate-400">1 scene unit = 1 m. Unit changes affect displayed values; design px uses the density above.</p>
    </>)}
    {section('geometry', 'Geometry', <p className="text-[11px] leading-4 text-slate-400">Full detail is shown. LOD selection will be available when models contain generated LOD meshes.</p>)}
  </div>
}
