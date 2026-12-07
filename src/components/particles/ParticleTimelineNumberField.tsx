'use client'

import { useState } from 'react'
import type { PropertySchema } from '@/lib/registry'
import ScrubInput from '@/components/inputs/ScrubInput'
import { TimelinePropertyKey } from '@/components/inputs/TimelinePropertyKey'
import { useNumericPropertyInput } from '@/components/inputs/expressions/NumericPropertyContext'
import { evaluateTrack } from '@/lib/evaluator'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import { isParticleParameterKeyValue, particleParameterChannel, sampleParticleParameter } from '@/lib/particles/simulation/ParticleParameterChannels'

interface Props {
  path: string
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  resetValue?: number
  onChange(value: number): void
}

/** Compose a native Particle input with the selected Timeline's key policy.
 * Auto and playing REC publish one exact-time key. Manual holds a value only
 * on an already animated channel; otherwise it edits the literal source. */
export function ParticleTimelineNumberField({ path, label, value, min, max, step, resetValue, onChange }: Props) {
  const host = useNumericPropertyInput(path, label)
  const [error, setError] = useState('')
  const [recordingInputValue, holdRecordingInput] = useState<number>()
  const track = host?.keyedTracks?.get(path)
  const channel = host?.layer && particleParameterChannel(host.layer, path)
  const evaluated = track && host?.keyTimeMs !== undefined ? evaluateTrack(track, host.keyTimeMs) : undefined
  const sampled = channel ? sampleParticleParameter(channel, evaluated)
    : typeof evaluated === 'number' && Number.isFinite(evaluated) ? evaluated : undefined
  const target = host ? `layers.${host.layerId}.${path}` : path
  const pending = host?.poseDraft?.get(target)
  const shown = typeof pending === 'number' ? pending : sampled ?? value
  const disabled = channel?.active === false || !!host?.keyAuthoring?.blocked || host?.layer?.locked || host?.layer?.frozen

  const commit = (next: number) => {
    if (disabled || host?.isTransactionActive?.()) return
    try {
      if (channel && !isParticleParameterKeyValue(channel, next)) throw new Error('Enter a number in the allowed range.')
      if (host?.timelineId && host.keyTimeMs !== undefined && host.keyAuthoring?.auto) {
        const plan = prepareSetKey(host.getScene(), { timelineId: host.timelineId, timeMs: host.keyTimeMs,
          layerIds: [host.layerId], keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, next]]) })
        if (!plan.command) throw new Error(plan.diagnostics.map(item => item.reason).join(' '))
        host.dispatch(plan.command)
      } else if (track && host?.keyAuthoring?.hold) host.keyAuthoring.hold(target, next)
      else onChange(next)
      setError('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  return <div className="space-y-1">
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1"
        onFocusCapture={event => {
          if (host?.keyAuthoring?.playing && event.target instanceof HTMLInputElement) holdRecordingInput(shown)
        }}
        onBlurCapture={() => holdRecordingInput(undefined)}>
        <ScrubInput propertyPath={path} fieldLabel={label}
          value={host?.keyAuthoring?.playing ? recordingInputValue ?? shown : shown}
          min={channel?.exclusiveMin ? Number.MIN_VALUE : min ?? channel?.min} max={max ?? channel?.max}
          step={step} resetValue={resetValue} disabled={!!disabled} onChange={commit} onValidDraft={() => setError('')} />
      </div>
      <TimelinePropertyKey path={path} label={label} value={shown} sampled={sampled} disabled={!!disabled} />
    </div>
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
  </div>
}

/** Add a standard diamond to registered, numeric Particle appearance and analytical fields. */
export function renderParticleTimelineNumber(schema: PropertySchema, value: number, onChange: (value: number) => void) {
  if (!schema.animatable) return undefined
  return <ParticleTimelineNumberField path={schema.path} label={schema.label} value={value}
    min={schema.min} max={schema.max} step={schema.step}
    resetValue={typeof schema.defaultValue === 'number' ? schema.defaultValue : undefined} onChange={onChange} />
}
