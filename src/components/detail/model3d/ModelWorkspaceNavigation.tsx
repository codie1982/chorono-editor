'use client'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { modelWorkspaces, type ModelWorkspace } from './modelWorkspaces'
import styles from '../ItemDetailWorkspace.module.css'

/** Put the scoped workspace controls in the 3D header when one exists.
 * Standalone detail fixtures keep the same controls inline. No DOM ownership
 * or model state moves to the outer 2D editor. */
export function ModelWorkspaceNavigation({ workspace, onWorkspace, simulationAvailable }: {
  workspace: ModelWorkspace; onWorkspace(next: ModelWorkspace): void; simulationAvailable: boolean
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => { setHost(document.getElementById('model-detail-toolbar')) }, [])
  const workspaces = modelWorkspaces.filter(item => item.id !== 'simulation' || simulationAvailable)
  const navigation = <nav className={host ? styles.modelHeaderNavigation : styles.modelInlineNavigation} aria-label="3D workspace · Beta">
    <span className={styles.modelBetaLabel}>3D <span>Beta</span></span>
    {workspaces.map(item => <button key={item.id} type="button" className={`${styles.workspaceTab} ${workspace === item.id ? styles.activeWorkspaceTab : ''}`}
      aria-current={workspace === item.id ? 'page' : undefined} onClick={() => onWorkspace(item.id)}>{item.label}</button>)}
    <select aria-label="3D workspace" className={styles.modelWorkspaceChooser} value={workspace}
      onChange={event => { const next = workspaces.find(item => item.id === event.target.value); if (next) onWorkspace(next.id) }}>
      {workspaces.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
  </nav>
  return host ? createPortal(navigation, host) : navigation
}
