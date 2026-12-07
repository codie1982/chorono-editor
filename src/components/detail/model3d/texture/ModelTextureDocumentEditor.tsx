'use client'

import { useMemo, useState } from 'react'
import type { ImageTextureBinding } from '@/components/imageEditor/ImageEditorWorkspace'
import { editImageDocument, imageId, newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { imageDocumentFromAsset } from '@/lib/asset/imageDocument/sceneAdapter'
import type { Asset } from '@/lib/asset/types'
import type { ModelResourceLookup, ModelSelection, ModelViewCamera } from '@/lib/model3d/inspection/types'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import { writeModelTextureSet, type ModelTextureSet } from '@/lib/model3d/texture/modelTextureSets'
import type { TextureFaceIdDomain } from '@/lib/model3d/texture/textureFaceIds'
import { ModelLinkedTextureEditor, type LinkedTexturePreview } from './ModelLinkedTextureEditor'

const previewAssetId = '__draft_base_color__'

interface TextureDocumentEditorOptions {
  name: string
  set: ModelTextureSet
  data: Model3DData
  resource: Model3DResource
  lookup: ModelResourceLookup
  camera: ModelViewCamera
  seed?: Asset
  assets: Asset[]
  uvGuide: string
  partialGuide?: boolean
  selection?: LinkedTexturePreview['selection']
  assertCurrent?: () => void
  onApply: ImageTextureBinding['onApply']
}

/** Project exact slot triangles in U-right and image Y-down coordinates. The
 * overlay clips at tile 1001 and is separate from exported paint pixels. */
export function textureDocumentUvGuide(domain?: TextureFaceIdDomain): string {
  return domain?.triangles.map(({ uv }) => (
    `${uv.map(([u, v], index) => `${index ? 'L' : 'M'}${u.toFixed(6)},${(1 - v).toFixed(6)}`).join('')}Z`
  )).join('') ?? ''
}

/** Start from the bound document, a project bitmap, or a neutral opaque image
 * that preserves the material color tint. Image Mode limits each axis to 2048. */
function openTextureDocument(name: string, resolution: readonly [number, number], seed: Asset | undefined, assets: Asset[]): ImageDocumentSnapshot {
  if (seed) return imageDocumentFromAsset(seed, assets)
  const scale = Math.min(1, 2048 / Math.max(...resolution))
  const [width, height] = resolution.map(value => Math.max(1, Math.round(value * scale)))
  const document = newImageDocument(width, height, `${name} · Base Color`.slice(0, 200))
  return {
    document: editImageDocument(document, { kind: 'operation', id: document.layers[0].id, frame: document.frames[0], mask: false,
      operation: { kind: 'fill', id: imageId(), mode: 'paint', color: '#ffffff', opacity: 1 } }),
    assets: [],
  }
}

/** Host the common image editor. Its composite stays view-local and replaces
 * only the captured slot in a detached model. Apply delegates one source CAS
 * to the owning model draft while the workspace still holds all image leases. */
export function ModelTextureDocumentEditor({ options, onClose }: { options: TextureDocumentEditorOptions; onClose(): void }) {
  const [initial] = useState(() => openTextureDocument(options.name, options.set.resolution, options.seed, options.assets))
  const { data, set, lookup, camera, resource } = options
  const draft = useMemo(() => writeModelTextureSet(data, set.assignment, {
    ...set, baseColorDocument: previewAssetId, baseColorAsset: undefined, baseColorFromGraph: undefined,
    reprojections: set.reprojections?.filter(record => record.port !== 'map'),
  }), [data, set])
  const assignment = set.assignment
  const isolated: readonly ModelSelection[] = assignment.kind === 'primitive'
    ? [{ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: assignment.objectId }]
    : [{ instanceId: assignment.instanceId, nodeId: assignment.nodeId }]
  const preview: LinkedTexturePreview = {
    label: 'Live Base Color model',
    details: options.name,
    camera,
    selection: options.selection,
    draw(context, width, height, camera, frame) {
      const imageForAsset = Object.assign(
        (id: string) => id === previewAssetId ? frame?.canvas : lookup.imageForAsset?.(id),
        { revision: (id: string) => id === previewAssetId ? frame?.revision : lookup.imageForAsset?.revision?.(id) },
      )
      const resources = Object.assign((id: string) => lookup(id), { imageForAsset })
      resource.draw(context, frame ? draft : data, width, height, resources, { camera, showGrid: false, isolated })
    },
  }
  return <ModelLinkedTextureEditor initial={initial} onClose={onClose} preview={preview} binding={{
    name: `${options.name} · Base Color`, uvGuide: options.uvGuide, partialGuide: options.partialGuide,
    assertCurrent: options.assertCurrent, onApply: options.onApply,
  }} />
}
