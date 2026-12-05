'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { BakeService, type BakeJobHandle, type BakeJobSnapshot } from '@/lib/bake'
import type { BakePreparationContext, BakeSourceIdentity } from '@/lib/bake/BakeContracts'
import { editorBakeExecutor } from '@/lib/bake/editorBakeExecutor'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { Asset, ChronoScene } from '@/lib/types'

interface PhysicsSimulationRecipe {
  readonly source: BakeSourceIdentity
  readonly layerId: string
}

interface PhysicsSimulationPreview {
  release(): void
}

/** Each family publishes its own cache format through the shared job owner. */
export interface PhysicsSimulationBakeProfile<Recipe extends PhysicsSimulationRecipe, Preview extends PhysicsSimulationPreview> {
  readonly name: string
  compile(scene: ChronoScene, targetId: string): Recipe
  isCurrent(scene: ChronoScene, recipe: Recipe): boolean
  prepare(recipe: Recipe, context: BakePreparationContext): Promise<Preview>
  createAsset(preview: Preview, options: { assetId: string; name: string }): { asset: Asset; release(): void }
  apply(recipe: Recipe, asset: Asset): EditorCommand
  clear(targetId: string): EditorCommand
}

interface PhysicsSimulationJob<Recipe, Preview> {
  readonly handle: BakeJobHandle<Preview>
  readonly document: AbortSignal
  readonly recipe: Recipe
  readonly targetId: string
  unsubscribe(): void
}

/** Own one simulation preview at the workspace boundary. Families reuse the
 * editor executor, committed-source checks and temporary asset lease transfer.
 * Recipes and buffers remain outside scene history until the apply command. */
export function usePhysicsSimulationBake<Recipe extends PhysicsSimulationRecipe, Preview extends PhysicsSimulationPreview>(
  editor: EditorStateReturn, profile: PhysicsSimulationBakeProfile<Recipe, Preview>,
) {
  const { getCommittedScene, getDocumentSignal, isTransactionActive, dispatchCommand } = editor
  const service = useRef<BakeService>()
  const job = useRef<PhysicsSimulationJob<Recipe, Preview>>()
  const [retained, setRetained] = useState<{
    targetId: string; document: AbortSignal; snapshot: BakeJobSnapshot<Preview>
  }>()
  const document = getDocumentSignal()

  const release = useCallback(() => {
    const active = job.current
    job.current = undefined
    active?.unsubscribe()
    active?.handle.dispose()
  }, [])
  const discard = useCallback(() => { release(); setRetained(undefined) }, [release])
  useEffect(() => () => {
    release()
    service.current?.dispose()
    service.current = undefined
  }, [release])
  useLayoutEffect(() => {
    if (job.current && job.current.document !== document) discard()
    else job.current?.handle.checkSource()
  }, [document, editor.committedScene, discard])

  /** Capture committed source before allocating, without mutating the scene. */
  const start = useCallback((targetId: string) => {
    if (isTransactionActive()) throw new Error(`Finish the current viewport interaction before previewing ${profile.name}.`)
    const recipe = profile.compile(getCommittedScene(), targetId)
    const document = getDocumentSignal()
    release()
    service.current ??= new BakeService({ executor: editorBakeExecutor })
    const handle = service.current.createJob<Preview>({
      kind: recipe.source.kind, label: `${profile.name} simulation`, source: recipe.source, documentSignal: document,
      isSourceCurrent: () => !document.aborted && getDocumentSignal() === document
        && profile.isCurrent(getCommittedScene(), recipe),
      prepare: context => profile.prepare(recipe, context),
      discardPreview: preview => preview.release(),
    })
    const publish = () => setRetained({ targetId, document, snapshot: handle.getSnapshot() })
    job.current = { recipe, targetId, document, handle, unsubscribe: handle.subscribe(publish) }
    publish()
    void handle.start()
  }, [getCommittedScene, getDocumentSignal, isTransactionActive, release, profile])

  /** Transfer the family's prepared cache through the standard asset owner.
   * Always release the creator lease, including on a command failure. */
  const apply = useCallback(async (publish = dispatchCommand) => {
    const active = job.current
    if (!active || isTransactionActive()) throw new Error(`${profile.name} preview is not ready to apply.`)
    await active.handle.commit(preview => {
      const layer = getCommittedScene().layers.find(item => item.id === active.recipe.layerId)
      const prepared = profile.createAsset(preview, {
        assetId: `${profile.name.toLowerCase()}_bake_${crypto.randomUUID()}`,
        name: `${layer?.name || profile.name} Bake`,
      })
      try { publish(profile.apply(active.recipe, prepared.asset)) }
      finally { prepared.release() }
    })
  }, [getCommittedScene, isTransactionActive, dispatchCommand, profile])

  /** Read the current job synchronously for external tools between UI renders. */
  const getSnapshot = useCallback(() => {
    const active = job.current
    if (!active || active.document.aborted || getDocumentSignal() !== active.document) return undefined
    active.handle.checkSource()
    return active.handle.getSnapshot()
  }, [getDocumentSignal])

  const clear = useCallback((targetId: string) => {
    if (isTransactionActive()) throw new Error(`Finish the current viewport interaction before clearing ${profile.name} Bake.`)
    if (job.current?.targetId === targetId) discard()
    dispatchCommand(profile.clear(targetId))
  }, [isTransactionActive, discard, dispatchCommand, profile])
  const cancel = useCallback(() => job.current?.handle.cancel(), [])
  const current = retained?.document === document && !document.aborted ? retained : undefined
  return { targetId: current?.targetId, snapshot: current?.snapshot, getSnapshot, start, cancel, discard, apply, clear }
}

