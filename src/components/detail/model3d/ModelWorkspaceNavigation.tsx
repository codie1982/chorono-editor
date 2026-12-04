'use client'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { isModelUVWWorkspace, modelWorkspaces, type ModelWorkspace } from './modelWorkspaces'
import styles from '../ItemDetailWorkspace.module.css'

const uvwViews = modelWorkspaces.filter(item => item.id === 'uv' || item.id === 'texture')

/** Put the scoped workspace controls in the 3D header when one exists.
 * UVW Map remembers its last view for this detail session. The shortcut focus
 * follows the selected view after it mounts, including in the compact header. */
export function ModelWorkspaceNavigation({ workspace, onWorkspace, simulationAvailable, uvwPanelId, shortcutRequest, locked = false }: {
  workspace: ModelWorkspace; onWorkspace(next: ModelWorkspace): boolean; simulationAvailable: boolean
  uvwPanelId: string; shortcutRequest?: { key: string }; locked?: boolean
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const nav = useRef<HTMLElement>(null)
  const lastUVWView = useRef<(typeof uvwViews)[number]['id']>('uv')
  const activeUVW = isModelUVWWorkspace(workspace)
  useEffect(() => { setHost(document.getElementById('model-detail-toolbar')) }, [])
  useEffect(() => { if (isModelUVWWorkspace(workspace)) lastUVWView.current = workspace }, [workspace])
  useLayoutEffect(() => {
    if (!shortcutRequest) return
    const target = nav.current?.querySelector<HTMLElement>(`[aria-keyshortcuts="Meta+${shortcutRequest.key}"]`)
    const visible = target?.getClientRects().length ? target : nav.current?.querySelector('select')
    visible?.focus({ preventScroll: true })
  }, [shortcutRequest])

  const workspaces = modelWorkspaces
    .filter(item => item.id !== 'texture' && (item.id !== 'simulation' || simulationAvailable))
    .map(item => item.id === 'uv' ? { id: 'uvw', label: 'UVW Map' } as const : item)
  const helpTopic = modelWorkspaces.find(item => item.id === workspace)?.helpTopic ?? 'editor/3d'
  /** Activate and focus a neighboring UVW tab. Rejected switches keep focus on the current view. */
  const moveUVWTab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (locked || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = uvwViews[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : workspace === 'uv' ? 1 : 0]
    if (onWorkspace(next.id)) event.currentTarget.ownerDocument.getElementById(`${uvwPanelId}-${next.id}`)?.focus()
  }
  const navigation = <nav ref={nav} className={host ? styles.modelHeaderNavigation : styles.modelInlineNavigation} aria-label="3D workspace · Beta">
    <span className={styles.modelBetaLabel}>3D <span>Beta</span></span>
    <select aria-label="3D workspace" data-model-workspace-chooser="" className={styles.modelWorkspaceChooser} value={activeUVW ? 'uvw' : workspace} disabled={locked}
      onChange={event => {
        const next = workspaces.find(item => item.id === event.target.value)
        if (next) onWorkspace(next.id === 'uvw' ? lastUVWView.current : next.id)
      }}>
      {workspaces.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
    {workspaces.map(item => item.id === 'uvw' ? <Fragment key={item.id}>
      <button type="button" className={`${styles.workspaceTab} ${activeUVW ? styles.activeWorkspaceTab : ''}`} disabled={locked}
        aria-current={activeUVW ? 'page' : undefined} onClick={() => { if (!activeUVW) onWorkspace(lastUVWView.current) }}>{item.label}</button>
      {activeUVW && <div role="tablist" aria-label="UVW Map views" className={styles.uvwWorkspaceTabs} onKeyDown={moveUVWTab}>
        {uvwViews.map(view => <button key={view.id} type="button" role="tab" id={`${uvwPanelId}-${view.id}`} aria-controls={uvwPanelId}
          className={`${styles.workspaceTab} ${workspace === view.id ? styles.activeWorkspaceTab : ''}`}
          aria-selected={workspace === view.id} tabIndex={workspace === view.id ? 0 : -1} disabled={locked}
          aria-keyshortcuts={`Meta+${view.shortcut}`} title={`${view.navigationLabel} · ⌘${view.shortcut}`}
          onClick={() => onWorkspace(view.id)}>{view.navigationLabel}</button>)}
      </div>}
    </Fragment> : <button key={item.id} type="button" className={`${styles.workspaceTab} ${workspace === item.id ? styles.activeWorkspaceTab : ''}`} disabled={locked}
      aria-keyshortcuts={'shortcut' in item ? `Meta+${item.shortcut}` : undefined}
      title={'shortcut' in item ? `${item.label} · ⌘${item.shortcut}` : undefined}
      aria-current={workspace === item.id ? 'page' : undefined} onClick={() => onWorkspace(item.id)}>{item.label}</button>)}
    <DocumentationHelp topic={helpTopic} compact />
  </nav>
  return host ? createPortal(navigation, host) : navigation
}
