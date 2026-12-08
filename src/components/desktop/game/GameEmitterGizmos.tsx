'use client'

import { useId, useMemo } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { gameParticleEmitterGuide } from '@/lib/game/particles/gameParticleEmitterGuide'
import { gameTransformMatrix } from '@/lib/game/project'
import type { SceneEntity } from '@/lib/game/types'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { LayerSelection } from '@/lib/selection/layerSelection'
import type { ChronoScene } from '@/lib/types'
import { gameActorSelectionModifiers, type GameActorSelectionModifiers } from './gameInspection'
import { gameViewportSvgPoints } from './gameViewportGeometry'
import styles from './gameEmitterGizmos.module.css'

/** Draw editor-only marks at the authored Actor origin. The primary Actor's
 * source region is evaluated in composition-centered local units, then mapped
 * through its resolved Actor pose and the viewport exactly once. Missing source
 * bindings keep their selectable marker so the Inspector can repair them. */
export function GameEmitterGizmos({ actors, selection, sources, worldToFrame, frame, timeMs, onSelect }: {
  actors: readonly SceneEntity[]
  selection: LayerSelection
  sources?: ReadonlyMap<string, ChronoScene>
  worldToFrame: Matrix2D
  frame: { width: number; height: number }
  timeMs: number
  onSelect(id: string, modifiers: GameActorSelectionModifiers): void
}) {
  const markerId = useId()
  const emitters = useMemo(() => actors.flatMap(actor => {
    const visual = actor.components.find(component => component.type === 'visual2d' && component.emitterLayerId)
    if (visual?.type !== 'visual2d' || !visual.emitterLayerId) return []
    return [{ actor, compositionId: visual.compositionId, layerId: visual.emitterLayerId }]
  }), [actors])
  const chosen = emitters.find(item => item.actor.id === selection.primaryId)
  const source = chosen && sources?.get(chosen.compositionId)
  const guide = source && chosen && gameParticleEmitterGuide(source, chosen.layerId, timeMs)
  const localToFrame = guide && chosen ? worldToFrame.multiply(gameTransformMatrix(chosen.actor.transform)) : undefined
  const regions = guide && localToFrame ? {
    origin: localToFrame.applyToPoint(guide.origin),
    vertices: guide.vertices.map(point => localToFrame.applyToPoint(point)),
    direction: guide.direction?.map(point => localToFrame.applyToPoint(point)),
  } : undefined
  if (!emitters.length) return null

  return <>
    {chosen && guide && regions && <svg className={styles.guides} width={frame.width} height={frame.height}
      data-game-emitter-guide={chosen.actor.id} aria-hidden="true">
      <defs><marker id={markerId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0 0 L8 4 L0 8 Z" className={styles.arrow} />
      </marker></defs>
      {regions.vertices.length > 1 && (guide.closed ? <polygon data-game-emitter-spawn points={gameViewportSvgPoints(regions.vertices)} />
        : <polyline data-game-emitter-spawn points={gameViewportSvgPoints(regions.vertices)} />)}
      {regions.direction && <line data-game-emitter-direction x1={regions.direction[0].x} y1={regions.direction[0].y}
        x2={regions.direction[1].x} y2={regions.direction[1].y} markerEnd={`url(#${markerId})`} />}
      <circle data-game-emitter-origin cx={regions.origin.x} cy={regions.origin.y} r={3} />
    </svg>}
    <div className={styles.markers} role="group" aria-label="Scene emitter gizmos">
      {emitters.map(({ actor }) => {
        const origin = worldToFrame.applyToPoint(actor.transform)
        if (origin.x < 0 || origin.x > frame.width || origin.y < 0 || origin.y > frame.height) return null
        const edge = origin.x < 68 ? 'left' : origin.x > frame.width - 68 ? 'right' : undefined
        return <button key={actor.id} type="button" className={`desktop-project-button ${styles.marker}`}
          data-game-emitter-marker={actor.id} data-below={origin.y < 31 || undefined} data-edge={edge}
          style={{ left: origin.x, top: origin.y }} aria-label={`Select emitter ${actor.name}`} aria-pressed={selection.selectedIds.has(actor.id)}
          title={actor.name} onClick={event => onSelect(actor.id, gameActorSelectionModifiers(event))}
          onKeyDown={event => {
            const modifiers = gameActorSelectionModifiers(event)
            if ((event.key !== 'Enter' && event.key !== ' ') || (!modifiers.range && !modifiers.additive)) return
            event.preventDefault()
            onSelect(actor.id, modifiers)
          }}><WelcomeIcon name="spark" size={13} /><span>{actor.name}</span></button>
      })}
    </div>
  </>
}
