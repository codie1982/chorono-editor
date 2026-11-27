'use client'

import { useEffect, useMemo, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ChronoScene } from '@/lib/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import { projectUvFaces, type UvProjectionFace, type UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import type { ModelClipEditor } from '../../ModelContentTimeline'

type WriteProjection = (source: Model3DData, projected: Readonly<Record<string, UvPoint>>) => Model3DData
interface PendingProjection {
  scope: string
  basis: ChronoScene
  applied: Model3DData
  draw: Model3DData
}

/** Own transient face selection and one projection preview for the selected
 * mesh/channel. Only Apply publishes a private draft command. The viewport
 * gets a separate evaluated copy, so applying cannot capture animation poses. */
export function useModelUvProjection(draft: EditorStateReturn, model: ModelClipEditor, scope: string,
  faces: readonly UvProjectionFace[] | undefined, disabled: boolean, write: WriteProjection) {
  const [selection, setSelection] = useState<{ scope: string; ids: readonly string[] }>()
  const [options, setOptions] = useState<UvProjectionOptions>({ kind: 'planar', axis: 'auto' })
  const [pending, setPending] = useState<PendingProjection>()
  const [failure, setFailure] = useState<{ scope: string; message: string }>()
  const basis = draft.getCommittedScene()
  const selected = useMemo(() => new Set(selection?.scope === scope ? selection.ids : []), [selection, scope])
  const active = pending?.scope === scope && pending.basis === basis && !disabled ? pending : undefined

  // A source change, selection change or workspace exit discards this preview.
  useEffect(() => { if (pending && !active) setPending(undefined) }, [pending, active])
  useEffect(() => { setSelection(current => current?.scope === scope ? current : undefined) }, [scope])

  /** Update face selection without touching the scene or local history. */
  const select = (ids: readonly string[]) => {
    if (disabled || active) return
    setFailure(undefined)
    setSelection({ scope, ids })
  }
  /** Prepare both rest-source and playhead copies atomically for inspection. */
  const preview = () => {
    if (!faces || disabled || active || draft.isTransactionActive()) return
    setFailure(undefined)
    try {
      const projected = projectUvFaces(faces.filter(face => selected.has(face.id)), options, faces)
      const source = basis.layers[0].model3d!
      const applied = write(source, projected)
      const drawn = model.previewLayer.model3d!
      const draw = source === drawn ? applied : write(drawn, projected)
      model.playback.handlePause()
      setPending({ scope, basis, applied, draw })
    } catch (error) {
      setFailure({ scope, message: error instanceof Error ? error.message : String(error) })
    }
  }
  /** Publish the prepared projection once, guarded by its source snapshot. */
  const apply = () => {
    if (!active || draft.isTransactionActive()) return
    model.change('Project UV faces', scene => {
      if (scene !== active.basis) throw new Error('The model changed. Preview the projection again.')
      return { ...scene, layers: [{ ...scene.layers[0], model3d: active.applied }] }
    })
    setPending(undefined)
  }
  return {
    options, onOptions: (next: UvProjectionOptions) => { setOptions(next); setFailure(undefined) },
    selected, select, preview, apply, cancel: () => setPending(undefined), data: active?.draw,
    error: failure?.scope === scope ? failure.message : undefined,
  }
}
