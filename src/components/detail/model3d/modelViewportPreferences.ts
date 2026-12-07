import { readViewportDisplay, type ModelViewportDisplay } from '@/lib/model3d/inspection/viewportDisplay'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { MODEL_VIEW_LABELS, modelViewPreset, type ModelViewPreset } from '@/lib/model3d/inspection/viewPresets'
import { readModelGridMode, type ModelGridMode } from '@/lib/model3d/measurement/gridSpacing'

import type { ViewportFrame } from '@/lib/model3d/inspection/viewportFrame'
import { readModelSnapSettings, type ModelSnapSettings } from '@/lib/model3d/modeling/object-tools/modelSnapSettings'
import { modelTransformSpaces, type ModelTransformSpace } from '@/lib/model3d/inspection/modelTransformSpace'
import { readModelCursorPreferences, type ModelCursorPreferences } from './modelCursorPreferences'

export const MODEL_VIEWPORT_LAYOUTS = {
  single: { label: 'Single viewport', areas: '"a"', columns: 1, rows: 1, count: 1 },
  columns: { label: 'Two side by side', areas: '"a b"', columns: 2, rows: 1, count: 2 },
  rows: { label: 'Two stacked', areas: '"a" "b"', columns: 1, rows: 2, count: 2 },
  three: { label: 'Three viewports', areas: '"a b" "a c"', columns: 2, rows: 2, count: 3 },
  four: { label: 'Four viewports', areas: '"a b" "c d"', columns: 2, rows: 2, count: 4 },
} as const
export type ModelViewportLayoutId = keyof typeof MODEL_VIEWPORT_LAYOUTS
export const VIEWPORT_TOOLBAR_EDGES = ['top', 'right', 'bottom', 'left'] as const
export type ViewportToolbarEdge = typeof VIEWPORT_TOOLBAR_EDGES[number]
export const AXIS_VIEW_PRESETS = ['front', 'back', 'left', 'right', 'top', 'bottom'] as const
export type AxisViewPreset = typeof AXIS_VIEW_PRESETS[number]
const rigPreviewDefaults = ['top', 'left', 'right'] as const
export const rigViewportSlots = [1, 2, 3] as const
export type RigViewportSlot = typeof rigViewportSlots[number]

export interface ModelViewportPanePreferences {
  camera: ModelViewCamera
  projection?: ModelViewCamera['projection']
  toolbar?: ViewportToolbarEdge
  preset?: ModelViewPreset
  sourceId?: string
  pointDirection?: AxisViewPreset
  display?: ModelViewportDisplay
  gridMode?: ModelGridMode
  /** A rig pane camera is automatically framed once, then belongs to the user. */
  rigFramed?: true
  showGrid?: boolean
  safeArea?: boolean
  frameShape?: ViewportFrame
  clipNear?: number
  clipFar?: number
  snap?: ModelSnapSettings
  transformSpace?: ModelTransformSpace
}

export interface ModelViewportPreferences {
  version: 2
  layout: ModelViewportLayoutId
  ratios: Partial<Record<ModelViewportLayoutId, { x: number; y: number }>>
  panes: readonly ModelViewportPanePreferences[]
  nextRigSlot?: RigViewportSlot
}

/** Optional defaults shared by 3D inspection panes. Undefined projection uses
 * the model's initial inspection camera. Other unset fields use built-ins. */
export type ModelViewportDefaults = Pick<ModelViewportPanePreferences, 'projection' | 'toolbar' | 'display' | 'showGrid'>
export type ModelViewportProfile = ModelViewportDefaults & { cursor?: ModelCursorPreferences }
export const MODEL_VIEWPORT_DEFAULTS_KEY = 'chorono.modelViewport.defaults.v1'
export const MODEL_VIEWPORT_CLIP = { min: .001, max: 100000, far: 10000 } as const

/** Read user profile defaults, dropping malformed fields individually. */
export function decodeModelViewportDefaults(raw: string | null): ModelViewportProfile {
  try {
    const parsed = JSON.parse(raw ?? 'null')
    const cursor = readModelCursorPreferences(parsed?.cursor)
    return { ...readModelViewportDefaults(parsed), ...(cursor ? { cursor } : {}) }
  }
  catch { return {} }
}

/** Validate reusable viewport defaults supplied by either local preference key. */
function readModelViewportDefaults(value: unknown): ModelViewportDefaults {
  if (!value || typeof value !== 'object') return {}
  const entry = value as ModelViewportDefaults
  return {
    projection: entry.projection === 'orthographic' || entry.projection === 'perspective' ? entry.projection : undefined,
    toolbar: entry.toolbar && VIEWPORT_TOOLBAR_EDGES.includes(entry.toolbar) ? entry.toolbar : undefined,
    display: readViewportDisplay(entry.display),
    showGrid: typeof entry.showGrid === 'boolean' ? entry.showGrid : undefined,
  }
}

/** Resolve one pane without materializing inherited fields as overrides on disk. */
export function resolveModelViewportDefaults(pane: ModelViewportPanePreferences, defaults: ModelViewportDefaults,
  initialProjection: ModelViewCamera['projection']) {
  return {
    projection: pane.projection ?? defaults.projection ?? initialProjection,
    toolbar: pane.toolbar ?? defaults.toolbar ?? 'top',
    display: pane.display ?? defaults.display ?? 'material',
    showGrid: pane.showGrid ?? defaults.showGrid ?? true,
  } satisfies Required<ModelViewportDefaults>
}

/** Restore only valid local overlays. Depth intervals must stay ordered and
 * at least one millimetre apart so invalid profiles cannot blank the view. */
function readModelViewportOverlays(entry: ModelViewportPanePreferences): Partial<ModelViewportPanePreferences> {
  const { clipNear, clipFar, safeArea, frameShape } = entry
  const { min, max, far } = MODEL_VIEWPORT_CLIP
  const near = typeof clipNear === 'number' && clipNear >= min && clipNear <= max - min ? clipNear : undefined
  const limit = typeof clipFar === 'number' && clipFar >= min * 2 && clipFar <= max ? clipFar : undefined
  const valid = (near ?? min) <= (limit ?? far) - min
  return {
    clipNear: valid ? near : undefined,
    clipFar: valid ? limit : undefined,
    safeArea: typeof safeArea === 'boolean' ? safeArea : undefined,
    frameShape: frameShape === 'fill' || frameShape === 'square' || frameShape === 'output' ? frameShape : undefined,
    snap: readModelSnapSettings(entry.snap),
    transformSpace: entry.transformSpace && Object.hasOwn(modelTransformSpaces, entry.transformSpace) ? entry.transformSpace : undefined,
  }
}

/** Constrain a divider fraction to keep both panes usable at the current
 * CSS-pixel size. The saved ratio is independent of temporary window size. */
export function viewportSplitRatio(value: number, extent: number, minimum: number): number {
  const min = extent > minimum * 2 ? Math.max(.1, minimum / extent) : .5
  return Math.max(min, Math.min(1 - min, Number.isFinite(value) ? value : .5))
}

/** Decode optional, browser-local UI preferences. Invalid layout, pane and
 * ratio entries fall back independently. Older project JSON requires no
 * migration because it never contains these values. */
export function decodeModelViewportPreferences(raw: string | null, camera: ModelViewCamera, rig = false): ModelViewportPreferences {
  const defaults: ModelViewportPreferences = { version: 2, layout: rig ? 'four' : 'single', ratios: {},
    panes: Array.from({ length: 4 }, (_, index) => {
      const preset = rig ? rigPreviewDefaults[index - 1] : undefined
      return preset ? { ...rigPreviewView(camera, preset), toolbar: 'top' } : { camera }
    }) }
  if (!raw) return defaults
  try {
    const saved = JSON.parse(raw) as Partial<ModelViewportPreferences> | null
    if (!saved || typeof saved !== 'object') return defaults
    const layout = !rig && saved.layout && Object.hasOwn(MODEL_VIEWPORT_LAYOUTS, saved.layout) ? saved.layout : defaults.layout
    const ratios: ModelViewportPreferences['ratios'] = {}
    for (const key of Object.keys(MODEL_VIEWPORT_LAYOUTS) as ModelViewportLayoutId[]) {
      const value = saved.ratios?.[key]
      if (value && Number.isFinite(value.x) && Number.isFinite(value.y)) {
        ratios[key] = { x: viewportSplitRatio(value.x, 1, .1), y: viewportSplitRatio(value.y, 1, .1) }
      }
    }
    const panes = defaults.panes.map((pane, index): ModelViewportPanePreferences => {
      const entry = Array.isArray(saved.panes) ? saved.panes[index] : undefined
      if (!entry || typeof entry !== 'object') return pane
      const gridMode = readModelGridMode(entry.gridMode)
      if (rig && index > 0 && entry.rigFramed !== true) return { ...pane, gridMode }
      const view = entry.camera
      const validView = view && [view.yaw, view.pitch, view.roll ?? 0, view.targetX, view.targetY, view.targetZ, view.distance, view.fov, view.orthoHeight].every(Number.isFinite)
        && view.distance > 0 && view.fov > 0 && view.fov < 180 && view.orthoHeight > 0
        && (view.projection === 'orthographic' || view.projection === 'perspective')
      const storedDefaults = readModelViewportDefaults(entry)
      return {
        ...storedDefaults,
        ...readModelViewportOverlays(entry),
        camera: validView ? view : pane.camera,
        gridMode,
        projection: saved.version === 2 ? storedDefaults.projection : validView ? view.projection : undefined,
        preset: validView && entry.preset && Object.hasOwn(MODEL_VIEW_LABELS, entry.preset) ? entry.preset : undefined,
        sourceId: typeof entry.sourceId === 'string' && entry.sourceId ? entry.sourceId : undefined,
        pointDirection: entry.pointDirection && AXIS_VIEW_PRESETS.includes(entry.pointDirection) ? entry.pointDirection : undefined,
        rigFramed: rig && validView && entry.rigFramed === true ? true : undefined,
      }
    })
    const nextRigSlot = rig ? rigViewportSlots.find(slot => slot === saved.nextRigSlot) : undefined
    return { version: 2, layout, ratios, panes, ...(nextRigSlot && { nextRigSlot }) }
  } catch { return defaults }
}

/** Switch a rig preview's orientation while retaining its target and distance.
 * Standard side views are orthographic. Perspective preserves the current angle. */
export function rigPreviewView(camera: ModelViewCamera, preset: ModelViewPreset): Pick<ModelViewportPanePreferences, 'camera' | 'preset'> {
  return { camera: modelViewPreset({ ...camera, projection: preset === 'perspective' ? 'perspective' : 'orthographic' }, preset), preset }
}

/** Copy an inspection camera without linking either pane to a scene object. */
function copyRigView(pane: ModelViewportPanePreferences, from: ModelViewportPanePreferences): ModelViewportPanePreferences {
  const camera = { ...from.camera, ...(from.camera.clipping && { clipping: { ...from.camera.clipping } }) }
  return { ...pane, camera, preset: from.preset, sourceId: undefined, pointDirection: undefined, rigFramed: true }
}

/** Store a detached copy of the main view in one auxiliary slot. A stepped
 * save advances the next destination; an explicit drop keeps that order. */
export function saveRigViewport(preferences: ModelViewportPreferences, slot: RigViewportSlot, step: boolean): ModelViewportPreferences {
  if (!preferences.panes[slot]) return preferences
  return {
    ...preferences,
    panes: preferences.panes.map((pane, index) => index === slot ? copyRigView(pane, preferences.panes[0]) : pane),
    nextRigSlot: step ? rigViewportSlots[slot % rigViewportSlots.length] : preferences.nextRigSlot,
  }
}

/** Copy the selected thumbnail's view into the main pane. Toolbar, shading
 * and all thumbnails stay independent of that camera promotion. */
export function promoteRigViewport(preferences: ModelViewportPreferences, index: number): ModelViewportPreferences {
  const preview = preferences.panes[index]
  if (index < 1 || !preview) return preferences
  const [main, ...thumbnails] = preferences.panes
  return { ...preferences, panes: [copyRigView(main, preview), ...thumbnails] }
}
