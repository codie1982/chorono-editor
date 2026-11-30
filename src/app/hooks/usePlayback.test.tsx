import { act, create } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { usePlayback } from './usePlayback'

it('restores a paused bookmark once against the incoming document duration', () => {
  let transport!: ReturnType<typeof usePlayback>
  function Host({ document, timeMs, duration }: { document: AbortSignal; timeMs: number; duration: number }) {
    transport = usePlayback({ maxDuration: duration, wrapAtEnd: false, restore: { document, timeMs } })
    return null
  }
  const first = new AbortController().signal, second = new AbortController().signal
  const third = new AbortController().signal
  let root!: ReturnType<typeof create>
  act(() => { root = create(<Host document={first} timeMs={125} duration={300} />) })
  try {
    expect(transport.currentTimeMs).toBe(125)
    act(() => transport.handleSeek(160))
    act(() => root.update(<Host document={first} timeMs={240} duration={300} />))
    expect(transport.getCurrentTimeMs()).toBe(160)

    act(() => root.update(<Host document={second} timeMs={875} duration={1200} />))
    expect(transport.currentTimeMs).toBe(875)
    expect(transport.isPlaying).toBe(false)
    act(() => root.update(<Host document={third} timeMs={875} duration={400} />))
    expect(transport.currentTimeMs).toBe(400)
  } finally { act(() => root.unmount()) }
})
