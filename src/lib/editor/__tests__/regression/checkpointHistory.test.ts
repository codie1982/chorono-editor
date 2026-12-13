import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../../defaults'
import { initHistory, pushHistory, undoHistory, redoHistory } from '../../history'
import { makeSessionProject, readSessionProject } from '../../session/SessionProject'
import { IndexedDbSessionStore } from '../../persistence/recovery/IndexedDbSessionStore'
import { decodeCheckpoint, writeSessionJournal, JOURNAL_PREFIX } from '../../persistence/recovery/SessionCheckpoint'
import { restoreSessionCheckpoint } from '../../persistence/recovery/SessionCheckpointIO'

const metadata = { id: 'slot', version: 1 as const, sequence: 1, savedAt: 1 }
const source = { ...emptyScene(), layers: [newRectLayer()] }
const record = { ...metadata, json: JSON.stringify(source), assetUrls: [] }

it.each(Object.entries({
  version: { version: 0 }, workspace: { version: 3 }, missingId: { id: undefined }, oversizedId: { id: 's'.repeat(221) },
  zero: { sequence: 0 }, fractional: { sequence: 1.5 }, overflow: { sequence: Number.MAX_SAFE_INTEGER + 1 },
  timestamp: { savedAt: Infinity }, object: { json: source }, mediaTable: { assetUrls: {} },
  external: { assetUrls: ['https://example.invalid'] }, assetBudget: { assetUrls: Array(501).fill('blob:x') },
}))('rejects invalid checkpoint metadata before restore: %s', (_, invalid) => {
  expect(decodeCheckpoint({ ...record, ...invalid })).toBeNull()
})

it.each(Object.entries({
  version: { version: 2 }, nodes: { nodes: false }, past: { past: null }, future: { future: 'x' },
  budget: { future: Array(51).fill(0) }, dictionary: { strings: [1] }, reference: { past: [[1, 0]] },
  baseString: { future: [[2, 99999]] }, missingString: { past: [[3, 0]] }, unknownTag: { past: [[4, 0]] },
}))('recovers intact source but warns about a broken history %s', async (_, invalid) => {
  const history = { version: 1, nodes: [], past: [], future: [], ...invalid }
  const checkpoint = decodeCheckpoint({ ...record, version: 2, history })!
  const result = await restoreSessionCheckpoint(checkpoint, new IndexedDbSessionStore(undefined))
  try {
    expect(result.warning).toMatch(/History could not be restored/)
    expect(result.history).toEqual(initHistory(JSON.parse(record.json)))
    expect(checkpoint.json).toBe(record.json)
  } finally { result.release() }
})

const sequences = [
  ['initial undo', 'U', '0'], ['initial redo', 'R', '0'], ['cancel last', '1U', '0'],
  ['redo restored', '1UR', '1'], ['undo twice', '12UU', '0'], ['redo partial', '12UUR', '1'],
  ['redo all', '12UURR', '2'], ['branch clears future', '12U3R', '3'], ['undo new branch', '12U3U', '1'],
  ['skip past end', '1UURR', '1'], ['several snapshots', '1234UU', '2'], ['restored later edit', '12UUR3UR', '3'],
  ['repeat selection', '1URUR', '1'], ['discard two undone steps', '123UU4U', '1'],
  ['undo after redo', '123UURU', '1'], ['earliest edit', '1234UUUUU', '0'],
  ['restore divergent future', '123UU45UUR', '4'], ['discard entire history branch', '123UUU4R', '4'],
]

it.each(sequences)('restores the journal after %s', async (_, actions, expected) => {
  const frame = (id: string) => ({ ...source, composition: { ...source.composition, id } })
  let state = initHistory(frame('0'))
  for (const action of actions) {
    state = action === 'U' ? undoHistory(state) : action === 'R' ? redoHistory(state) : pushHistory(state, frame(action))
  }
  expect(state.present.composition.id).toBe(expected)
  const values = new Map<string, string>()
  expect(writeSessionJournal({ setItem: (key, value) => { values.set(key, value) } }, metadata, state.present, state)).toBe(true)
  const decoded = decodeCheckpoint(JSON.parse(values.get(JOURNAL_PREFIX + metadata.id)!))!
  const restored = await restoreSessionCheckpoint(decoded, new IndexedDbSessionStore(undefined))
  try {
    expect(restored.warning).toBeUndefined()
    const project = readSessionProject(makeSessionProject(restored.history, 'reopen'))
    expect(project.history).toEqual(JSON.parse(JSON.stringify(state)))
    expect(project.history.present.composition.id).toBe(expected)
  } finally { restored.release() }
})
