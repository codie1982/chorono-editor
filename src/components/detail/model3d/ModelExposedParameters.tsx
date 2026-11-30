'use client'

import { useState } from 'react'
import { MODEL_CONTENT_PATHS } from '@/lib/model3d/animation/modelChannels'
import { modelTrackPresentation } from '@/lib/model3d/animation/modelTrackPresentation'
import { modelContentPaths } from '@/lib/model3d/content/modelContent'
import type { ModelContent, ModelNodeInfo, ModelParameter } from '@/lib/model3d/content/types'
import { isModelRigWireSource } from '@/lib/model3d/rig/modelRigWires'
import type { Model3DData } from '@/lib/model3d/types'
import { readPropertyPath } from '@/lib/scene/properties/readPropertyPath'
import { ModelNumber } from './ModelNumber'
import { detailButton } from '../DetailWorkspaceShell'
import styles from './ModelTaskWorkspace.module.css'

/** Author the existing exposed-input contract, optionally scoped to one rig joint.
 * Inputs drive typed model channels and use the owning detail draft's Undo. */
export function ModelExposedParameters({ data, targetPrefix, eligibleTargets, wireNodes, onChange }: {
  data: Model3DData; targetPrefix?: string; eligibleTargets?: ReadonlySet<string>; wireNodes?: readonly ModelNodeInfo[]; onChange(next: Model3DData): void
}) {
  const [chosen, setChosen] = useState('')
  const parameters = data.content?.parameters
  if (!parameters) return null
  const content = data.content!
  const scoped = (path: string) => !targetPrefix || path.startsWith(targetPrefix)
  const used = new Set(Object.values(parameters).map(param => param.target))
  const paths = modelContentPaths(content)
  const options = [...MODEL_CONTENT_PATHS, ...paths].filter(path => scoped(path) && !used.has(path)
    && (!eligibleTargets || eligibleTargets.has(path)))
  const target = options.includes(chosen) ? chosen : ''
  const targets = Object.entries(parameters).filter(([, param]) => scoped(param.target))
  const bones = new Map(wireNodes?.filter(node => node.kind === 'Bone').map(node => [node.id, node.name]))
  /** Apply one validated parameter edit without replacing the owning model. */
  const change = (edit: (params: ModelContent['parameters']) => void) => {
    const next = structuredClone(data); edit(next.content!.parameters); onChange(next)
  }
  /** Use the shared 3D channel labels for a scoped bone input. */
  const label = (path: string) => {
    if (!targetPrefix) return path.replace('model3d.content.', '')
    const { section, label } = modelTrackPresentation(data, path)
    return section === label ? label : `${section} ${label}`
  }
  /** Expose the authored channel value on a new stable input. */
  const add = () => {
    const value = readPropertyPath({ model3d: data }, target)
    if (typeof value !== 'number' && typeof value !== 'boolean') return
    const type = typeof value === 'number' ? 'number' : 'boolean'
    let min = 0
    if (typeof value === 'number') {
      if (targetPrefix) min = /\.scale(\.[xyz])?$/.test(target) ? .001 : -1000
      else if (value < 0) min = -1000
    }
    const param: ModelParameter = { name: targetPrefix ? label(target) : target.split('.').slice(-2).join(' '), type, value, min, max: 1000, target }
    change(params => { params[`p_${crypto.randomUUID().replaceAll('-', '')}`] = param })
    setChosen('')
  }
  return <div className={styles.panel}>
    <label className={styles.field}>{targetPrefix ? 'Joint channel' : 'Content channel'}
      <select aria-label={targetPrefix ? 'Joint channel' : 'Expose content channel'} value={target} onChange={event => setChosen(event.target.value)}>
        <option value="">Choose a channel</option>{options.map(path => <option key={path} value={path}>{label(path)}</option>)}
      </select>
    </label>
    <button type="button" className={detailButton} disabled={!target || Object.keys(parameters).length >= 32} onClick={add}>Expose input</button>
    {targets.map(([key, param]) => <div key={key} className={styles.section}>
      <label className={styles.field}>Input name<input aria-label={targetPrefix ? `Input name for ${label(param.target)}` : `Parameter ${key} name`}
        key={param.name} defaultValue={param.name} maxLength={80}
        onBlur={event => { const name = event.target.value.trim(); if (name && name !== param.name) change(next => { next[key].name = name }) }} /></label>
      <p className={styles.muted}>Drives {label(param.target)}</p>
      {param.type === 'number' ? <>
        {wireNodes && <label className={styles.field}>Wire source<select aria-label={`Wire source for ${label(param.target)}`} value={param.wire?.source ?? ''}
          onChange={event => {
            const source = event.target.value
            change(next => { if (source) next[key].wire = { multiplier: 1, offset: 0, ...param.wire, source }; else delete next[key].wire })
          }}>
          <option value="">Manual input</option>{paths.filter(path => bones.has(path.split('.')[5]) && isModelRigWireSource(content, path, param.target))
            .map(path => <option key={path} value={path}>{bones.get(path.split('.')[5])} · {label(path)}</option>)}
        </select></label>}
        {param.wire ? <>
          <ModelNumber label="Wire multiplier" value={param.wire.multiplier} min={-1000} max={1000} step={.05}
            onChange={value => change(next => { next[key].wire!.multiplier = value })} />
          <ModelNumber label="Wire offset" value={param.wire.offset} min={-1e6} max={1e6} step={.05}
            onChange={value => change(next => { next[key].wire!.offset = value })} />
        </> : <ModelNumber label={`${param.name} value`} value={Number(param.value)} min={param.min} max={param.max} onChange={value => change(next => { next[key].value = value })} />}
        {(['min', 'max'] as const).map(field => <ModelNumber key={field} label={`${param.name} ${field}`} value={param[field]}
          onChange={value => change(next => { next[key][field] = value })} />)}
      </> : <label className="flex gap-2"><input type="checkbox" checked={param.value === true}
        onChange={event => change(next => { next[key].value = event.target.checked })} />{param.name}</label>}
      <button type="button" className={detailButton} onClick={() => change(next => { delete next[key] })}>Remove input</button>
    </div>)}
    <p className={styles.muted}>{wireNodes ? 'A wired value uses the source × multiplier + offset within the input limits.'
      : 'Exposed inputs are available to Wire and expressions in Properties after Apply.'}</p>
  </div>
}
