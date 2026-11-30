'use client'

import { useEffect, useRef, useState } from 'react'
import type { ResourceLease } from '@/lib/resources/residency'
import type { RasterExportResult } from '@/lib/export/raster/RasterExportEngine'
import type { ChronoScene } from '@/lib/types'
import type { ParticleBakePreview as Preview } from '@/lib/particles/bake/ParticleBakeAdapter'
import type { ParticleFrameBindings } from '@/lib/particles/simulation/ParticleFrameBindings'
import { editorOutputResources } from '@/lib/export/resources'
import { renderRasterFrame } from '@/lib/export/raster/renderRasterFrame'
import { assetSourcePool } from '@/lib/asset/sources'

/** Candidate-only PNG preview through the real prepared raster path. Independent preview/output/source pins survive async settlement and are released on cancel, frame replacement or unmount. No solver runs and no source/Undo edit occurs. */
export function ParticleBakePreview({ preview, scene }: { preview: Preview; scene: ChronoScene }) {
  const [tick, setTick] = useState(preview.recipe.firstTick), [url, setUrl] = useState(''), [error, setError] = useState('')
  const request = useRef(0)
  useEffect(() => {
    const generation = ++request.current, abort = new AbortController(), pin = preview.retainClip(), clip = pin.value
    let output: ResourceLease<RasterExportResult> | undefined
    let source: ReturnType<typeof assetSourcePool.create> | undefined
    const layerId = preview.recipe.layerId, timeMs = (clip.identity.originTimeMs ?? scene.layers.find(layer => layer.id === layerId)?.startMs ?? 0) + tick / clip.identity.stepHz * 1000
    const frames: ParticleFrameBindings = { request: (_scene, layer, time) => layer.id === layerId ? clip.frame(Math.floor((time - (clip.identity.originTimeMs ?? 0)) / 1000 * clip.identity.stepHz + 1e-9)) : undefined,
      frame: id => id === layerId ? clip.frame(tick) : undefined, getStatus: () => ({ state: 'ready', tick }), select: () => {} }
    const isolated = { ...scene, layers: scene.layers.filter(layer => layer.type !== 'particleEmitter' || layer.id === layerId) }
    void editorOutputResources.run((scope, signal) => renderRasterFrame(isolated, { format: 'png', timeMs }, scope, signal, undefined,
      { target: { width: Math.min(480, scene.composition.width), height: Math.min(320, scene.composition.height) }, particleFrames: frames }), { signal: abort.signal })
      .then(lease => {
        if (abort.signal.aborted || generation !== request.current) { lease.release(); return }
        output = lease; source = assetSourcePool.create(lease.value.blob); setUrl(source.url); setError('')
      }).catch(error => { if (!abort.signal.aborted && generation === request.current) setError(error instanceof Error ? error.message : String(error)) })
      .finally(() => pin.release())
    return () => { abort.abort(); source?.release(); output?.release() }
  }, [preview, scene, tick])
  return <div className="space-y-2"><label className="block">Candidate tick (solver off)<input aria-label="Candidate tick" className="w-full" type="range" min={preview.recipe.firstTick} max={preview.recipe.lastTick} step={1} value={tick} onChange={event => setTick(Number(event.target.value))} /></label>
    <p>{tick} · {(tick / preview.clip.identity.stepHz).toFixed(4)} s · {preview.clip.frame(tick)?.particles.length ?? 0} exact records</p>
    {url && <img className="max-w-full border border-gray-600" src={url} alt={`Particle bake candidate at physics tick ${tick}`} />}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </div>
}
