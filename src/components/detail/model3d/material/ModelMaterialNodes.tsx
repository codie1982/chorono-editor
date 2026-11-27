'use client'

import { Fragment } from 'react'
import type { ModelMaterial } from '@/lib/model3d/content/types'
import { evaluateMaterialStack, type MaterialNode } from '@/lib/model3d/material/materialStack'
import { MODEL_TEXTURE_INPUTS } from '../texture/ModelTextureWorkspace'
import { ModelTextureInput, type ModelTextureInputSpec } from '../texture/ModelTextureInput'
import { ModelMaterialPanel } from '../ModelMaterialPanel'
import { ModelNumber } from '../ModelNumber'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

export type MaterialNodeView = 'nodes' | 'stack'
export type MaterialNodeSelection = { kind: 'base' } | { kind: 'image'; slot: ModelTextureInputSpec[0] } | { kind: 'layer'; id: string }
const nodeNames = { surface: 'Surface Layer', color: 'Color Layer', roughness: 'Roughness Layer', metalness: 'Metallic Layer' } as const
const noNodes: readonly MaterialNode[] = []

/** Edit a selected surface, image binding or layer in either view of the same material. */
export function ModelMaterialNodes({ target, view, onView, active, onSelect, disabled, onChange }: {
  target?: ModelMaterialTarget; view: MaterialNodeView; onView(view: MaterialNodeView): void
  active?: MaterialNodeSelection; onSelect(node?: MaterialNodeSelection): void; disabled?: boolean; onChange(patch: Partial<ModelMaterial>): void
}) {
  const stack = target?.surface.stack ?? noNodes
  const index = active?.kind === 'layer' ? stack.findIndex(node => node.id === active.id) : -1
  const selected = stack[index]
  const output = target && evaluateMaterialStack(target.surface)
  /** Rewire the selected stage to the adjacent position without changing its identity. */
  const move = (offset: number) => {
    const next = [...stack], position = index + offset
    if (!selected || position < 0 || position >= stack.length) return
    next[index] = next[position]; next[position] = selected; onChange({ stack: next })
  }
  /** Update only editable parameters, preserving the node's type and identity. */
  const changeNode = (values: { enabled?: boolean; mix?: number; color?: string; roughness?: number; metalness?: number }) =>
    onChange({ stack: stack.map(node => node.id === selected?.id ? { ...node, ...values } : node) })
  const chooseNode = (node: MaterialNode, index: number) => <button type="button" className={styles.nodeButton}
    aria-pressed={selected?.id === node.id} data-enabled={node.enabled} onClick={() => onSelect({ kind: 'layer', id: node.id })}>
    <strong>{nodeNames[node.kind]}</strong>
    <span>{index + 1} · {node.enabled ? `${Math.round(node.mix * 100)}% mix` : 'Bypassed'}</span>
  </button>
  const connectedInputs = target ? MODEL_TEXTURE_INPUTS.flatMap(input => {
    const [field] = input
    const index = target.surface[field] ?? -1, image = target.textures?.names[index]
    return image ? [{ input, image }] : []
  }) : []
  const selectedInput = active?.kind === 'image' ? connectedInputs.find(({ input }) => input[0] === active.slot)?.input : undefined
  const base = target && <SurfaceCard title="Base Surface" surface={target.surface} pressed={active?.kind === 'base'} onSelect={() => onSelect({ kind: 'base' })} />
  const imageNodes = connectedInputs.map(({ input: [field, label], image }) => <button key={field} type="button" className={styles.nodeButton}
    aria-pressed={selectedInput?.[0] === field} onClick={() => onSelect({ kind: 'image', slot: field })}>
    <strong>Image Texture</strong>
    <span title={image}>{label} · {image}</span>
  </button>)
  return <section aria-label="Material graph" className={styles.panel}>
    <header className={styles.bar}>
      <div role="group" aria-label="Material graph view" className={styles.tabs}>
        <button type="button" aria-pressed={view === 'nodes'} onClick={() => onView('nodes')}>Node Editor</button>
        <button type="button" aria-pressed={view === 'stack'} onClick={() => onView('stack')}>Stack</button>
      </div>
      {target && <span className={styles.target} title={target.title}>{target.title}</span>}
    </header>
    {target && output ? <div className={styles.body}>
      {view === 'nodes' ? <div className={styles.graph} role="region" aria-label="Node connections" tabIndex={0}>
        <div className={styles.chain}>
          {imageNodes.length > 0 && <><div className={styles.textureNodes}>{imageNodes}</div><Connector /></>}
          {base}
          {stack.map((node, i) => <Fragment key={node.id}><Connector bypassed={!node.enabled} />{chooseNode(node, i)}</Fragment>)}
          <Connector /><SurfaceCard title="Material Output" surface={output} />
        </div>
      </div> : <ol className={styles.stack} aria-label="Material stack">
        {imageNodes.map((node, i) => <li key={connectedInputs[i].input[0]}>{node}</li>)}
        <li>{base}</li>
        {stack.map((node, i) => <li key={node.id}>{chooseNode(node, i)}</li>)}
        <li><SurfaceCard title="Material Output" surface={output} /></li>
      </ol>}
      <aside aria-label="Material node settings" className={styles.settings}>
        {active?.kind === 'base' ? <fieldset disabled={disabled}>
          <ModelMaterialPanel title="Base Surface" surface={target.surface} textures={target.textures} keyRoot={target.keyRoot} onChange={onChange} />
        </fieldset> : selectedInput && target.textures ? <fieldset disabled={disabled}>
          <legend>Image Texture</legend>
          <ModelTextureInput input={selectedInput} textures={target.textures} value={target.surface[selectedInput[0]] ?? -1}
            onChange={texture => onChange({ [selectedInput[0]]: texture })} />
          <div className={styles.actions}><button type="button" onClick={() => {
            onChange({ [selectedInput[0]]: -1 }); onSelect(undefined)
          }}>Disconnect image</button></div>
        </fieldset> : selected ? <fieldset disabled={disabled}>
          <legend>{nodeNames[selected.kind]}</legend>
          <label className={styles.enabled}><input type="checkbox" checked={selected.enabled} onChange={event => changeNode({ enabled: event.target.checked })} />Enabled</label>
          <ModelNumber label="Mix (%)" min={0} max={100} step={1} value={selected.mix * 100} onChange={mix => changeNode({ mix: mix / 100 })} />
          {'color' in selected && <label className={styles.color}>Layer color<input type="color" value={selected.color} onChange={event => changeNode({ color: event.target.value })} /></label>}
          {'roughness' in selected && <ModelNumber label="Layer roughness" min={0} max={1} step={.05} value={selected.roughness} onChange={roughness => changeNode({ roughness })} />}
          {'metalness' in selected && <ModelNumber label="Layer metallic" min={0} max={1} step={.05} value={selected.metalness} onChange={metalness => changeNode({ metalness })} />}
          <div className={styles.actions}>
            <button type="button" disabled={index === 0} onClick={() => move(-1)}>Move earlier</button>
            <button type="button" disabled={index === stack.length - 1} onClick={() => move(1)}>Move later</button>
            <button type="button" onClick={() => { onChange({ stack: stack.filter(node => node.id !== selected.id) }); onSelect(undefined) }}>Remove node</button>
          </div>
        </fieldset> : <p>Select a node to edit its settings.</p>}
      </aside>
    </div> : <p className={styles.empty}>Select an editable PBR material in Material Slots.</p>}
  </section>
}

/** Display the material factors at the base and at the end of evaluation. */
function SurfaceCard({ title, surface, pressed, onSelect }: {
  title: string; surface: Pick<ModelMaterialTarget['surface'], 'color' | 'roughness' | 'metalness'>; pressed?: boolean; onSelect?(): void
}) {
  const values = <>
    <strong>{title}</strong>
    <span><i aria-hidden="true" style={{ backgroundColor: surface.color }} />{surface.color}</span>
    <span>Roughness {Number(surface.roughness.toFixed(3))} · Metallic {Number(surface.metalness.toFixed(3))}</span>
  </>
  return onSelect ? <button type="button" className={styles.surface} aria-pressed={pressed} onClick={onSelect}>{values}</button>
    : <div className={styles.surface}>{values}</div>
}

/** A socket link for one stage in the same ordering shown by Stack. */
function Connector({ bypassed }: { bypassed?: boolean }) {
  return <svg aria-hidden="true" className={styles.connector} viewBox="0 0 32 16">
    <path d="M4 8H28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={bypassed ? '3 3' : undefined} />
    <circle cx="4" cy="8" r="3" fill="currentColor" /><circle cx="28" cy="8" r="3" fill="currentColor" />
  </svg>
}
