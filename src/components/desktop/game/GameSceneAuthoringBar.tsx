'use client'

import { useRef, useState } from 'react'
import DropdownButton from '@/components/TopToolbar/DropdownButton'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { GAME_SHAPE_2D_KIND_LABELS, isGameShape2DKind } from '@/lib/game/componentRegistry'
import { GAME_LEVEL_PROFILES } from '@/lib/game/levelProfile'
import type { GameLevelProfile } from '@/lib/game/types'
import type { GameEntityPreset } from './gameAuthoring'
import dialogStyles from './gameSetup.module.css'
import styles from './gameViewportSettings.module.css'

/** Offer saved Level profiles and the active planar creation tools from Scene. */
export function GameSceneAuthoringBar({ profile, disabled, onProfile, onCreate, onPlaceEmitter }: {
  profile: GameLevelProfile
  disabled: boolean
  onProfile(profile: GameLevelProfile): void
  onCreate(kind: GameEntityPreset): string | undefined
  onPlaceEmitter?(): void
}) {
  const [error, setError] = useState<string>()
  const create = (kind: GameEntityPreset) => setError(onCreate(kind))
  return <div className={styles.authoringBar} data-game-scene-authoring>
    <DropdownButton label="Level Profile" ariaLabel="Level Profile" disabled={disabled} appearance="desktop-menu"
      triggerContent={<><span>Level Profile</span><strong>{profileLabel(profile)}</strong>
        <WelcomeIcon name="chevron" size={12} style={{ transform: 'rotate(90deg)' }} /></>}
      sections={[{ label: 'Level profile', items: GAME_LEVEL_PROFILES.map(option => ({
        kind: 'action', label: option.label, current: profile === option.id, disabled: !option.available, disabledReason: option.reason,
        onSelect: () => { if (option.available && option.id !== profile) onProfile(option.id) },
      })) }]} />
    <div className={styles.createTrigger}>
      <DropdownButton label="Create" ariaLabel="Create" disabled={disabled} appearance="desktop-menu"
        triggerContent={<><WelcomeIcon name="plus" size={14} /><span>Create</span>
          <WelcomeIcon name="chevron" size={12} style={{ transform: 'rotate(90deg)' }} /></>}
        sections={[
          { label: '2D shapes', items: Object.keys(GAME_SHAPE_2D_KIND_LABELS).filter(isGameShape2DKind).map(shape => ({
            kind: 'action', label: GAME_SHAPE_2D_KIND_LABELS[shape], onSelect: () => create({ shape }),
          })) },
          { label: 'Game objects', items: [
            { kind: 'action', label: 'Empty Actor', icon: <WelcomeIcon name="box" size={14} />, onSelect: () => create('empty') },
            { kind: 'action', label: 'Trigger', onSelect: () => create('sensor') },
            { kind: 'action', label: 'Point Light 2D', icon: <WelcomeIcon name="spark" size={14} />, onSelect: () => create('light2d') },
            ...(onPlaceEmitter ? [{ kind: 'action' as const, label: 'Particle Emitter', onSelect: onPlaceEmitter }] : []),
          ] },
        ]} />
    </div>
    {error && <span className={styles.authoringError} role="alert">{error}</span>}
  </div>
}

/** Name a supported profile consistently in the toolbar and confirmation. */
function profileLabel(profile: GameLevelProfile): string {
  return GAME_LEVEL_PROFILES.find(option => option.id === profile)?.label ?? profile
}

/** Confirm a preflighted Scene change. Escape cancels and restores trigger focus. */
export function GameLevelProfileDialog({ levelName, current, requested, issue, onApply, onCancel }: {
  levelName: string
  current: GameLevelProfile
  requested: GameLevelProfile
  issue?: string
  onApply(): string | undefined
  onCancel(): void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState<string>()
  useNativeModal(ref, '[data-cancel]')
  return <dialog ref={ref} className={`${dialogStyles.dialog} ${styles.profileDialog}`} aria-label="Change Level Profile"
    onCancel={event => { event.preventDefault(); onCancel() }} onKeyDown={event => event.stopPropagation()}>
    <form className={dialogStyles.form} onSubmit={event => {
      event.preventDefault()
      if (!issue) setError(onApply())
    }}>
      <header className={dialogStyles.header}><h2>Change Level Profile</h2></header>
      <div className={dialogStyles.scroll}>
        <dl className={dialogStyles.summary}>
          <dt>Level</dt><dd>{levelName}</dd>
          <dt>Current</dt><dd>{profileLabel(current)}</dd>
          <dt>New</dt><dd>{profileLabel(requested)}</dd>
        </dl>
        {issue || error ? <p className={dialogStyles.error} role="alert">{issue ?? error}</p> :
          <p>Scene is previewing the new projection. Apply to use it in Game Preview and exported games.</p>}
      </div>
      <footer className={dialogStyles.footer}>
        <button type="button" className="desktop-project-button" data-cancel onClick={onCancel}>Cancel</button>
        <button type="submit" className="desktop-primary desktop-project-submit" disabled={!!issue}>Apply</button>
      </footer>
    </form>
  </dialog>
}
