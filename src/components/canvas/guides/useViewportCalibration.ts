'use client'

import { useSyncExternalStore } from 'react'
import { defaultViewportCalibration, isViewportCalibration, type ViewportCalibration } from '@/lib/geometry/guides/ViewportMeasurement'

const key = 'chorono.desktop.measurement-units.v1'
const change = 'chorono-measurement-units'
let current: ViewportCalibration | undefined

/** Cache one validated profile value. During SSR and with unreadable storage
 * the editor retains the historical pixel default. No scene data is written. */
export function deviceCalibration(): ViewportCalibration {
  if (typeof window === 'undefined') return defaultViewportCalibration
  if (!current) {
    try {
      const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null')
      if (isViewportCalibration(value)) current = { unit: value.unit, pixelsPerInch: value.pixelsPerInch }
    } catch { /* Storage can be unavailable in a restricted profile. */ }
    current ??= defaultViewportCalibration
  }
  return current
}

/** Listen to local writes and other windows. React portals share the owner
 * window, so one notification also refreshes detached dock content. */
function subscribe(notify: () => void) {
  if (typeof window === 'undefined') return () => {}
  const sync = (event: StorageEvent) => {
    if (event.key === key || event.key === null) { current = undefined; notify() }
  }
  window.addEventListener('storage', sync)
  window.addEventListener(change, notify)
  return () => {
    window.removeEventListener('storage', sync)
    window.removeEventListener(change, notify)
  }
}

/** Resolve display units. An authored scene always wins over this device. */
export function useViewportCalibration(override?: ViewportCalibration) {
  const device = useSyncExternalStore(subscribe, deviceCalibration, () => defaultViewportCalibration)
  return override ?? device
}

/** Persist an editor-only preference. Rejected writes leave controls unchanged. */
export function saveDeviceCalibration(value: ViewportCalibration): boolean {
  if (typeof window === 'undefined' || !isViewportCalibration(value)) return false
  const next = { unit: value.unit, pixelsPerInch: value.pixelsPerInch }
  try { window.localStorage.setItem(key, JSON.stringify(next)) }
  catch { return false }
  current = next
  window.dispatchEvent(new Event(change))
  return true
}
