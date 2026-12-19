'use client'

import type { ComponentProps, ReactNode } from 'react'
import { applicationBuildInfo } from '@/lib/version/applicationBuildInfo'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { DesktopMenuBar } from './DesktopMenuBar'
import { DesktopModeSelector, type DesktopWorkspaceEntry } from './DesktopModeSelector'

/** Single desktop header for application commands, workspace routing and the
 * active document. Caller-owned project status stays connected to recovery. */
export function DesktopHeader({ imageNavigation, menu, active, name, status, onChange, onCloseProject, closeDisabled, project, projectDirty, onShowProject, onShowViewports }: {
  imageNavigation?: boolean
  onCloseProject(): void; closeDisabled: boolean
  menu: ComponentProps<typeof DesktopMenuBar>; active: DesktopWorkspaceEntry; name: string
  project?: string; projectDirty: boolean; onShowProject(): void; onShowViewports?(): void; status?: ReactNode; onChange(entry: DesktopWorkspaceEntry): void
}) {
  return <header className="desktop-header" data-model-detail={menu.modelDetail || undefined}>
    <div className="desktop-header-brand">
      <img src="/desktop/chorono-icon.png" alt="" width={24} height={24} />
      <span>Chorono</span><span className="desktop-header-version">v{applicationBuildInfo.appVersion}</span>
    </div>
    <DesktopMenuBar {...menu} textureDetail={active === 'texture' && menu.detailOpen} />
    <DesktopModeSelector active={active} detailOpen={menu.detailOpen && !imageNavigation} onChange={onChange} />
    <div className="desktop-header-context">
      {onShowViewports && <button type="button" className="desktop-menu-trigger desktop-header-viewports" aria-label="Viewports" title="Viewports"
        onClick={onShowViewports}><WelcomeIcon name="viewport" size={15} /><span>Viewports</span></button>}
      {(project || active === '3d') && <button type="button" aria-label="Show Project Tree" disabled={active === 'texture' && menu.detailOpen}
        title={(project ?? 'Project') + (project && projectDirty ? ' · Unsaved project changes' : '')}
        onClick={onShowProject} className="desktop-menu-trigger desktop-project-header-button truncate">
        {project ?? 'Project'}{project && projectDirty ? ' ●' : ''}
      </button>}
      {project && active !== 'home' && <button type="button" className="desktop-menu-trigger desktop-close-trigger"
        onClick={onCloseProject} disabled={closeDisabled} aria-label="Close Project"
        title={menu.detailOpen && !imageNavigation ? 'Apply or cancel your edit before closing the project' : 'Close Project · ' + project}>
        <WelcomeIcon name="close" size={15} />
      </button>}
      {name !== project && <span className="desktop-header-document" aria-label="Active document" title={name}>{name}</span>}
      {status}
    </div>
  </header>
}
