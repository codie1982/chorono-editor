'use client'

import { useEffect, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import type FileMenu from '@/components/TopToolbar/FileMenu'
import DropdownButton, { type ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import ChoronoIcon from '@/components/ui/ChoronoIcon'
import { compositionAddGroups } from '@/components/layers/add/buildAddLayerMenu'
import { exportMenuItems } from '@/components/TopToolbar/exportMenuItems'
import type { MenuActionItem } from '@/components/ui/ContextMenu'

type ScopedMenu = 'File' | 'Edit' | 'Create' | 'Tools' | 'Views' | 'Modifiers' | 'Animation' | 'Graph Editors' | 'Rendering' | 'Window'

/** Bind a visible menu item to the same synchronous command used by the editor. */
export function editorMenuAction(label: string, onSelect: () => void, disabled = false): MenuActionItem {
  return { kind: 'action', label, onSelect, disabled }
}

/** The draft or viewport that owns a command supplies its menu in place. */
export function DesktopMenuSlot({ name, sections }: { name: ScopedMenu; sections: readonly ToolbarMenuSection[] }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => { setHost(document.getElementById(`desktop-menu-${name}`)) }, [name])
  return host && createPortal(<DropdownButton label={name} sections={sections} appearance="desktop-menu" />, host)
}

type CommandIcon = ComponentProps<typeof WelcomeIcon>['name']
const fileIcons: Readonly<Record<string, CommandIcon>> = {
  'New Project…': 'plus', 'Open Project Folder…': 'folder', 'Save Project': 'save',
  'Save as Folder Project…': 'copy', 'Save Project Version': 'history',
  'New 2D Viewport…': 'viewport', Viewports: 'grid', 'New 3D Viewport…': 'box', 'Open GLB / glTF': 'box',
  'Open Scene JSON…': 'file', 'Save Scene JSON': 'save', 'Copy Scene JSON': 'copy',
  'From File…': 'folder', 'From URL…': 'link', 'Paste from Clipboard': 'copy', 'Sprite Sheet…': 'grid',
  'Image (PNG / WEBP / JPEG)…': 'image', 'SVG (vector)…': 'edit', 'Lottie JSON…': 'code',
  'dotLottie (.lottie)…': 'layers', 'After Effects Project…': 'file', 'Image Sequence (ZIP)…': 'film',
  'Render…': 'play', 'Standalone HTML (self-playing)': 'code', 'Web Player Scene (JSON)': 'viewport', 'Runtime JSON (lean)': 'code',
}

/** Create and the Add palette use the same supported scene commands and
 * sprite atlas. The callback retains native picker activation. */
export function desktopCreateSections(add: (type: string) => void): ToolbarMenuSection[] {
  return compositionAddGroups().map(group => ({
    label: group.title,
    collapsible: group.title !== 'Text',
    items: group.items.filter(item => item.available).map(item => ({
      ...editorMenuAction(group.title === 'Spline Objects' && !['Bézier Pen', 'Freehand'].includes(item.label) ? 'Spline ' + item.label : item.label,
        () => add(item.type)),
      icon: <ChoronoIcon name={item.icon} size={17} />,
    })),
  }))
}

/** Visible Electron command bar. It consumes editor callbacks and gives live
 * detail workspaces slots for their own history, tools and panel commands. */
export function DesktopMenuBar({ file, edit, create, tools, windows, detailOpen, modelDetail, textureDetail, compositionOpen, onShowDocs, projectItems, viewportItems, viewportLabel, importItems, game }: {
  file: ComponentProps<typeof FileMenu>; edit: readonly MenuActionItem[]; create: readonly ToolbarMenuSection[]
  viewportItems: readonly MenuActionItem[]; viewportLabel: string; projectItems: readonly MenuActionItem[]; tools: readonly MenuActionItem[]; windows: readonly ToolbarMenuSection[]; detailOpen: boolean; modelDetail?: boolean; compositionOpen: boolean; onShowDocs(): void
  importItems?: readonly MenuActionItem[]
  game?: readonly ToolbarMenuSection[]
  /** The embedded image document supplies its own commands. Help stays global. */
  textureDetail?: boolean
}) {
  const action = editorMenuAction
  const available = (label: string, run?: () => void) => run ? [action(label, run)] : []
  const scoped = (name: ScopedMenu, sections: readonly ToolbarMenuSection[]) => detailOpen
    ? <div className="flex"><div id={`desktop-menu-${name}`} className="desktop-menu-slot" />
      <button type="button" className="desktop-menu-trigger" disabled>{name}</button></div>
    : <DropdownButton label={name} sections={sections} appearance="desktop-menu" disabled={!sections.some(section => section.items.length)} />
  const menu = (name: ScopedMenu, items: readonly MenuActionItem[]) => scoped(name, [{ label: name, items }])

  const fileSections: ToolbarMenuSection[] = [
    { label: 'Project', items: projectItems },
    { label: viewportLabel, items: viewportItems },
    { label: 'Portable Project', items: [action('Open Scene JSON…', file.onOpenSceneJson), action('Save Scene JSON', file.onSaveSceneJson), action('Copy Scene JSON', file.onCopySceneJson)] },
    { label: 'Import', items: [...(importItems ?? []), ...(compositionOpen ? [...available('From File…', file.onImportFile), ...available('From URL…', file.onImportUrl),
      ...available('Paste from Clipboard', file.onImportClipboard), ...available('Sprite Sheet…', file.onImportSpriteSheet)] : [])] },
    { label: 'Export', items: compositionOpen ? exportMenuItems(file) : [] },
  ]
  return <nav aria-label="Application menu" className="desktop-menu-bar">
    {!textureDetail && <>
      {modelDetail ? scoped('File', []) : <DropdownButton label="File" appearance="desktop-menu" disabled={detailOpen} sections={fileSections.map(section => ({
        ...section, items: section.items.map(item => ({
          ...item, icon: <WelcomeIcon name={fileIcons[item.label] ?? 'file'} size={16} />,
        })),
      }))} />}
      {menu('Edit', edit)}
      {scoped('Create', create)}
      {game && <DropdownButton label="Game" sections={game} appearance="desktop-menu" />}
      {menu('Tools', tools)}
      {modelDetail && (['Views', 'Modifiers', 'Animation', 'Graph Editors', 'Rendering'] as const).map(name =>
        <div key={name} className="flex">{scoped(name, [])}</div>)}
      {scoped('Window', windows)}
    </>}
    <DropdownButton label="Help" appearance="desktop-menu" sections={[{ label: 'Help', items: [
      action('Helper Docs', onShowDocs),
      action('Keyboard Shortcuts…', file.onShowShortcuts),
      ...available('Project Center', detailOpen ? undefined : file.onShowWelcome),
      ...available('What’s New', file.onShowReleaseNotes),
    ] }]} />
  </nav>
}
