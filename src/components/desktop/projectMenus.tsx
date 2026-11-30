import type { ComponentProps, KeyboardEvent } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { MenuActionItem, MenuItem } from '@/components/ui/ContextMenu'
import type { DesktopProject } from './desktopProjects'
import type { DesktopProjectController } from './useDesktopProjects'

/** Project and asset actions share the editor's context-menu contract. */
export function projectAction(label: string, name: ComponentProps<typeof WelcomeIcon>['name'], onSelect: () => void, disabled = false): MenuActionItem {
  return { kind: 'action', label, icon: <WelcomeIcon name={name} size={15} />, onSelect, disabled }
}

/** Accept both the native context key and Shift+F10 on a focused row. */
export function isContextKey(event: KeyboardEvent) {
  return event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10'
}

/** Place keyboard or overflow-button menus below their trigger. */
export function contextMenuAnchor(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  return { clientX: rect.left, clientY: rect.bottom }
}

/** Apply folder operations to an identified project, without automatically
 * switching the active editor when a saved copy is created. */
export function projectMenuItems(project: DesktopProject, projects: DesktopProjectController, locked = false, recent = false): MenuItem[] {
  const disabled = !project.available || projects.busy
  return [
    projectAction('Rename project…', 'edit', () => projects.requestRename(project), disabled || locked),
    projectAction('Duplicate saved project', 'copy', () => projects.duplicate(project.key), disabled || locked),
    { kind: 'separator' },
    ...(recent ? [projectAction('Remove from Recent Projects', 'hide', () => projects.removeRecent(project.key), projects.busy)] : []),
    projectAction('Show in Finder', 'folder', () => projects.revealProject(project.key), disabled),
    projectAction('Move project to Trash…', 'trash', () => projects.trash(project.key), disabled || locked),
  ]
}
