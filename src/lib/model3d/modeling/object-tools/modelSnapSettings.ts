import type { ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import type { ModelSnapTargets } from './collectModelSnapTargets'

/** Pane-owned snapping policy. Distances use scene-local metres for the grid
 * and CSS pixels for screen-space acquisition. Rotation and scale use degrees
 * and percent, respectively. Omitted increments defer to tool defaults. */
export interface ModelSnapSettings extends ModelSnapTargets {
  enabled: boolean; grid: boolean; angle: boolean; scale: boolean
  move?: boolean
  radiusPx?: number; gridStepMeters?: number; angleDegrees?: number; scalePercent?: number
}

export const defaultModelSnap: Readonly<ModelSnapSettings> = Object.freeze({
  enabled: false, move: true, grid: true, sceneOrigin: false, origins: true, vertices: true, midpoints: true, angle: true, scale: true,
})

/** The UI and the persisted preference reader accept the same increments. */
export const modelSnapRange = {
  radiusPx: { min: 2, max: 64, fallback: 10 },
  gridStepMeters: { min: .0001, max: 1000 },
  angleDegrees: { min: 1, max: 180, fallback: 15 },
  scalePercent: { min: 1, max: 100, fallback: 5 },
} as const

/** Decode a local snap policy. Each invalid field falls back independently.
 * A missing policy leaves the pane free to inherit its defaults. */
export function readModelSnapSettings(value: unknown): ModelSnapSettings | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const saved = value as Partial<ModelSnapSettings>
  const settings = { ...defaultModelSnap }
  for (const key of ['enabled', 'move', 'grid', 'sceneOrigin', 'origins', 'vertices', 'midpoints', 'angle', 'scale'] as const) {
    if (typeof saved[key] === 'boolean') settings[key] = saved[key]
  }
  for (const key of Object.keys(modelSnapRange) as (keyof typeof modelSnapRange)[]) {
    const value = saved[key]
    if (typeof value === 'number' && value >= modelSnapRange[key].min && value <= modelSnapRange[key].max) settings[key] = value
  }
  return settings
}

/** Gate position and construction targets. Older panes omit the Move switch
 * and follow the saved master switch. Rotation and scale have their own gates. */
export function modelSnapMoveEnabled(settings: ModelSnapSettings): boolean {
  return settings.enabled && settings.move !== false
}

/** Resolve the active pane's grid spacing in scene-local metres. Zero turns
 * off grid acquisition without changing the saved scene measurement. */
export function modelSnapGridStep(settings: ModelSnapSettings, measurement: ModelMeasurementSettings): number {
  return modelSnapMoveEnabled(settings) && settings.grid ? settings.gridStepMeters ?? measurement.gridBaseMeters : 0
}
