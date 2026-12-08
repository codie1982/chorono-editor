'use client'

import { useId, type ReactNode } from 'react'
import { Bounds } from '@/lib/geometry/Bounds'
import { defaultGameCollisionSweep, sweepGameCollisionPreview, type GameCollisionPreviewShape, type GameCollisionPreviewState,
  type GameCollisionSweep } from '@/lib/game/collisionPreview'
import { GameShapeView } from './GameShapeView'
import styles from './gameCollisionPreview.module.css'

interface GameCollisionPreviewProps {
  saved?: GameCollisionPreviewState
  draft?: GameCollisionPreviewState
  showSaved: boolean
  showDraft: boolean
  selectedRole?: GameCollisionPreviewShape['type']
  fitRole?: GameCollisionPreviewShape['type']
  compositionArtwork?: ReactNode
  artworkLabel?: string
  onSelectRole?(role: GameCollisionPreviewShape['type']): void
  testSweep?: boolean
}

const dimensionFormatter = new Intl.NumberFormat('en', { maximumSignificantDigits: 5, useGrouping: false })

/** Fit both candidates into the same XY diagram so toggling an overlay does
 * not change its scale. When active, also frame the probe's full requested path. */
function diagramBounds(states: readonly (GameCollisionPreviewState | undefined)[], sweep: GameCollisionSweep | undefined): Bounds {
  let bounds = Bounds.fromMinMax(-1, -1, 1, 1)
  for (const state of states) {
    if (state?.visual) bounds = bounds.union(state.visual.world)
    for (const shape of state?.shapes ?? []) bounds = bounds.union(shape.bounds)
  }
  if (sweep) {
    const path = Bounds.fromPoints([sweep.from, sweep.to])
    bounds = bounds.union(new Bounds(path.x - sweep.width / 2, path.y - sweep.height / 2,
      path.width + sweep.width, path.height + sweep.height))
  }
  const margin = Math.max(bounds.width, bounds.height) * .14
  return bounds.inflate(margin)
}

/** Round readouts for compact labels. The diagram and probe use full precision. */
function displayNumber(value: number): string {
  return dimensionFormatter.format(value)
}

/** Compare saved and proposed Box and Sensor geometry on the real gameplay
 * plane. Visibility and probe activation are controlled by the Collision Editor.
 * Artwork, geometric bounds and the read-only sweep share the same world scale.
 * The dialog leaves the probe off for a Player-controlled Box, which is the
 * moving body in Play. Its bounds remain visible. Pointer picks mirror the
 * keyboard-operable shape list supplied by the dialog. */
export function GameCollisionPreview({ saved, draft, showSaved, showDraft, selectedRole, fitRole, compositionArtwork, artworkLabel, onSelectRole,
  testSweep = false }: GameCollisionPreviewProps) {
  const gridId = `collision-grid-${useId()}`
  const layers = [
    { id: 'saved', state: saved, visible: showSaved },
    { id: 'draft', state: draft, visible: showDraft },
  ].filter(layer => layer.state && layer.visible)
  const overlays = layers.flatMap(({ id, state }) => state?.shapes
    // Draw smaller shapes on top so a large Sensor can still be picked separately from its inner Box.
    .toSorted((a, b) => b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height)
    .map(({ source, bounds }) => {
      const draftLayer = id === 'draft'
      const fit = draftLayer && source.type === fitRole
      const kind = source.type === 'trigger2d' ? 'Sensor' : 'Box'
      const label = `${fit ? 'Fit candidate' : draftLayer ? 'Draft' : 'Saved'} ${kind}`
      return { id, source, bounds, origin: state.origin, kind, label, fit, selected: draftLayer && selectedRole === source.type }
    }) ?? [])
  const visual = draft?.visual ?? saved?.visual
  const origin = draft?.origin ?? saved?.origin
  const artwork = visual?.shape ? 'Shape2D artwork' : visual ? artworkLabel ?? 'Composition frame' : undefined
  const sweep = testSweep && draft?.shapes.length ? defaultGameCollisionSweep(draft) : undefined
  const result = draft && sweep && sweepGameCollisionPreview(draft, sweep)
  const accepted = result && result.status !== 'unavailable' ? result : undefined
  const frame = diagramBounds([saved, draft], sweep)
  const gridSize = 10 ** Math.floor(Math.log10(Math.max(frame.width, frame.height) / 6))

  return <figure className={styles.preview} aria-label="Collision analysis">
    <figcaption className={styles.caption}>
      <span>Actor origin{origin && ` · Level X ${displayNumber(origin.x)}, Y ${displayNumber(origin.y)} du`}</span>
    </figcaption>
    <svg className={styles.diagram} role="img" aria-label="Top XY collision preview"
      viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}>
      <defs><pattern id={gridId} width={gridSize} height={gridSize} patternUnits="userSpaceOnUse">
        <path d={`M ${gridSize} 0 H 0 V ${gridSize}`} className={styles.grid} vectorEffect="non-scaling-stroke" />
      </pattern></defs>
      <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} fill={`url(#${gridId})`} />
      <path className={styles.axes} d={`M ${frame.x} 0 H ${frame.maxX} M 0 ${frame.y} V ${frame.maxY}`} vectorEffect="non-scaling-stroke" />
      {visual && <g transform={`matrix(${visual.transform.toArray().join(' ')})`} className={styles.artwork}>
        {visual.shape || compositionArtwork ? <foreignObject x={visual.local.x} y={visual.local.y} width={visual.local.width} height={visual.local.height}>
          {visual.shape ? <GameShapeView shape={visual.shape} /> : compositionArtwork}
        </foreignObject> : <rect className={styles.composition} x={visual.local.x} y={visual.local.y}
          width={visual.local.width} height={visual.local.height} vectorEffect="non-scaling-stroke" />}
      </g>}
      {overlays.map(({ id, kind, source, bounds, label, origin: center, fit, selected }) => {
        const pick = id === 'draft' && onSelectRole ? () => onSelectRole(source.type) : undefined
        return <rect key={`${id}/${source.id}`} data-game-collision-shape={kind.toLowerCase()} data-layer={id}
          data-selected={selected || undefined} data-fit={fit || undefined} data-interactive={!!pick || undefined} onClick={pick}
          data-local-width={source.width} data-local-height={source.height}
          data-world-width={bounds.width} data-world-height={bounds.height}
          data-world-x={center.x + bounds.x} data-world-y={center.y + bounds.y}
          className={styles.overlay} x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height} vectorEffect="non-scaling-stroke">
          <title>{label} · {displayNumber(bounds.width)} × {displayNumber(bounds.height)} du</title>
        </rect>
      })}
      {sweep && accepted && <g className={styles.probeTrack}>
        <line className={styles.requestedPath} x1={sweep.from.x} y1={sweep.from.y} x2={sweep.to.x} y2={sweep.to.y}
          vectorEffect="non-scaling-stroke" />
        {accepted.legs.map(({ origin: start, delta }, index) => <line key={index} className={styles.acceptedPath}
          x1={start.x} y1={start.y} x2={start.x + delta.x} y2={start.y + delta.y} vectorEffect="non-scaling-stroke" />)}
        <rect className={styles.probe} x={accepted.position.x - sweep.width / 2} y={accepted.position.y - sweep.height / 2}
          width={sweep.width} height={sweep.height} vectorEffect="non-scaling-stroke" />
      </g>}
    </svg>
    <div className={styles.legend}>
      {artwork && <span>{artwork}</span>}
      {overlays.map(({ id, kind, source, bounds, label, selected, fit }) => <span key={`${id}/${source.id}`}
        data-layer={id} data-marker={kind.toLowerCase()} data-fit={fit || undefined} data-selected={selected || undefined}>
        {label} · {displayNumber(bounds.width)} × {displayNumber(bounds.height)} du{selected && ' · Selected'}
      </span>)}
      {overlays.length === 0 && <span>No collision shapes visible</span>}
    </div>
    {layers.flatMap(({ id, state }) => state?.issues.map(issue =>
      <p className={styles.issue} key={`${id}/${issue}`}>{id === 'draft' ? 'Draft' : 'Saved'} · {issue}</p>) ?? [])}
    {testSweep && <div className={styles.result} role="status" aria-label="Sweep result" data-sweep-status={result?.status ?? 'unavailable'}
      data-sensor-enters={accepted?.events.filter(event => event.type === 'enter').length}
      data-sensor-exits={accepted?.events.filter(event => event.type === 'exit').length}>
      {sweep && <span>{sweep.width} × {sweep.height} du probe · Draft</span>}
      {accepted ? <strong>
        {accepted.status === 'blocked' ? 'Blocked by Box' : 'Path clear'}
        {' · '}{accepted.events.length ? accepted.events.map(event => event.type === 'enter' ? 'Sensor enter' : 'Sensor exit').join(' → ') : 'No sensor crossings'}
      </strong> : <strong>{result?.status === 'unavailable' ? result.issue : draft?.issues[0] ?? 'Add a Box or Sensor to test the draft.'}</strong>}
    </div>}
  </figure>
}
