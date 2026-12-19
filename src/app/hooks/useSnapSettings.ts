'use client'
import { useState, useMemo, useEffect } from 'react'
import { validGridColor, validGridSpacing } from '@/lib/snap/gridSettings'
import { DEFAULT_VIEWPORT_GRID, readViewportGrid, writeViewportGrid, VIEWPORT_GRID_STORAGE_KEY, type ViewportGridPreferences } from '@/lib/snap/ViewportGridPreferences'
import { DEFAULT_SNAP_PREFERENCES, SNAP_LIMITS, readSnapPreferences, validSnapValue, writeSnapPreferences, type SnapPreferences } from '@/lib/snap/SnapPreferences'
import { basicPrecision, geometryKinds, snapProfile, type SnapProfile, type SnapPrecision } from '@/lib/snap/SnapPreferences'
import type { GeometryKind } from '@/lib/snap/geometryTargets'

/**
 * Shared precision settings for an editor viewport and its quick controls
 * and Settings section. Each workspace controls its own persistence scope.
 *
 * Reserved segment/subdivision fields remain for compatible callers.
 * Current precision uses spline drawing vertices, bounds,
 * object points, parent bounds, guides, grid, pixels and independent TRS steps.
 */
export interface SnapSettings extends SnapPreferences {
  /** Grid spacing in composition px. */
  grid: ViewportGridPreferences & {
    /** Subdivisions between major lines. UI-only for now (BL-26). */
    subdivisions: number
  }
}

const DEFAULTS: SnapSettings = {
  ...DEFAULT_SNAP_PREFERENCES,
  grid:  { ...DEFAULT_VIEWPORT_GRID, subdivisions: 4 },
}

export interface SnapSettingsHook {
  settings: SnapSettings
  setProfile(profile: SnapProfile): void
  setPrecision(patch: Partial<SnapPrecision>): void
  selectAll(): void
  single?: GeometryKind
  setSingle(value?: GeometryKind): void
  scopeLayerId?: string
  setScopeLayerId(value?: string): void
  setEnabled:        (v: boolean) => void
  setRadiusPx:       (v: number)  => void
  setTarget:         <K extends keyof SnapSettings['targets']>(key: K, v: boolean) => void
  clearTargets:     () => void
  setGridSize:       (v: number)  => void
  setGridVisible:    (v: boolean) => void
  setGridInFront:    (v: boolean) => void
  setGridColor:      (v: string)  => void
  setGridSubdivs:    (v: number)  => void
  setAngleEnabled:   (v: boolean) => void
  setAngleStep:      (v: number)  => void
  setScaleEnabled:   (v: boolean) => void
  setScaleStep:      (v: number)  => void
  resetSnap:         () => void
  resetGrid:         () => void
  resetDefaults:     () => void
}

/** One editor's mutable precision settings. Grid and opted-in snap preferences
 * hydrate locally after mount. Private QA hosts can disable storage. */
export function useSnapSettings({ persist = true, storageKey = VIEWPORT_GRID_STORAGE_KEY, legacyGridKey, persistEnabled = false, persistSnap = false }: {
  persist?: boolean; storageKey?: string; legacyGridKey?: string; persistEnabled?: boolean; persistSnap?: boolean
} = {}): SnapSettingsHook {
  const [settings, setSettings] = useState<SnapSettings>(DEFAULTS)
  const [single, setSingle] = useState<GeometryKind>()
  const [scopeLayerId, setScopeLayerId] = useState<string>()
  const owner = persist ? JSON.stringify([storageKey, legacyGridKey, persistSnap, persistEnabled]) : undefined
  const [hydrated, setHydrated] = useState<string>()
  useEffect(() => {
    if (owner) {
      try {
        const storage = window.localStorage
        const gridKey = legacyGridKey && storage.getItem(storageKey) === null ? legacyGridKey : storageKey
        const grid = readViewportGrid(storage, gridKey)
        const snap = persistSnap ? readSnapPreferences(storage, storageKey) : undefined
        const savedEnabled = persistEnabled && !snap ? storage.getItem(storageKey + ':enabled') : null
        setSettings(value => ({ ...value, ...snap, ...(savedEnabled === 'true' || savedEnabled === 'false' ? { enabled: savedEnabled === 'true' } : {}),
          grid: { ...value.grid, ...grid } }))
      } catch { /* Storage access may be denied. */ }
    }
    setHydrated(owner)
  }, [owner, storageKey, legacyGridKey, persistEnabled, persistSnap])
  useEffect(() => {
    if (!owner || hydrated !== owner) return
    try {
      writeViewportGrid(window.localStorage, settings.grid, storageKey)
    } catch { /* Keep session preferences in memory. */ }
  }, [owner, storageKey, hydrated, settings.grid])
  const { enabled, radiusPx, targets, angle, scale, precision } = settings
  useEffect(() => {
    if (!owner || hydrated !== owner) return
    try {
      const storage = window.localStorage
      if (persistSnap) writeSnapPreferences(storage, storageKey, { enabled, radiusPx, targets, angle, scale, precision })
      if (persistEnabled) storage.setItem(storageKey + ':enabled', String(enabled))
    } catch { /* Keep session preferences in memory. */ }
  }, [owner, storageKey, hydrated, persistSnap, persistEnabled, enabled, radiusPx, targets, angle, scale, precision])

  // One settings contract serves the viewport, quick menu and docked panel.
  return useMemo<SnapSettingsHook>(() => ({
    settings,
    single, setSingle, scopeLayerId, setScopeLayerId,
    setProfile: profile => { setSingle(undefined); setSettings(s => ({ ...s, ...snapProfile(profile, s) })) },
    setPrecision: patch => setSettings(s => ({ ...s, precision: { ...(s.precision ?? basicPrecision), ...patch, profile: 'Custom' } })),
    selectAll: () => { setSingle(undefined); setSettings(s => ({ ...s, enabled: true,
      targets: { grid: s.grid.visible, objects: true, parent: true, points: true, guides: true, pixel: true, vertex: true, segment: true },
      precision: { ...(s.precision ?? basicPrecision), profile: 'Custom', geometry: geometryKinds, spacing: true } })) },
    setEnabled:      (v) => setSettings((s) => ({ ...s, enabled: v })),
    setRadiusPx:     (v) => { if (validSnapValue(v, SNAP_LIMITS.radiusPx)) setSettings((s) => ({ ...s, radiusPx: v })) },
    setTarget:       (k, v) => setSettings((s) => ({ ...s, targets: { ...s.targets, [k]: v },
      precision: { ...(s.precision ?? basicPrecision), profile: 'Custom' } })),
    clearTargets:    () => { setSingle(undefined); setSettings(s => ({ ...s,
      precision: { ...(s.precision ?? basicPrecision), profile: 'Custom', geometry: [], spacing: false },
      targets: { grid: false, objects: false, parent: false, points: false, guides: false, pixel: false, vertex: false, segment: false } })) },
    setGridSize:     (v) => { if (validGridSpacing(v)) setSettings((s) => ({ ...s, grid: { ...s.grid, sizePx: v } })) },
    setGridVisible:  (v) => setSettings(s => ({ ...s, grid: { ...s.grid, visible: v } })),
    setGridInFront:  (v) => setSettings(s => ({ ...s, grid: { ...s.grid, inFront: v } })),
    setGridColor:    (v) => { if (validGridColor(v)) setSettings(s => ({ ...s, grid: { ...s.grid, color: v } })) },
    setGridSubdivs:  (v) => setSettings((s) => ({ ...s, grid: { ...s.grid, subdivisions: v } })),
    setAngleEnabled: (v) => setSettings((s) => ({ ...s, angle: { ...s.angle, enabled: v } })),
    setAngleStep:    (v) => { if (validSnapValue(v, SNAP_LIMITS.stepDeg)) setSettings((s) => ({ ...s, angle: { ...s.angle, stepDeg: v } })) },
    setScaleEnabled: (v) => setSettings((s) => ({ ...s, scale: { ...s.scale, enabled: v } })),
    setScaleStep:    (v) => { if (validSnapValue(v, SNAP_LIMITS.stepPercent)) setSettings((s) => ({ ...s, scale: { ...s.scale, stepPercent: v } })) },
    resetSnap:       () => { setSingle(undefined); setScopeLayerId(undefined); setSettings(s => ({ ...s, ...DEFAULT_SNAP_PREFERENCES })) },
    resetGrid:       () => setSettings(s => ({ ...s, grid: DEFAULTS.grid })),
    resetDefaults:   () => { setSingle(undefined); setScopeLayerId(undefined); setSettings(DEFAULTS) },
  }), [settings, single, scopeLayerId])
}
