'use client'
import type { ComponentProps } from 'react'
import DropdownButton, { type ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import { handleDesktopToolKeys } from '@/components/desktop/desktopToolKeys'
import type { MenuActionItem } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { MODELING_TOOLBOX_EDGES, type ModelingToolboxEdge } from './modelPanelLayout'
import styles from '../ItemDetailWorkspace.module.css'

type Icon = ComponentProps<typeof WelcomeIcon>['name']

/** Keep view controls below workspace navigation and reuse Edit's live commands
 * for pinned actions. View-local buttons and preview popovers mount in the host. */
export function ModelEditingToolbar({ onToolsHost, selection, duplication, components, onDock }: {
  onToolsHost(node: HTMLDivElement | null): void
  selection: readonly [MenuActionItem, MenuActionItem]
  duplication?: readonly [MenuActionItem, MenuActionItem, MenuActionItem]
  components?: readonly ToolbarMenuSection[]
  onDock(edge: ModelingToolboxEdge): void
}) {
  const button = (item: MenuActionItem, icon: Icon) => <button type="button" aria-label={item.label}
    title={item.disabledReason ?? item.label} disabled={item.disabled} onClick={item.onSelect}>
    <WelcomeIcon name={icon} size={17} />
  </button>
  return <div role="toolbar" aria-label="3D modeling tools" aria-orientation="horizontal"
    className={styles.modelEditingToolbar} onKeyDown={handleDesktopToolKeys}>
    <div className={styles.modelHeaderTools} ref={onToolsHost} />
    <div role="group" aria-label="Selection" className={styles.modelCommandGroup}>
      {button(selection[0], 'selectAll')}
      {button(selection[1], 'clearSelection')}
    </div>
    {duplication && <div role="group" aria-label="Duplication" className={styles.modelCommandGroup}>
      {button(duplication[0], 'copy')}
      {button(duplication[1], 'grid')}
      {button(duplication[2], 'mirror')}
    </div>}
    {components && <div className={styles.modelCommandGroup}>
      <DropdownButton label="Mesh Commands" ariaLabel="Mesh Commands" sections={components} appearance="desktop-menu"
        triggerContent={<WelcomeIcon name="edit" size={17} />} />
    </div>}
    <div className={styles.modelToolbarDock}>
      <DropdownButton label="Modeling Toolbox Placement" ariaLabel="Modeling Toolbox Placement" appearance="desktop-menu" triggerContent={<WelcomeIcon name="panel" size={17} />}
        sections={[{ label: 'Modeling Toolbox', items: MODELING_TOOLBOX_EDGES.map(edge =>
          editorMenuAction(`Dock toolbox ${edge}`, () => onDock(edge))) }]} />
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
