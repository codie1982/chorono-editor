'use client'
import { createContext, useContext, useMemo, useRef, type ReactNode, type CSSProperties } from 'react'
import type { AnimatableValue, ChronoScene, Layer, Track } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { ExternalTimelineTime, OverrideMap } from '@/lib/evaluator'
import type { ParamValueMap } from '@/lib/runtime/paramResolver'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { assertExpressionTarget } from '@/lib/editor/inputExpressions/ExpressionAuthoringGuard'
import { sameKeyTime } from '@/lib/timeline/authoring/keyTimePolicy'
import { authoringTime } from '@/lib/timeline/authoring/timelineNavigation'
import type { ExpressionValueType } from '@/lib/core/expression/ExpressionValue'

export interface NumericPropertyFrame { overrides: OverrideMap; expressionErrors?: ReadonlyMap<string, string>; paramValues: ParamValueMap }
interface KeyAuthoring { auto: boolean; playing?: boolean; blocked?: boolean; hold?(target: string, value: number): void }
interface Host { keyAuthoring?: KeyAuthoring; scene: ChronoScene; layerId: string; layer?: Layer; timeMs: number; timelineId?: string; externalTime?: ExternalTimelineTime | null; frame?: NumericPropertyFrame; keyedTracks?: ReadonlyMap<string, Track>; keyTimeMs?: number; poseDraft?: ReadonlyMap<string, AnimatableValue>; seekKeyTime?(localTimeMs: number): void; getScene(): ChronoScene; dispatch(command: EditorCommand): void; isTransactionActive?(): boolean }
export interface NumericPropertyInput extends Host { path: string; label: string }
const HostContext = createContext<Host | null>(null)
const FieldContext = createContext<{ path: string; label: string } | null>(null)

/** Shared numeric/boolean inspector composition boundary. Historical Numeric
 * export names remain compatible while boolean adapters borrow the same host.
 * Source getter is synchronous, independent of
 * React renders; private fixture hosts may fall back to their latest source ref.
 * One selected-layer lookup is shared by all fields. No global state,
 * subscriptions, polling or per-input evaluation loops. */
export function NumericPropertyProvider({ scene, layerId, dispatch, getScene, isTransactionActive, timeMs = 0, timelineId, externalTime, frame, keyTimeMs, seekKeyTime, poseDraft, keyAuthoring, children }: {
  scene?: ChronoScene; layerId?: string; dispatch?: Host['dispatch']; getScene?: Host['getScene']; isTransactionActive?: Host['isTransactionActive']; timeMs?: number; timelineId?: string; externalTime?: ExternalTimelineTime | null; frame?: NumericPropertyFrame; keyTimeMs?: number; seekKeyTime?: Host['seekKeyTime']; poseDraft?: Host['poseDraft']; keyAuthoring?: KeyAuthoring; children: ReactNode
}) {
  const latest = useRef(scene); latest.current = scene
  const source = useRef(() => latest.current!)
  const layer = useMemo(() => scene?.layers.find(item => item.id === layerId), [scene, layerId])
  const computed = useMemo(() => !frame && scene && Object.keys(layer?.propertyExpressions?.fields ?? {}).length
    ? evaluateSceneFrame(scene, timeMs, { externalTime }) : frame, [scene, layer, timeMs, externalTime, frame])
  const timeline = scene?.timelines.find(item => item.id === timelineId)
  const keyedTracks = useMemo(() => {
    const prefix = `layers.${layerId}.`
    return layerId && timeline ? new Map(timeline.tracks.filter(track => track.keyframes.length && track.target.startsWith(prefix))
      .map(track => [track.target.slice(prefix.length), track])) : undefined
  }, [layerId, timeline])
  const localTimeInput = keyTimeMs ?? (externalTime?.timelineId === timelineId ? externalTime?.localTimeMs : undefined)
  const clock = localTimeInput ?? timeMs
  const localTime = timeline && Number.isFinite(timeline.durationMs) && timeline.durationMs >= 0 && Number.isFinite(clock)
    ? authoringTime(timeline, clock, localTimeInput === undefined ? 'globalPlayback' : 'local') : undefined
  const value: Host | null = scene && layerId && dispatch ? { scene, layerId, layer, timeMs, timelineId, externalTime, frame: computed,
    keyedTracks, keyTimeMs: localTime, seekKeyTime, poseDraft, keyAuthoring, dispatch, getScene: getScene ?? source.current, isTransactionActive } : null
  return <HostContext.Provider value={value}>{children}</HostContext.Provider>
}
/** Carry the existing schema/WireableField path to its numeric input without
 * inspecting DOM ancestry or guessing which equal-valued property was edited. */
export function NumericPropertyScope({ path, label, children }: { path: string; label: string; children: ReactNode }) {
  return <FieldContext.Provider value={{ path, label }}>{children}</FieldContext.Provider>
}
/** Resolve an explicitly registered scalar field; unscoped legacy inputs keep
 * their original value-only API until their owning A4 adapter is migrated. */
export function useNumericPropertyInput(path?: string, label?: string): NumericPropertyInput | null {
  const host = useContext(HostContext), field = useContext(FieldContext), target = path ?? field?.path
  return host && target ? { ...host, path: target, label: label ?? field?.label ?? target } : null
}

/** Share the admission check for opening a source formula in numeric and typed
 * controls. A saved formula can still be edited when it alone owns the value. */
export function formulaControlBlocked(input: NumericPropertyInput, kind: ExpressionValueType, disabled = false): boolean {
  if (disabled || input.isTransactionActive?.()) return true
  if (!input.layer) return true
  try {
    assertExpressionTarget(input.layer, input.path, kind)
    return false
  } catch { return true }
}

const corners = ['left top', 'right top', 'left bottom', 'right bottom']
const cornerStyle: CSSProperties = {
  backgroundImage: Array(8).fill('linear-gradient(#ff454d,#ff454d)').join(','),
  backgroundSize: '8px 2px, 2px 8px',
  backgroundPosition: corners.flatMap(position => [position, position]).join(','),
  backgroundRepeat: 'no-repeat',
  backgroundOrigin: 'border-box',
  borderColor: 'transparent',
}

/** Mirror the active timeline's exact addressed key state on this control.
 * Leave the channel unmarked between keys. Short corner strokes keep
 * the focus ring, fill and expression controls visible. */
export function keyedPropertyProps(input: NumericPropertyInput | null): {
  style?: CSSProperties; 'data-keyframe-state'?: 'key-at-playhead'; 'aria-description'?: string
} {
  const track = input?.keyedTracks?.get(input.path)
  if (!track) return {}
  const localTime = input?.keyTimeMs
  const exact = localTime !== undefined && track.keyframes.some(key => sameKeyTime(key.timeMs, localTime))
  if (!exact) return {}
  return {
    style: cornerStyle,
    'data-keyframe-state': 'key-at-playhead',
    'aria-description': 'Keyframe at playhead',
  }
}
