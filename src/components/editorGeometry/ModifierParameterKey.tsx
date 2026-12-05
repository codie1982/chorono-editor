'use client'

import { TimelinePropertyKey } from '@/components/inputs/TimelinePropertyKey'
import { useNumericPropertyInput } from '@/components/inputs/expressions/NumericPropertyContext'
import { evaluateTrack } from '@/lib/evaluator'
import { modifierParameterChannel, sampleModifierParameter } from '@/lib/modifiers/parameterAnimation'

/** Render the shared key control only for recognized modifier channels. */
export function ModifierParameterKey({ path, label, value, disabled }: {
  path: string
  label: string
  value: number | string | boolean
  disabled?: boolean
}) {
  const host = useNumericPropertyInput(path, label)
  const channel = host?.layer && modifierParameterChannel(host.layer, path)
  if (!host || !channel) return null
  const track = host.keyedTracks?.get(path)
  const sampled = track && host.keyTimeMs !== undefined
    ? sampleModifierParameter(channel, evaluateTrack(track, host.keyTimeMs))
    : undefined
  return <TimelinePropertyKey path={path} label={label} value={value} sampled={sampled} disabled={disabled} />
}
