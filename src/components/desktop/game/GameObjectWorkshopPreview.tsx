'use client'

import { useId, useMemo, useState } from 'react'
import { Bounds } from '@/lib/geometry/Bounds'
import { transformBounds } from '@/lib/geometry/boundsMath'
import { readGameShape2D } from '@/lib/game/componentRegistry'
import { gameWorldBoxSize } from '@/lib/game/gameBox2D'
import { gameWorldMatrices, resolveGameWorldEntity } from '@/lib/game/project'
import { gameWorldProjection } from '@/lib/game/render/gameCamera2D'
import { findGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'
import type { GameAssemblyHinge, GameAssemblyMember, GameLevelProfile } from '@/lib/game/types'
import { GameShapeView } from './GameShapeView'
import type { GameVisualRenderer } from './GameViewport'
import type { GameCompositionOption } from './gameAuthoring'
import styles from './gameObjectWorkshop.module.css'

/** Resolve visual, collider and hinge coordinates from the same local matrices
 * as Game. Projection changes the drawing plane only. World readouts keep XY. */
function resolveWorkshopPicture(members: readonly GameAssemblyMember[], hinge: GameAssemblyHinge | undefined,
  profile: GameLevelProfile, compositions: readonly GameCompositionOption[]) {
  const projection = gameWorldProjection(profile)
  const world = gameWorldMatrices({ entities: members })
  let bounds = new Bounds(-1, -1, 2, 2)
  const items = members.map(member => {
    const matrix = world.get(member.id)!
    const transform = projection.multiply(matrix)
    const shape = readGameShape2D(member.components)
    const visual = member.components.find(component => component.type === 'visual2d')
    const composition = visual && compositions.find(item => item.id === visual.compositionId)
    const sourceLayerId = visual?.sourceLayerId
    const size = visual?.sprite ?? (sourceLayerId ? findGameLayerArtwork(composition?.source, sourceLayerId) : composition)
    const width = shape?.width ?? size?.width ?? 16
    const height = shape?.height ?? size?.height ?? 16
    const rect = new Bounds(-width / 2, -height / 2, width, height)
    const box = transformBounds(rect, transform)
    bounds = bounds.union(new Bounds(box.x, box.y, box.width, box.height))
    const collisions = member.components.flatMap(component => {
      if (component.type !== 'boxCollider2d' && component.type !== 'trigger2d') return []
      try {
        const actor = resolveGameWorldEntity(member, matrix)
        const size = gameWorldBoxSize(component, actor)
        const collision = new Bounds(actor.transform.x - size.width / 2, actor.transform.y - size.height / 2, size.width, size.height)
        const projected = transformBounds(collision, projection)
        bounds = bounds.union(new Bounds(projected.x, projected.y, projected.width, projected.height))
        return [{ id: component.id, role: component.type, bounds: collision }]
      } catch { return [] }
    })
    return { member, matrix, transform, shape, rect, compositionId: (visual?.sprite || composition) ? visual?.compositionId : undefined, sourceLayerId, collisions }
  })
  const hingeWorld = hinge && world.get(hinge.memberId)?.applyToPoint(hinge.pivot)
  const hingePoint = hingeWorld && projection.applyToPoint(hingeWorld)
  if (hingePoint) bounds = bounds.union(new Bounds(hingePoint.x - 1, hingePoint.y - 1, 2, 2))
  const frame = bounds.inflate(Math.max(bounds.width, bounds.height) * .15 + 4)
  return { items, frame, hingeWorld, hingePoint, projection }
}

const coordinates = new Intl.NumberFormat('en', { maximumFractionDigits: 3, useGrouping: false })

/** Display the authored structure or the calculated Construction pose. Shapes
 * and linked compositions render at their actual local extents. A missing
 * visual is represented by an origin marker with the member's own selection. */
export function GameObjectWorkshopPreview({ members, hinge, selectedId, angle, issue, compositions, renderVisual, onSelect }: {
  members: readonly GameAssemblyMember[]
  hinge?: GameAssemblyHinge
  selectedId?: string
  angle?: number
  issue?: string
  compositions: readonly GameCompositionOption[]
  renderVisual?: GameVisualRenderer
  onSelect(id: string): void
}) {
  const gridId = `workshop-grid-${useId()}`
  const [profile, setProfile] = useState<GameLevelProfile>('2d')
  const [grid, setGrid] = useState(true)
  const [colliders, setColliders] = useState(false)
  const picture = useMemo(() => {
    try { return resolveWorkshopPicture(members, hinge, profile, compositions) }
    catch { return undefined }
  }, [members, hinge, profile, compositions])
  const selected = picture?.items.find(item => item.member.id === selectedId)
  const hasCollision = picture?.items.some(item => item.collisions.length > 0)
  const frame = picture?.frame ?? new Bounds(-20, -14, 40, 28)
  const gridSize = 10 ** Math.floor(Math.log10(Math.max(frame.width, frame.height) / 6))

  return <section className={styles.preview} aria-label={angle === undefined ? 'Structure Preview' : 'Construction Preview'}>
    <div className={styles.previewTools}>
      <h3>{angle === undefined ? 'Structure Preview' : 'Construction Preview'}</h3>
      <label>View <select value={profile} onChange={event => setProfile(event.currentTarget.value === '2.5d' ? '2.5d' : '2d')}>
        <option value="2d">Planar</option><option value="2.5d">Isometric</option>
      </select></label>
      <button type="button" className="desktop-project-button" aria-pressed={grid} onClick={() => setGrid(value => !value)}>Grid</button>
      <button type="button" className="desktop-project-button" aria-pressed={colliders && !!hasCollision} disabled={!hasCollision}
        onClick={() => setColliders(value => !value)}>Colliders</button>
    </div>
    <div className={styles.stage}>
      <svg viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`} role="img" aria-label="Assembly member poses">
        {grid && <>
          <defs><pattern id={gridId} width={gridSize} height={gridSize} patternUnits="userSpaceOnUse">
            <path d={`M ${gridSize} 0 H 0 V ${gridSize}`} className={styles.grid} vectorEffect="non-scaling-stroke" />
          </pattern></defs>
          <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} fill={`url(#${gridId})`} />
          <path d={`M ${frame.x} 0 H ${frame.maxX} M 0 ${frame.y} V ${frame.maxY}`} className={styles.axes} vectorEffect="non-scaling-stroke" />
        </>}
        {picture?.items.map(({ member, matrix, transform, shape, rect, compositionId, sourceLayerId }) => {
          const rendered = compositionId && (sourceLayerId ? renderVisual?.(compositionId, 0, undefined, undefined, sourceLayerId)
            : renderVisual?.(compositionId, 0))
          return <g key={member.id} className={styles.previewMember} transform={`matrix(${transform.toArray().join(' ')})`}
            data-workshop-preview-member={member.id} data-member-name={member.name} data-world-x={matrix.e} data-world-y={matrix.f}
            data-selected={member.id === selectedId || undefined} onClick={() => onSelect(member.id)}>
            <title>{member.name}</title>
            {(shape || rendered) && <foreignObject x={rect.x} y={rect.y} width={rect.width} height={rect.height}>
              <div className={styles.art}>{shape ? <GameShapeView shape={shape} /> : rendered}</div>
            </foreignObject>}
            <rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} vectorEffect="non-scaling-stroke"
              className={styles.artBounds} data-has-visual={!!(shape || rendered) || undefined} />
          </g>
        })}
        {colliders && picture && <g className={styles.colliderOverlay} transform={`matrix(${picture.projection.toArray().join(' ')})`}>
          {picture.items.flatMap(item => item.collisions.map(collision => <rect key={`${item.member.id}/${collision.id}`} data-collider={collision.role}
            data-member-name={item.member.name} data-world-width={collision.bounds.width} data-world-height={collision.bounds.height}
            x={collision.bounds.x} y={collision.bounds.y} width={collision.bounds.width} height={collision.bounds.height}
            vectorEffect="non-scaling-stroke" />))}
        </g>}
        {picture?.hingeWorld && picture.hingePoint && <circle className={styles.hinge} cx={picture.hingePoint.x} cy={picture.hingePoint.y}
          r={Math.max(frame.width, frame.height) / 85} data-workshop-preview-hinge={hinge?.memberId}
          data-world-x={picture.hingeWorld.x} data-world-y={picture.hingeWorld.y} vectorEffect="non-scaling-stroke" />}
      </svg>
      {!members.length && <p className={styles.stageMessage}>Add a member to start the assembly.</p>}
      {members.length > 0 && (!picture || issue) && <p className={styles.stageMessage}>{issue ?? 'The draft pose cannot be previewed.'}</p>}
    </div>
    <div className={styles.previewReadout}>
      {angle !== undefined && <span data-workshop-preview-angle={angle}>Initial angle <strong>{coordinates.format(angle)}°</strong></span>}
      {picture?.hingeWorld && <span>Hinge XY <strong>{coordinates.format(picture.hingeWorld.x)}, {coordinates.format(picture.hingeWorld.y)} du</strong></span>}
      {selected && <span>{selected.member.name} XY <strong>{coordinates.format(selected.matrix.e)}, {coordinates.format(selected.matrix.f)} du</strong></span>}
    </div>
  </section>
}
