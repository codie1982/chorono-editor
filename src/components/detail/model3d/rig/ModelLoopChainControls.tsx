'use client'

import { NATIVE_LOOP_JOINTS } from '@/lib/model3d/modeling/organic/nativeLoopChain'
import type { useNativeLoopChain } from './useNativeLoopChain'
import styles from '../ModelTaskWorkspace.module.css'

/** Provide ordered capture slots and a keyboard-accessible list of the same
 * loops that can be picked in the viewport. The last selection stays a draft. */
export function ModelLoopChainControls({ tool, imported = false }: { tool: ReturnType<typeof useNativeLoopChain>; imported?: boolean }) {
  const { draft, preview, options } = tool
  const issue = draft?.issue ?? preview?.issue
  return <section className={styles.rigTool} aria-label="Bone chain from edge loops">
    <h3 className="font-semibold">Bone Chain</h3>
    {!draft ? <>
      <button type="button" className={styles.rigToolButton} disabled={tool.blocked || !!tool.unavailable} onClick={tool.start}>Chain from Loops</button>
      {tool.unavailable && <p className="text-slate-300">{tool.unavailable}</p>}
    </> : <>
      {imported && <p className="text-slate-300">Choose GLB bind-mesh loops from shoulder to wrist.</p>}
      <div className={styles.rigLoopSlots} aria-label="Joint loops">
        {NATIVE_LOOP_JOINTS.map(joint => <button key={joint} type="button" className={styles.rigToolButton}
          aria-pressed={draft.joint === joint} aria-label={`${joint} loop${draft.loops[joint] ? ' selected' : ''}`}
          onClick={() => tool.activate(joint)}>
          {joint}<small>{draft.loops[joint] ? 'Set' : 'Pick'}</small>
        </button>)}
      </div>
      {draft.joint ? <label className="block">{draft.joint} loop
        <select aria-label={`Choose ${draft.joint.toLowerCase()} loop`} className={styles.rigToolSelect} value={draft.loops[draft.joint]?.edgeIds[0] ?? ''}
          onChange={e => tool.choose(options.find(loop => loop.edgeIds[0] === e.target.value))}>
          <option value="" disabled>Pick in the viewport or choose here</option>
          {options.map((loop, i) => <option key={loop.edgeIds[0]} value={loop.edgeIds[0]}>
            {i + 1}. {(['x', 'y', 'z'] as const).map(axis => loop.center[axis].toFixed(3)).join(', ')} {imported ? 'glTF units' : 'm'}
          </option>)}
        </select>
      </label> : preview?.source && <p role="status">Upper Arm and Forearm ready to add.</p>}
      {issue && <p role="alert" className="text-amber-200">{issue}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={styles.rigToolButton} data-primary disabled={tool.blocked || !preview?.source} onClick={tool.commit}>Add Bone Chain</button>
        <button type="button" className={styles.rigToolButton} onClick={tool.cancel}>Cancel</button>
      </div>
    </>}
  </section>
}
