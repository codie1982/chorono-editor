'use client'

import { useEffect, useState } from 'react'
import { desktopHub, type HubStatus } from './desktopHub'

/** Share the native account projection without keeping credentials in React. */
export function useHubAccount() {
  const [state, setState] = useState<HubStatus>({ profile: null, signingIn: false })
  const api = desktopHub()
  useEffect(() => {
    if (!api) return
    let active = true
    const update = (result: HubStatus) => { if (active) setState(result) }
    const unsubscribe = api.onStatus(update)
    void api.status().then(update, () => {})
    return () => { active = false; unsubscribe() }
  }, [api])
  return { ...state, api, signIn: () => api?.signIn().then(setState), signOut: () => api?.signOut().then(setState) }
}
