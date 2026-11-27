'use client'

import { useEffect, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ChronoScene } from '@/lib/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvProjectionFace, UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import { defaultUvProjectionFrame, projectUvInFrame, type UvProjectionFrame } from '@/lib/model3d/uv/uvProjectionFrame'
import type { ModelClipEditor } from '../../ModelContentTimeline'

type WriteProjection = (source: Model3DData, projected: Readonly<Record<string, UvPoint>>) => Model3DData
interface Recipe {
  scope: string
  ids: readonly string[]
  options: UvProjectionOptions
  frame: UvProjectionFrame
}
interface PendingProjection {
  recipe: Recipe
  basis: ChronoScene
  applied: Model3DData
  draw: Model3DData
}

/** Own a projection preview and the last applied recipe in this detail
 * session. Only Apply publishes source. The viewport gets an evaluated copy
 * so an active animation cannot bake transforms into the projection command. */
export function useModelUvProjection(draft: EditorStateReturn, model: ModelClipEditor, scope: string,
  faces: readonly UvProjectionFace[] | undefined, selected: ReadonlySet<string>, disabled: boolean, write: WriteProjection,
  query: { world(source: Model3DData): readonly number[] | undefined; selectFaces(ids: readonly string[]): void }) {
  const [options, setOptions] = useState<UvProjectionOptions>({ kind: 'planar', axis: 'auto' })
  const [frame, setFrame] = useState(defaultUvProjectionFrame)
  const [pending, setPending] = useState<PendingProjection>()
  const [recipes, setRecipes] = useState(() => new Map<string, Recipe>())
  const last = recipes.get(scope)
  const [failure, setFailure] = useState<{ scope: string; message: string }>()
  const basis = draft.getCommittedScene()
  const active = pending?.recipe.scope === scope && pending.basis === basis && !disabled ? pending : undefined

  useEffect(() => { if (pending && !active) setPending(undefined) }, [pending, active])

  /** Prepare independent rest-source and playhead render copies for inspection. */
  const previewRecipe = (recipe: Recipe) => {
    if (!faces || disabled || active || draft.isTransactionActive()) return
    setFailure(undefined)
    try {
      const source = basis.layers[0].model3d!
      const world = recipe.frame.space === 'local' ? undefined : query.world(source)
      const projected = projectUvInFrame(faces, new Set(recipe.ids), recipe.options, recipe.frame, world)
      const applied = write(source, projected)
      const drawn = model.previewLayer.model3d!
      const draw = source === drawn ? applied : write(drawn, projected)
      model.playback.handlePause()
      setPending({ recipe, basis, applied, draw })
    } catch (error) {
      setFailure({ scope, message: error instanceof Error ? error.message : String(error) })
    }
  }
  /** Commit through draft history once, guarded by the rest-source snapshot. */
  const apply = () => {
    if (!active || draft.isTransactionActive()) return
    model.change('Project UV faces', scene => {
      if (scene !== active.basis) throw new Error('The model changed. Preview the projection again.')
      return { ...scene, layers: [{ ...scene.layers[0], model3d: active.applied }] }
    })
    setRecipes(current => new Map(current).set(scope, active.recipe))
    setPending(undefined)
  }
  /** Restore the last face scope and parameters, then recompute on this revision. */
  const reproject = () => {
    if (!last || !faces) return
    const available = new Set(faces.map(face => face.id))
    if (last.ids.some(id => !available.has(id))) {
      setFailure({ scope, message: 'The faces used by the last projection are unavailable.' })
      return
    }
    query.selectFaces(last.ids)
    setOptions(last.options)
    setFrame(last.frame)
    previewRecipe(last)
  }
  return {
    options, onOptions: (next: UvProjectionOptions) => { setOptions(next); setFailure(undefined) },
    frame, onFrame: (next: UvProjectionFrame) => { setFrame(next); setFailure(undefined) },
    selected, preview: () => previewRecipe({ scope, ids: Array.from(selected), frame, options }), apply,
    canReproject: !!last, reproject, cancel: () => setPending(undefined), data: active?.draw,
    error: failure?.scope === scope ? failure.message : undefined,
  }
}
