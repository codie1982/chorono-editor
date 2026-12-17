'use client'

import { useEffect, useState } from 'react'
import { desktopHub, type HubStatus } from './desktopHub'

/** Share the native account projection without keeping credentials in React. */
export function useHubAccount() {
  const [state, setState] = useState<HubStatus>()
  const api = desktopHub()
  useEffect(() => {
    if (!api) return
    let active = true, eventReceived = false
    const unsubscribe = api.onStatus(result => {
      eventReceived = true
      if (active) setState(result)
    })
    void api.status().catch(() => ({ profile: null, signingIn: false, error: 'Account service unavailable.' }))
      .then(result => { if (active && !eventReceived) setState(result) })
    return () => { active = false; unsubscribe() }
  }, [api])
  const failure = () => setState(previous => ({
    profile: previous?.profile ?? null, signingIn: false, error: 'Could not update the account. Try again.',
  }))
  return {
    ...(state ?? { profile: null, signingIn: false, error: undefined }), checking: !!api && !state, api,
    signIn: () => api?.signIn().catch(failure),
    signInDifferent: () => api?.signInDifferent().catch(failure),
    cancelSignIn: () => api?.cancelSignIn().catch(failure),
    signOut: () => {
      setState({ profile: null, signingIn: false })
      return api?.signOut().catch(failure)
    },
  }
}
