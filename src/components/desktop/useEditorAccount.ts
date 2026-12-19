'use client'

import { useSyncExternalStore } from 'react'
import { webAccount } from '@/lib/editor/account/webAccount'
import { useHubAccount } from './useHubAccount'

/** Use the existing Hub identity inside Electron. A browser tab shares its
 * verified account between the Editor menu and every render inspector. */
export function useEditorAccount() {
  const native = useHubAccount()
  const web = useSyncExternalStore(webAccount.subscribe, webAccount.snapshot, webAccount.serverSnapshot)
  if (native.api) return { ...native, request:undefined }
  return { ...web, checking:false, api:undefined, signIn:webAccount.signIn, signOut:webAccount.signOut }
}
