'use client'

import type { Asset } from '@/lib/asset/types'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import { explicitModelBaseColorImage, modelTextureInputImage, withModelBaseColorImage, type ModelTextureSet } from '@/lib/model3d/texture/modelTextureSets'
import { BASE_UV_TILE } from '@/lib/model3d/uv/uvTiles'
import type { ModelUvChannel } from '@/lib/model3d/uv/modelUvChannels'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Author source links on the selected slot. Color/data semantics follow
 * the existing PBR socket contract. Each link borrows a project image ID. */
export function ModelTextureSetControls({ assignment, assignments, channels, set, images, port, tile, showingSet, disabled,
  onAssignment, onPort, onCreate, onUpdate, onRemove, onEditTexture }: {
  assignment?: string
  assignments: readonly { id: string; name: string }[]
  channels: readonly ModelUvChannel[]
  set?: ModelTextureSet
  images: readonly Asset[]
  port: MaterialTexturePortId
  tile: number
  showingSet: boolean
  disabled: boolean
  onAssignment(id: string): void
  onPort(port: MaterialTexturePortId): void
  onCreate(): void
  onUpdate(set: ModelTextureSet): void
  onRemove(): void
  onEditTexture?: () => void
}) {
  const input = MODEL_TEXTURE_INPUTS.find(([id]) => id === port)!
  return <section className={styles.section} aria-label="Texture Set">
    <h3>Texture Set</h3>
    {assignments.length > 0 && <label className={styles.field}>Texture set assignment
      <select value={assignment ?? ''} disabled={disabled} onChange={event => onAssignment(event.target.value)}>
        {assignments.map(slot => <option key={slot.id} value={slot.id}>{slot.name}</option>)}
      </select>
    </label>}
    {channels.length === 0 ? <p className={styles.muted}>Select a material assignment on a mesh with UVs.</p>
      : !set ? <button type="button" className={styles.listButton} disabled={disabled} onClick={onCreate}>Create Texture Set</button>
        : <>
          <label className={styles.field}>Texture set UV channel
            <select value={set.uvChannelId} disabled={disabled} onChange={event => onUpdate({ ...set, uvChannelId: event.target.value })}>
              {channels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}
            </select>
          </label>
          <label className={styles.field}>Texture set channel
            <select value={port} onChange={event => onPort(event.target.value as MaterialTexturePortId)}>
              {MODEL_TEXTURE_INPUTS.map(([id, label, space]) =>
                <option key={id} value={id}>{label} · {space === 'srgb' ? 'sRGB' : 'Linear'}</option>)}
            </select>
          </label>
          <div role="group" aria-label="Texture Set resolution" className={styles.textureResolution}>
            <ModelNumber label="Texture set width" value={set.resolution[0]} min={1} max={32768} step={1} layout="column" disabled={disabled}
              onChange={value => onUpdate({ ...set, resolution: [Math.round(value), set.resolution[1]] })} />
            <ModelNumber label="Texture set height" value={set.resolution[1]} min={1} max={32768} step={1} layout="column" disabled={disabled}
              onChange={value => onUpdate({ ...set, resolution: [set.resolution[0], Math.round(value)] })} />
          </div>
          {tile === BASE_UV_TILE && <label className={styles.field}>{input[1]} source
            <select value={modelTextureInputImage(set, port) ?? ''} disabled={disabled} onChange={event => {
              const next = event.target.value, linked = { ...set.images }
              const image = images.find(image => image.id === next)
              if (port === 'map' && (explicitModelBaseColorImage(set) || image?.editableImage)) {
                onUpdate(withModelBaseColorImage(set, image))
              } else {
                if (next) linked[port] = next
                else delete linked[port]
                onUpdate({ ...set, images: linked })
              }
              onPort(port)
            }}>
              <option value="">Choose project image</option>
              {images.filter(image => port !== 'map' || !image.editableImage || image.editableImage.frames.length === 1).map(image => <option key={image.id} value={image.id}>{image.name}</option>)}
            </select>
          </label>}
          {port === 'map' && tile === BASE_UV_TILE && <button type="button" className={styles.listButton}
            disabled={disabled || !onEditTexture} onClick={onEditTexture}>Edit Texture</button>}
          {tile === BASE_UV_TILE && !images.length && <p className={styles.muted}>Add an image to the project’s Textures folder to link it here.</p>}
          <div className={styles.uvActions}>
            {!showingSet && <button type="button" className={styles.listButton} onClick={() => onPort(port)}>Preview Texture Set</button>}
            <button type="button" className={styles.listButton} disabled={disabled} onClick={onRemove}>Remove Texture Set</button>
          </div>
        </>}
  </section>
}
