'use client'

import { useMemo } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { createMeshDeformationBakeAsset, type MeshDeformationBakePreview } from '@/lib/bake'
import type { BakeSourceIdentity } from '@/lib/bake/BakeContracts'
import { usePhysicsSimulationBake, type PhysicsSimulationBakeProfile } from './usePhysicsSimulationBake'

interface DeformationRecipe {
  readonly source: BakeSourceIdentity
  readonly layerId: string
}

export type PhysicsDeformationBakeProfile<Recipe extends DeformationRecipe> =
  Omit<PhysicsSimulationBakeProfile<Recipe, MeshDeformationBakePreview>, 'createAsset'>

/** Adapt Rope and Cloth to the fixed-topology deformation cache format.
 * Their module-level profile stays stable for the lifetime of the hook. */
export function usePhysicsDeformationBake<Recipe extends DeformationRecipe>(
  editor: EditorStateReturn, profile: PhysicsDeformationBakeProfile<Recipe>,
) {
  const assetProfile = useMemo(() => ({ ...profile, createAsset: createMeshDeformationBakeAsset }), [profile])
  return usePhysicsSimulationBake(editor, assetProfile)
}

export type PhysicsDeformationBakeController = ReturnType<typeof usePhysicsDeformationBake>
