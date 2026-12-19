'use client'

import { useEffect, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import type FileMenu from '@/components/TopToolbar/FileMenu'
import DropdownButton, { type ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { menuCommandIcon, useMenuIconRegistration } from './menus/DesktopMenuIcons'
import { compositionAddGroups } from '@/components/layers/add/buildAddLayerMenu'
import { projectPersistenceMenu, type ProjectMenuProps } from '@/components/TopToolbar/ProjectMenu'
import type { MenuActionItem } from '@/components/ui/ContextMenu'
import { useOpenDesktopSettings } from './settings/DesktopSettingsScope'

type ScopedMenu = 'File' | 'Edit' | 'Create' | 'Tools' | 'Views' | 'Modifiers' | 'Animation' | 'Graph Editors' | 'Rendering' | 'Window'

/** Bind a visible menu item to the same synchronous command used by the editor. */
export function editorMenuAction(label: string, onSelect: () => void, disabled = false): MenuActionItem {
  return { kind: 'action', label, onSelect, disabled }
}

/** Keep compact top-level text and supply all menu slots with the same
 * command IDs, local icon choices and native dropdown behavior. */
export function DesktopCommandMenu({ label, sections, disabled, status }: {
  label: string; sections: readonly ToolbarMenuSection[]; disabled?: boolean; status?: string
}) {
  useMenuIconRegistration(label, sections)
  return <DropdownButton label={label} sections={sections} appearance="desktop-menu" disabled={disabled} status={status}
    commandIcon={(section, item) => menuCommandIcon(label, section, item)} />
}

/** The draft or viewport that owns a command supplies its menu in place. */
export function DesktopMenuSlot({ name, sections, slot = name }: { slot?: ScopedMenu | 'ImageFile'; name: ScopedMenu; sections: readonly ToolbarMenuSection[] }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => { setHost(document.getElementById(`desktop-menu-${slot}`)) }, [slot])
  const openSettings = useOpenDesktopSettings()
  const items = name === 'Window' && openSettings
    ? [{ label: 'Workspace', items: [editorMenuAction('Settings…', () => openSettings())] }, ...sections]
    : sections
  return host && createPortal(<DesktopCommandMenu label={name} sections={items} />, host)
}

/** Create and Add share layer kind IDs. The callback retains native picker activation. */
export function desktopCreateSections(add: (type: string) => void): ToolbarMenuSection[] {
  return compositionAddGroups().map(group => ({
    label: group.title,
    collapsible: group.title !== 'Text',
    items: group.items.filter(item => item.available).map(item => ({
      ...editorMenuAction(group.title === 'Spline Objects' && !['Bézier Pen', 'Freehand'].includes(item.label) ? 'Spline ' + item.label : item.label,
        () => add(item.type)),
      id: item.type,
      heading: item.heading,
    })),
  }))
}

/** Visible Electron command bar. It consumes editor callbacks and gives live
 * detail workspaces slots for their own history, tools and panel commands. */
export function DesktopMenuBar({ file, edit, create, tools, windows, detailOpen, modelDetail, textureDetail, compositionOpen, onShowDocs, projectItems, viewportItems, viewportLabel, importItems, projectFile, onOpenExport, game }: {
  file: ComponentProps<typeof FileMenu>; edit: readonly MenuActionItem[]; create: readonly ToolbarMenuSection[]
  viewportItems: readonly MenuActionItem[]; viewportLabel: string; projectItems: readonly MenuActionItem[]; tools: readonly MenuActionItem[]; windows: readonly ToolbarMenuSection[]; detailOpen: boolean; modelDetail?: boolean; compositionOpen: boolean; onShowDocs(): void
  importItems?: readonly MenuActionItem[]
  projectFile: ProjectMenuProps
  onOpenExport(): void
  game?: readonly ToolbarMenuSection[]
  /** The embedded image document supplies its own commands. Help stays global. */
  textureDetail?: boolean
}) {
  const action = editorMenuAction
  const available = (label: string, run?: () => void) => run ? [action(label, run)] : []
  const scoped = (name: ScopedMenu, sections: readonly ToolbarMenuSection[]) => detailOpen
    ? <div className="flex"><div id={`desktop-menu-${name}`} className="desktop-menu-slot" />
      <button type="button" className="desktop-menu-trigger" disabled>{name}</button></div>
    : <DesktopCommandMenu label={name} sections={sections} disabled={!sections.some(section => section.items.length)} />
  const menu = (name: ScopedMenu, items: readonly MenuActionItem[]) => scoped(name, [{ label: name, items }])

  const persistence = compositionOpen ? projectPersistenceMenu({ ...projectFile, sessionInfo: undefined }, 'Save Session Version') : null
  const fileSections: ToolbarMenuSection[] = [
    { label: 'Project', items: projectItems },
    { label: viewportLabel, items: viewportItems },
    { label: 'Portable Scene', items: [action('Open Scene JSON…', file.onOpenSceneJson), ...(persistence?.save ?? [action('Save Scene JSON', file.onSaveSceneJson)])] },
    { label: 'Inspect', items: persistence?.inspect ?? [action('Copy Scene JSON', file.onCopySceneJson)] },
    { label: 'Import', items: [...(importItems ?? []), ...(compositionOpen ? [...available('From File…', file.onImportFile), ...available('From URL…', file.onImportUrl),
      ...available('Paste from Clipboard', file.onImportClipboard), ...available('Sprite Sheet…', file.onImportSpriteSheet)] : [])] },
    { label: 'Export', items: compositionOpen ? [action('Export…', onOpenExport)] : [] },
  ]
  return <nav aria-label="Application menu" className="desktop-menu-bar">
    {/* Mount before TextureWorkspace reports its editing state to the header. */}
    <div id="desktop-menu-ImageFile" hidden={!textureDetail} className="desktop-menu-slot" />
    {!textureDetail && <>
      {modelDetail ? scoped('File', []) : <DesktopCommandMenu label="File" disabled={detailOpen} status={persistence?.status} sections={fileSections} />}
      {menu('Edit', edit)}
      {scoped('Create', create)}
      {game && <DesktopCommandMenu label="Game" sections={game} />}
      {menu('Tools', tools)}
      {modelDetail && (['Views', 'Modifiers', 'Animation', 'Graph Editors', 'Rendering'] as const).map(name =>
        <div key={name} className="flex">{scoped(name, [])}</div>)}
    </>}
    {modelDetail ? scoped('Window', windows) : <DesktopCommandMenu label="Window" sections={windows} />}
    <DesktopCommandMenu label="Help" sections={[{ label: 'Help', items: [
      action('Helper Docs', onShowDocs),
      action('Keyboard Shortcuts…', file.onShowShortcuts),
      ...available('Project Center', detailOpen ? undefined : file.onShowWelcome),
      ...available('What’s New', file.onShowReleaseNotes),
    ] }]} />
  </nav>
}
