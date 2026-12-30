'use client'

import { useMemo, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { modelClipCommand, type ModelClipDraft } from '@/lib/editor/detail'
import { modelWireChannels, modelWireTargetPaths, withModelWire, withoutModelWire, type ModelWireConnection } from '@/lib/model3d/wiring/modelWireSource'
import { parseTrackTarget } from '@/lib/timeline/TrackTargetParser'
import type { Model3DData } from '@/lib/model3d/types'

/** Own the Wire panel's contextual target and private model draft changes.
 * Read authored channels and apply one source command per accepted edit. */
export function useModelWireEditor(content: ModelClipDraft, draft: EditorStateReturn, options: {
  readonly disabled: boolean
  onOpen(): void
  pause(): void
}) {
  const [request, setRequest] = useState<{ revision: number; target?: string }>({ revision: 0 })
  const data = draft.scene.layers[0].model3d!
  const available = useMemo(() => new Set(modelWireChannels(data).map(channel => channel.path)), [data])
  const driven = useMemo(() => modelWireTargetPaths(data), [data])
  const unavailableTargets = useMemo(() => {
    const targets = new Set(Object.values(data.content?.parameters ?? {}).map(parameter => parameter.target))
    for (const timeline of draft.scene.timelines) for (const track of timeline.tracks) {
      const target = parseTrackTarget(track.target)
      if (target?.entityType === 'layer' && target.entityId === content.owner.id) targets.add(target.propertyPath)
    }
    return targets
  }, [data, draft.scene.timelines, content.owner.id])
  const open = (target?: string) => {
    if (options.disabled) return
    setRequest(current => ({ revision: current.revision + 1, target }))
    options.onOpen()
  }
  /** Retain the current draft and Undo on a failed or stale source edit. */
  const editConnection = (label: string, edit: (data: Model3DData) => Model3DData): string | undefined => {
    if (options.disabled || draft.isTransactionActive()) return 'Finish the current edit before editing connections.'
    try {
      const scene = draft.getCommittedScene(), layer = scene.layers[0]
      const model3d = edit(layer.model3d!)
      if (model3d === layer.model3d) return
      options.pause()
      draft.dispatchCommand(modelClipCommand(content, label, current => {
        if (current !== scene) throw new Error('The 3D source changed. Choose the endpoints again.')
        return { ...current, layers: [{ ...layer, model3d }] }
      }))
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }
  const save = (wire: ModelWireConnection) => {
    if (wire.enabled && unavailableTargets.has(wire.target)) return 'This target already has an authored driver.'
    return editConnection('Save 3D Wire', source => withModelWire(source, wire))
  }
  const remove = (id: string) => editConnection('Remove 3D Wire', source => withoutModelWire(source, id))
  return { data, request, available, driven, unavailableTargets, disabled: options.disabled, open, save, remove, editConnection }
}
