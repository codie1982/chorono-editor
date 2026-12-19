'use client'
import { useEffect, useMemo, useState, type RefObject } from 'react'
import type { SnapSettingsHook } from '@/app/hooks/useSnapSettings'
import { basicPrecision } from '@/lib/snap/SnapPreferences'
import { hasVisibleKeyboardScope } from '@/lib/shortcuts/keyboardScope'
import type { Layer } from '@/lib/types'

/** One canvas owns shortcut suspension and one-gesture scope. Neither writes
 * the stored profile. Menus, form controls, hidden viewports and other native
 * windows retain their own keys. Complete gestures release the override. */
export function usePrecisionInteraction(snap: SnapSettingsHook, host: RefObject<HTMLDivElement>, layers: readonly Layer[],
  disabled: boolean, documentSignal?: AbortSignal) {
  const [paused, setPaused] = useState(false)
  const [cycle, setCycle] = useState(0)
  const { settings, single, scopeLayerId, setScopeLayerId, setSingle } = snap
  const precision = settings.precision ?? basicPrecision
  useEffect(() => {
    setCycle(0); setPaused(false); setSingle(undefined); setScopeLayerId(undefined)
  }, [documentSignal, setScopeLayerId, setSingle])
  useEffect(() => {
    if (scopeLayerId && !layers.some(layer => layer.id === scopeLayerId)) setScopeLayerId(undefined)
  }, [scopeLayerId, layers, setScopeLayerId])
  useEffect(() => {
    const root = host.current, doc = root?.ownerDocument, win = doc?.defaultView
    if (!root || !win || !doc || disabled) { setPaused(false); return }
    const release = () => setPaused(false)
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        event.repeat || !['F8', 'F9', '[', ']', 'Escape'].includes(event.key)) return
      const target = event.target as HTMLElement | null
      if (!root.getClientRects().length || target?.closest?.('input,select,textarea,[contenteditable="true"],[data-editor-input-scope]') ||
        hasVisibleKeyboardScope(doc)) return
      if (event.key === 'Escape') { setCycle(0); setSingle(undefined); return }
      if (!root.matches(':hover') && !root.contains(doc.activeElement)) return
      if (event.key === 'F8') snap.setEnabled(!settings.enabled)
      else if (event.key === 'F9') setPaused(true)
      else if (!precision.geometry.length && !single) return
      else setCycle(value => value + (event.key === '[' ? -1 : 1))
      event.preventDefault()
    }
    const up = (event: KeyboardEvent) => { if (event.key === 'F9') release() }
    const end = () => { setCycle(0); setSingle(undefined) }
    const start = (event: PointerEvent) => {
      const target = event.target as Element
      if (event.button !== 0 || target.closest?.('button,[role="dialog"],[role="menu"]')) return
      win.addEventListener('pointerup', end, { once: true })
    }
    win.addEventListener('keydown', down)
    win.addEventListener('keyup', up)
    win.addEventListener('blur', release)
    root.addEventListener('pointerdown', start, true)
    return () => {
      win.removeEventListener('keydown', down); win.removeEventListener('keyup', up); win.removeEventListener('blur', release)
      root.removeEventListener('pointerdown', start, true); win.removeEventListener('pointerup', end)
    }
  }, [disabled, host, settings.enabled, single, setSingle, precision.geometry, snap])
  const ids = useMemo(() => new Set(layers.filter(row => !row.hidden && (precision.locked || !row.locked) &&
    (!scopeLayerId || row.id === scopeLayerId)).map(row => row.id)), [layers, precision.locked, scopeLayerId])
  const kinds = useMemo(() => single ? [single] : precision.geometry, [precision.geometry, single])
  const effective = useMemo(() => ({
    ...settings, single, cycle, scopeLayerId, precision: { ...precision, geometry: kinds },
    ...(paused && { enabled: false, angle: { ...settings.angle, enabled: false }, scale: { ...settings.scale, enabled: false } }),
  }), [paused, settings, single, cycle, scopeLayerId, precision, kinds])
  return { effective, ids, kinds }
}
