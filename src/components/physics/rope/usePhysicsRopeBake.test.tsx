import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newTimeline } from '@/lib/defaults'
import { makeCreatePhysicsRopeCmd, makeUpdatePhysicsRopeCmd } from '@/lib/editor/physics/ropeCommands'
import type { ChronoScene } from '@/lib/types'
import { usePhysicsRopeBake, type PhysicsRopeBakeController } from './usePhysicsRopeBake'

it('releases a stale Rope preview and publishes a current clip as one undoable edit', async () => {
  const base: ChronoScene = {
    ...emptyScene(),
    timelines: [{ ...newTimeline(), id: 'main', durationMs: 200 }],
    physics: { schemaVersion: 1, rigidBakes: [], world: {
      schemaVersion: 1, id: 'world', bodies: [], settings: {
        timelineId: 'main', startTimeMs: 0, durationMs: 200, stepHz: 120, sampleFps: 30,
        pixelsPerMeter: 100, gravityX: 0, gravityY: 9.81,
      },
    } },
  }
  const source = makeCreatePhysicsRopeCmd({ x: 100, y: 100 }, { x: 180, y: 100 },
    { ropeId: 'rope', layerId: 'ribbon' }).execute(base)
  let controller!: PhysicsRopeBakeController
  let editor!: EditorStateReturn
  let view!: ReactTestRenderer
  function Host() {
    editor = useEditorState(source)
    controller = usePhysicsRopeBake(editor)
    return null
  }
  act(() => { view = create(<Host />) })
  const ready = async () => {
    act(() => controller.start('rope'))
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(controller.snapshot?.status).toBe('preview-ready')
    })
  }
  try {
    await ready()
    const original = editor.getScene()
    expect(original.layers[0].mesh2d?.deformation).toBeUndefined()
    const rope = original.physics!.world!.ropes![0]
    act(() => editor.dispatchCommand(makeUpdatePhysicsRopeCmd({ ...rope, dampingPerSecond: 2 })))
    expect(controller.snapshot?.status).toBe('stale')
    expect(controller.snapshot?.preview).toBeUndefined()
    await expect(controller.apply()).rejects.toThrow()

    await ready()
    const beforeApply = editor.getScene()
    const previewHash = controller.snapshot!.preview!.report.sourceRecipeHash
    await act(async () => { await controller.apply() })
    const applied = editor.getScene()
    expect(applied.layers[0].mesh2d?.deformation).toMatchObject({ startTimeMs: 0, sourceRecipeHash: previewHash })
    expect(applied.assets).toHaveLength(1)
    expect(applied.assets[0].type).toBe('meshDeformation')
    expect(applied.timelines).toEqual(beforeApply.timelines)
    act(() => editor.undo())
    expect(editor.getScene()).toEqual(beforeApply)
  } finally { act(() => view.unmount()) }
})
