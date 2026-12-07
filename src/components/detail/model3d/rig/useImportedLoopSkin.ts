'use client'

import { useMemo } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { modelClipCommand, type ModelClipDraft } from '@/lib/editor/detail'
import { withModelContent } from '@/lib/model3d/content/modelContent'
import type { ModelInventory } from '@/lib/model3d/content/types'
import type { ModelUvFaceTarget } from '@/lib/model3d/inspection/types'
import { withImportedSkin } from '@/lib/model3d/modeling/organic/importedSkinSource'
import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import type { Model3DData } from '@/lib/model3d/types'
import type { useModelClipEditor } from '../../useModelClipEditor'
import { useModelCommandPreview } from '../useModelCommandPreview'

/** Apply one mesh-specific rig recipe to the exact decoded revision. Preview
 * shares the model command transaction, keeping transient pose edits out of
 * private history and preserving sampled transforms on other nodes. */
export function useImportedLoopSkin(content: ModelClipDraft, draft: EditorStateReturn, model: ReturnType<typeof useModelClipEditor>,
  data: Model3DData, target: ModelUvFaceTarget | undefined, mesh: MeshSnapshot | undefined, primary: ModelInventory | undefined,
  inventory: ModelInventory | undefined, enabled: boolean) {
  const part = target && data.content?.instances[target.instanceId]
  const scope = target && JSON.stringify([target.instanceId, target.nodeId, target.meshId, inventory?.revision])
  const base = target?.meshId && part ? part.meshSkins?.[target.nodeId]?.[target.meshId] : undefined
  const command = (source: NativeSkinSource | null, title = 'Edit imported FK skin') => modelClipCommand(content, title, scene => {
    if (!primary || !inventory || !target || !mesh) throw new Error('The imported Skin source is unavailable.')
    const layer = scene.layers[0], current = withModelContent(layer.model3d!, primary)
    return { ...scene, layers: [{ ...layer, model3d: withImportedSkin(current, target, inventory, mesh, source) }] }
  })
  const preview = useModelCommandPreview<NativeSkinSource>(draft, model, enabled, scope,
    (_basis, source) => command(source), undefined, true)
  const updated = target && preview.data?.content?.instances[target.instanceId]?.meshSkins
  const targetId = target?.instanceId
  const frame = useMemo(() => data.content && targetId && part && updated && updated !== part.meshSkins
    ? { ...data, content: { ...data.content, instances: { ...data.content.instances, [targetId]: { ...part, meshSkins: updated } } } } : undefined,
  [data, part, targetId, updated])
  return {
    scope, preview, base, source: preview.value ?? base, frame,
    edit: (source: NativeSkinSource | null, title: string) => {
      if (!enabled || draft.isTransactionActive()) return false
      model.playback.handlePause()
      const basis = draft.getCommittedScene()
      model.editor.dispatchCommand(command(source, title))
      return draft.getCommittedScene() !== basis
    },
  }
}
