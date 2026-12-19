'use client'
import { useCallback, useState } from 'react'
import type { LatticeDraft } from './latticeDraft'
import type { ModifierRecord } from '@/lib/modifiers'

export type ModifierDraft = { base: ModifierRecord; patch: Readonly<Record<string, unknown>> }
type Drafts = Record<string, ModifierDraft>
type StackDraft = { lattice?: LatticeDraft; selected: string | undefined; drafts: Drafts }
const empty: StackDraft = { selected: undefined, drafts: {} }

/** Retain uncommitted stack UI while its dock tab is hidden. A new document
 * or layer starts a fresh draft; record identity is checked by the stack. */
export function useModifierStackSession(layerId?: string, document?: AbortSignal) {
  const [state, setState] = useState<{ layerId?: string; document?: AbortSignal; draft: StackDraft }>()
  const draft = state?.layerId === layerId && state?.document === document ? state?.draft ?? empty : empty
  const update = useCallback((change: (current: StackDraft) => StackDraft) => {
    setState(current => {
      const scoped = current?.layerId === layerId && current?.document === document ? current?.draft ?? empty : empty
      const next = change(scoped)
      return next === scoped ? current : { layerId, document, draft: next }
    })
  }, [layerId, document])
  const setSelected = useCallback((selected: string) => update(current => current.selected === selected ? current : { ...current, selected }), [update])
  const setDrafts = useCallback((change: (drafts: Drafts) => Drafts) => update(current => {
    const next = change(current.drafts)
    return next === current.drafts ? current : { ...current, drafts: next }
  }), [update])
  const setLattice = useCallback((lattice?:LatticeDraft) => update(current => ({...current,lattice})),[update])
  return { lattice:draft.lattice,setLattice,selected: draft.selected, drafts: draft.drafts, setSelected, setDrafts }
}

export type ModifierStackSession = ReturnType<typeof useModifierStackSession>
