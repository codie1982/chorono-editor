'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import type { DesktopProjectController } from '../useDesktopProjects'
import { ModelMemorySettings } from './ModelMemorySettings'
import { SettingsRow } from './SettingsRow'

/** Shows the native project folder and the profile preferences for automatic
 * folder backups. Project operations remain owned by the project controller. */
export function SettingsFiles({ projects }: { projects: DesktopProjectController }) {
  const { backupPreferences, backupStatus } = projects
  const change = (patch: Partial<NonNullable<typeof backupPreferences>>) => {
    if (backupPreferences) void projects.setBackupPreferences(patch)
  }
  return <>
    <h4>Project folders</h4>
    <dl className="desktop-preferences-paths">
      <div><dt>Default folder for new projects</dt><dd>{projects.defaultFolder || 'Loading…'}</dd></div>
      {projects.project && <div><dt>Active project</dt><dd>{projects.project.folder}</dd></div>}
      {projects.project && <div><dt>Project source</dt><dd>content/main.chorono.json</dd></div>}
    </dl>
    <div className="desktop-preferences-actions">
      <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.chooseDefaultFolder}>Choose Folder…</button>
      <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.resetDefaultFolder}>Restore Default Folder</button>
      {projects.project && <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={() => {
        if (projects.project) projects.revealProject(projects.project.key)
      }}>Show Project Folder</button>}
    </div>
    {projects.error && <p role="alert">{projects.error}</p>}
    <ModelMemorySettings />
    <h4>Automatic backup</h4>
    <SettingsRow id="desktop-backup-enabled" label="Back up folder projects">
      <input id="desktop-backup-enabled" type="checkbox" checked={!!backupPreferences?.enabled} disabled={!backupPreferences}
        onChange={event => change({ enabled: event.target.checked })} />
    </SettingsRow>
    {backupPreferences?.enabled && <div className="desktop-preferences-options">
      <SettingsRow id="desktop-backup-interval" label="Backup interval (minutes)">
        <ScrubInput id="desktop-backup-interval" fieldLabel="Backup interval (minutes)" value={backupPreferences.intervalMinutes} min={1} max={60} integer resetValue={15}
          onChange={intervalMinutes => change({ intervalMinutes })} />
      </SettingsRow>
      <SettingsRow id="desktop-backup-retention" label="Copies per project">
        <ScrubInput id="desktop-backup-retention" fieldLabel="Copies per project" value={backupPreferences.retainedCopies} min={1} max={20} integer resetValue={10}
          onChange={retainedCopies => change({ retainedCopies })} />
      </SettingsRow>
      {projects.project ? <p className="desktop-preferences-path">Backups appear in Project → Versions → Automatic Backups. Open a backup there to load it into the workspace. Save Project writes it to disk.</p>
        : <p className="desktop-preferences-path">Open or save a folder project to start automatic backup.</p>}
    </div>}
    <div className="desktop-preferences-backup-status" aria-live="polite">
      {backupStatus.state === 'saving' && <p>Saving backup…</p>}
      {backupStatus.lastSavedAt && <p>Last backup {new Date(backupStatus.lastSavedAt).toLocaleString()}</p>}
      {backupStatus.state === 'error' && <p role="alert">{backupStatus.message}</p>}
    </div>
    <h4>Recovery and versions</h4>
    <p>Local recovery restores the current editor session. Save Project Version creates a manual checkpoint.</p>
  </>
}
