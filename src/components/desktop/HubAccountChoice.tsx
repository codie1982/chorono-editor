import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { useHubAccount } from './useHubAccount'

/** Offer the same fresh session in Home and Project. Cancel never signs out
 * an existing account, even if another part of the Editor started the flow. */
export function HubAccountChoice({ account, className, disabled }: {
  account: ReturnType<typeof useHubAccount>; className?: string; disabled?: boolean
}) {
  const pending = account.signingIn
  const label = pending ? 'Cancel sign-in' : account.profile ? 'Switch account' : 'Sign in with a different account'
  return <button className={className} type="button" disabled={disabled && !pending}
    title={pending ? label : 'Sign in with a different account in a private window'}
    onClick={() => void (pending ? account.cancelSignIn() : account.signInDifferent())}>
    <WelcomeIcon name="user" size={16} />{label}
  </button>
}
