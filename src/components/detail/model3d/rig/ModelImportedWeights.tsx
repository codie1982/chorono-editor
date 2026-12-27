'use client'
import { useState } from 'react'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import type { ModelContentInstance, ModelInventory } from '@/lib/model3d/content/types'
import {
  vertexWeights,
  weightedMeshes,
  type WeightEdit,
} from '@/lib/model3d/modeling/organic/importedWeights'
import { ModelNumber } from '../ModelNumber'
import { detailButton } from '../../DetailWorkspaceShell'

type Props = {
  inventory: ModelInventory
  instance: ModelContentInstance
  disabled: boolean
  apply(edit: WeightEdit): void
}

/** The decoded vertex address remains independent of any UV corner splits.
 * A change of primitive resets the local range, active joint and locks. */
export function ModelImportedWeights(props: Props) {
  const { inventory } = props
  const [selected, select] = useState('')
  const meshes = weightedMeshes(inventory)
  const item = meshes.find((m) => m.nodeId + '.' + m.meshId === selected) ?? meshes[0]
  if (!item)
    return <p className="p-3 text-xs">Select a native mesh or an imported model with skin weights.</p>
  const key = item.nodeId + '.' + item.meshId
  return (
    <section aria-label="Imported skin" className="space-y-2 p-3 text-xs">
      <h3>Skin · {props.instance.name}</h3>
      <SelectControl
        className="w-full"
        aria-label="Skinned mesh"
        value={key}
        onChange={(e) => select(e.currentTarget.value)}
      >
        {meshes.map((m) => (
          <option key={m.nodeId + '.' + m.meshId} value={m.nodeId + '.' + m.meshId}>
            {inventory.nodes.find((n) => n.id === m.nodeId)?.name} · {m.meshId} · {m.vertexCount} vertices
          </option>
        ))}
      </SelectControl>
      <RangeWeights key={key} {...props} {...item} />
    </section>
  )
}

/** Show effective weights at the first source vertex, including edits.
 * Locks persist for subsequent actions in this panel on the same mesh. */
function RangeWeights({
  inventory,
  instance,
  disabled,
  apply,
  nodeId,
  meshId,
  vertexCount,
  joints,
}: Props & ReturnType<typeof weightedMeshes>[number]) {
  const [first, start] = useState(0),
    [last, end] = useState(0)
  const [boneId, choose] = useState(joints[0]),
    [weight, setWeight] = useState(1)
  const [locked, lock] = useState<string[]>([])
  const mesh = inventory.uvMeshes![nodeId].find((m) => m.id === meshId)!
  const label = (id: string) => (inventory.nodes.find((n) => n.id === id)?.name ?? 'Bone') + ' · ' + id
  const range = { first, last, nodeId, meshId }
  const rows = vertexWeights(instance, nodeId, mesh, first)
  const blocked =
    disabled ||
    instance.nodes[nodeId]?.frozen ||
    instance.nodes[nodeId]?.visible === false ||
    last - first >= 4096
  return (
    <>
      <p>Source vertex IDs · inclusive range</p>
      <ModelNumber
        label="First"
        integer
        min={0}
        max={vertexCount - 1}
        step={1}
        resetValue={0}
        value={first}
        onChange={(v) => {
          start(v)
          end(last === first ? v : Math.max(v, last))
        }}
      />
      <ModelNumber
        label="Last"
        integer
        min={first}
        max={vertexCount - 1}
        step={1}
        resetValue={first}
        value={last}
        onChange={end}
      />
      <h3>Vertex {first} · lock weights</h3>
      {Array.from(new Set([...rows.map((w) => w.boneId), ...locked])).map((id) => (
        <label key={id} className="flex items-center gap-2">
          <CheckboxControl
            checked={locked.includes(id)}
            onChange={(e) => lock(e.currentTarget.checked ? [...locked, id] : locked.filter((v) => v !== id))}
          />
          {label(id)} · {+((rows.find((r) => r.boneId === id)?.weight ?? 0) * 100).toFixed(3)}%
        </label>
      ))}
      <SelectControl
        className="w-full"
        aria-label="Active skin joint"
        value={boneId}
        onChange={(e) => choose(e.currentTarget.value)}
      >
        {joints.map((id) => (
          <option value={id} key={id}>
            {label(id)}
          </option>
        ))}
      </SelectControl>
      <ModelNumber
        label="Weight"
        min={0}
        max={1}
        step={0.01}
        resetValue={1}
        value={weight}
        onChange={setWeight}
      />
      {last - first >= 4096 && <p role="alert">Choose up to 4096 vertices.</p>}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className={detailButton}
          disabled={blocked || locked.includes(boneId)}
          onClick={() => apply({ ...range, kind: 'set_weights', boneId, weight, lockedBoneIds: locked })}
        >
          Apply to {last - first + 1}
        </button>
        <button
          type="button"
          className={detailButton}
          disabled={blocked || !instance.skinWeights?.[nodeId + '.' + meshId]}
          onClick={() => apply({ ...range, kind: 'reset_weights' })}
        >
          Restore range
        </button>
      </div>
      <p>Changes only this model. Restore uses original GLB weights, including locked joints.</p>
    </>
  )
}
