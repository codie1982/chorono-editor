import type { MenuActionItem } from '@/components/ui/ContextMenu'
import { viewportToolbarEdges, type ViewportToolbarDockEdge } from '@/components/desktop/viewportToolbarDockEdge'

/** Stable editor command IDs are persisted by the custom toolbar profile.
 * Each live action is supplied by its existing scene, viewport or job owner. */
export const modelToolbarCommands = {
  undo: ['Undo', 'history'], redo: ['Redo', 'refresh'], select: ['Select', 'filter'],
  selectAll: ['Select All', 'selectAll'], clear: ['Clear Selection', 'clearSelection'],
  move: ['Move', 'arrow'], rotate: ['Rotate', 'refresh'], scale: ['Scale', 'fit'],
  local: ['Local Axes', 'box'], scene: ['Scene Axes', 'grid'], view: ['View Axes', 'viewport'],
  snap: ['Snap', 'magnet'], snapAngle: ['Angle Snap', 'magnet'], snapScale: ['Scale Snap', 'magnet'],
  frame: ['Frame Selection', 'fit'], clone: ['Clone options…', 'copy'], array: ['Array…', 'grid'], mirror: ['Mirror…', 'mirror'],
  alignView: ['Use View for Output', 'film'], isolate: ['Isolate Selection', 'selectAll'],
  editMesh: ['Edit Mesh', 'edit'], material: ['Material Settings', 'layers'], renderSettings: ['Render Settings', 'settings'],
  render: ['Start Render', 'film'], renderQueue: ['Render Queue', 'image'],
} as const

export type ModelToolbarCommand = keyof typeof modelToolbarCommands
export type ModelToolbarAction = Pick<MenuActionItem, 'onSelect' | 'disabled' | 'disabledReason'> & { current?: boolean }
export type ModelToolbarActions = Partial<Record<ModelToolbarCommand, ModelToolbarAction>>
export type ModelToolbar = { id: string; name: string; edge: ViewportToolbarDockEdge; commands: ModelToolbarCommand[] }
export const modelToolbarLimit = 16
export const modelToolbarStorage = 'chorono.model3d.toolbars.v1'
export const mainModelToolbarId = 'chorono.model3d.modeling-toolbar'
export const mainModelToolbarCommands: readonly ModelToolbarCommand[] = [
  'selectAll', 'clear', 'clone', 'array', 'mirror', 'material', 'renderSettings', 'render',
]

/** Read unique known commands in the user's saved order. An array can be
 * intentionally empty. A missing or invalid record has no saved preference. */
function readModelToolbarCommands(raw: unknown): ModelToolbarCommand[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return Array.from(new Set(raw.filter((id): id is ModelToolbarCommand =>
    typeof id === 'string' && Object.hasOwn(modelToolbarCommands, id))))
}

/** Load the built-in Modeling row independently of custom docked toolbars. */
export function readMainModelToolbar(raw: string | null): ModelToolbarCommand[] {
  try {
    return readModelToolbarCommands(JSON.parse(raw ?? 'null')) ?? [...mainModelToolbarCommands]
  } catch { return [...mainModelToolbarCommands] }
}

/** Read only known IDs and valid edges. Saved order is preserved and bad or
 * repeated records cannot create a duplicate command button or React key. */
export function readModelToolbars(raw: string | null): ModelToolbar[] {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    if (!Array.isArray(value)) return []
    const seen = new Set<string>()
    return value.slice(0, modelToolbarLimit).flatMap(item => {
      if (!item || typeof item.id !== 'string' || !item.id || item.id === mainModelToolbarId || seen.has(item.id) ||
        typeof item.name !== 'string' || !item.name.trim() || !viewportToolbarEdges.includes(item.edge) || !Array.isArray(item.commands)) return []
      seen.add(item.id)
      const commands = readModelToolbarCommands(item.commands) ?? []
      return [{ id: item.id, name: item.name.trim().slice(0, 48), edge: item.edge, commands }]
    })
  } catch { return [] }
}

/** Bind live actions while notifying subscribers only of availability or
 * selection changes. Toolbar button clicks resolve the current callback. */
export class ModelToolbarBindings {
  private owner?: symbol
  private actions: ModelToolbarActions = {}
  private signature = ''
  private listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  readonly snapshot = () => this.signature

  /** Replace commands from the active pane. A detached former pane can
   * release only the commands it supplied. */
  publish(owner: symbol, actions?: ModelToolbarActions) {
    if (!actions && this.owner !== owner) return
    this.owner = actions && owner
    this.actions = actions ?? {}
    const signature = JSON.stringify(Object.entries(this.actions).map(([id, action]) =>
      [id, action.disabled, action.disabledReason, action.current]))
    if (signature === this.signature) return
    this.signature = signature
    this.listeners.forEach(listener => listener())
  }

  /** Retrieve live state and the callback owned by the active viewport. */
  get(id: ModelToolbarCommand): ModelToolbarAction | undefined { return this.actions[id] }
}
