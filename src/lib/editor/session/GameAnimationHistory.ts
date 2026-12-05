import type { ChronoScene, SceneParameter, StateMachineDefinition, Timeline } from '../../types'
import { chronoStateTimelineIds } from '../../types/statemachine-chorono'
import { getTimelineDeletionBlockReason } from '../commands-timeline'
import type { HistoryState, SceneHistory } from '../history'
import { INITIAL_2D_SCENE_ID } from './Project2DWorkspace'

type Identified = { readonly id: string }
type Indexed<T> = { readonly index: number; readonly record: T }
type RecordEdit<T> = { readonly before?: Indexed<T>; readonly after?: Indexed<T> }

/** An undoable source change to one project's 2D composition. Only authored
 * animation records that changed are retained alongside the Game step. */
export interface GameAnimationSceneEdit {
  readonly compositionId: string
  readonly stateMachines?: readonly RecordEdit<StateMachineDefinition>[]
  readonly timelines?: readonly RecordEdit<Timeline>[]
  readonly parameters?: readonly RecordEdit<SceneParameter>[]
  readonly absentStateMachines?: 'before' | 'after'
}

const ANIMATION_FIELDS = new Set(['stateMachines', 'timelines', 'parameters'])

/** The 2D workspace owns compositions even when the editor is displaying Game. */
export function gameAnimationSceneHistory(history: HistoryState, id: string): SceneHistory {
  if ((history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID) === id) return history
  const scene = history.workspace2D?.scenes.find(entry => entry.id === id)?.history
  if (!scene) throw new Error('The linked 2D composition no longer exists.')
  return scene
}

/** Compare the JSON form so restored records work with the same precondition. */
function sameRecord<T>(a: T | undefined, b: T | undefined): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

/** Index by authored identity, preserving position for insertion/restoration. */
function changedRecords<T extends Identified>(before: readonly T[] = [], after: readonly T[] = []): RecordEdit<T>[] | undefined {
  if (before === after) return
  const index = (records: readonly T[]) => {
    const entries = new Map(records.map((record, index) => [record.id, { index, record }]))
    if (entries.size !== records.length) throw new Error('The linked 2D composition contains duplicate animation record IDs.')
    return entries
  }
  const old = index(before), next = index(after)
  const changes: RecordEdit<T>[] = []
  for (const id of Array.from(new Set([...Array.from(old.keys()), ...Array.from(next.keys())]))) {
    const before = old.get(id), after = next.get(id)
    if (!sameRecord(before?.record, after?.record)) changes.push({ before, after })
  }
  return changes.length ? changes : undefined
}

/** Capture source from the same transaction as the Game binding. The callback
 * may change the graph, clip list or parameters, leaving all other data owned
 * by the 2D editor and preserving optional legacy graph fields. */
export function captureGameAnimationSceneEdit(compositionId: string, before: ChronoScene, after: ChronoScene): GameAnimationSceneEdit | undefined {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof ChronoScene)[])
  for (const key of Array.from(keys)) {
    if (!ANIMATION_FIELDS.has(key) && before[key] !== after[key]) throw new Error(`Game Animation edits cannot modify 2D ${key}.`)
  }
  const stateMachines = changedRecords(before.stateMachines, after.stateMachines)
  const timelines = changedRecords(before.timelines, after.timelines)
  const parameters = changedRecords(before.parameters, after.parameters)
  if (!stateMachines && !timelines && !parameters) return
  const absentStateMachines = stateMachines && (!before.stateMachines ? 'before' : !after.stateMachines ? 'after' : undefined)
  return { compositionId, stateMachines, timelines, parameters, absentStateMachines }
}

/** Reapply only the expected record revisions. The live source rejects a
 * conflict as a whole. Historical 2D snapshots retain independently authored
 * versions while matching snapshots move with the Game edit. */
function applyRecords<T extends Identified>(records: T[] | undefined, edits: readonly RecordEdit<T>[] | undefined,
  from: 'before' | 'after', to: 'before' | 'after', strict: boolean): T[] | undefined {
  if (!edits) return records
  let result: T[] | undefined
  const inserts: Indexed<T>[] = []
  for (const edit of edits) {
    const expected = edit[from], desired = edit[to]
    const id = (expected ?? desired)!.record.id
    const index = (result ?? records)?.findIndex(record => record.id === id) ?? -1
    const current = index < 0 ? undefined : (result ?? records)![index]
    if (!sameRecord(current, expected?.record)) {
      if (strict) throw new Error(`Animation record ${id} changed in the linked 2D composition. Undo that source edit before changing this Game history step.`)
      continue
    }
    if (!result) result = [...(records ?? [])]
    if (index < 0) { if (desired) inserts.push(desired) }
    else if (desired) result[index] = desired.record
    else result.splice(index, 1)
  }
  for (const { index, record } of inserts.sort((a, b) => a.index - b.index)) result!.splice(index, 0, record)
  return result ?? records
}

/** Find dependencies affected by a restored graph or removal of a generated
 * record. Historical 2D snapshots retain their previous revision on conflict. */
function changedDependencyIssue(next: ChronoScene, edit: GameAnimationSceneEdit, to: 'before' | 'after'): string | undefined {
  const from = to === 'before' ? 'after' : 'before'
  for (const change of edit.stateMachines ?? []) {
    const machine = change[to]?.record
    if (!machine || !next.stateMachines?.includes(machine)) continue
    const missingClip = machine.states.flatMap(chronoStateTimelineIds).find(id => !next.timelines.some(timeline => timeline.id === id))
    if (missingClip !== undefined) return `State Machine ${machine.name} still needs 2D timeline ${missingClip}.`
    const missingGuard = machine.transitions.find(transition => transition.guard
      && !next.parameters.some(parameter => parameter.id === transition.guard!.param))?.guard
    if (missingGuard) return `State Machine ${machine.name} still needs 2D parameter ${missingGuard.param}.`
  }
  for (const change of edit.timelines ?? []) {
    if (change[to]) continue
    const id = change[from]!.record.id
    const reason = getTimelineDeletionBlockReason(next, id)
    if (reason) return reason
    if (next.bindings.some(binding => binding.target.timelineId === id)
      || next.triggers.some(trigger => trigger.actions.some(action => action.timelineId === id))) {
      return `The 2D timeline ${id} is still used by a binding or trigger.`
    }
  }
  for (const change of edit.parameters ?? []) {
    if (change[to]) continue
    const id = change[from]!.record.id
    const machine = next.stateMachines?.find(machine => machine.transitions.some(transition => transition.guard?.param === id)
      || machine.states.some(state => state.entryActions?.some(action => action.param === id)
        || state.exitActions?.some(action => action.param === id)))
    if (machine) return `The 2D parameter ${id} is still used by State Machine ${machine.name}.`
    if (next.bindings.some(binding => binding.source.paramId === id || binding.target.paramId === id)
      || next.parameterWires?.some(wire => (!wire.source.layerId && wire.source.propertyPath === id)
        || (!wire.target.layerId && wire.target.propertyPath === id))
      || next.triggers.some(trigger => trigger.condition?.path === `params.${id}` || trigger.actions.some(action => action.paramId === id))) {
      return `The 2D parameter ${id} is still used by a binding, wire or trigger.`
    }
  }
}

/** Change the present and rebase matching records through that document's
 * existing 2D Undo/Redo snapshots. No second Undo entry is created. Other scene
 * revisions retain identity, and unchanged snapshots are shared. */
export function applyGameAnimationSceneEdit(history: HistoryState, edit: GameAnimationSceneEdit, direction: 'undo' | 'redo'): HistoryState {
  const source = gameAnimationSceneHistory(history, edit.compositionId)
  const [from, to] = direction === 'undo' ? ['after', 'before'] as const : ['before', 'after'] as const
  const apply = (scene: ChronoScene, strict: boolean): ChronoScene => {
    const machines = applyRecords(scene.stateMachines, edit.stateMachines, from, to, strict)
    const timelines = applyRecords(scene.timelines, edit.timelines, from, to, strict)!
    const parameters = applyRecords(scene.parameters, edit.parameters, from, to, strict)!
    const stateMachines = machines?.length === 0 && edit.absentStateMachines === to ? undefined : machines
    if (stateMachines === scene.stateMachines && timelines === scene.timelines && parameters === scene.parameters) return scene
    const next = { ...scene, timelines, parameters }
    if (stateMachines === undefined) delete next.stateMachines
    else next.stateMachines = stateMachines
    const issue = changedDependencyIssue(next, edit, to)
    if (issue) {
      if (strict) throw new Error(issue)
      return scene
    }
    return next
  }
  const present = apply(source.present, true)
  const rebased = new Map([[source.present, present]])
  const rebase = (scene: ChronoScene) => {
    const cached = rebased.get(scene)
    if (cached) return cached
    const next = apply(scene, false)
    rebased.set(scene, next)
    return next
  }
  const next = { present, past: source.past.map(rebase), future: source.future.map(rebase) }
  if (source === history) return { ...history, ...next }
  const workspace = history.workspace2D!
  return { ...history, workspace2D: { ...workspace, scenes: workspace.scenes.map(scene =>
    scene.id === edit.compositionId ? { ...scene, history: next } : scene) } }
}

/** Validate the bounded companion data before restoring a saved Game history. */
export function validGameAnimationSceneEdit(input: unknown): input is GameAnimationSceneEdit {
  const edit = input as GameAnimationSceneEdit | null
  return !!edit && typeof edit.compositionId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(edit.compositionId)
    && (edit.absentStateMachines === undefined || (edit.stateMachines !== undefined && ['before', 'after'].includes(edit.absentStateMachines)))
    && !!(edit.stateMachines || edit.timelines || edit.parameters)
    && validRecordEdits(edit.stateMachines, record => typeof record.name === 'string' && typeof record.initialStateId === 'string'
      && Array.isArray(record.states) && Array.isArray(record.transitions))
    && validRecordEdits(edit.timelines, record => Number.isFinite(record.durationMs) && Array.isArray(record.tracks))
    && validRecordEdits(edit.parameters, record => typeof record.name === 'string'
      && ['string', 'number', 'boolean', 'color', 'image'].includes(record.type)
      && ['string', 'number', 'boolean'].includes(typeof record.defaultValue))
}

/** Both sides of a change address the same unique stable record. */
function validRecordEdits<T extends Identified>(edits: readonly RecordEdit<T>[] | undefined, check: (record: T) => boolean): boolean {
  if (edits === undefined) return true
  if (!Array.isArray(edits) || !edits.length) return false
  const seen = new Set<string>()
  const valid = (entry: Indexed<T> | undefined) => entry === undefined || (!!entry && Number.isSafeInteger(entry.index) && entry.index >= 0
    && !!entry.record && typeof entry.record.id === 'string' && !!entry.record.id && check(entry.record))
  for (const edit of edits as readonly RecordEdit<T>[]) {
    if (!edit || !valid(edit.before) || !valid(edit.after) || (edit.before && edit.after && edit.before.record.id !== edit.after.record.id)) return false
    const id = (edit.before ?? edit.after)?.record.id
    if (!id || seen.has(id)) return false
    seen.add(id)
  }
  return true
}
