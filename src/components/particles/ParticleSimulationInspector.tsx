'use client'

import { editorOutputResources, downloadOutput } from '@/lib/export/resources'
import { particleCaptureOutput } from '@/lib/particles/inspection/ParticleCaptureOutput'
import { useState, useSyncExternalStore } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { ParticleCapture, ParticleRecordingIdentity } from '@/lib/particles/inspection'
import { ParticleGeometryInspector } from './ParticleGeometryInspector'
import type { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'

const action = 'min-h-11 rounded border border-gray-600 bg-gray-800 px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'

/** Paginated display never limits capture or ID lookup. Live and recorded frames retain their own source/generation identity. */
export function ParticleSimulationInspector({ session, layerId, stepHz, totalTicks, timeMs, startMs, onSeek, onPause, scene, view = 'all' }: {
  session: ParticleSimulationSession; layerId: string; stepHz: number; totalTicks: number; timeMs: number; startMs: number
  onSeek?: (timeMs: number) => void; onPause?: () => void
  scene?: ChronoScene
  /** The 3D dock provides its own transport and separates inspection from capture. */
  view?: 'all' | 'inspect' | 'capture'
}) {
  useSyncExternalStore(session.subscribe, session.getRevision, session.getRevision)
  const [page, setPage] = useState(0)
  const status = session.getStatus(layerId), capture = session.capture(layerId)
  const recordedTick = status.recorded ? status.tick ?? null : null
  const frame = session.frame(layerId)
  const pageSize = Math.min(view === 'inspect' ? 50 : 200, status.debugLimit ?? 50)
  const pageCount = Math.max(1, Math.ceil((frame?.particles.length ?? 0) / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const choices = frame?.particles.slice(currentPage * pageSize, (currentPage + 1) * pageSize) ?? []
  const selected = status.selectedParticleId || ''
  const exactParticle = frame?.particles.find(particle => particle.particleId === selected)
  const death = session.selectedDeath(layerId)
  const particle = exactParticle ?? death?.particle
  const frameOrigin = frame?.identity.originTimeMs ?? startMs
  const frameStepHz = frame?.identity.stepHz ?? stepHz
  const events = frame?.events.filter(event => event.particleId === selected) ?? [], hits = frame?.hits.filter(hit => hit.particleId === selected) ?? []
  const [error, setError] = useState('')
  const [captureSeconds, setCaptureSeconds] = useState(5), [captureMiB, setCaptureMiB] = useState(16), [captureEvents, setCaptureEvents] = useState(100000)
  const [requestedHistory, setHistory] = useState<{ capture: ParticleCapture; id: string; identity: ParticleRecordingIdentity;
    entries: ReturnType<ParticleCapture['history']> }>()
  const history = requestedHistory?.capture === capture && requestedHistory?.id === selected
    && frame && capture?.matches(frame.identity) && capture.matches(requestedHistory.identity) ? requestedHistory.entries : undefined
  const [historyPage, setHistoryPage] = useState(0)
  const run = (operation: () => void) => { try { operation(); setError('') } catch (error) { setError(error instanceof Error ? error.message : String(error)) } }
  const step = (direction: number) => run(() => {
    onPause?.()
    if (recordedTick !== null) {
      const tick = recordedTick + direction
      session.showCaptureTick(layerId, tick)
      onSeek?.(frameOrigin + tick * 1000 / frameStepHz)
    } else if (frame) onSeek?.(frameOrigin + Math.max(0, frame.tick + direction) * 1000 / frameStepHz)
    else onSeek?.(Math.max(startMs, timeMs + direction * 1000 / stepHz))
  })
  const download = async (format: 'json' | 'csv') => {
    try {
      if (!capture) throw new Error('Start a capture first')
      const lease = await editorOutputResources.run(async scope => particleCaptureOutput(capture, format, scope))
      try { downloadOutput(lease, blob => blob, `particles-${layerId}.${format}`) } finally { lease.release() }
      setError('')
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
  }
  const showInspect = view !== 'capture', showCapture = view !== 'inspect'
  const rawParticle = particle && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 break-all">
    {Object.entries(particle).map(([key, value]) => <div key={key} className="contents">
      <dt className="text-gray-400">{key}</dt><dd>{Array.isArray(value) ? value.join(', ') : String(value)}</dd>
    </div>)}
  </dl>
  return <section className={view === 'all' ? 'space-y-3 border-t border-gray-700 p-3 text-xs' : 'min-w-0 space-y-3 text-xs'}
    aria-label={view === 'capture' ? 'Particle capture' : 'Particle inspection'}>
    {view === 'all' && <h3 className="font-semibold">Particle inspection · {status.state}</h3>}
    {(error || status.error) && <p role="alert" className="text-red-300">{error || status.error}</p>}
    {view === 'all' && <div className="flex flex-wrap gap-1"><button className={action} onClick={onPause}>Pause</button>
      <button className={action} disabled={!onSeek} onClick={() => step(-1)}>Previous tick</button>
      <button className={action} disabled={!onSeek} onClick={() => step(1)}>Step</button>
      <button className={action} disabled={status.playback || status.recorded} onClick={() => session.reset(layerId)}>Reset generation</button></div>}
    {showInspect && <>
    <p>{recordedTick === null ? 'Live' : 'Recorded'} · tick {frame?.tick ?? '—'} · solver {frame?.timeSeconds ?? '—'} s · composition {frame ? Number((frameOrigin + frame.timeSeconds * 1000).toFixed(6)) : '—'} ms · {status.recorded ? 'Recorded snapshot' : status.playback ? status.stale ? 'Applied · stale source' : 'Applied playback' : 'Live solver'} · generation {frame?.identity.generation ?? '—'}</p>
    {frame && <details><summary className="min-h-11 cursor-pointer">Snapshot / source identity</summary><pre className="overflow-auto">{JSON.stringify({ snapshotId: frame.snapshotId, ...frame.identity }, null, 2)}</pre></details>}
    <label className="block">Exact ID<input aria-label="Exact ID" inputMode="numeric" className={`${action} w-full`} disabled={!frame} value={selected} onChange={event => { session.select(layerId, event.target.value) }} /></label>
    <p>{selected && !particle ? frame ? 'ID is absent in this complete tick.' : 'Tick was not recorded or is unavailable.' : ''}</p>
    {particle && !particle.alive && <p>Ended · tick {death?.tick ?? frame?.tick} · death at {particle.deathTimeSeconds} s
      {death?.event?.reason && <> · {death.event.reason}</>}{!exactParticle && <> · last known state</>}</p>}
    {view === 'all' ? rawParticle : particle && <>
      <dl className="space-y-2 rounded border border-[var(--desktop-line)] bg-[var(--desktop-panel)] p-2">
        <div className="flex flex-wrap justify-between gap-1"><dt>Particle #{particle.particleId}</dt>
          <dd>{particle.alive ? particle.parentParticleId ? 'Secondary' : 'Alive' : 'Ended'}</dd></div>
        <div><dt className="text-[var(--desktop-muted)]">Position · X, Y, Z (m)</dt><dd className="break-words tabular-nums">{particle.position.map(v => v.toFixed(4)).join(', ')}</dd></div>
        <div><dt className="text-[var(--desktop-muted)]">Velocity · X, Y, Z (m/s)</dt><dd className="break-words tabular-nums">{particle.velocity.map(v => v.toFixed(4)).join(', ')}</dd></div>
        <div className="flex flex-wrap justify-between gap-1"><dt>Total hits</dt><dd>{particle.hitCount}</dd></div>
      </dl>
      <details><summary className="cursor-pointer">Exact values and identity</summary>{rawParticle}</details>
    </>}
    {scene && <ParticleGeometryInspector key={layerId} scene={scene} layerId={layerId} frame={frame}
      particle={exactParticle} recorded={!!status.recorded || !!status.playback} />}
    <details><summary className="min-h-11 cursor-pointer">Events ({events.length}) / hits ({hits.length})</summary>{events.map(event => <pre className="overflow-auto" key={event.id}>{JSON.stringify(event, null, 2)}</pre>)}{hits.map(hit => <pre className="overflow-auto" key={hit.id}>{JSON.stringify(hit, null, 2)}</pre>)}</details>
    {view === 'all' && <><div className="flex gap-1"><button className={action} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous IDs</button><button className={action} disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next IDs</button><span>{frame?.particles.length ?? 0} exact records</span></div>
    <div className="flex flex-wrap gap-1">{choices.map(particle => <button key={particle.particleId} className={action} onClick={() => { session.select(layerId, particle.particleId) }}>{particle.particleId}</button>)}</div></>}
    {view === 'inspect' && <div className="space-y-2">
      <label className="block">Current tick · {frame?.particles.length ?? 0} records
        <select className={`${action} w-full`} value={choices.some(p => p.particleId === selected) ? selected : ''} onChange={event => session.select(layerId, event.target.value)}>
          <option value="">Choose a particle</option>
          {choices.map(p => <option key={p.particleId} value={p.particleId}>#{p.particleId} · {p.alive ? p.parentParticleId ? 'Secondary' : 'Alive' : 'Ended'}</option>)}
        </select>
      </label>
      {pageCount > 1 && <div className="flex flex-wrap items-center gap-1">
        <button type="button" className={action} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous IDs</button>
        <span>{currentPage + 1} / {pageCount}</span>
        <button type="button" className={action} disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next IDs</button>
      </div>}
    </div>}
    </>}
    {showCapture && <>
    {view === 'capture' && <><h3 className="font-semibold">Record a tick range</h3><p>Start at the current tick, then play or seek forward. Stop to export the completed ticks.</p></>}
    <div className="grid grid-cols-3 gap-1">{([['Capture seconds', captureSeconds, setCaptureSeconds], ['Capture MiB', captureMiB, setCaptureMiB], ['Event budget', captureEvents, setCaptureEvents]] as const).map(([label, value, set]) => <label key={label}>{label}<input type="number" className={`${action} w-full`} value={value} onChange={event => set(Number(event.target.value))} /></label>)}</div>
    <div className="flex flex-wrap gap-1"><button className={action} disabled={!frame || recordedTick !== null || (view === 'capture' && status.capture?.state === 'recording')} onClick={() => run(() => session.beginCapture(layerId, { startTick: frame!.tick, endTick: Math.min(Math.max(frame!.tick, totalTicks), frame!.tick + Math.floor(frameStepHz * captureSeconds)), maxBytes: captureMiB * 1024 ** 2, maxEvents: captureEvents }))}>Start capture</button><button className={action} disabled={view === 'capture' && status.capture?.state !== 'recording'} onClick={() => session.stopCapture(layerId)}>Stop capture</button><button className={action} disabled={!capture} onClick={() => void download('json')}>JSON</button><button className={action} disabled={!capture} onClick={() => void download('csv')}>CSV</button></div>
    <p>Capture: {status.capture?.state ?? 'none'} · last complete tick {status.capture?.lastCompleteTick ?? '—'} · missing from {status.capture?.missingFromTick ?? '—'}</p>
    {view === 'capture' && <>
      <p>JSON and CSV include positions, velocities, events and hits for every captured particle.</p>
      {capture?.firstCompleteTick != null && status.capture?.lastCompleteTick != null && <div className="space-y-2">
        <label className="block">Recorded tick · {recordedTick ?? 'Live'}
          <input type="range" className="w-full" min={capture.firstCompleteTick} max={status.capture.lastCompleteTick}
            value={recordedTick ?? status.capture.lastCompleteTick} onChange={event => run(() => {
              const tick = event.target.valueAsNumber
              session.showCaptureTick(layerId, tick)
              onPause?.()
              onSeek?.((frame?.identity.originTimeMs ?? startMs) + tick * 1000 / (frame?.identity.stepHz ?? stepHz))
            })} />
        </label>
        <div className="flex flex-wrap gap-1">
          <button className={action} onClick={() => run(() => {
            const first = capture.firstCompleteTick!
            session.showCaptureTick(layerId, first)
            const identity = session.frame(layerId)?.identity
            onPause?.()
            onSeek?.((identity?.originTimeMs ?? startMs) + first * 1000 / (identity?.stepHz ?? stepHz))
          })}>View first tick</button>
          <button className={action} disabled={recordedTick === null} onClick={() => session.showCaptureTick(layerId, null)}>Live view</button>
        </div>
      </div>}
    </>}
    </>}
    {showInspect && <>
    <button className={action} disabled={!capture || !selected || !frame || !capture.matches(frame.identity)} onClick={() => run(() => {
      if (!capture || !frame) return
      setHistory({ capture, id: selected, identity: frame.identity, entries: capture.history({ ...frame.identity, particleId: selected }) })
      setHistoryPage(0)
    })}>Read selected ID history</button>
    {history && <details open><summary>Recorded selected history · {history.events.length} events / {history.hits.length} hits</summary>
      <button className={action} disabled={historyPage === 0} onClick={() => setHistoryPage(historyPage - 1)}>Previous history</button>
      <button className={action} disabled={(historyPage + 1) * 100 >= Math.max(history.events.length, history.hits.length)} onClick={() => setHistoryPage(historyPage + 1)}>Next history</button>
      <pre className="max-h-64 overflow-auto">{JSON.stringify({ page: historyPage + 1, events: history.events.slice(historyPage * 100, (historyPage + 1) * 100), hits: history.hits.slice(historyPage * 100, (historyPage + 1) * 100) }, null, 2)}</pre></details>}
    {view === 'all' && <label>Recorded tick<input className={`${action} w-full`} type="number" min={0} max={36000} value={recordedTick ?? ''} placeholder="Live" onChange={event => run(() => {
      const tick = event.target.value === '' ? null : Number(event.target.value)
      session.showCaptureTick(layerId, tick)
      if (tick !== null) { onPause?.(); onSeek?.(frameOrigin + tick * 1000 / frameStepHz) }
    })} /></label>}
    <p className="text-gray-400">World/local lengths m, velocities m/s. Full tick records include dead particles and all contacts. Capture is diagnostic data, separate from applied playback.</p>
    </>}
  </section>
}
