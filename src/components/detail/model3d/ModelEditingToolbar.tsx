'use client'
import { useSyncExternalStore } from 'react'
import DropdownButton, { type ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { useOpenDesktopSettings } from '@/components/desktop/settings/DesktopSettingsScope'
import { editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import { handleDesktopToolKeys } from '@/components/desktop/desktopToolKeys'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { MODELING_TOOLBOX_EDGES, type ModelingToolboxEdge } from './modelPanelLayout'
import { ModelToolbarButton } from './toolbars/ModelToolbarButton'
import type { ModelToolbarActions, ModelToolbarBindings, ModelToolbarCommand } from './toolbars/modelToolbars'
import styles from '../ItemDetailWorkspace.module.css'

const objectCommands = new Set<ModelToolbarCommand>(['clone', 'array', 'mirror'])

/** Render customizable commands in the existing Modeling row. View-local
 * menus and preview popovers mount in the same host. */
export function ModelEditingToolbar({ onToolsHost, commands, actions, bindings, components, onDock }: {
  onToolsHost(node: HTMLDivElement | null): void
  commands: readonly ModelToolbarCommand[]
  actions: ModelToolbarActions
  bindings: ModelToolbarBindings
  components?: readonly ToolbarMenuSection[]
  onDock(edge: ModelingToolboxEdge): void
}) {
  const openSettings = useOpenDesktopSettings()
  useSyncExternalStore(bindings.subscribe, bindings.snapshot, () => '')
  const visibleCommands = components ? commands.filter(command => !objectCommands.has(command)) : commands
  return <div role="toolbar" aria-label="3D modeling tools" aria-orientation="horizontal"
    className={styles.modelEditingToolbar} onKeyDown={handleDesktopToolKeys}>
    <div className={styles.modelHeaderTools} ref={onToolsHost} />
    {visibleCommands.length > 0 && <div role="group" aria-label="Modeling toolbar commands" className={styles.modelCommandGroup}>
      {visibleCommands.map(command => <ModelToolbarButton key={command} command={command} actions={actions} bindings={bindings} />)}
    </div>}
    {components && <div className={styles.modelCommandGroup}>
      <DropdownButton label="Mesh Commands" ariaLabel="Mesh Commands" sections={components} appearance="desktop-menu"
        triggerContent={<WelcomeIcon name="edit" size={17} />} />
    </div>}
    <div className={styles.modelToolbarDock}>
      <DropdownButton label="Modeling Toolbox Placement" ariaLabel="Modeling Toolbox Placement" appearance="desktop-menu" triggerContent={<WelcomeIcon name="panel" size={17} />}
        sections={[{ label: 'Modeling Toolbox', items: MODELING_TOOLBOX_EDGES.map(edge =>
          editorMenuAction(`Dock toolbox ${edge}`, () => onDock(edge))) },
        ...(openSettings ? [{ label: 'Toolbars', items: [editorMenuAction('Configure Toolbars…', () => openSettings('toolbars'))] }] : [])]} />
    </div>
  </div>
}

/** A docked, compact or detached panel with the active modeling mode's commands. */
export function ModelToolbox({ sections }: { sections: readonly ToolbarMenuSection[] }) {
  return <div className={styles.modelToolbox}>
    {sections.filter(section => section.items.length > 0).map(section => <fieldset key={section.label}>
      <legend>{section.label}</legend>
      {section.items.map(item => <button key={item.id ?? item.label} type="button" className={styles.workspaceTab}
        title={item.disabledReason ?? item.shortcut} disabled={item.disabled} onClick={item.onSelect}>{item.label}</button>)}
    </fieldset>)}
  </div>
}
