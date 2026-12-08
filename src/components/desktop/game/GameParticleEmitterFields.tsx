'use client'

import { describeGameEmitterIssue } from '@/lib/game/particles/gameParticleEmitter'
import type { GameVisual2D } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import settings from './gameSetup.module.css'
import styles from './gameWorkspace.module.css'

/** Show the reusable source and effective emitter guide geometry. Repair
 * opens the same source picker as placement and keeps the Actor transform. */
export function GameParticleEmitterFields({ visual, sources, disabled, onOpen, onRelink }: {
  visual: GameVisual2D & { emitterLayerId: string }
  sources?: ReadonlyMap<string, ChronoScene>
  disabled: boolean
  onOpen(compositionId: string, layerId: string): void
  onRelink?(): void
}) {
  const source = sources?.get(visual.compositionId)
  const layer = source?.layers.find(item => item.id === visual.emitterLayerId)
  const emitter = layer?.particleEmitter?.emitter
  const issue = describeGameEmitterIssue(visual, source)
  return <fieldset className={styles.fields}>
    <legend>Particle Emitter</legend>
    <dl className={settings.summary}>
      <dt>2D composition</dt><dd>{source?.composition.id ?? visual.compositionId}</dd>
      <dt>Emitter layer</dt><dd>{layer?.name ?? visual.emitterLayerId}</dd>
      <dt>Playback</dt><dd>{issue ? 'Unavailable' : 'Analytical · composition timeline'}</dd>
      {emitter && <><dt>Emission</dt><dd>{emitter.mode === 'burst' ? 'Burst' : 'Continuous'}</dd>
        <dt>Guide area</dt><dd>{emitter.shape === 'sourceLayer' ? 'Source layer' : emitter.shape}</dd></>}
    </dl>
    {issue && <p role="alert">{issue}</p>}
    <div className={styles.groupActions}>
      <button type="button" className="desktop-project-button" disabled={disabled || !source}
        onClick={() => onOpen(visual.compositionId, visual.emitterLayerId)}>Open Source</button>
      {onRelink && <button type="button" className="desktop-project-button" disabled={disabled} onClick={onRelink}>Relink Emitter</button>}
    </div>
  </fieldset>
}
