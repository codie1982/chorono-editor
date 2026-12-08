'use client'

import type { MouseEvent, ReactNode } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { readGameLight2D } from '@/lib/game/componentRegistry'
import type { Level, SceneEntity } from '@/lib/game/types'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { LayerSelection } from '@/lib/selection/layerSelection'
import { gameActorSelectionModifiers, type GameActorSelectionModifiers } from './gameInspection'
import styles from './gameSceneGizmos.module.css'

export type GameSceneGizmoRole = 'light2d' | 'boxCollider2d' | 'trigger2d'

interface MarkerPosition {
  readonly x: number
  readonly y: number
}

/** Place one fixed-size group at a projected source center. A flex row keeps
 * components at the same position individually hittable. Flip at clipped
 * edges and keep keyboard order stable across pan, zoom and selection. */
function MarkerGroup({ point, frame, below, children }: {
  point: MarkerPosition
  frame: { width: number; height: number }
  below?: boolean
  children: ReactNode
}) {
  if (point.x < 0 || point.x > frame.width || point.y < 0 || point.y > frame.height) return null
  const edgeMargin = Math.min(108, frame.width / 2)
  const edge = point.x < edgeMargin ? 'left' : point.x > frame.width - edgeMargin ? 'right' : undefined
  return <div className={styles.cluster} style={{ left: point.x, top: point.y }}
    data-edge={edge} data-below={point.y < 31 || (below && point.y < frame.height - 31) || undefined}>
    {children}
  </div>
}

/** Render Scene-only controls at already-resolved world positions. Hiding a
 * layer removes its pointer and keyboard targets and leaves ordinary scene
 * selection and game lighting with their existing owners. The primary
 * light's outlined radius is a world-unit circle projected by the same
 * affine matrix as the actor center, independently of actor scale. */
export function GameSceneGizmos({ actors, spawns, actorSelection, spawnSelectedId, frame, worldToFrame,
  showActorGizmos, showLightGizmos, showCollisionGizmos, onSelectActor, onSelectSpawn, onSelectRole }: {
  actors: readonly SceneEntity[]
  spawns: Level['spawns']
  actorSelection: LayerSelection
  spawnSelectedId?: string
  frame: { width: number; height: number }
  worldToFrame: Matrix2D
  showActorGizmos: boolean
  showLightGizmos: boolean
  showCollisionGizmos: boolean
  onSelectActor(id: string, modifiers: GameActorSelectionModifiers): void
  onSelectSpawn?(id: string): void
  onSelectRole?(id: string, role: GameSceneGizmoRole): void
}) {
  if (!showActorGizmos && !showLightGizmos && !showCollisionGizmos) return null
  const primary = showLightGizmos && actors.find(actor => actor.id === actorSelection.primaryId)
  const selectedLight = primary && readGameLight2D(primary.components)
  const buttonClass = `desktop-project-button ${styles.badge}`
  return <>
    {primary && selectedLight && <svg className={styles.guides} width={frame.width} height={frame.height} aria-hidden="true">
      <circle cx={primary.transform.x} cy={primary.transform.y} r={selectedLight.radius}
        transform={`matrix(${worldToFrame.toArray().join(' ')})`} vectorEffect="non-scaling-stroke" data-game-light-guide={primary.id} />
    </svg>}
    <div className={styles.markers} role="group" aria-label="Scene gizmos">
      {actors.map(actor => {
        const light = actor.components.some(component => component.type === 'light2d')
        const emitter = actor.components.some(component => component.type === 'visual2d' && component.emitterLayerId)
        const actorBadge = showActorGizmos && !light && !emitter
        const lightBadge = showLightGizmos && light
        const collider = showCollisionGizmos && actor.components.some(component => component.type === 'boxCollider2d')
        const trigger = showCollisionGizmos && actor.components.some(component => component.type === 'trigger2d')
        if (!actorBadge && !lightBadge && !collider && !trigger) return null
        const selected = actorSelection.selectedIds.has(actor.id)
        const clickRole = (role: GameSceneGizmoRole, event: MouseEvent<HTMLButtonElement>) => {
          if (onSelectRole) onSelectRole(actor.id, role)
          else onSelectActor(actor.id, gameActorSelectionModifiers(event))
        }
        return <MarkerGroup key={actor.id} point={worldToFrame.applyToPoint(actor.transform)} frame={frame} below={emitter}>
          {actorBadge && <button type="button" className={buttonClass} data-game-actor-marker={actor.id}
            aria-pressed={selected} aria-label={`Select actor ${actor.name}`} title={actor.name}
            onClick={event => onSelectActor(actor.id, gameActorSelectionModifiers(event))}
            onKeyDown={event => {
              const modifiers = gameActorSelectionModifiers(event)
              if ((event.key !== 'Enter' && event.key !== ' ') || (!modifiers.range && !modifiers.additive)) return
              event.preventDefault()
              event.stopPropagation()
              onSelectActor(actor.id, modifiers)
            }}><WelcomeIcon name="box" size={13} /><span>{actor.name}</span></button>}
          {lightBadge && <button type="button" className={buttonClass} data-kind="light" data-game-light-marker={actor.id}
            aria-pressed={selected} aria-label={`Select light ${actor.name}`} title={actor.name} onClick={event => clickRole('light2d', event)}>
            <WelcomeIcon name="spark" size={13} /><span>{actor.name}</span>
          </button>}
          {collider && <button type="button" className={buttonClass} data-kind="collider" data-game-collider-marker={actor.id}
            aria-pressed={selected} aria-label={`Select collider ${actor.name}`} title={`Collider · ${actor.name}`}
            onClick={event => clickRole('boxCollider2d', event)}><WelcomeIcon name="selectAll" size={13} /></button>}
          {trigger && <button type="button" className={buttonClass} data-kind="trigger" data-game-trigger-marker={actor.id}
            aria-pressed={selected} aria-label={`Select trigger ${actor.name}`} title={`Trigger · ${actor.name}`}
            onClick={event => clickRole('trigger2d', event)}><WelcomeIcon name="record" size={13} /></button>}
        </MarkerGroup>
      })}
      {showActorGizmos && onSelectSpawn && spawns.map(spawn => <MarkerGroup key={`spawn/${spawn.id}`}
        point={worldToFrame.applyToPoint(spawn)} frame={frame}>
        <button type="button" className={buttonClass} data-kind="spawn" data-game-spawn-marker={spawn.id}
          aria-pressed={spawnSelectedId === spawn.id} aria-label={`Select spawn ${spawn.name}`} title={spawn.name}
          onClick={() => onSelectSpawn(spawn.id)}><WelcomeIcon name="record" size={13} /><span>{spawn.name}</span></button>
      </MarkerGroup>)}
    </div>
  </>
}
