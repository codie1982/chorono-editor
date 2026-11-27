'use client'

import { useEffect, useRef, useState } from 'react'
import type { ModelContentInstance, ModelMaterial } from '@/lib/model3d/content/types'
import type { Model3DResource } from '@/lib/model3d/types'
import styles from '../ModelTaskWorkspace.module.css'

export const MODEL_TEXTURE_INPUTS = [
  ['map', 'Base color', 'srgb'], ['normalMap', 'Normal', 'linear'],
  ['roughnessMap', 'Roughness', 'linear'], ['metalnessMap', 'Metallic', 'linear'],
  ['aoMap', 'Occlusion', 'linear'], ['emissiveMap', 'Emission', 'srgb'],
] as const satisfies readonly (readonly [keyof ModelMaterial, string, string])[]

/** Show a decoded embedded image on a checkerboard. Drawing is synchronous
 * and the imported texture remains owned by the model resource. */
export function ModelTexturePreview({ resource, index }: { resource?: Model3DResource; index?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>()
  const name = index === undefined ? undefined : resource?.inventory?.textures[index]
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    context?.clearRect(0, 0, 512, 512)
    try { setDimensions(context && index !== undefined ? resource?.drawTexturePreview?.(context, index, 512, 512) : undefined) }
    catch { setDimensions(undefined) }
  }, [resource, index])
  return <section aria-label="Texture preview" className={styles.preview}>
    <div className={styles.previewBar}><strong>{name ?? 'Texture Preview'}</strong><span className={styles.muted}>2D image</span></div>
    <div className={styles.previewStage}>
      {name && <canvas ref={canvas} width={512} height={512} role="img" aria-label={`${name} preview`} hidden={!dimensions} />}
      {!dimensions && <p>{name ? 'Preview is unavailable for this image.' : 'Select a model with embedded textures.'}</p>}
    </div>
    {dimensions && <div className={styles.previewFooter}>{dimensions.width} × {dimensions.height} px</div>}
  </section>
}

/** Read the selected image's actual bindings across scene instances sharing its asset. */
export function ModelTextureInspector({ target, resource, index, instances, onSelect }: {
  target?: string; resource?: Model3DResource; index?: number; instances: readonly ModelContentInstance[]; onSelect(index: number): void
}) {
  const inventory = resource?.inventory
  const bindings = index === undefined ? [] : instances.flatMap(instance => Object.entries(instance.materials).flatMap(([id, material]) => {
    const inputs = MODEL_TEXTURE_INPUTS.filter(([field]) => material[field] === index).map(([, label]) => label)
    return inputs.length ? [{ instance: instance.name, id, inputs }] : []
  }))
  return <section aria-label="Texture inspector" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No model selected'}</h2><p>Embedded image sources</p></header>
    <div className={styles.section}><h3>Texture Asset</h3>
      {index === undefined ? <p className={styles.muted}>No embedded texture is available for this model.</p> : <>
        <label className={styles.field}>Image<select value={index} onChange={event => onSelect(Number(event.target.value))}>
          {inventory?.textures.map((name, value) => <option key={value} value={value}>{name}</option>)}
        </select></label>
        <dl className={styles.facts}><dt>Color space</dt><dd>{inventory?.textureColorSpaces[index] === 'srgb' ? 'sRGB' : 'Linear'}</dd>
          <dt>Material uses</dt><dd>{bindings.length}</dd></dl>
      </>}
    </div>
    {bindings.length > 0 && <div className={styles.section}><h3>Material Inputs</h3>
      <ul className={styles.list}>{bindings.map(({ instance, id, inputs }, i) => <li key={i}>
        {instance} / {id} <span className={styles.muted}>· {inputs.join(', ')}</span>
      </li>)}</ul>
    </div>}
  </section>
}
