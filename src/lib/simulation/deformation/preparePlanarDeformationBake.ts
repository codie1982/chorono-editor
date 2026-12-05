import {
  MeshDeformationBakeAdapter, type MeshDeformationBakePreview, type MeshDeformationBakeRecipe,
} from '@/lib/bake/adapters/MeshDeformationBakeAdapter'
import type { BakePreparationContext } from '@/lib/bake/BakeContracts'
import { editorResourceBudget } from '@/lib/resources/budget'
import { cancelledJobError } from '@/lib/resources/jobs'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'

/** Reserve a transferable XY scratch buffer, await the family worker, and
 * adopt its samples through the canonical CHMD2D01 adapter. The shared job
 * owns the returned preview. Scratch is released on cancellation and failure. */
export async function preparePlanarDeformationBake(
  input: { readonly geometry: Mesh2DGeometry; readonly meshRecipe: MeshDeformationBakeRecipe },
  context: BakePreparationContext,
  label: string,
  execute: () => Promise<Float32Array>,
): Promise<MeshDeformationBakePreview> {
  if (context.signal.aborted) throw cancelledJobError()
  const bytes = input.meshRecipe.sampleTimesMs.length * input.meshRecipe.vertexCount * 8 + 65536
  const scratch = editorResourceBudget.reserve('preview', bytes)
  if (!scratch) throw new RangeError(label + ' bake exceeds the shared preview memory budget.')
  scratch.commit()
  try {
    context.reportProgress({ value: .1, phase: 'simulate', message: 'Simulating ' + label + ' constraints.' })
    const positions = await execute()
    if (context.signal.aborted) throw cancelledJobError()
    return new MeshDeformationBakeAdapter(input.geometry, positions).prepare(input.meshRecipe, {
      signal: context.signal, reportProgress: progress => context.reportProgress({ ...progress, value: .75 + .25 * progress.value }),
    })
  } finally { scratch.release() }
}
