'use client'

import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { planGameAssembly } from '@/lib/game/assembly'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import type { GameParameter, GameParameterSchema, GameSetupBinding } from '@/lib/game/parameters/types'
import { assertGameSetupBindings, resolveGameSetupMember, resolveGameSetupPose } from '@/lib/game/parameters/construction'
import { assertGameParameterSchema } from '@/lib/game/parameters/validation'
import { assertGameSetupFlowLink, expandGameSetupFlow, gameLinkedSetupSchema, gameManualAssembly,
  type GameSetupFlow, type GameSetupFlowLink } from '@/lib/game/parameters/setupFlow'
import type { EntityDefinition, GameAssemblyMember, GameAssemblyV1 } from '@/lib/game/types'
import { GAME_ASSEMBLY_MEMBER_LIMIT } from '@/lib/game/validation'
import { GameObjectHingeFields, GameObjectMemberFields } from './GameObjectWorkshopFields'
import { GameObjectWorkshopPreview } from './GameObjectWorkshopPreview'
import { GameParameterSchemaFields } from './GameParameterFields'
import { GameSetupFlowFields } from './GameSetupFlowFields'
import { GameSetupFlowLinkFields } from './GameSetupFlowLinkFields'
import { createGameWorkshopMember, describeGameWorkshopDraft, emptyWorkshopAssembly, gameWorkshopMemberSource } from './gameObjectWorkshopDraft'
import type { GameCompositionOption } from './gameAuthoring'
import { gameActorRows } from './gameInspection'
import type { GameVisualRenderer } from './GameViewport'
import dialogStyles from './gameSetup.module.css'
import styles from './gameObjectWorkshop.module.css'

const tabs = ['Structure', 'Parameters', 'Construction'] as const
type WorkshopTab = typeof tabs[number]

interface GameObjectWorkshopProps {
  definition: EntityDefinition
  compositions: readonly GameCompositionOption[]
  renderVisual?: GameVisualRenderer
  disabled?: boolean
  setupFlows?: readonly GameSetupFlow[]
  assetMode?: boolean
  onApply(assembly: GameAssemblyV1, parameters?: GameParameterSchema, link?: GameSetupFlowLink | null): string | undefined
  onClose(): void
}

/** Resolve a draft with the same validator and Construction plan as Apply.
 * Invalid draft changes are left editable and keep their source untouched. */
function prepareWorkshop(assembly: GameAssemblyV1, compositionIds: ReadonlySet<string>) {
  try { return { members: planGameAssembly(assembly, compositionIds) } }
  catch (cause) { return { issue: cause instanceof Error ? cause.message : String(cause) } }
}

/** Run a private Object Definition editing session in the Inspector's owner
 * window. Structure, Parameters and Construction share one immutable draft.
 * Apply calls the Project command once. Cancel discards the draft and restores
 * the invoking control's focus through the existing native modal lifecycle. */
export function GameObjectWorkshop({ definition, compositions, renderVisual, disabled = false, setupFlows = [], assetMode = false,
  onApply, onClose }: GameObjectWorkshopProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const addName = useRef<HTMLInputElement>(null)
  const publishing = useRef(false)
  const title = useId()
  const [baseline] = useState(definition)
  const [manual] = useState(() => gameManualAssembly(baseline.assembly ?? emptyWorkshopAssembly,
    setupFlows.find(item => item.id === baseline.setupFlow?.flowId)))
  const [draft, setDraft] = useState(manual)
  const [link, setLink] = useState<GameSetupFlowLink | null>(baseline.setupFlow ?? null)
  const [parameters, setParameters] = useState<readonly GameParameter[]>(baseline.parameters?.fields ?? [])
  const [setup, setSetup] = useState<readonly GameSetupBinding[]>(baseline.parameters?.setup ?? [])
  const [tab, setTab] = useState<WorkshopTab>('Structure')
  const [selectedId, setSelectedId] = useState(draft.members[0]?.id)
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string>()
  const [output, setOutput] = useState<'plan' | 'references'>('plan')
  useNativeModal(dialog, disabled ? '[data-workshop-cancel]' : '[data-workshop-member-name]')

  const stale = definition.id !== baseline.id || definition.revision !== baseline.revision || definition.assembly !== baseline.assembly
  const locked = disabled || stale
  const selected = draft.members.find(member => member.id === selectedId)
  const compositionIds = useMemo(() => new Set(compositions.map(composition => composition.id)), [compositions])
  const plan = useMemo(() => prepareWorkshop(draft, compositionIds), [draft, compositionIds])
  const schema: GameParameterSchema = { version: 1, fields: parameters, ...(setup.length ? { setup } : {}) }
  let parameterIssue: string | undefined
  let construction = plan.members ?? draft.members
  try {
    assertGameParameterSchema(schema)
    assertGameSetupBindings(schema, draft.members, draft.hinge?.memberId)
    if (setup.length) construction = construction.map(member => ({
      ...member, components: resolveGameSetupMember(member, member.components, schema, field => field.defaultValue),
      transform: resolveGameSetupPose(member, member.transform, schema, field => field.defaultValue),
    }))
    if (link) {
      const flow = setupFlows.find(item => item.id === link.flowId)
      assertGameSetupFlowLink(link, flow, schema)
      if (flow) {
        const expanded = expandGameSetupFlow(draft, flow)
        const planned = planGameAssembly(expanded, compositionIds)
        const linked = gameLinkedSetupSchema(flow, link, schema)
        assertGameSetupBindings(linked, expanded.members)
        construction = [...construction, ...planned.slice(draft.members.length).map(member => ({
          ...member, components: resolveGameSetupMember(member, member.components, linked, field => field.defaultValue),
          transform: resolveGameSetupPose(member, member.transform, linked, field => field.defaultValue),
        }))]
      }
    }
  }
  catch (cause) { parameterIssue = (cause as Error).message }
  const parameterChanges = canonicalJson(parameters) !== canonicalJson(baseline.parameters?.fields ?? [])
    || canonicalJson(setup) !== canonicalJson(baseline.parameters?.setup ?? [])
  const linkChanged = canonicalJson(link) !== canonicalJson(baseline.setupFlow ?? null)
  const changes = useMemo(() => describeGameWorkshopDraft(manual, draft, compositions), [manual, draft, compositions])
  const pending = changes.length + Number(parameterChanges) + Number(linkChanged)
  const issue = stale ? 'The Object Definition changed. Reopen the Workshop to edit its current revision.' : error ?? parameterIssue ?? plan.issue
  const canAdd = !locked && !!newName.trim() && draft.members.length < GAME_ASSEMBLY_MEMBER_LIMIT

  /** Replace one draft and clear errors from a previous attempt to publish. */
  const update = (next: GameAssemblyV1) => { setDraft(next); setError(undefined) }

  /** Add one independent member without publishing or assigning other roles. */
  const addMember = () => {
    if (!canAdd) return
    try {
      const member = createGameWorkshopMember(newName)
      update({ ...draft, members: [...draft.members, member] })
      setSelectedId(member.id)
      setNewName('')
      addName.current?.focus()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  /** A removed leaf has no dependent draft members. Its hinge binding, if any,
   * leaves with it. The project command still checks placed instance references. */
  const removeMember = (member: GameAssemblyMember) => {
    const members = draft.members.filter(item => item.id !== member.id)
    update({ ...draft, members, hinge: draft.hinge?.memberId === member.id ? undefined : draft.hinge })
    setSelectedId(members[0]?.id)
  }

  /** Publish only a valid changed draft. A rejected source command keeps this
   * same editor open and permits a corrected retry or explicit cancellation. */
  const apply = () => {
    if (locked || plan.issue || parameterIssue || !pending || publishing.current) return
    const invalid = dialog.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
    if (invalid) { invalid.focus(); return }
    publishing.current = true
    try {
      const issue = onApply(draft, parameterChanges ? schema : undefined, link)
      if (issue) { setError(issue); publishing.current = false }
      else onClose()
    } catch (cause) {
      publishing.current = false
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  /** Follow roving-tab keyboard navigation inside the workbench. */
  const navigateTabs = (event: KeyboardEvent<HTMLButtonElement>) => {
    const current = tabs.indexOf(tab)
    let next = current
    switch (event.key) {
      case 'ArrowLeft': next = (current + tabs.length - 1) % tabs.length; break
      case 'ArrowRight': next = (current + 1) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    setTab(tabs[next])
    event.currentTarget.ownerDocument.getElementById(`${title}-${tabs[next]}`)?.focus()
  }

  return <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.workshop}`} aria-labelledby={title} data-game-object-workshop
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className={dialogStyles.form}>
      <header className={styles.header}>
        <div>
          <h2 id={title}>{assetMode ? 'Setup Flow' : 'Object Workshop'}</h2>
          <p>{baseline.name} · {assetMode ? 'Reusable asset' : 'Object Definition'} · Revision {baseline.revision}</p>
        </div>
        <button type="button" className="desktop-project-button" onClick={() => setTab('Construction')}>Preview Setup</button>
      </header>
      <div className={styles.tabs} role="tablist" aria-label="Object Workshop views">
        {tabs.map(name => <button type="button" role="tab" key={name} id={`${title}-${name}`} aria-selected={tab === name}
          aria-controls={`${title}-panel`} tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)} onKeyDown={navigateTabs}>{name}</button>)}
      </div>
      <div className={styles.scroll}>
        <div className={styles.workspace}>
          <section className={styles.hierarchy} aria-label="Hierarchy">
            <h3>Hierarchy <small>{draft.members.length}</small></h3>
            <div className={styles.root}>{baseline.name}<small>Object root</small></div>
            {draft.members.length > 0 && <ul className={styles.memberList}>
              {gameActorRows(draft.members).map(({ entity, depth }) => <li key={entity.id}>
                <button type="button" className={styles.member} aria-pressed={selectedId === entity.id} aria-label={entity.name}
                  data-workshop-member={entity.id} style={{ paddingInlineStart: 8 + Math.min(depth, 7) * 12 }} onClick={() => setSelectedId(entity.id)}>
                  <strong>{entity.name}</strong><small>{gameWorkshopMemberSource(entity, compositions)}</small>
                </button>
              </li>)}
            </ul>}
            {tab === 'Structure' && <div className={styles.addMember}>
              <label className={styles.control}>
                <span>Member name</span>
                <input ref={addName} data-workshop-member-name value={newName} maxLength={80} disabled={locked}
                  onChange={event => setNewName(event.currentTarget.value)} onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addMember() }
                  }} />
              </label>
              <button type="button" className="desktop-project-button" disabled={!canAdd} onClick={addMember}>Add Member</button>
            </div>}
          </section>
          <div className={styles.activePanel} role="tabpanel" id={`${title}-panel`} aria-labelledby={`${title}-${tab}`}>
            <div className={styles.center}>
              {tab === 'Parameters' ? <>
              <GameParameterSchemaFields fields={parameters} disabled={locked} onChange={next => { setParameters(next); setError(undefined) }} />
              {!assetMode && <section aria-label="Parameter schema">
                <h3>Parameter schema</h3>
                <table className={styles.table}>
                  <thead><tr><th>Property</th><th>Type</th><th>Value</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">Hinge Member</th><td>Member</td><td>{draft.members.find(member => member.id === draft.hinge?.memberId)?.name ?? 'No hinge'}</td></tr>
                    <tr><th scope="row">Local Pivot</th><td>XY · du</td><td>{draft.hinge ? `${draft.hinge.pivot.x}, ${draft.hinge.pivot.y}` : '—'}</td></tr>
                    <tr><th scope="row">Open Angle</th><td>0–180°</td><td>{draft.hinge ? `${draft.hinge.angleDegrees}°` : '—'}</td></tr>
                    <tr><th scope="row">Initial Pose</th><td>Closed / Ajar</td><td>{draft.hinge?.initialPose === 'ajar' ? 'Ajar' : draft.hinge ? 'Closed' : '—'}</td></tr>
                  </tbody>
                </table>
              </section>}</> : <GameObjectWorkshopPreview
                members={tab === 'Construction' ? construction : draft.members} hinge={draft.hinge}
                angle={tab === 'Construction' ? draft.hinge?.initialPose === 'ajar' ? draft.hinge.angleDegrees / 2 : 0 : undefined}
                issue={tab === 'Construction' ? parameterIssue ?? plan.issue : undefined} selectedId={selectedId} compositions={compositions}
                renderVisual={renderVisual} onSelect={setSelectedId} />}
            </div>
            <section className={styles.inspector} aria-label={tab === 'Structure' ? 'Member Inspector' : `${tab} Inspector`}>
              <h3>{tab === 'Structure' ? 'Member Inspector' : `${tab} Inspector`}</h3>
              {tab === 'Structure' ? selected ? <>
                <GameObjectMemberFields key={selected.id} member={selected} members={draft.members} compositions={compositions} disabled={locked}
                  onChange={member => update({ ...draft, members: draft.members.map(item => item.id === member.id ? member : item) })} />
                {draft.members.some(member => member.parentId === selected.id)
                  ? <p className={styles.hint}>Reparent child members before removing {selected.name}.</p>
                  : <button type="button" className="desktop-project-button" disabled={locked} onClick={() => removeMember(selected)}>Remove Member</button>}
              </> : <p className={styles.hint}>Select a member to edit its source and local pose.</p>
              : !assetMode && <GameObjectHingeFields members={draft.members} hinge={draft.hinge} disabled={locked} showPose={tab === 'Construction'}
                onChange={hinge => update({ ...draft, hinge })} />}
              {tab === 'Construction' && !assetMode && <GameSetupFlowLinkFields flows={setupFlows} fields={parameters} link={link}
                disabled={locked} onChange={next => { setLink(next); setError(undefined) }} />}
              {tab === 'Construction' && <GameSetupFlowFields fields={parameters} members={draft.members} bindings={setup} disabled={locked}
                onChange={next => { setSetup(next); setError(undefined) }} />}
            </section>
          </div>
        </div>
        <section className={styles.output} aria-label="Setup Plan">
          <div className={styles.outputBar}>
            <button type="button" aria-pressed={output === 'plan'} onClick={() => setOutput('plan')}>Setup Plan</button>
            <button type="button" aria-pressed={output === 'references'} onClick={() => setOutput('references')}>References</button>
            <span role="status">{pending ? `${pending} pending ${pending === 1 ? 'change' : 'changes'}` : 'No pending changes'}</span>
          </div>
          {output === 'plan' && parameterChanges && <p className={styles.hint}>
            Parameter schema · {parameters.length} fields · {setup.length} setup bindings
          </p>}
          {output === 'plan' && (baseline.setupFlow || link) && <p className={styles.hint}>
            Generated members · {(baseline.assembly?.members.length ?? 0) - manual.members.length} → {construction.length - draft.members.length}
          </p>}
          {output === 'plan' && changes.length > 0 && <table className={styles.table}>
            <thead><tr><th>Target</th><th>Property</th><th>Applied</th><th>Draft</th></tr></thead>
            <tbody>{changes.map(change => <tr key={change.key}><th scope="row">{change.target}</th><td>{change.field}</td>
              <td>{change.saved}</td><td>{change.draft}</td></tr>)}</tbody>
          </table>}
          {output === 'references' && <ul className={styles.references}>
            {draft.members.map(member => <li key={member.id}><strong>{member.name}</strong><span>{gameWorkshopMemberSource(member, compositions)}</span>
              <small>{member.id}</small></li>)}
            {draft.members.length === 0 && <li>No member references</li>}
          </ul>}
        </section>
      </div>
      <footer className={`${dialogStyles.footer} ${styles.footer}`}>
        {issue && <p role="alert">{issue}</p>}
        <button type="button" className="desktop-project-button" disabled={locked || !pending} onClick={() => {
          const saved = manual
          update(saved)
          setParameters(baseline.parameters?.fields ?? [])
          setSetup(baseline.parameters?.setup ?? [])
          setLink(baseline.setupFlow ?? null)
          setSelectedId(saved.members[0]?.id)
          setNewName('')
        }}>Discard Draft</button>
        <button type="button" className="desktop-project-button" data-workshop-cancel onClick={onClose}>Cancel</button>
        <button type="button" className="desktop-primary desktop-project-submit" disabled={locked || !!plan.issue || !!parameterIssue || !pending}
          onClick={apply}>Apply</button>
      </footer>
    </div>
  </dialog>
}
