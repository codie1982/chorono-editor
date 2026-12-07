'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { BakeService } from '@/lib/bake/BakeService'
import type { BakeJobHandle, BakeJobSnapshot } from '@/lib/bake/BakeContracts'
import { editorBakeExecutor } from '@/lib/bake/editorBakeExecutor'
import { assetSourcePool } from '@/lib/asset/sources'
import { modelClipCommand, type ModelClipDraft } from '@/lib/editor/detail'
import {
  applyModelParticleBake, clearModelParticleBake, createModelParticleBake, isModelParticleBakeCurrent,
} from '@/lib/model3d/simulation/modelParticleBake'
import { retainDraftTextureAssets } from '@/lib/model3d/texture/modelTextureDocument'
import { ParticleBakeAdapter, type ParticleBakePreview } from '@/lib/particles/bake/ParticleBakeAdapter'
import { heldParticlePlaybackTick } from '@/lib/particles/playback/ParticlePlaybackClip'
import { createSimulationPlaybackAsset } from '@/lib/simulation/SimulationPlaybackAsset'

interface ModelParticleJob {
  systemId: string
  handle: BakeJobHandle<ParticleBakePreview>
  unsubscribe(): void
}

const playbackFormat = {
  extension: '.chptcl', mime: 'application/x-chorono-particle-playback',
  type: 'particlePlayback', tag: '3d-particles', notes: 'Complete fixed-tick 3D particle playback',
} as const

/**
 * Owns one unpublished Bake candidate for the model draft. Dock panels share
 * this owner and the editor's bounded executor. Playback preparation uses an
 * immutable source snapshot and publishes assets only through private history.
 */
export function useModelParticleBake(
  draft: EditorStateReturn, content: ModelClipDraft, canWrite: () => boolean, timeMs: number,
) {
  const lifetime = useRef<BakeService>()
  const job = useRef<ModelParticleJob>()
  const [snapshot, setSnapshot] = useState<BakeJobSnapshot<ParticleBakePreview> | null>(null)
  const [previewId, setPreviewId] = useState<string>()
  const [error, setError] = useState<string>()
  const { getCommittedScene, getDocumentSignal, subscribeCommitted, isTransactionActive, dispatchCommand } = draft
  const namespace = content.owner.id
  const latest = useRef(canWrite)
  latest.current = canWrite
  const documentSignal = getDocumentSignal()

  useEffect(() => {
    const service = new BakeService({ executor: editorBakeExecutor })
    lifetime.current = service
    const unsubscribe = subscribeCommitted(() => {
      const handle = job.current?.handle
      if (handle && ['queued', 'running', 'preview-ready'].includes(handle.getSnapshot().status)) handle.checkSource()
    })
    return () => {
      unsubscribe()
      job.current?.unsubscribe()
      job.current = undefined
      lifetime.current = undefined
      service.dispose()
    }
  }, [documentSignal, subscribeCommitted])

  /** Keep the existing Apply/CAS boundary and synchronous asset ownership transfer. */
  function assertWritable(): void {
    if (documentSignal.aborted || !latest.current()) throw new Error('The 3D scene draft is no longer current.')
    if (isTransactionActive()) throw new Error('Finish the current edit before changing particle playback.')
  }

  /** Forget an unpublished candidate without editing the applied generation. */
  function discard(): void {
    const active = job.current
    job.current = undefined
    active?.unsubscribe()
    active?.handle.dispose()
    setSnapshot(null)
    setPreviewId(undefined)
    setError(undefined)
  }

  /** Start from tick zero and retain the requested inclusive fixed-tick interval. */
  function prepare(systemId: string, firstTick: number, lastTick: number, maxBytes: number): void {
    try {
      assertWritable()
      const service = lifetime.current
      if (!service) throw new Error('Particle Bake is still opening.')
      const scene = getCommittedScene()
      const data = content.model(scene)
      const target = createModelParticleBake(scene, data, namespace, systemId, firstTick, lastTick, maxBytes)
      const isSourceCurrent = () => {
        if (!latest.current() || documentSignal.aborted) return false
        const current = getCommittedScene()
        try { return isModelParticleBakeCurrent(current, content.model(current), namespace, systemId, target.recipe) }
        catch { return false }
      }
      discard()
      const handle = service.createJob({
        kind: 'modelParticlePlayback', label: '3D particle playback',
        source: { kind: 'modelParticlePlayback', ownerId: systemId, revision: target.recipe.sourceHash },
        documentSignal, isSourceCurrent,
        prepare: context => assetSourcePool.withAssets(target.scene.assets, () =>
          new ParticleBakeAdapter(target.scene, undefined, target.emission).prepare(target.recipe, context)),
        discardPreview: preview => preview.release(),
      })
      job.current = { systemId, handle, unsubscribe: handle.subscribe(() => setSnapshot(handle.getSnapshot())) }
      setSnapshot(handle.getSnapshot())
      void handle.start()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  /** Publish the current candidate and its verified bytes as one undoable draft edit. */
  async function apply(): Promise<void> {
    try {
      assertWritable()
      setError(undefined)
      const active = job.current
      if (!active) throw new Error('Prepare a 3D particle Bake first.')
      const system = getCommittedScene().layers[0].model3d!.simulation?.systems.find(item => item.id === active.systemId)
      await active.handle.commit(preview => {
        const { recipe } = preview
        const source = createSimulationPlaybackAsset(preview, {
          assetId: crypto.randomUUID(), name: system?.name || '3D particles',
        }, playbackFormat)
        const generationId = crypto.randomUUID()
        try {
          dispatchCommand(modelClipCommand(content, 'Apply 3D particle playback', scene => {
            const layer = scene.layers[0]
            const model3d = applyModelParticleBake(layer.model3d!, active.systemId, recipe, source.asset.id, generationId)
            const assets = retainDraftTextureAssets(model3d, [...scene.assets, source.asset], content.initial.assets)
            return { ...scene, layers: [{ ...layer, model3d }], assets }
          }))
        } finally { source.release() }
      })
      setPreviewId(undefined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  /** Remove the binding through draft history, preserving borrowed assets and Undo leases. */
  function clear(systemId: string): void {
    try {
      assertWritable()
      setError(undefined)
      dispatchCommand(modelClipCommand(content, 'Clear 3D particle playback', scene => {
        const layer = scene.layers[0]
        const model3d = clearModelParticleBake(layer.model3d!, systemId)
        const assets = retainDraftTextureAssets(model3d, scene.assets, content.initial.assets)
        return { ...scene, layers: [{ ...layer, model3d }], assets }
      }))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const ready = snapshot?.status === 'preview-ready' && job.current?.handle.getSnapshot() === snapshot ? snapshot.preview : undefined
  const clip = ready?.clip
  const previewing = !!clip && previewId === snapshot?.id
  const previewTick = clip && previewing ? heldParticlePlaybackTick(timeMs, clip.identity.originTimeMs ?? 0, clip.identity.stepHz) : undefined
  const frame = useMemo(() => clip && previewTick !== undefined ? clip.frame(previewTick) : undefined, [clip, previewTick])
  return {
    snapshot, error, prepare, apply, clear, discard, cancel: () => job.current?.handle.cancel(),
    systemId: job.current?.systemId, previewing, frame, ready,
    showPreview: () => { if (ready) setPreviewId(snapshot?.id) },
    hidePreview: () => setPreviewId(undefined),
  }
}
