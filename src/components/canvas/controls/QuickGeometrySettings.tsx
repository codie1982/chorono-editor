'use client'
import { useState } from 'react'
import { geometryModifierRegistry, modifierStackService, type ModifierRecord } from '@/lib/modifiers'
import { makeExecuteModifierStackCmd } from '@/lib/editor/modifiers/commands'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { ChronoScene, Layer } from '@/lib/types'
import { ModifierSettingsForm } from '@/components/editorGeometry/ModifierSettingsForm'

/** Quick inspection uses the same descriptor and atomic execution command as
 * the dock. A stale edit is discarded; failed validation keeps its draft. */
export function QuickGeometrySettings({ layer, row, getScene, dispatch, perspective }: {
  layer: Layer; row: ModifierRecord; getScene(): ChronoScene; dispatch(command: EditorCommand): void; perspective?: boolean
}) {
  const [draft, setDraft] = useState<{ source: ModifierRecord; values: Record<string, unknown> }>()
  const [error, setError] = useState('')
  const descriptor = geometryModifierRegistry.get(row.type).descriptor
  const scene = getScene(), stack = modifierStackService.stackFor(layer)
  const input = modifierStackService.evaluator.execute(stack, { layerId: layer.id }, stack.modifiers.findIndex(item => item.id === row.id))
  const values = draft?.source === row ? draft.values : {}
  const disabled = descriptor.spatial25d && !perspective
  return <>
    <ModifierSettingsForm descriptor={descriptor} settings={{ ...row.settings, ...values }} assets={scene.assets} disabled={disabled}
      inputObjects={input.kind === 'spline' ? Object.values(input.spline.subShapes) : []}
      onChange={patch => { setDraft({ source: row, values: { ...values, ...patch } }); setError('') }} />
    <button type="button" disabled={disabled || !Object.keys(values).length} className="rounded border border-slate-600 p-1 disabled:opacity-40"
      onClick={() => {
        try {
          dispatch(makeExecuteModifierStackCmd(getScene(), layer.id, { [row.id]: values }))
          setDraft(undefined)
        } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
      }}>Apply modifier</button>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </>
}
