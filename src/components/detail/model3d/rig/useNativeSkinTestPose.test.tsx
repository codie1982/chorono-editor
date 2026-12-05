import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { addPrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import { createNativeSkin } from '@/lib/model3d/modeling/organic/nativeSkinBinding'
import { nativeSkinInputMesh, withNativeSkin } from '@/lib/model3d/modeling/organic/nativeSkinCommands'
import { evaluateNativeSkinTestFrame } from '@/lib/model3d/modeling/organic/NativeSkinTestWorker'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import type { Model3DData } from '@/lib/model3d/types'
import { useNativeSkinTestPose } from './useNativeSkinTestPose'

vi.mock('@/lib/model3d/modeling/organic/NativeSkinTestWorker', () => ({ evaluateNativeSkinTestFrame: vi.fn() }))

it('keeps one Skin solve in flight, coalesces slider updates, and discards a cancelled result', async () => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const base = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'box')
  const frame = withNativeSkin(base, 'box', createNativeSkin(nativeSkinInputMesh(base.modeling!.objects[0])))
  const callbacks = new Map<number, FrameRequestCallback>()
  let callbackId = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++callbackId, callback); return callbackId })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id))
  const tick = () => { for (const [id, callback] of Array.from(callbacks)) { callbacks.delete(id); callback(0) } }
  const requests = vi.mocked(evaluateNativeSkinTestFrame)
  const replies: Array<(data: Model3DData) => void> = []
  requests.mockImplementation(() => new Promise(resolve => replies.push(resolve)))
  let output: ReturnType<typeof useNativeSkinTestPose>
  function Probe() { output = useNativeSkinTestPose(frame, 'box'); return null }
  const tree = create(<Probe />)
  try {
    act(() => output.controls.start('bone_root'))
    act(tick)
    expect(requests.mock.calls[0][2].angle).toBe(90)
    act(() => { output.controls.update({ angle: 120 }); output.controls.update({ angle: 145 }) })
    act(tick)
    expect(requests).toHaveBeenCalledTimes(1)

    await act(async () => { replies[0](frame) })
    act(tick)
    expect(requests.mock.calls[1][2].angle).toBe(145)
    act(() => output.controls.stop())
    expect(requests.mock.calls[1][3].aborted).toBe(true)
    await act(async () => { replies[1](frame) })
    expect(output!.data).toBeUndefined()
    expect(callbacks.size).toBe(0)
  } finally {
    act(() => tree.unmount())
    vi.unstubAllGlobals()
  }
})
