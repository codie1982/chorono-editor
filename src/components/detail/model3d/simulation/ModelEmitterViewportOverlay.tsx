'use client'

import type { ModelEmitterProjection } from '@/lib/model3d/inspection/types'
import type { ModelSimulationRuntime } from './ModelSimulationPanel'
import { modelEmitterPickLabels } from './ModelEmitterSourceControls'
import { ModelParticleAction } from './ModelParticleAction'

/** Select graph emitters and display projected guides without intercepting scene picks outside the controls. */
export function ModelEmitterViewportOverlay({ editor, projection, width, height }: {
  editor: ModelSimulationRuntime; projection: readonly ModelEmitterProjection[]; width: number; height: number
}) {
  const points = new Map(projection.map(point => [point.id, point]))
  const pick = editor.pick
  return <div className="pointer-events-none absolute inset-0" aria-label="Emitter viewport controls">
    <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox={`0 0 ${width} ${height}`}>
      {editor.sources.map(source => points.get(source.id)?.outline.map((line, index) =>
        <polyline key={`${source.id}:${index}`} points={line.map(point => `${point.x},${point.y}`).join(' ')}
          fill="none" stroke={source.showGizmo ? '#67e8f9' : '#7dd3fc'} strokeWidth={source.showGizmo ? 1.5 : 1}
          opacity={source.showGizmo ? .85 : .4} strokeDasharray={source.mode === 'volume' ? '5 4' : undefined} />))}
    </svg>
    {!pick && editor.sources.map(source => {
      const p = points.get(source.id)?.origin, selected = editor.emitter?.id === source.id
      if (!p) return null
      return <button key={source.id} type="button" aria-label={`Select ${source.title} emitter`} aria-pressed={selected} title={`${source.title} · ${source.mode} source`}
        className={`pointer-events-auto absolute grid h-9 w-9 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 ${selected ? 'bg-cyan-800/50' : 'hover:bg-cyan-800/40'}`}
        style={{ left: p.x, top: p.y, transform: 'translate(-50%, -50%)' }}
        onPointerDown={event => event.stopPropagation()} onClick={() => editor.select([source.id])}>
        <span className={`h-3.5 w-3.5 border-2 border-cyan-200 shadow-lg ${source.mode === 'point' ? 'rounded-full' : 'rounded-sm'} ${selected ? 'bg-cyan-300' : 'bg-slate-950'}`} />
      </button>
    })}
    {pick && <div className="absolute bottom-9 left-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-2 rounded border border-cyan-500/50 bg-slate-950/95 px-3 py-2 text-xs text-cyan-100">
      <span role="status">{editor.pickError || modelEmitterPickLabels[pick]}</span>
      <ModelParticleAction icon="stop" label="Cancel Pick" className="pointer-events-auto inline-flex"
        hint="Keep the current source binding." onClick={() => editor.choose()} />
    </div>}
  </div>
}
