import type { ChronoScene } from '../../types'
import { motionGamePortAddress } from '../../animation/gameInterface'
import { createGameUiScreenElement } from './authoring'
import { resolveGameUiScreenLayout } from './layout'
import type { MotionHudSource } from './motionHudBindings'
import type { GameUiScreenElement, GameUiScreenV1 } from './types'

/** Report broken command routing before entering a world or publishing a build. */
export function assertMotionHudCommandDestination(screen: GameUiScreenV1 | undefined, acceptsCommands: boolean): void {
  if (acceptsCommands) return
  const control = screen?.elements.find(element => element.kind === 'button' && element.action === 'hudCommand')
  if (control) throw new Error(`HUD ${screen!.name} · ${control.name}: Connect On HUD Command in the local Player's Visual Code graph.`)
}

/** Expand command hit areas into ordinary HUD controls, in the same order
 * and design coordinates as their composition layers. The result is transient. */
export function resolveMotionHudControls(screen: GameUiScreenV1,
  sources: ReadonlyMap<string, MotionHudSource & { composition?: Pick<ChronoScene['composition'], 'width' | 'height'> }>): GameUiScreenV1 {
  if (!screen.elements.some(element => element.kind === 'composition' && element.visible && element.commandBindings?.length)) return screen
  const commands: GameUiScreenElement[] = []
  const ids = new Set(screen.elements.map(element => element.id))
  for (const { element, bounds } of resolveGameUiScreenLayout(screen, screen.display).elements) {
    commands.push(element)
    if (element.kind !== 'composition' || !element.visible) continue
    const source = sources.get(element.compositionId)
    if (!source?.composition) continue
    const sx = bounds.width / source.composition.width, sy = bounds.height / source.composition.height
    for (const command of source.gameInterface?.commands ?? []) {
      const route = element.commandBindings?.find(row => row.portId === command.id)
      if (!route) continue
      const left = Math.max(0, command.x), top = Math.max(0, command.y)
      const right = Math.min(source.composition.width, command.x + command.width)
      const bottom = Math.min(source.composition.height, command.y + command.height)
      if (right <= left || bottom <= top) continue
      let id = `hud-command-${command.id}`
      while (ids.has(id)) id += '-'
      ids.add(id)
      // Use the underlying layer's anchor and safe area so Fill crops
      // re-evaluate the composition and its hit rectangles together.
      const x = element.anchorX === 'right' ? (source.composition.width - right) * sx
        : (left - (element.anchorX === 'center' ? (source.composition.width - (right - left)) / 2 : 0)) * sx
      const y = element.anchorY === 'bottom' ? (source.composition.height - bottom) * sy
        : (top - (element.anchorY === 'center' ? (source.composition.height - (bottom - top)) / 2 : 0)) * sy
      commands.push({ ...createGameUiScreenElement(id, 'button'), name: command.name, accessibleName: command.name, text: '',
        x: element.x + x, y: element.y + y, width: (right - left) * sx, height: (bottom - top) * sy,
        anchorX: element.anchorX, anchorY: element.anchorY, safeArea: element.safeArea, action: route.action,
        hudCommandId: motionGamePortAddress(element.compositionId, command.id) })
    }
  }
  return { ...screen, elements: commands }
}
