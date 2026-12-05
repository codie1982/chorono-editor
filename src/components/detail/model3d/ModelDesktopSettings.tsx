'use client'

import type { SettingsSection } from '@/components/desktop/settings/desktopSettingsModel'
import { useCloseDesktopSettings, useDesktopSettingsScope } from '@/components/desktop/settings/DesktopSettingsScope'
import type { ReactNode } from 'react'
import type { ModelAnimationView } from '../ModelContentTimeline'
import { modelWorkspaces, type ModelWorkspace } from './modelWorkspaces'

/** Register live controls under the current 3D workspace. The detail, the
 * active pane and its dock provide controls with independent lifecycles. */
export function ModelDesktopSettings({ workspace, sections }: { workspace: ModelWorkspace; sections: SettingsSection[] }) {
  const label = modelWorkspaces.find(item => item.id === workspace)?.label
  useDesktopSettingsScope(sections, `3D · ${label ?? 'Modeling'}`)
  return null
}

/** Link to tools whose state belongs to a specific 3D workspace or panel.
 * Scene units remain live fields of the current detail draft. */
export function ModelDetailDesktopSettings({ workspace, units, blocked, rigAvailable, onOpen }: {
  workspace: ModelWorkspace; units: ReactNode; blocked: boolean; rigAvailable: boolean
  onOpen(workspace: ModelWorkspace, panel: string, animationView?: ModelAnimationView): void
}) {
  const close = useCloseDesktopSettings()
  const link = (label: string, target: ModelWorkspace, panel: string, view?: ModelAnimationView) =>
    <button type="button" className="desktop-project-button" disabled={blocked} onClick={() => {
      close?.()
      onOpen(target, panel, view)
    }}>{label}</button>
  return <ModelDesktopSettings workspace={workspace} sections={[
    { id: 'units', content: units },
    { id: 'animation', content: <div className="desktop-preferences-actions">
      {link('Open 3D Timeline', 'animation', 'timeline', 'timeline')}
      {rigAvailable && link('Open Selected Rig', 'animation', 'properties')}
    </div> },
    { id: 'render', content: <>
      <div className="desktop-preferences-actions">
        {link('Open 3D Render Settings', 'render', 'properties')}
        {link('Open 3D Export', 'export', 'properties')}
      </div>
      <p>Material color maps use sRGB. Data maps use linear values.</p>
    </> },
    ...(workspace === 'uv' ? [{ id: 'snap' as const, content: <>
      <p>UV Snap uses UV tile divisions, texels and UV points or edges.</p>
      {link('Open UV Inspector', 'uv', 'properties')}
    </> }] : []),
  ]} />
}
