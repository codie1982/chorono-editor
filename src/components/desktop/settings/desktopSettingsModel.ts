import type { ReactNode } from 'react'

/** Stable navigation order shared by the Settings dialog and its entry points. */
export const desktopSettingsSections = {
  general: 'General',
  files: 'Files & Backup',
  menuIcons: 'Menu icons',
  graphics: 'Graphics & GPU',
  units: 'Units',
  snap: 'Snap & Grid',
  viewport: 'Viewport',
  layout: 'Layout',
  toolbars: 'Toolbars',
  meshQuickAppearance: 'Mesh Quick Appearance',
  animation: 'Animation',
  render: 'Render & Export',
  shortcuts: 'Shortcuts',
  help: 'Help',
} as const

export type SettingsSectionId = keyof typeof desktopSettingsSections

/** A section supplied by the feature that owns its current values and actions. */
export type SettingsSection = { id: SettingsSectionId; content: ReactNode }
