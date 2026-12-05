'use client'

import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeApplyPhysicsFluidBakeCmd, makeClearPhysicsFluidBakeCmd } from '@/lib/editor/physics/fluidCommands'
import { compilePhysicsFluidBake, createPhysicsFluidBakeAsset, isPhysicsFluidBakeCurrent,
  preparePhysicsFluidBake } from '@/lib/simulation/fluid/PhysicsFluidBake'
import { usePhysicsSimulationBake } from '../usePhysicsSimulationBake'

const profile = {
  name: 'Liquid',
  compile: compilePhysicsFluidBake,
  isCurrent: isPhysicsFluidBakeCurrent,
  prepare: preparePhysicsFluidBake,
  createAsset: createPhysicsFluidBakeAsset,
  apply: makeApplyPhysicsFluidBakeCmd,
  clear: makeClearPhysicsFluidBakeCmd,
}

/** Retain one Liquid candidate across dock switches and invalidate it with
 * committed source changes. Liquid owns the variable-topology particle cache. */
export function usePhysicsFluidBake(editor: EditorStateReturn) {
  return usePhysicsSimulationBake(editor, profile)
}

export type PhysicsFluidBakeController = ReturnType<typeof usePhysicsFluidBake>
