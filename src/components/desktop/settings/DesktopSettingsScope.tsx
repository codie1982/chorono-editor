'use client'

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SettingsSection, SettingsSectionId } from './desktopSettingsModel'
import { DesktopMenuIconsProvider } from '../menus/DesktopMenuIcons'

type OpenSettings = (section?: SettingsSectionId) => void
type Scope = { label: string; sections: SettingsSection[] }
type Publish = (owner: symbol, scope?: Scope) => void

const Controller = createContext<{ open: OpenSettings; close: () => void; publish: Publish; active: boolean } | undefined>(undefined)
const Scopes = createContext<Scope[]>([])

/** Hosts live, editor-local contributions. The dialog reads registrations
 * without owning any authored values or persisting a duplicate settings state. */
export function DesktopSettingsScopeProvider({ open, close, active, children }: {
  open?: OpenSettings; close(): void; active: boolean; children: ReactNode
}) {
  const [scopes, setScopes] = useState<ReadonlyMap<symbol, Scope>>(() => new Map())
  const publish = useCallback<Publish>((owner, scope) => {
    setScopes(current => {
      if (!scope && !current.has(owner)) return current
      const next = new Map(current)
      if (scope) next.set(owner, scope)
      else next.delete(owner)
      return next
    })
  }, [])
  const controller = useMemo(() => open ? { open, close, publish, active } : undefined, [open, close, publish, active])
  const entries = useMemo(() => Array.from(scopes.values()), [scopes])
  return <Controller.Provider value={controller}><Scopes.Provider value={entries}>
    <DesktopMenuIconsProvider active={active}>{children}</DesktopMenuIconsProvider>
  </Scopes.Provider></Controller.Provider>
}

/** Attach a mounted owner's live controls while Settings is visible. An old
 * pane can release only its own contribution when focus or workspace changes. */
export function useDesktopSettingsScope(sections: SettingsSection[], label: string, active = true) {
  const controller = useContext(Controller)
  const publish = active && controller?.active ? controller.publish : undefined
  const owner = useRef(Symbol('desktop-settings-scope')).current
  useLayoutEffect(() => {
    if (publish) publish(owner, { label, sections })
  }, [publish, owner, label, sections])
  useLayoutEffect(() => () => publish?.(owner), [publish, owner])
  return controller?.open
}

/** Optional desktop routing for existing viewport and menu controls. */
export function useOpenDesktopSettings() {
  return useContext(Controller)?.open
}

/** Close Settings before navigating to a feature's existing editor surface. */
export function useCloseDesktopSettings() {
  return useContext(Controller)?.close
}

/** Read feature contributions from the currently mounted editor scope. */
export function useDesktopSettingsContributions() {
  return useContext(Scopes)
}
