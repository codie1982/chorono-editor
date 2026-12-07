'use client'

import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeApplyPhysicsGasBakeCmd, makeClearPhysicsGasBakeCmd } from '@/lib/editor/physics/gasCommands'
import { compilePhysicsGasBake, createPhysicsGasBakeAsset, isPhysicsGasBakeCurrent,
  preparePhysicsGasBake } from '@/lib/simulation/gas/PhysicsGasBake'
import { usePhysicsSimulationBake } from '../usePhysicsSimulationBake'

const profile = {
  name: 'Smoke',
  compile: compilePhysicsGasBake,
  isCurrent: isPhysicsGasBakeCurrent,
  prepare: preparePhysicsGasBake,
  createAsset: createPhysicsGasBakeAsset,
  apply: makeApplyPhysicsGasBakeCmd,
  clear: makeClearPhysicsGasBakeCmd,
}

/** Borrow the shared workspace job while keeping the typed field clip owned
 * by its solver. Document changes invalidate obsolete candidates. */
export function usePhysicsGasBake(editor: EditorStateReturn) {
  return usePhysicsSimulationBake(editor, profile)
}

export type PhysicsGasBakeController = ReturnType<typeof usePhysicsGasBake>
