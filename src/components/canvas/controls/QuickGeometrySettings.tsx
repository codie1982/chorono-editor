'use client'
import { useState } from 'react'
import { geometryModifierRegistry, modifierStackService, type ModifierRecord } from '@/lib/modifiers'
import { makeSetModifierSettingsCmd } from '@/lib/editor/modifiers/commands'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { ChronoScene, Layer } from '@/lib/types'
import { ModifierSettingsForm } from '@/components/editorGeometry/ModifierSettingsForm'

/** Quick inspection uses the same descriptor and atomic execution command as
 * the dock. A stale edit is discarded; failed validation keeps its draft. */
export function QuickGeometrySettings({ layer, row, getScene, dispatch, perspective, isTransactionActive }: {
  layer: Layer; row: ModifierRecord; getScene(): ChronoScene; dispatch(command: EditorCommand): void; perspective?: boolean; isTransactionActive?(): boolean
}) {
  const [draft, setDraft] = useState<{ source: ModifierRecord; values: Record<string, unknown> }>()
  const [error, setError] = useState('')
  if (row.type === 'meshFFD') return <p>Edit lattice controls in Edit &amp; Modifiers.</p>
  const descriptor = geometryModifierRegistry.get(row.type).descriptor
  const scene = getScene(), stack = modifierStackService.stackFor(layer)
  const input = modifierStackService.evaluator.execute(stack, { layerId: layer.id }, stack.modifiers.findIndex(item => item.id === row.id))
  const values = draft?.source === row ? draft.values : {}
  const disabled = !!(descriptor.spatial25d && !perspective || layer.locked || layer.frozen || layer.hidden || layer.instanceOf)
  return <>
    <ModifierSettingsForm layer={layer} modifierId={row.id} descriptor={descriptor} settings={{ ...row.settings, ...values }} assets={scene.assets} disabled={disabled}
      inputObjects={input.kind === 'spline' ? Object.values(input.spline.subShapes) : []}
      onChange={patch => {
        const next = { ...values, ...patch }
        try {
          const source = getScene()
          if (disabled || isTransactionActive?.() || source.layers.find(item => item.id === layer.id) !== layer)
            throw new Error('Finish the current edit before changing modifier settings.')
          dispatch(makeSetModifierSettingsCmd(source, layer.id, row.id, next))
          setDraft(undefined); setError('')
        } catch (cause) {
          setDraft({ source: row, values: next })
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }} />
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </>
}
