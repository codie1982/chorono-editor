'use client'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { modelWorkspaces, type ModelWorkspace } from './modelWorkspaces'
import styles from '../ItemDetailWorkspace.module.css'

/** Put the scoped workspace controls in the 3D header when one exists.
 * Standalone detail editors keep the same navigation inline. */
export function ModelWorkspaceNavigation({ workspace, onWorkspace, simulationAvailable }: {
  workspace: ModelWorkspace; onWorkspace(next: ModelWorkspace): void; simulationAvailable: boolean
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => { setHost(document.getElementById('model-detail-toolbar')) }, [])
  const workspaces = modelWorkspaces.filter(item => item.id !== 'simulation' || simulationAvailable)
  const helpTopic = modelWorkspaces.find(item => item.id === workspace)?.helpTopic ?? 'editor/3d'
  const navigation = <nav className={host ? styles.modelHeaderNavigation : styles.modelInlineNavigation} aria-label="3D workspace · Beta">
    <span className={styles.modelBetaLabel}>3D <span>Beta</span></span>
    <select aria-label="3D workspace" className={styles.modelWorkspaceChooser} value={workspace}
      onChange={event => { const next = workspaces.find(item => item.id === event.target.value); if (next) onWorkspace(next.id) }}>
      {workspaces.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
    {workspaces.map(item => <button key={item.id} type="button" className={`${styles.workspaceTab} ${workspace === item.id ? styles.activeWorkspaceTab : ''}`}
      aria-current={workspace === item.id ? 'page' : undefined} onClick={() => onWorkspace(item.id)}>{item.label}</button>)}
    <DocumentationHelp topic={helpTopic} compact />
  </nav>
  return host ? createPortal(navigation, host) : navigation
}
