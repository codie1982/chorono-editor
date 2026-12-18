import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { HubStatus } from '@/components/desktop/desktopHub'
import { useServerRender } from './useServerRender'

afterEach(() => vi.unstubAllGlobals())

it('uses Home’s restored identity, ignores stale status, and clears history on switch and sign-out',async () => {
  let update!: (status:HubStatus) => void
  let restore!: (status:HubStatus) => void
  const profile = (id:string) => ({ id, email:'', displayName:id })
  const renderRequest = vi.fn(async (owner:string) => ({
    status:200,bytes:new TextEncoder().encode(JSON.stringify([{state:'completed',jobId:owner}])),
  }))
  const signIn = vi.fn()
  vi.stubGlobal('window',{ choronoHub:{
    renderRequest, signIn,
    status:() => new Promise<HubStatus>(resolve => {restore = resolve}),
    onStatus:(cb: typeof update) => { update = cb; return () => {} },
  } })
  let current!: ReturnType<typeof useServerRender>
  function Panel() { current = useServerRender(); return null }
  let view!: ReactTestRenderer
  await act(async () => { view = create(<Panel />) })
  expect(current.checking).toBe(true)
  await act(async () => { update({profile:profile('alice'),signingIn:false}) })
  expect(current.connected).toBe(true)
  expect(current.jobs.map(job=>job.jobId)).toEqual(['alice'])
  await act(async () => { update({profile:profile('bob'),signingIn:false}); restore({profile:profile('alice'),signingIn:false}) })
  expect(current.jobs.map(job=>job.jobId)).toEqual(['bob'])
  await act(async () => { update({profile:null,signingIn:false}) })
  expect(current.connected).toBe(false)
  expect(current.jobs).toEqual([])
  expect(signIn).not.toHaveBeenCalled()
  expect(renderRequest.mock.calls.map(([owner])=>owner)).toEqual(['alice','bob'])
  act(() => view.unmount())
})
