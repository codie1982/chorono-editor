import type { ChronoScene } from '@/lib/types'
import type { Level } from '@/lib/game/types'
import { gameLibraryItemType, type GameLibraryItem } from './gameLibraryCatalog'
import type { GameOutputTab } from './GameDock'
import type { ReactNode } from 'react'
import styles from './gameWorkspace.module.css'

export interface GameBuildOutput {
  readonly document: AbortSignal
  readonly state: 'building' | 'ready' | 'failed'
  readonly message: string
}

/** Surface the current level's reusable timelines, diagnostics and latest build
 * in the dock. Composition timelines stay editable through their 2D owner. */
export function gameOutputPanels({ scene, timelines, openComposition, diagnostics, asset, build }: {
  scene: Level
  timelines?: ReadonlyMap<string, ChronoScene>
  openComposition?(id: string): void
  diagnostics: readonly string[]
  asset?: GameLibraryItem
  build?: GameBuildOutput
}): Record<GameOutputTab, ReactNode> {
  const compositionIds = new Set(scene.entities.flatMap(entity => entity.components.flatMap(
    component => component.type === 'visual2d' ? [component.compositionId] : [],
  )))
  const sources = Array.from(compositionIds).flatMap(id => {
    const source = timelines?.get(id)
    return source?.timelines.length ? [{ id, source }] : []
  })
  return {
    'game-timeline': <section className={styles.output} aria-label="Game timelines">
      {sources.length ? <ul>{sources.map(({ id, source }) => <li key={id}>
        <button type="button" className="desktop-project-button" onClick={() => openComposition?.(id)} disabled={!openComposition}>
          {source.composition.id}
        </button>
        <span>{source.timelines.map(timeline => timeline.id).join(', ')}</span>
      </li>)}</ul> : <p>This level has no linked composition timelines.</p>}
    </section>,
    'game-console': <section className={styles.output} aria-label="Game diagnostics">
      {diagnostics.length ? <ul>{diagnostics.map((line, index) => <li key={index}>{line}</li>)}</ul> : <p>No Game diagnostics.</p>}
    </section>,
    'game-asset-details': <section className={styles.output} aria-label="Asset details">
      {asset ? <dl>
        <dt>Name</dt><dd>{asset.name}</dd>
        <dt>Type</dt><dd>{gameLibraryItemType(asset)}</dd>
        {asset.sourceLabel && <><dt>{asset.kind === 'tile-map' ? 'Level and grid'
          : asset.kind === 'tileset' || asset.kind === 'sprite-sheet' ? 'Atlas grid' : '2D source'}</dt><dd>{asset.sourceLabel}</dd></>}
        <dt>Location</dt><dd>{asset.path ?? asset.folder}</dd>
      </dl> : <p>Select an item in Content Library.</p>}
    </section>,
    'game-build-output': <section className={styles.output} aria-label="Game build output">
      <p role={build?.state === 'failed' ? 'alert' : 'status'}>{build?.message ?? 'No package built for this project yet.'}</p>
    </section>,
  }
}
