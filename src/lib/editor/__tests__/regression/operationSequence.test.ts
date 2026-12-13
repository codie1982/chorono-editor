import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../../defaults'
import { makeAddLayerCmd, makeDeleteLayerCmd, makeDuplicateLayerCmd, makeUpdateLayerCmd } from '../../commands-layer'
import { initHistory, pushHistory, redoHistory, undoHistory } from '../../history'
import { makeSessionProject, readSessionProject } from '../../session/SessionProject'

/** Use integer positions and a snapshot list independent of command execution.
 * Verify every prefix. A failure prints the first failing prefix for this seed.
 * Each trace stays below the editor's history limit of 50 committed changes. */
function checkTrace(seed: number) {
  let state = seed
  const random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 32
  const operations = ['move', 'add', 'delete', 'duplicate', 'cancel', 'undo', 'redo', 'reopen']
  const untouched = { ...newRectLayer(), id: 'untouched' }
  const original = structuredClone(untouched)
  let history = initHistory({ ...emptyScene(), layers: [untouched] })
  const snapshots: Record<string, number>[] = [{}]
  let index = 0
  const trace = []
  for (let step = 0; step < 40; step++) {
    const current = snapshots[index]
    const ids = Object.keys(current)
    const selected = ids[Math.floor(random() * ids.length)]
    const action = operations[Math.floor(random() * operations.length)]
    const op = !selected && ['move','delete','duplicate','cancel'].includes(action) ? 'add' : action
    const id = 'rect' + step
    const x = Math.floor(random() * 1024) - 512
    trace.push([op, selected, x])
    try {
      if (op === 'undo') {
        history = undoHistory(history)
        index = Math.max(0, index - 1)
      } else if (op === 'redo') {
        history = redoHistory(history)
        index = Math.min(snapshots.length - 1, index + 1)
      } else if (op === 'reopen') {
        const loaded = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(history, 'regression'))))
        expect(loaded.droppedSteps).toBe(0)
        history = loaded.history
      } else {
        const layer = history.present.layers.find(item => item.id === selected)!
        const base = newRectLayer()
        const next = { ...current }
        let cmd
        if (op === 'add') {
          cmd = makeAddLayerCmd({ ...base, id, transform: { ...base.transform, x } })
          next[id] = x
        } else if (op === 'duplicate') {
          cmd = makeDuplicateLayerCmd(layer, { ...structuredClone(layer), id })
          next[id] = current[selected]
        } else if (op === 'delete') {
          cmd = makeDeleteLayerCmd(layer)
          delete next[selected]
        } else {
          cmd = makeUpdateLayerCmd(selected, { transform: { ...layer.transform, x } }, layer)
          next[selected] = x
        }
        const preview = cmd.execute(history.present)
        if (op === 'cancel') {
          expect(cmd.undo(preview)).toEqual(history.present)
        } else {
          history = pushHistory(history, preview)
          snapshots.splice(++index, Infinity, next)
        }
      }
      const [first, ...layers] = history.present.layers
      expect(first).toEqual(original)
      expect(layers.map(item => [item.id, item.transform.x])).toEqual(Object.entries(snapshots[index]))
      expect(history.past).toHaveLength(index)
      expect(history.future).toHaveLength(snapshots.length - 1 - index)
    } catch (cause) {
      throw new Error('Seed ' + seed + ', first failing prefix ' + JSON.stringify(trace), { cause })
    }
  }
}

it('preserves unrelated layers, positions and history through 1,000 mixed deterministic steps', () => {
  for (let seed = 6300; seed < 6325; seed++) checkTrace(seed)
})
