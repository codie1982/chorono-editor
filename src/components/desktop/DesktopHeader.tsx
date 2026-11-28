'use client'

import type { ComponentProps, ReactNode } from 'react'
import { applicationBuildInfo } from '@/lib/version/applicationBuildInfo'
import { DesktopMenuBar } from './DesktopMenuBar'
import { DesktopModeSelector, type DesktopWorkspaceEntry } from './DesktopModeSelector'

/** Single desktop header for application commands, workspace routing and the
 * active document. Caller-owned project status stays connected to recovery. */
export function DesktopHeader({ menu, active, name, status, onChange, project, projectDirty, onShowProject }: {
  menu: ComponentProps<typeof DesktopMenuBar>; active: DesktopWorkspaceEntry; name: string
  project?: string; projectDirty: boolean; onShowProject(): void; status?: ReactNode; onChange(entry: DesktopWorkspaceEntry): void
}) {
  return <header className="desktop-header" data-model-detail={menu.modelDetail || undefined}>
    <div className="desktop-header-brand">
      <img src="/desktop/chorono-icon.png" alt="" width={24} height={24} />
      <span>Chorono</span><span className="desktop-header-version">v{applicationBuildInfo.appVersion}</span>
    </div>
    <DesktopMenuBar {...menu} />
    <DesktopModeSelector active={active} detailOpen={menu.detailOpen} onChange={onChange} />
    <div className="desktop-header-context">
      {(project || active === '3d') && <button type="button" aria-label="Show Project Tree" title={(project ?? 'Project') + (project && projectDirty ? ' · Unsaved project changes' : '')}
        onClick={onShowProject} className="desktop-menu-trigger desktop-project-header-button truncate">
        {project ?? 'Project'}{project && projectDirty ? ' ●' : ''}
      </button>}
      {name !== project && <span className="desktop-header-document" aria-label="Active document" title={name}>{name}</span>}
      {status}
    </div>
  </header>
}
