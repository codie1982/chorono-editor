'use client'

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { WelcomeIcon, type WelcomeIconName } from '@/components/welcome/WelcomeIcon'
import { contextCommand, contextCommands, menuCommand, menuCommands, menuIconStorageKey, readMenuIcons, type MenuCommand, type MenuIconOverrides } from './menuIconCatalog'

type Register = (commands: MenuCommand[]) => () => void
const Publish = createContext<Register | undefined>(undefined)
const Commands = createContext<readonly MenuCommand[]>([])
const Preferences = createContext<{ icons: MenuIconOverrides; save(icons: MenuIconOverrides): boolean }>({
  icons: new Map(), save: () => false,
})

/** Own device preferences and a temporary list of mounted menu commands.
 * Menu slots publish metadata only while Settings is open. Separate contexts
 * keep registration independent of the list it updates, including in portals.
 * Storage failures retain the previous choice and are reported to the picker. */
export function DesktopMenuIconsProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const [icons, setIcons] = useState<MenuIconOverrides>(new Map())
  const [menus, setMenus] = useState<MenuCommand[][]>([])
  const register = useCallback<Register>(rows => {
    setMenus(current => [...current, rows])
    return () => setMenus(current => current.filter(entry => entry !== rows))
  }, [])
  const commands = useMemo(() => Array.from(new Map([...menus.flat(), ...contextCommands].map(row => [row.key, row])).values()), [menus])
  useEffect(() => {
    try { setIcons(readMenuIcons(window.localStorage.getItem(menuIconStorageKey))) }
    catch { /* A profile without local storage uses the built-in icons. */ }
    const sync = (event: StorageEvent) => {
      if (event.key === menuIconStorageKey || event.key === null) setIcons(readMenuIcons(event.newValue))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const preferences = useMemo(() => ({
    icons,
    save(next: MenuIconOverrides) {
      try {
        if (next.size) window.localStorage.setItem(menuIconStorageKey, JSON.stringify(Object.fromEntries(next)))
        else window.localStorage.removeItem(menuIconStorageKey)
      } catch { return false }
      setIcons(next)
      return true
    },
  }), [icons])
  return <Publish.Provider value={active ? register : undefined}>
    <Preferences.Provider value={preferences}><Commands.Provider value={commands}>
      {children}
    </Commands.Provider></Preferences.Provider>
  </Publish.Provider>
}

/** Release a menu's rows on unmount or workspace change, without retaining callbacks. */
export function useMenuIconRegistration(menu: string, sections: readonly ToolbarMenuSection[]) {
  const register = useContext(Publish)
  useLayoutEffect(() => register?.(menuCommands(menu, sections)), [register, menu, sections])
}

/** Expose active command metadata and the profile writer to the Settings page. */
export function useMenuIconSettings() {
  return { commands: useContext(Commands), ...useContext(Preferences) }
}

/** Render a decorative glyph without changing an action's name or keyboard state. */
export function MenuGlyph({ name }: { name: WelcomeIconName }) {
  return <span aria-hidden="true" data-menu-icon={name} className="inline-flex">
    <WelcomeIcon name={name} size={16} />
  </span>
}

/** Resolve the latest preference when a menu opens, including an Add context submenu. */
function CommandIcon({ command }: { command: MenuCommand }) {
  const { icons } = useContext(Preferences)
  return <MenuGlyph name={icons.get(command.key) ?? command.defaultIcon} />
}

/** Return a shared React icon for JSX and pure menu builders. */
export function menuCommandIcon(menu: string, section: string, item?: { label: string; id?: string }) {
  return <CommandIcon command={menuCommand(menu, section, item)} />
}

/** Fallback for context rows without an explicit workspace icon. */
export function contextCommandIcon(label: string) {
  return <CommandIcon command={contextCommand(label)} />
}
