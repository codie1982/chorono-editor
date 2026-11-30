'use client'

import { ParticleBakePreview } from './ParticleBakePreview'
import type { ChronoScene } from '@/lib/types'
import { useState, useSyncExternalStore } from 'react'
import type { ParticleBakeController } from '@/lib/particles/bake/ParticleBakeController'
import { BakeJobStatusCard } from '@/components/bake/BakeJobStatusCard'

const action = 'min-h-11 rounded border border-gray-600 bg-gray-800 px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
/** Same document job is shown in the Particle inspector and Jobs dock. A complete candidate must be explicitly applied. */
export function ParticleBakePanel({ controller, scene, layerId, lastTick = 600 }: { controller: ParticleBakeController; scene?: ChronoScene; layerId?: string; lastTick?: number }) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [error, setError] = useState(''), [first, setFirst] = useState(0), [last, setLast] = useState(lastTick), [megabytes, setMegabytes] = useState(16)
  const run = async (operation: () => unknown) => { try { await operation(); setError('') } catch (error) { setError(error instanceof Error ? error.message : String(error)) } }
  // The shared Jobs dock needs a retained job. Saved simulation emitters still have their own prepare controls.
  if (!layerId && !snapshot) return null
  return <section className="space-y-2 border-t border-gray-700 p-3 text-xs text-gray-200" aria-label="Particle bake">
    <h3 className="font-semibold">Particle playback bake</h3>
    {layerId && <><div className="grid grid-cols-3 gap-2">{([['First tick', first, setFirst], ['Last tick', last, setLast], ['Budget MiB', megabytes, setMegabytes]] as const).map(([label, value, set]) => <label key={label}>{label}<input type="number" className={`${action} w-full`} value={value} onChange={event => set(Number(event.target.value))} /></label>)}</div>
      <button className={action} onClick={() => void run(() => controller.start(layerId, first, last, megabytes * 1024 ** 2))}>Prepare / Re-bake</button>
      <button className={`${action} ml-1`} onClick={() => void run(() => controller.clear(layerId))}>Clear applied playback</button></>}
    {snapshot && <><BakeJobStatusCard snapshot={snapshot} sourceLabel={snapshot.source.ownerId} rangeLabel={snapshot.preview ? `${snapshot.preview.recipe.firstTick}–${snapshot.preview.recipe.lastTick} ticks` : 'Fixed physics ticks'} qualityLabel="CPU reference · CHPTCL01" />
      <div className="flex gap-1"><button className={action} disabled={snapshot.status !== 'preview-ready'} onClick={() => void run(() => controller.commit())}>Apply playback</button><button className={action} onClick={() => controller.cancel()}>Cancel</button><button className={action} onClick={() => controller.discard()}>Discard candidate</button></div>
      {snapshot.preview && scene && <ParticleBakePreview key={snapshot.id} preview={snapshot.preview} scene={scene} />}
      {snapshot.preview && <p>{snapshot.preview.clip.firstTick}–{snapshot.preview.clip.lastTick} complete ticks · {snapshot.preview.clip.byteLength} retained bytes · IDs/events/hits preserved.</p>}</>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    <p className="text-gray-400">Prepare and Discard preserve the scene. Apply creates one Undo step. Playback holds the previous fixed tick; missing intervals report an error.</p>
  </section>
}
