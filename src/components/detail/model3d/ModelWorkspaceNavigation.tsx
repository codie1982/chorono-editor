'use client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { modelWorkspaces, type ModelWorkspace } from './modelWorkspaces'
import styles from '../ItemDetailWorkspace.module.css'

/** Put the scoped workspace controls in the 3D header when one exists.
 * The selected workspace shares its views and inspection tools in one dock. */
export function ModelWorkspaceNavigation({ workspace, onWorkspace, simulationAvailable, shortcutRequest, locked = false }: {
  workspace: ModelWorkspace; onWorkspace(next: ModelWorkspace): boolean; simulationAvailable: boolean
  shortcutRequest?: { key: string }; locked?: boolean
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const nav = useRef<HTMLElement>(null)
  useEffect(() => { setHost(document.getElementById('model-detail-toolbar')) }, [])
  useLayoutEffect(() => {
    if (!shortcutRequest || shortcutRequest.key === '3') return
    const target = nav.current?.querySelector<HTMLElement>(`[aria-keyshortcuts="Meta+${shortcutRequest.key}"]`)
    const visible = target?.getClientRects().length ? target : nav.current?.querySelector('select')
    visible?.focus({ preventScroll: true })
  }, [shortcutRequest])

  const workspaces = modelWorkspaces.filter(item => item.id !== 'simulation' || simulationAvailable)
  const helpTopic = modelWorkspaces.find(item => item.id === workspace)?.helpTopic ?? 'editor/3d'
  const navigation = <nav ref={nav} className={host ? styles.modelHeaderNavigation : styles.modelInlineNavigation} aria-label="3D workspace · Beta">
    <span className={styles.modelBetaLabel}>3D <span>Beta</span></span>
    <select aria-label="3D workspace" data-model-workspace-chooser="" className={styles.modelWorkspaceChooser} value={workspace}
      disabled={locked} onChange={event => {
        const next = workspaces.find(item => item.id === event.target.value)
        if (next) onWorkspace(next.id)
      }}>
      {workspaces.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
    {workspaces.map(item => <button key={item.id} type="button"
      className={`${styles.workspaceTab} ${workspace === item.id ? styles.activeWorkspaceTab : ''}`} disabled={locked}
      aria-keyshortcuts={'shortcut' in item ? `Meta+${item.shortcut}` : undefined}
      title={'shortcut' in item ? `${item.label} · ⌘${item.shortcut}` : undefined}
      aria-current={workspace === item.id ? 'page' : undefined} onClick={() => onWorkspace(item.id)}>{item.label}</button>)}
    <DocumentationHelp topic={helpTopic} compact />
  </nav>
  return host ? createPortal(navigation, host) : navigation
}
