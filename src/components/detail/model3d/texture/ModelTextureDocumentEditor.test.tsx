import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PRIMITIVE_SELECTION_INSTANCE, newPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { modelDefaults } from '@/lib/model3d/source/modelDefaults'
import { modelBoxCamera } from '@/lib/model3d/source/modelBoxView'
import type { ModelTextureSet } from '@/lib/model3d/texture/modelTextureSets'
import type { Model3DResource } from '@/lib/model3d/types'
import { ModelTextureDocumentEditor } from './ModelTextureDocumentEditor'
import type { LinkedTexturePreview } from './ModelLinkedTextureEditor'

vi.mock('./ModelLinkedTextureEditor', () => ({
  ModelLinkedTextureEditor: ({ preview }: { preview: LinkedTexturePreview }) => {
    preview.draw({} as CanvasRenderingContext2D, 400, 300, preview.camera, undefined)
    return null
  },
}))

it('isolates the bound object in the linked material preview before a paint frame arrives', () => {
  const data = { ...modelDefaults('scene'), modeling: { version: 1 as const, objects: [newPrimitive('box', 'first'), newPrimitive('box', 'second')] } }
  const set: ModelTextureSet = {
    id: 'texture_second', assignment: { kind: 'primitive', objectId: 'second', slotId: 'base' },
    uvChannelId: 'uv_default', resolution: [32, 32], images: {},
  }
  const draw = vi.fn(), resource = { draw } as unknown as Model3DResource
  renderToStaticMarkup(<ModelTextureDocumentEditor onClose={vi.fn()} options={{
    name: 'Second', set, data, resource, lookup: () => undefined, camera: modelBoxCamera(data),
    assets: [], uvGuide: '', onApply: vi.fn(),
  }} />)
  expect(draw).toHaveBeenCalledWith({}, data, 400, 300, expect.any(Function), expect.objectContaining({
    showGrid: false, isolated: [{ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'second' }],
  }))
  expect(data.modeling?.objects).toHaveLength(2)
})
