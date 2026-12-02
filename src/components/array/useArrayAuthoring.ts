import { useCallback, useMemo, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { MirrorAxis } from '@/lib/array/ArrayForestTypes'
import { prepareTransformTargets } from '@/lib/canvas/math/preparedTransforms'
import type { ChronoScene } from '@/lib/types'
import { DuplicationPreviewBasis } from '@/lib/clone/DuplicationPreviewBasis'
import { prepareArrayForest } from '@/lib/editor/commands-array-forest'
import { defaultLinearArraySettings, defaultGridArraySettings, defaultRadialArraySettings,
  defaultPathArraySettings, type ArraySettings, type ArrayPattern } from '@/lib/array/ArrayTypes'

interface Options {
  editor: EditorStateReturn
  scene: ChronoScene
  timeMs: number
  selectedLayerIds: ReadonlySet<string>
  selectedLayerId: string | null
  onSelectLayers: (ids: readonly string[]) => void
}

interface SourceSession {
  basis: DuplicationPreviewBasis<ChronoScene>
  timeMs: number
  sourceIds: readonly string[]
  primaryId: string
  mirror?: boolean
}

/** Canonical selection signature for this temporary tool scope. Selection order
 * has no placement meaning; primary identity is compared separately. */
function selectionScope(ids: ReadonlySet<string>, primary: string | null): string {
  return JSON.stringify([Array.from(ids).sort(), primary])
}

/** Own an Array editing session, never a second editor transaction/history.
 * Open pins source, document, selection and authoring milliseconds. Settings
 * solve bounded geometry only; source IDs/clones are allocated lazily by the
 * native plan at Apply. Any intervening source/scope edit invalidates the plan.
 * Cancel drops runtime previews without scene mutation. All arrays/DOM/GPU data
 * stay outside scene JSON. The source editor owns command history/resources.
 */
export function useArrayAuthoring(options: Options) {
  const [session, setSession] = useState<SourceSession | null>(null)
  const [mirrorAxes, setMirrorAxes] = useState<MirrorAxis[]>([])
  const [pattern, setPattern] = useState<ArrayPattern>('linear')
  const [settingsByPattern, setSettingsByPattern] = useState(() => ({
    linear: defaultLinearArraySettings(), grid: defaultGridArraySettings(),
    radial: defaultRadialArraySettings(), path: defaultPathArraySettings(),
  }))
  const [pivotMode, setPivotMode] = useState<'selectionCenter' | 'active'>('selectionCenter')
  const [applyError, setApplyError] = useState('')
  const settings = settingsByPattern[pattern]
  const currentScope = selectionScope(options.selectedLayerIds, options.selectedLayerId)
  const close = useCallback(() => { setSession(null); setApplyError('') }, [])
  const open = useCallback((initialPattern: ArrayPattern | 'mirror' = 'linear') => {
    if (!options.selectedLayerId || options.editor.isTransactionActive()) return false
    const source = options.editor.getScene()
    const sourceIds = options.selectedLayerIds.size ? Array.from(options.selectedLayerIds) : [options.selectedLayerId]
    setSettingsByPattern({ linear: defaultLinearArraySettings(), grid: defaultGridArraySettings(),
      radial: defaultRadialArraySettings(), path: defaultPathArraySettings(source.layers.find(layer => layer.type === 'path' && (layer.path?.anchors.length ?? 0) >= 2)?.id) })
    const mirror = initialPattern === 'mirror'
    if (mirror) {
      const selection = prepareTransformTargets(source, sourceIds, options.timeMs, undefined, { activeId: options.selectedLayerId })
      if (!selection.ok) return false
      setMirrorAxes([{ x: selection.pivot.x + 100, y: selection.pivot.y, axis: 'x', movement: 'both' }])
    }
    setPattern(initialPattern === 'mirror' ? 'linear' : initialPattern); setPivotMode('selectionCenter'); setApplyError('')
    const basis = new DuplicationPreviewBasis({ source, scope: currentScope, document: options.editor.getDocumentSignal(), timeMs: options.timeMs })
    setSession({ basis, timeMs: options.timeMs, sourceIds, primaryId: options.selectedLayerId, mirror })
    return true
  }, [options.editor, options.selectedLayerId, options.selectedLayerIds, options.timeMs, currentScope])
  const source = options.scene, document = options.editor.getDocumentSignal(), timeMs = options.timeMs
  const stale = !!session && !session.basis.isCurrent({ source, scope: currentScope, document, timeMs })
  const prepared = useMemo(() => {
    if (!session) return { plan: null, error: '' }
    return session.basis.prepare({ source, scope: currentScope, document, timeMs }, frozen =>
      prepareArrayForest(frozen, { sourceIds: session.sourceIds, primaryId: session.primaryId, timeMs: session.timeMs,
        settings, pivotMode, mirrorAxes: session.mirror ? mirrorAxes : undefined }),
      'The source, selection, time or document changed. Cancel and open Array again against the current scene.')
  }, [session, source, currentScope, document, timeMs, settings, pivotMode, mirrorAxes])
  const setSettings = useCallback((next: ArraySettings) => {
    setApplyError(''); setSettingsByPattern(previous => ({ ...previous, [next.pattern]: next }))
  }, [])
  const apply = useCallback(() => {
    if (!session || !prepared.plan || stale || options.editor.isTransactionActive()) return false
    try {
      const source = options.editor.getScene()
      if (!session.basis.isCurrent({ source, scope: currentScope, document: options.editor.getDocumentSignal(), timeMs }))
        throw new Error('The Array source changed. Cancel and reopen Array.')
      prepared.plan.assertCurrent(source)
      const command = prepared.plan.buildCommand()
      options.editor.dispatchCommand(command)
      options.onSelectLayers(command.result.suggestedSelection)
      close()
      return true
    } catch (error) { setApplyError(error instanceof Error ? error.message : String(error)); return false }
  }, [session, prepared.plan, stale, currentScope, timeMs, options.editor, options.onSelectLayers, close])
  /** Mirror origin edits only replace preview data, preserving other origins and axis locks. */
  const updateMirror = (index: number, patch: Partial<MirrorAxis>) =>
    setMirrorAxes(axes => axes.map((axis, i) => i === index ? { ...axis, ...patch } : axis))
  const addMirror = () => setMirrorAxes(axes => axes.length < 8 && axes.length
    ? [...axes, { ...axes[axes.length - 1], x: axes[axes.length - 1].x + 75 }] : axes)
  const removeMirror = (index: number) => setMirrorAxes(axes => axes.length > 1 ? axes.filter((_, i) => i !== index) : axes)
  return { active: !!session, open, close, mirror: !!session?.mirror, mirrorAxes, updateMirror, addMirror, removeMirror, settings, setSettings, pattern, setPattern,
    pivotMode, setPivotMode, plan: prepared.plan, error: applyError || prepared.error, stale, apply,
    sourceName: session?.basis.source.layers.find(layer => layer.id === session.primaryId)?.name ?? '',
    sourceCount: session?.sourceIds.length ?? 0,
    pathLayers: options.scene.layers.filter(layer => layer.type === 'path' && (layer.path?.anchors.length ?? 0) >= 2) }
}

/** Public React adapter type shared by floating controls and the canvas overlay. */
export type ArrayAuthoringController = ReturnType<typeof useArrayAuthoring>
