import { describe, expect, it, vi } from 'vitest'
import { defaultModelRenderSettings } from '../../../lib/model3d/renderSettings/modelRenderSettings'

const { render, write } = vi.hoisted(() => ({
  render: vi.fn(async (_glb: Uint8Array, _settings: unknown, signal?: AbortSignal) => {
    if (signal?.aborted) throw new Error('cancelled')
    return { bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', filename: 'chorono-3d.png', warnings: '' }
  }),
  write: vi.fn(async () => ({ path: '/tmp/chorono-3d.png', bytes: 3, sha256: 'abc' })),
}))
vi.mock('./ChoronoRenderServiceClient', () => ({ renderModelGlb: render }))
vi.mock('../../../lib/mcp/storage', () => ({ writeArtifact: write }))
import { cancelModelRenderJob, getModelRenderJob, startModelRenderJob } from './ModelRenderJobs'

describe('MCP 3D render job ownership', () => {
  it('reports the renderer output and confines status to its client and session', async () => {
    const started = startModelRenderJob({ ownerId: 'client-a', sessionId: 'editor-a', layerId: 'model', revision: 8,
      timeMs: 500, glb: new Uint8Array(20), settings: defaultModelRenderSettings(), name: 'frame' })
    expect(started.state).toBe('rendering')
    await vi.waitFor(() => expect(getModelRenderJob(started.jobId, 'client-a', 'editor-a').state).toBe('complete'))
    expect(getModelRenderJob(started.jobId, 'client-a', 'editor-a')).toMatchObject({ path: '/tmp/chorono-3d.png', bytes: 3, revision: 8, timeMs: 500 })
    expect(write).toHaveBeenCalledWith('frame', '.png', expect.any(Uint8Array), false, 'exports')
    expect(() => getModelRenderJob(started.jobId, 'client-b', 'editor-a')).toThrow('not found')
    expect(() => getModelRenderJob(started.jobId, 'client-a', 'editor-b')).toThrow('not found')
  })
  it('cancels active work without claiming a completed file', async () => {
    render.mockImplementationOnce(async (_glb, _settings, signal) => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('cancelled')))))
    const started = startModelRenderJob({ ownerId: 'client-a', sessionId: 'editor-a', layerId: 'model', revision: 9,
      timeMs: 0, glb: new Uint8Array(20), settings: defaultModelRenderSettings() })
    expect(cancelModelRenderJob(started.jobId, 'client-a', 'editor-a').state).toBe('cancelled')
    expect(getModelRenderJob(started.jobId, 'client-a', 'editor-a').path).toBeUndefined()
  })
})
