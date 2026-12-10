'use client'

import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { modeRegistry } from '@/lib/modes/ModeRegistry'

const entries = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'texture', label: 'Image Editor', icon: 'image' },
  { id: 'graphics', label: '2D Graphics & Animation', icon: 'layers' },
  { id: '3d', label: '3D Modeling & Animation', icon: 'box' },
  { id: 'game', label: 'Game', icon: 'game' },
] as const

export type DesktopMode = '2d' | '3d' | 'texture' | 'game'
export type DesktopWorkspaceEntry = (typeof entries)[number]['id']

/** Select a workbench while respecting the active detail editor's apply/close boundary. */
export function DesktopModeSelector({ active, detailOpen, onChange }: {
  active: DesktopWorkspaceEntry; detailOpen: boolean; onChange(entry: DesktopWorkspaceEntry): void
}) {
  const visibleEntries = entries.filter(({ id }) => id !== 'game' || modeRegistry.has('game-engine'))
  return <nav aria-label="Editor mode" className="desktop-workspaces">
    {visibleEntries.map(({ id, label, icon }) => <button key={id} type="button" aria-pressed={id === active}
      disabled={detailOpen} title={detailOpen ? 'Apply or close the detail editor before switching workspaces.' : label}
      onClick={() => onChange(id)}>
      <WelcomeIcon name={icon} size={14} /><span>{label}</span>
    </button>)}
  </nav>
}
