import { afterEach, expect, it, vi } from 'vitest'
import { editorResourceBudget } from '../../resources/budget'
import { MAX_MODEL_BYTES } from '../source/readModelDocument'
import { projectModelInput } from './ProjectModelSource'

const digest = 'b'.repeat(64)
const url = 'chorono-model:' + digest

afterEach(() => { vi.unstubAllGlobals() })

it('only admits complete buffers from the folder broker and releases the input charge', async () => {
  const signal = new AbortController().signal
  const snapshot = () => editorResourceBudget.getSnapshot().chargedBytes
  const initial = snapshot()
  const bytes = new Uint8Array(64)
  const readProjectModel = vi.fn().mockResolvedValueOnce(bytes).mockResolvedValueOnce(bytes.subarray(1))
  vi.stubGlobal('choronoProjects', { readProjectModel })
  await expect(projectModelInput(url + '/other', signal)).rejects.toThrow(/project folder/)
  expect(readProjectModel).not.toHaveBeenCalled()
  const input = await projectModelInput(url, signal)
  try {
    expect(input.buffer).toBe(bytes.buffer)
    expect(readProjectModel).toHaveBeenCalledWith(digest)
    expect(snapshot()).toBe(initial + 4 * MAX_MODEL_BYTES)
  } finally { input.release() }
  await expect(projectModelInput(url, signal)).rejects.toThrow(/Invalid project/)
  expect(snapshot()).toBe(initial)
})

it('discards a late read and returns the budget after a project switch', async () => {
  const controller = new AbortController()
  const initial = editorResourceBudget.getSnapshot().chargedBytes
  vi.stubGlobal('choronoProjects', { readProjectModel: async () => {
    controller.abort()
    return new Uint8Array(4)
  } })
  await expect(projectModelInput(url, controller.signal)).rejects.toThrow()
  expect(editorResourceBudget.getSnapshot().chargedBytes).toBe(initial)
})
