'use client'
import { useEffect, useMemo, useSyncExternalStore, useState } from 'react'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import { modelSimulationScene } from '@/lib/model3d/simulation/modelSimulation'
import { particleSessionForDocument } from '@/lib/particles/editor/ParticleDocumentSessions'

/** Borrow the existing document solver and private 3D playhead. The adapter
 * owns no queue or clock; document abort releases runtime/capture resources. */
export function useModelSimulation(model: ModelClipEditor, enabled: boolean) {
  const [selected, select] = useState<readonly string[]>([])
  const [systemId, setSystemId] = useState('')
  const session = particleSessionForDocument(model.editor.getDocumentSignal())
  const revision = useSyncExternalStore(session.subscribe, session.getRevision, session.getRevision)
  const data = model.previewLayer.model3d!
  const systems = data.simulation?.systems
  const active = systems?.find(system => system.id === systemId) ?? systems?.[0]
  const snapshot = useMemo(() => {
    if (!enabled || !data.simulation?.systems.length) return { scene: { ...model.editor.scene, layers: [] }, error: undefined }
    try { return { scene: modelSimulationScene(model.editor.scene, data, model.previewLayer.id), error: undefined } }
    catch (failure) { return { scene: { ...model.editor.scene, layers: [] }, error: String(failure) } }
  }, [enabled, model.editor.scene, data.simulation, data.modeling, data.animation])
  const { scene, error } = snapshot
  const timeMs = model.playback.currentTimeMs
  useEffect(() => {
    session.reconcile(scene)
    for (const layer of scene.layers) if (layer.particleEmitter) session.request(scene, layer, timeMs)
  }, [session, scene, timeMs, revision])
  const frames = useMemo(() => scene.layers.flatMap(layer => {
    const frame = layer.particleEmitter && session.frame(layer.id)
    return frame ? [frame] : []
  }), [session, scene, revision])
  /** Switching systems clears a selection owned by the previous graph. */
  const activate = (id: string) => { if (id !== active?.id) { select([]); setSystemId(id) } }
  return { session, scene, frames, error, layerId: (id: string) => `${model.previewLayer.id}__${id}`, active, activate, selected, select }
}
