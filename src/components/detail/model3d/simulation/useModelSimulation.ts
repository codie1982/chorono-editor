'use client'
import { useEffect, useMemo, useSyncExternalStore, useState } from 'react'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import { changeModelEmitterSource, isModelEmitterNode, modelEmitterPlacement, modelEmitterView, moveModelEmitter, type ModelEmitterBinding } from '@/lib/model3d/simulation/modelEmitterSource'
import type { EmitterPoint } from '@/lib/model3d/simulation/modelEmitterGeometry'
import { particleNodePresentation } from './particleNodePresentation'
import { modelSimulationScene } from '@/lib/model3d/simulation/modelSimulation'
import { particleSessionForDocument } from '@/lib/particles/editor/ParticleDocumentSessions'

/** Borrow the existing document solver and private 3D playhead. The adapter
 * owns no queue or clock; document abort releases runtime/capture resources. */
export function useModelSimulation(model: ModelClipEditor, enabled: boolean, editing: boolean) {
  const [selected, setSelected] = useState<readonly string[]>([])
  const [pick, setPick] = useState<'point' | ModelEmitterBinding['kind']>()
  const [pickError, setPickError] = useState('')
  const select = (ids: readonly string[]) => { setPick(undefined); setPickError(''); setSelected(ids) }
  const [systemId, setSystemId] = useState('')
  const session = particleSessionForDocument(model.editor.getDocumentSignal())
  const revision = useSyncExternalStore(session.subscribe, session.getRevision, session.getRevision)
  const data = model.previewLayer.model3d!
  // The gizmo and inspector follow the current preview. Replay the solver once
  // on release to keep capture generation and prepared geometry stable during drag.
  const liveDraft = editing && model.editor.isTransactionActive()
  const physicalScene = liveDraft ? model.editor.getCommittedScene() : model.editor.scene
  useEffect(() => {
    if (!editing) { setPick(undefined); setPickError('') }
  }, [editing])
  const physicalData = liveDraft ? physicalScene.layers[0].model3d! : data
  const systems = data.simulation?.systems
  const active = systems?.find(system => system.id === systemId) ?? systems?.[0]
  const snapshot = useMemo(() => {
    if (!enabled || !physicalData.simulation?.systems.length) return { scene: { ...physicalScene, layers: [] }, error: undefined }
    try { return { scene: modelSimulationScene(physicalScene, physicalData, model.previewLayer.id), error: undefined } }
    catch (failure) { return { scene: { ...physicalScene, layers: [] }, error: String(failure) } }
  }, [enabled, physicalScene, physicalData.simulation, physicalData.modeling, physicalData.animation, model.previewLayer.id])
  const placements = useMemo(() => new Map((physicalData.simulation?.systems ?? []).map(system =>
    [`${model.previewLayer.id}__${system.id}`, modelEmitterPlacement(physicalData, system)])),
  [physicalData.simulation, physicalData.modeling, physicalData.animation, model.previewLayer.id])
  const { scene, error } = snapshot
  const timeMs = model.playback.currentTimeMs
  useEffect(() => {
    session.reconcile(scene)
    for (const layer of scene.layers) if (layer.particleEmitter) session.request(scene, layer, timeMs, true, placements.get(layer.id))
  }, [session, scene, timeMs, revision, placements])
  const frames = useMemo(() => scene.layers.flatMap(layer => {
    const frame = layer.particleEmitter && session.frame(layer.id)
    return frame ? [frame] : []
  }), [session, scene, revision])
  /** Switching systems clears a selection owned by the previous graph. */
  const activate = (id: string) => { if (id !== active?.id) { select([]); setSystemId(id) } }
  const emitterNode = active?.source.asset.topology.nodes.find(node => node.id === selected[0])
  const emitterId = isModelEmitterNode(emitterNode) ? emitterNode.id : undefined
  const sources = useMemo(() => active?.source.asset.topology.nodes.filter(isModelEmitterNode).map(node => {
    const view = modelEmitterView(data, active, node.id, true)
    const title = node.kind === 'source.emitBurst' ? particleNodePresentation['source.emitBurst'][0] : particleNodePresentation['source.emitRate'][0]
    return { id: node.id, title, ...view, showGizmo: emitterId === node.id && !view.error }
  }) ?? [], [active, data.modeling, emitterId])
  /** Update only the active emitter's native placement; provisional or rejected picks never enter Undo. */
  const changeSource = (source: ModelEmitterBinding | 'point' | 'volume', center?: EmitterPoint) => {
    if (!active || !emitterId) return
    try {
      model.updateLayer({ ...model.previewLayer, model3d: changeModelEmitterSource(data, active.id, emitterId, source, center) })
      setPick(undefined); setPickError('')
    } catch (failure) { setPickError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const move = (current: typeof data, center: EmitterPoint) => active && emitterId ? moveModelEmitter(current, active.id, emitterId, center) : current
  const activeEmitter = sources.find(source => source.id === emitterId)
  const choose = (kind?: 'point' | ModelEmitterBinding['kind']) => { setPick(kind); setPickError('') }
  return { session, scene, frames, error, layerId: (id: string) => `${model.previewLayer.id}__${id}`, active, activate, selected, select,
    emitter: activeEmitter, changeSource, move, pick, choose, pickError, setPickError, sources }
}
