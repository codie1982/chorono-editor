'use client'

import { Fragment, useState } from 'react'
import { evaluateMaterialStack, MAX_MATERIAL_NODES, type MaterialNode } from '@/lib/model3d/material/materialStack'
import { MODEL_TEXTURE_INPUTS } from '../texture/ModelTextureWorkspace'
import { ModelNumber } from '../ModelNumber'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

export type MaterialNodeView = 'nodes' | 'stack'
const nodeNames = { surface: 'Surface Layer', color: 'Color Layer', roughness: 'Roughness Layer', metalness: 'Metallic Layer' } as const
const nodeKinds = ['surface', 'color', 'roughness', 'metalness'] as const
const noNodes: readonly MaterialNode[] = []

/** Two views of one source stack. Adding, ordering and bypassing a layer
 * reconnects the sequence and commits exactly one material edit. */
export function ModelMaterialNodes({ target, view, onView, active, onSelect, disabled, onChange }: {
  target?: ModelMaterialTarget; view: MaterialNodeView; onView(view: MaterialNodeView): void
  active?: string; onSelect(id?: string): void; disabled?: boolean; onChange(stack: readonly MaterialNode[]): void
}) {
  const [kind, setKind] = useState<MaterialNode['kind']>('surface')
  const stack = target?.surface.stack ?? noNodes
  const index = stack.findIndex(node => node.id === active), selected = stack[index]
  const output = target && evaluateMaterialStack(target.surface)
  /** Add a visible layer seeded from current output factors with a neutral mix. */
  const add = () => {
    if (!output || stack.length >= MAX_MATERIAL_NODES) return
    const common = { id: `node_${crypto.randomUUID().replaceAll('-', '')}`, enabled: true, mix: .5 }
    const { color, roughness, metalness } = output
    const node: MaterialNode = kind === 'surface' ? { ...common, kind, color, roughness, metalness }
      : kind === 'color' ? { ...common, kind, color } : kind === 'roughness' ? { ...common, kind, roughness } : { ...common, kind, metalness }
    onChange([...stack, node]); onSelect(node.id)
  }
  /** Rewire the selected stage to the adjacent position without changing its identity. */
  const move = (offset: number) => {
    const next = [...stack], position = index + offset
    if (!selected || position < 0 || position >= stack.length) return
    next[index] = next[position]; next[position] = selected; onChange(next)
  }
  /** Update only editable parameters, preserving the node's type and identity. */
  const changeNode = (values: { enabled?: boolean; mix?: number; color?: string; roughness?: number; metalness?: number }) =>
    onChange(stack.map(node => node.id === active ? { ...node, ...values } : node))
  const chooseNode = (node: MaterialNode, index: number) => <button type="button" className={styles.nodeButton}
    aria-pressed={selected?.id === node.id} data-enabled={node.enabled} onClick={() => onSelect(node.id)}>
    <strong>{nodeNames[node.kind]}</strong>
    <span>{index + 1} · {node.enabled ? `${Math.round(node.mix * 100)}% mix` : 'Bypassed'}</span>
  </button>
  const connectedInputs = target ? MODEL_TEXTURE_INPUTS.flatMap(([field, name]) => {
    const index = target.surface[field] ?? -1, image = target.textures?.names[index]
    return image ? [{ name, image }] : []
  }) : []
  return <section aria-label="Material graph" className={styles.panel}>
    <header className={styles.bar}>
      <div role="group" aria-label="Material graph view" className={styles.tabs}>
        <button type="button" aria-pressed={view === 'nodes'} onClick={() => onView('nodes')}>Node Editor</button>
        <button type="button" aria-pressed={view === 'stack'} onClick={() => onView('stack')}>Stack</button>
      </div>
      {target && <span className={styles.target} title={target.title}>{target.title}</span>}
      <fieldset className={styles.add} disabled={!target || disabled || stack.length >= MAX_MATERIAL_NODES}>
        <select aria-label="Node type" value={kind} onChange={event => {
          const next = nodeKinds.find(nodeKind => nodeKind === event.target.value)
          if (next) setKind(next)
        }}>{nodeKinds.map(value => <option key={value} value={value}>{nodeNames[value]}</option>)}</select>
        <button type="button" onClick={add}>Add node</button>
      </fieldset>
    </header>
    {target && output ? <div className={styles.body}>
      {view === 'nodes' ? <div className={styles.graph} role="region" aria-label="Node connections" tabIndex={0}>
        <div className={styles.chain}>
          {connectedInputs.length > 0 && <><div className={styles.inputs}>
            <strong>Texture Inputs</strong>{connectedInputs.map(({ name, image }) => <span key={name} title={image}>{name} · {image}</span>)}
          </div><Connector /></>}
          <SurfaceCard title="Base Surface" surface={target.surface} />
          {stack.map((node, i) => <Fragment key={node.id}><Connector bypassed={!node.enabled} />{chooseNode(node, i)}</Fragment>)}
          <Connector /><SurfaceCard title="Material Output" surface={output} />
        </div>
      </div> : <ol className={styles.stack} aria-label="Material stack">
        <li><SurfaceCard title="Base Surface" surface={target.surface} /></li>
        {stack.map((node, i) => <li key={node.id}>{chooseNode(node, i)}</li>)}
        <li><SurfaceCard title="Material Output" surface={output} /></li>
      </ol>}
      <aside aria-label="Material node settings" className={styles.settings}>
        {selected ? <fieldset disabled={disabled}>
          <legend>{nodeNames[selected.kind]}</legend>
          <label className={styles.enabled}><input type="checkbox" checked={selected.enabled} onChange={event => changeNode({ enabled: event.target.checked })} />Enabled</label>
          <ModelNumber label="Mix (%)" min={0} max={100} step={1} value={selected.mix * 100} onChange={mix => changeNode({ mix: mix / 100 })} />
          {'color' in selected && <label className={styles.color}>Layer color<input type="color" value={selected.color} onChange={event => changeNode({ color: event.target.value })} /></label>}
          {'roughness' in selected && <ModelNumber label="Layer roughness" min={0} max={1} step={.05} value={selected.roughness} onChange={roughness => changeNode({ roughness })} />}
          {'metalness' in selected && <ModelNumber label="Layer metallic" min={0} max={1} step={.05} value={selected.metalness} onChange={metalness => changeNode({ metalness })} />}
          <div className={styles.actions}>
            <button type="button" disabled={index === 0} onClick={() => move(-1)}>Move earlier</button>
            <button type="button" disabled={index === stack.length - 1} onClick={() => move(1)}>Move later</button>
            <button type="button" onClick={() => { onChange(stack.filter(node => node.id !== active)); onSelect(undefined) }}>Remove node</button>
          </div>
        </fieldset> : <p>{stack.length ? 'Select a node to change its settings.' : 'Add a layer to mix color, roughness or metallic into the base surface.'}</p>}
      </aside>
    </div> : <p className={styles.empty}>Select an editable PBR material in Material Slots.</p>}
  </section>
}

/** Display the material factors at the base and at the end of evaluation. */
function SurfaceCard({ title, surface }: { title: string; surface: Pick<ModelMaterialTarget['surface'], 'color' | 'roughness' | 'metalness'> }) {
  return <div className={styles.surface}>
    <strong>{title}</strong>
    <span><i aria-hidden="true" style={{ backgroundColor: surface.color }} />{surface.color}</span>
    <span>Roughness {Number(surface.roughness.toFixed(3))} · Metallic {Number(surface.metalness.toFixed(3))}</span>
  </div>
}

/** A socket link for one stage in the same ordering shown by Stack. */
function Connector({ bypassed }: { bypassed?: boolean }) {
  return <svg aria-hidden="true" className={styles.connector} viewBox="0 0 32 16">
    <path d="M4 8H28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={bypassed ? '3 3' : undefined} />
    <circle cx="4" cy="8" r="3" fill="currentColor" /><circle cx="28" cy="8" r="3" fill="currentColor" />
  </svg>
}
