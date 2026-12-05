import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { useViewportHelpers, type HelperPlacementRequest } from './useViewportHelpers'

it('delivers a borrowed line placement without writing a viewport helper', () => {
  const document = new AbortController().signal
  const scene = emptyScene(), onCapture = vi.fn(), dispatch = vi.fn()
  const request: HelperPlacementRequest = { document, kind: 'guideLine', onCapture, instructions: 'Place endpoints.' }
  vi.stubGlobal('window', new EventTarget())
  let controls!: ReturnType<typeof useViewportHelpers>
  let view!: ReactTestRenderer
  function Host() {
    controls = useViewportHelpers({ scene, document, getScene: () => scene, dispatch, selected: null,
      matrix: null, blocked: false, request })
    return null
  }
  try {
    act(() => { view = create(<Host />) })
    expect(controls.kind).toBe('guideLine')
    expect(controls.instructions).toBe('Place endpoints.')
    act(() => controls.cancelPanelPlacement())
    expect(controls.kind).toBe('guideLine')
    const start = { x: 10, y: 20 }, end = { x: 30, y: 20 }
    act(() => controls.finish('guideLine', [start, start]))
    expect(onCapture).not.toHaveBeenCalled()
    act(() => controls.finish('guideLine', [start, end]))
    expect(onCapture).toHaveBeenCalledExactlyOnceWith([start, end])
    expect(dispatch).not.toHaveBeenCalled()
    expect(controls.kind).toBeUndefined()
  } finally {
    if (view) act(() => view.unmount())
    vi.unstubAllGlobals()
  }
})
