// ── ParticlePanel ─────────────────────────────────────────────────────────────
//
// Dedicated panel for particle-emitter layers. Lives as its own dock tab —
// kept OUT of the Properties panel because particle setups have ~25 controls
// and don't fit comfortably in the narrow Properties column.
//
// Layout sections (top → bottom):
//   1. Header             — selected layer name + small status badge
//   2. Preset             — one-click preset swap (full-width dropdown)
//   3. Source Layer       — pick another scene layer as the emit geometry
//   4. Emitter / Particle / Animation / Randomness / Rendering — schema-driven
//   5. Empty state        — when no particle layer is selected

'use client'
import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import { ParticleSimulationInspector } from './ParticleSimulationInspector'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import type { DocumentationTopic } from '@/components/help/documentation'

import type { ChronoScene, Layer } from '@/lib/types'
import SchemaPanel from '@/components/PropertiesPanel/SchemaPanel'
import type { ParticleBakeController } from '@/lib/particles/bake/ParticleBakeController'
import { ParticleSimulationPanel } from './ParticleSimulationPanel'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'
import { withParticleSimulation } from '@/lib/particles/simulation/ParticleGraphEditing'
import type { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { renderParticleTimelineNumber } from './ParticleTimelineNumberField'
import ParticlePresetPicker from '@/components/PropertiesPanel/ParticlePresetPicker'

interface Props {
  scene:         ChronoScene
  selectedLayer: Layer | null
  onLayerChange: (layer: Layer) => void
  onSelectLayer?: (id: string) => void
  bake?: ParticleBakeController
  session?: ParticleSimulationSession
  timeMs?: number
  onSeek?: (timeMs: number) => void
  onPause?: () => void
}

export default function ParticlePanel({ scene, selectedLayer, onLayerChange, onSelectLayer, bake, session, timeMs, onSeek, onPause }: Props) {
  if (selectedLayer?.simulationOutput) {
    const name = selectedLayer.simulationOutput === 'liquid' ? 'Liquid' : 'Smoke'
    return (
    <div className="h-full overflow-auto bg-gray-900">
      <PanelHeader title={name} topic={name === 'Liquid' ? 'editor/physics/liquid' : 'editor/physics#simulate-smoke-and-flame'} />
      <p className="p-3 text-xs text-gray-400">Edit this simulation in Physics → {name}.</p>
    </div>
    )
  }
  const isParticle = selectedLayer?.type === 'particleEmitter'

  if (!isParticle) {
    return (
      <div className="flex flex-col h-full bg-gray-900 overflow-y-auto">
        <PanelHeader title="Particle Emitter" />
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <span className="text-4xl" aria-hidden>✨</span>
          <p className="text-sm text-gray-400 leading-relaxed">
            Select a <span className="font-semibold text-gray-200">Particle Emitter</span> layer
            to edit its settings here.
          </p>
          <p className="text-xs text-gray-500 leading-relaxed">
            Add one via the + menu → Particles → Particle Emitter.
          </p>
        </div>
      </div>
    )
  }

  const instanceEmitter = selectedLayer.instanceOf ? resolveInstanceLayer(selectedLayer, scene.layers)?.particleEmitter : undefined
  if (instanceEmitter?.mode === 'simulation' && instanceEmitter.simulation) {
    const source = instanceEmitter.simulation
    return <div className="h-full overflow-auto bg-gray-900 text-gray-200"><PanelHeader title="Particle instance" topic="editor/layers/particles/graph" /><p className="p-3 text-xs">This occurrence reads its source graph and has independent runtime IDs. Edit the source or create an independent copy before baking.</p><button className="min-h-11 px-3 text-blue-300" disabled={!onSelectLayer} onClick={() => onSelectLayer?.(selectedLayer.instanceOf!)}>Select source emitter</button>
      {session && <ParticleSimulationInspector scene={scene} session={session} layerId={selectedLayer.id} stepHz={source.settings.stepHz} totalTicks={source.settings.stepHz * source.settings.durationSeconds} timeMs={timeMs ?? 0} startMs={selectedLayer.startMs ?? 0} onSeek={onSeek} onPause={onPause} />}</div>
  }

  if (selectedLayer.particleEmitter?.mode === 'simulation' && selectedLayer.particleEmitter.simulation) return <div className="h-full overflow-y-auto bg-gray-900"><PanelHeader title="Particle simulation" topic="editor/layers/particles/graph" /><ParticleSimulationPanel key={selectedLayer.id} scene={scene} layer={selectedLayer} onLayerChange={onLayerChange} session={session} bake={bake} timeMs={timeMs} onSeek={onSeek} onPause={onPause} /></div>

  const cfg     = selectedLayer.particleEmitter
  const shape   = cfg?.emitter?.shape
  const isFromLayer = shape === 'sourceLayer'

  return (
    <div className="flex flex-col h-full bg-gray-900 overflow-y-auto">
      <PanelHeader title="Particle Emitter" subtitle={selectedLayer.id} />

      <div className="flex flex-col gap-3 px-3 py-3">
        {/* Preset picker */}
        <ParticlePresetPicker layer={selectedLayer} onLayerChange={onLayerChange} />
        {!selectedLayer.instanceOf && <button type="button"
          className="min-h-9 self-start rounded border border-gray-600 bg-gray-800 px-2 text-xs text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
          title="Edit emission sources, collisions and bake in the Particle Graph"
          onClick={() => onLayerChange(withParticleSimulation(
            selectedLayer, cfg?.simulation ?? createParticleSimulation(crypto.randomUUID()),
          ))}>
          Use Particle Graph
        </button>}

        {/* Source Layer (only when emit shape is 'sourceLayer') */}
        {isFromLayer && (
          <SourceLayerPicker
            scene={scene}
            layer={selectedLayer}
            onLayerChange={onLayerChange}
          />
        )}

        {/* All other settings — schema-driven (Emitter / Particle / Animation
            / Randomness / Rendering). Transform / Appearance are intentionally
            excluded here since the user edits those in the Properties panel. */}
        <SchemaPanel
          layer={selectedLayer}
          onLayerChange={onLayerChange}
          numericControl={renderParticleTimelineNumber}
          filterGroup={(g) => g.title !== 'Transform' && g.title !== 'Appearance'}
        />
      </div>
    </div>
  )
}

// ── Header ────────────────────────────────────────────────────────────────────

function PanelHeader({ title, subtitle, topic = 'editor/layers/particles' }: {
  title: string; subtitle?: string; topic?: DocumentationTopic
}) {
  return (
    <div className="px-3 py-2 border-b border-gray-700 shrink-0 flex items-center gap-2 bg-gray-950/60">
      <span className="text-xl" aria-hidden>✨</span>
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-gray-300 uppercase tracking-wider">
          {title}
        </span>
        {subtitle && (
          <span className="text-[10px] text-gray-500 font-mono">{subtitle}</span>
        )}
      </div>
      <DocumentationHelp topic={topic} className="ml-auto" />
    </div>
  )
}

// ── Source Layer Picker ───────────────────────────────────────────────────────
//
// Lets the user pick any other layer (shape / path / text / image) whose
// bounds drive the particle spawn region. Live: animating the source moves
// the emit area.

function SourceLayerPicker({
  scene, layer, onLayerChange,
}: {
  scene:         ChronoScene
  layer:         Layer
  onLayerChange: (layer: Layer) => void
}) {
  // Eligible sources: any layer with size (shapes / images / video / pathStroke)
  // or path data. Exclude the particle layer itself.
  const eligible = scene.layers.filter(l =>
    l.id !== layer.id &&
    l.type !== 'particleEmitter' &&
    (
      (l.size && l.size.width > 0 && l.size.height > 0) ||
      l.type === 'path'
    ),
  )

  const cfg     = (layer as any).particleEmitter
  const current = cfg?.emitter?.area?.sourceLayerId ?? ''

  function setSource(layerId: string) {
    onLayerChange({
      ...layer,
      particleEmitter: {
        ...cfg,
        emitter: {
          ...cfg.emitter,
          area: { ...(cfg.emitter.area ?? {}), sourceLayerId: layerId || undefined },
        },
      },
    } as Layer)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest pt-1 border-t border-gray-700">
        Source Layer (geometry)
      </div>
      {eligible.length === 0 ? (
        <p className="text-[11px] text-amber-400/80 bg-amber-950/30 border border-amber-900/40 rounded px-2 py-1.5 leading-snug">
          No eligible scene layers found. Add a shape, path, or image layer
          first — its bounds will define where particles spawn.
        </p>
      ) : (
        <select
          value={current}
          onChange={(e) => setSource(e.target.value)}
          className="w-full bg-gray-800 border border-gray-600 rounded px-2 py-1.5 text-xs text-gray-200
                     focus:outline-none focus:border-blue-500"
        >
          <option value="">— pick a layer —</option>
          {eligible.map(l => (
            <option key={l.id} value={l.id}>
              {l.name || l.id} ({l.type})
            </option>
          ))}
        </select>
      )}
      <p className="text-[10px] text-gray-500 leading-snug">
        Particles will spawn within the bounds of the chosen layer. Animating
        that layer moves the emit area live.
      </p>
    </div>
  )
}
