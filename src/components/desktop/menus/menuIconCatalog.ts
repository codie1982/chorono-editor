import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { welcomeIconNames, type WelcomeIconName } from '@/components/welcome/WelcomeIcon'

/** A menu row without callbacks or live document references. */
export interface MenuCommand {
  key: string
  menu: string
  section: string
  label: string
  defaultIcon: WelcomeIconName
}

export type MenuIconOverrides = ReadonlyMap<string, WelcomeIconName>
export const menuIconStorageKey = 'chorono.desktop.menuIcons.v1'

const names = new Set<string>(welcomeIconNames)
const symbols: Readonly<Record<string, WelcomeIconName>> = {
  'New Project': 'plus', 'Close Project': 'close', 'Save Project Version': 'history',
  'Save as Folder Project': 'copy', 'Save Session Version': 'history', 'Save As': 'copy',
  'New 2D Viewport': 'viewport', Viewports: 'grid', 'New 3D Viewport': 'box',
  'Open Scene JSON': 'file', 'Inspect Scene JSON': 'code', 'From File': 'folder', 'From URL': 'link',
  'Sprite Sheet': 'grid', '3D Model or Scene': 'box', 'Open GLB / glTF': 'box', 'Apply & return': 'save',
  Undo: 'undo', Redo: 'redo', Cut: 'cut', Duplicate: 'copy', 'Select All': 'selectAll',
  'Clear Selection': 'clearSelection', 'Select None': 'clearSelection',
  'Basic Shapes': 'triangle', '3D Viewport': 'box', 'Path & Vector': 'path', Path: 'path', 'SVG Import': 'svg',
  'Mesh & Surface': 'mesh', Rigging: 'bone', Particles: 'spark', Helpers: 'ruler', Media: 'image',
  Point: 'pivot', 'Guide Line': 'line', Tangent: 'path', Distance: 'ruler', Radius: 'circle', Diameter: 'scale',
  Angle: 'triangle', Ground: 'minus', Collider: 'box', Gravity: 'download', Wind: 'wave',
  'Spline Objects': 'path', 'Empty 3D Scene': 'box', 'Import GLB / glTF': 'box',
  'Rounded Rect': 'roundedRect', Ring: 'record', Donut: 'record', NGon: 'polygon', Capsule: 'roundedRect',
  Blob: 'wave', 'Bézier Pen': 'path', Freehand: 'edit', 'Structured Grid': 'mesh', Text: 'font', Video: 'film',
  'Anchor / Pivot': 'pivot', Pen: 'edit', Texture: 'image', 'Viewport Helpers': 'ruler',
  'Array Along Path': 'path', 'Array Grid': 'grid', 'Reference Clone': 'link', 'Line Clone': 'array',
  Settings: 'settings', Project: 'folder', 'Project Center': 'home', 'Helper Docs': 'help',
  'Keyboard Shortcuts': 'keyboard', 'What’s New': 'spark', 'Reset Panel Layout': 'refresh',
  'Animation Layout': 'film', 'Animation panels': 'timeline', 'Editing and scene panels': 'layers',
  'Preview, assets and simulation': 'play', 'Panel Windows': 'viewport', 'Scene Explorer': 'layers',
  'State Machine': 'wire', 'Wire Parameters': 'wire', 'Dope Sheet': 'grid', 'Curve Editor': 'path',
  'Frame Selection': 'fit', 'Show Safe Frame': 'fit', 'Render View': 'viewport', 'Modifier Stack': 'layers',
  'Material Library': 'assets', 'UV Editor': 'mesh', '3D Export': 'export', 'Object Mode': 'box',
  Sphere: 'circle', Plane: 'rectangle', Cone: 'triangle', Cylinder: 'box', Shaded: 'material', Wireframe: 'mesh',
  'GPU Realtime': 'viewport', 'Edit Mesh': 'mesh', 'Point Light': 'spark', 'Scene Cameras': 'camera',
}

// Commands contributed by the active workspace can carry changing labels.
// Match specific actions first and use the owning menu for unfamiliar actions.
const families: readonly [RegExp, WelcomeIconName][] = [
  [/^(open .* in window|focus .* window)$/i, 'viewport'], [/^dock /i, 'panel'],
  [/^reload/i, 'refresh'], [/^new /i, 'plus'], [/^open |folder/i, 'folder'],
  [/^save/i, 'save'], [/^copy/i, 'copy'], [/^paste/i, 'paste'], [/^delete|remove/i, 'trash'],
  [/^export/i, 'export'], [/import|download/i, 'download'], [/^close|^exit without/i, 'close'],
  [/clone/i, 'clone'], [/array/i, 'array'], [/mirror/i, 'mirror'], [/settings|properties/i, 'settings'],
  [/snap/i, 'magnet'], [/path|curve|spline/i, 'path'], [/particle|effect|light/i, 'spark'],
  [/camera/i, 'camera'], [/orbit|rotate/i, 'rotate'], [/zoom/i, 'search'], [/scale/i, 'scale'],
  [/selection|select /i, 'select'], [/grid|tile/i, 'grid'], [/mesh|vertex|edge|face/i, 'mesh'],
  [/wire|parameter|graph/i, 'wire'], [/script/i, 'code'], [/material|texture/i, 'material'],
  [/timeline|keyframe/i, 'timeline'], [/\brig|skeleton/i, 'bone'], [/animation|motion/i, 'film'],
  [/preview|play/i, 'play'], [/viewport|render/i, 'viewport'], [/3D|object|primitive/i, 'box'],
]
const groups: Readonly<Record<string, WelcomeIconName>> = {
  File: 'file', Edit: 'edit', Create: 'plus', Tools: 'toolbox', Views: 'viewport', Modifiers: 'mesh',
  Animation: 'film', 'Graph Editors': 'wire', Rendering: 'camera', Window: 'panel', Help: 'help', Game: 'game',
  Helpers: 'ruler', 'Basic Primitives': 'box', 'Extended Primitives': 'box', 'View Orientation': 'box',
}

/** Strip the dialog suffix from command names independently of glyph encoding. */
function commandName(label: string) {
  return label.replace(/(?:\u2026|\.{3})$/, '')
}

/** Choose an outline glyph, keeping the same default for both Add and Create. */
function defaultIcon(menu: string, section: string, label: string): WelcomeIconName {
  const title = commandName(label).replace(/^Spline (?!Objects)/, '')
  if (Object.hasOwn(symbols, title)) return symbols[title]
  const lower = title.toLowerCase()
  if (names.has(lower)) return lower as WelcomeIconName
  for (const [pattern, name] of families) if (pattern.test(title)) return name
  if (Object.hasOwn(groups, section)) return groups[section]
  return Object.hasOwn(groups, menu) ? groups[menu] : 'toolbox'
}

/** Scope IDs to a menu and section. A submenu heading has its own key.
 * Prefer the owner's ID, e.g. the panel or layer kind, over its display label. */
export function menuCommand(menu: string, section: string, item?: { id?: string; label: string }): MenuCommand {
  const label = item?.label ?? section
  const id = item ? item.id ?? commandName(label).replace(/^(Enable|Disable) 3D Snap$/, '3D Snap')
    .replace(/^Exit Isolation$/, 'Isolate Selection') : null
  return { menu, section, label, key: JSON.stringify([menu, section, id]), defaultIcon: defaultIcon(menu, section, label) }
}

/** Include disabled commands and collapsed groups so they can be configured before use. */
export function menuCommands(menu: string, sections: readonly ToolbarMenuSection[]): MenuCommand[] {
  return sections.flatMap(section => !section.items.length ? [] : [
    ...(section.collapsible ? [menuCommand(menu, section.label)] : []),
    ...section.items.map(item => menuCommand(menu, section.label, item)),
  ])
}

/** Accept only bundled names. Invalid profiles or obsolete icon choices fall back
 * to the built-in registry. No path, URL or markup is interpreted as an icon. */
export function readMenuIcons(raw: string | null): MenuIconOverrides {
  const result = new Map<string, WelcomeIconName>()
  try {
    const value: unknown = JSON.parse(raw ?? '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, name] of Object.entries(value)) {
        if (typeof name === 'string' && names.has(name)) result.set(key, name as WelcomeIconName)
      }
    }
  } catch { /* Use defaults if the preference is corrupt. */ }
  return result
}

/** Only built-in action names go into the preferences catalog. A transient
 * submenu can contain filenames or scene labels and must not publish them. */
const editActions = ['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Duplicate']
const toolActions = ['Clone Tool', 'Array Tool', 'Array Along Path', 'Array Grid', 'Mirror Tool']
const contextActions = [
  ...editActions, ...toolActions, 'Delete', 'Rename', 'Group', 'Ungroup',
  'Select All', 'Clear Selection', 'Lock', 'Unlock', 'Hide', 'Show', 'Convert to Spline',
  'Create Mesh2D from closed shape', 'Add Point', 'Remove Point', 'Add Keyframe', 'Delete Keyframe',
  'Edit Mesh', 'Properties',
] as const

/** Reuse the same preference when an action is invoked from another menu. */
export function contextCommand(label: string): MenuCommand {
  const name = commandName(label)
  if (toolActions.includes(name)) return menuCommand('Tools', 'Tools', { label: name })
  if (editActions.includes(name)) return menuCommand('Edit', 'Edit', { label: name })
  return menuCommand('Context', 'Actions', { label: name })
}

export const contextCommands = contextActions.map(contextCommand)
