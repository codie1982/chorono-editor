'use client'

import { useLayoutEffect, useMemo, useState } from 'react'
import { modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import type { ModelSelection } from '@/lib/model3d/inspection/types'

const emptyTargets: readonly ModelSelection[] = []

/** Hold the last live selection for drawing only. A Rig tab change starts a
 * new scope and invalid targets are discarded even during an empty selection. */
export function useRigViewportTargets(scope: string | undefined, selection: readonly ModelSelection[],
  liveTargets: ReadonlySet<string>): readonly ModelSelection[] {
  const [memory, setMemory] = useState<{ scope: string; targets: readonly ModelSelection[] }>()
  const remembered = scope && memory?.scope === scope ? memory.targets : emptyTargets
  const retained = useMemo(() => {
    const current = scope ? selection.filter(target => liveTargets.has(modelSelectionKey(target))) : emptyTargets
    return current.length ? current : remembered.filter(target => liveTargets.has(modelSelectionKey(target)))
  }, [scope, selection, remembered, liveTargets])

  useLayoutEffect(() => {
    if (!scope || !retained.length) {
      if (memory) setMemory(undefined)
      return
    }
    if (memory?.scope !== scope || memory.targets.length !== retained.length
      || memory.targets.some((target, index) => modelSelectionKey(target) !== modelSelectionKey(retained[index]))) {
      setMemory({ scope, targets: retained })
    }
  }, [scope, retained, memory])

  return retained.length ? retained : emptyTargets
}
