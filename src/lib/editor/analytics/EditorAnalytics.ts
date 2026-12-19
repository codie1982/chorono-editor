import { recordPreference } from '../recordPreference'
import { ANALYTICS_CONSENT_KEY } from './policy'
import { analyticsCommands, analyticsLocation, analyticsMilestones, analyticsWorkspaces, commandMilestone,
  interactionSources, projectFailureReasons, selectionKinds, type AnalyticsCommand, type AnalyticsMilestone,
  type AnalyticsWorkspace, type InteractionSource, type ProjectFailureReason, type SelectionKind } from './events'

export type AnalyticsChoice = 'unknown' | 'allowed' | 'denied' | 'dismissed'
const outputFormats = ['editor-json', 'runtime-json', 'legacy-runtime-json', 'web-player-json', 'html', 'clipboard',
  'png', 'jpeg', 'webp', 'svg', 'sequence', 'lottie-json', 'dotlottie', 'after-effects', 'video', 'audio',
  'glb', 'model-file', 'game-web', 'mp4', 'mov', 'webm'] as const
export type OutputFormat = typeof outputFormats[number]
export interface OutputDelivery {
  readonly format: OutputFormat
  readonly stage: 'download' | 'handoff'
}
export type OutputOutcome = 'completed' | 'failed' | 'cancelled'
export interface AnalyticsSnapshot {
  readonly ready: boolean
  readonly eligible: boolean
  readonly storageAvailable: boolean
  readonly choice: AnalyticsChoice
  readonly status: 'off' | 'loading' | 'ready' | 'failed'
}
export interface AnalyticsTransport {
  start(ready: () => void, failed: () => void): void
  send(name: string, parameters: Readonly<Record<string, string | number>>): void
  stop(clearCookies?: boolean): void
}
export interface AnalyticsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const initial: AnalyticsSnapshot = { ready: false, eligible: false, storageAvailable: false, choice: 'unknown', status: 'off' }

/** Owns optional editor usage measurement, independent of scenes and diagnostics.
 * The host supplies eligibility, durable preference storage, transport and a
 * monotonic millisecond clock. No source data, files, identifiers, events queue or
 * retry timer is retained. Events before consent/tag readiness are discarded.
 * Every send rereads the preference; storage failures stop delivery. Async output
 * completions cannot cross a consent change. One instance belongs to one page.
 */
export class EditorAnalytics {
  private snapshot: AnalyticsSnapshot = initial
  private readonly listeners = new Set<() => void>()
  private running = false
  private generation = 0
  private opened = false

  constructor(private readonly storage: AnalyticsStorage, private readonly transport: AnalyticsTransport,
    private readonly eligible: () => boolean, private readonly clock: () => number) {}

  /** Stable immutable preference/status record for useSyncExternalStore. */
  readonly getSnapshot = (): AnalyticsSnapshot => this.snapshot
  /** Register a status observer; cleanup releases only this subscription. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Acquire browser ownership; start no network work unless permission is durable. */
  start(): void { this.running = true; this.synchronize() }
  /** Release transport resources without forgetting the stored preference. */
  stop(): void {
    this.running = false; this.generation++
    this.transport.stop(); this.publish({ ...this.snapshot, ready: false, status: 'off' })
  }

  /** Persist and verify an explicit decision. A failed write revokes immediately. */
  readonly setConsent = (choice: Exclude<AnalyticsChoice, 'unknown'>): void => {
    if (!this.running || !this.eligible() || !['allowed', 'denied', 'dismissed'].includes(choice)) return
    try {
      this.storage.setItem(ANALYTICS_CONSENT_KEY, choice)
      if (this.storage.getItem(ANALYTICS_CONSENT_KEY) !== choice) throw new Error('Preference was not saved.')
      this.synchronize()
      if (this.snapshot.storageAvailable && this.snapshot.choice === choice) recordPreference('editor-analytics', choice)
    } catch { this.disableStorage() }
  }

  /** Refresh on storage events and before each send; cleared/corrupt storage is unknown. */
  readonly synchronize = (): void => {
    if (!this.running) return
    const eligible = this.eligible()
    let choice: AnalyticsChoice = 'unknown'
    try {
      const raw = this.storage.getItem(ANALYTICS_CONSENT_KEY)
      if (raw === 'allowed' || raw === 'denied' || raw === 'dismissed') choice = raw
      // Verify durable writes even on first run. This key is never an analytics ID.
      if (raw === null) {
        this.storage.setItem(ANALYTICS_CONSENT_KEY, 'unknown')
        if (this.storage.getItem(ANALYTICS_CONSENT_KEY) !== 'unknown') throw new Error('Preference storage is unavailable.')
      }
    } catch { this.disableStorage(); return }
    const previous = this.snapshot
    const changed = choice !== previous.choice || eligible !== previous.eligible || !previous.ready || !previous.storageAvailable
    if (changed) { this.generation++; this.transport.stop(previous.choice === 'allowed' && choice !== 'allowed') }
    const allowed = eligible && choice === 'allowed'
    this.publish({ ready: true, eligible, storageAvailable: true, choice,
      status: changed ? (allowed ? 'loading' : 'off') : previous.status })
    if (!changed || !allowed) return
    const generation = this.generation
    try {
      this.transport.start(() => {
        this.synchronize()
        if (generation !== this.generation || !this.running || this.snapshot.status !== 'loading') return
        this.publish({ ...this.snapshot, status: 'ready' })
        if (!this.opened) { this.opened = true; this.send('editor_open') }
      }, () => {
        if (generation === this.generation) this.publish({ ...this.snapshot, status: 'failed' })
      })
    } catch { this.publish({ ...this.snapshot, status: 'failed' }) }
  }

  /** Record successful project actions with fixed source categories, never project names. */
  project(action: 'created' | 'opened' | 'saved', source: 'folder' | 'scene-json' | 'new'): void {
    if (['created', 'opened', 'saved'].includes(action) && ['folder', 'scene-json', 'new'].includes(source))
      this.send(`project_${action}`, { source })
  }

  /** Count a failed explicit project action by category. The file name, error
   * message and revision token remain in the project owner. */
  projectFailed(action: 'open' | 'save', source: 'folder' | 'scene-json', reason: ProjectFailureReason): void {
    if (['open', 'save'].includes(action) && ['folder', 'scene-json'].includes(source) && projectFailureReasons.includes(reason))
      this.send(`project_${action}_failed`, { source, failure_reason: reason, interaction_source: 'user' })
  }

  /** Record a fixed product event from its owning entry point. The host supplies
   * the actual workspace and trusted origin without passing target or job data. */
  milestone(name: AnalyticsMilestone, workspace: AnalyticsWorkspace, source: InteractionSource = 'user'): void {
    if (analyticsMilestones.includes(name) && analyticsWorkspaces.includes(workspace) && interactionSources.includes(source))
      this.send(name, { ...analyticsLocation(workspace), interaction_source: source })
  }

  /** Record actual import adoption, reducing MIME types to a bounded format category. */
  imported(format: string, workspace?: AnalyticsWorkspace, source: InteractionSource = 'user'): void {
    if (!interactionSources.includes(source) || (workspace && !analyticsWorkspaces.includes(workspace))) return
    const known = new Map([['application/lottie+json', 'lottie'], ['application/dotlottie', 'dotlottie'],
      ['application/ae-package', 'after-effects'], ['model/gltf-binary', 'gltf'], ['model/gltf+json', 'gltf'],
      ['application/x-blender', 'blend'], ['image/svg+xml', 'svg']])
    const category = known.get(format) ?? /^(image|audio|video)\//.exec(format)?.[1] ?? 'other'
    this.send('asset_imported', { format: category, ...(workspace && analyticsLocation(workspace)), ...(workspace && { interaction_source: source }) })
  }

  /** Record a visible workspace transition, optionally including its known origin. */
  workspace(mode: AnalyticsWorkspace, previous?: AnalyticsWorkspace): void {
    if (mode === previous || !analyticsWorkspaces.includes(mode)) return
    this.send('workspace_changed', { ...analyticsLocation(mode), interaction_source: 'user',
      ...(previous && analyticsWorkspaces.includes(previous) ? { previous_workspace: previous } : {}) })
  }

  /** Record a committed command and its dedicated creation event, when defined. */
  command(command: AnalyticsCommand, workspace: AnalyticsWorkspace, source: InteractionSource = 'user'): void {
    if (!analyticsCommands.includes(command) || !analyticsWorkspaces.includes(workspace) || !interactionSources.includes(source)) return
    this.send('editor_command_used', { editor_command: command, ...analyticsLocation(workspace), interaction_source: source })
    const milestone = commandMilestone(command)
    if (milestone) this.milestone(milestone, workspace, source)
  }

  /** Record a changed, nonempty object selection. The caller supplies only the
   * family, workspace and actual interaction origin. Selection IDs stay local. */
  selected(kind: SelectionKind, workspace: AnalyticsWorkspace, source: InteractionSource): void {
    if (selectionKinds.includes(kind) && analyticsWorkspaces.includes(workspace) && interactionSources.includes(source))
      this.send('object_selected', { selection_kind: kind, ...analyticsLocation(workspace), interaction_source: source })
  }

  /** Record explicit preview playback after the owning player accepts Start. */
  previewStarted(workspace: AnalyticsWorkspace, source: InteractionSource = 'user'): void {
    if (analyticsWorkspaces.includes(workspace) && interactionSources.includes(source))
      this.send('editor_preview_started', { ...analyticsLocation(workspace), interaction_source: source })
  }

  /** Start one output measurement. The returned idempotent completion records
   * monotonic elapsed milliseconds, bounded to one day, only in the same consent
   * generation. It retains scalar labels/time only, never a scene/result/error. */
  beginOutput(format?: OutputFormat, workspace?: AnalyticsWorkspace, source: InteractionSource = 'user'):
    (outcome: OutputOutcome, delivery?: OutputDelivery) => void {
    if (!format || !outputFormats.includes(format) || !interactionSources.includes(source)
      || (workspace && !analyticsWorkspaces.includes(workspace))) return () => {}
    const context = workspace ? { ...analyticsLocation(workspace), interaction_source: source } : undefined
    if (!this.send('export_started', { format, ...context })) return () => {}
    const generation = this.generation, started = this.clock()
    let finished = false
    return (outcome, delivery) => {
      if (finished) return
      finished = true
      this.synchronize()
      if (generation !== this.generation || !['completed', 'failed', 'cancelled'].includes(outcome)) return
      const duration_ms = Math.round(Math.min(86_400_000, Math.max(0, this.clock() - started)))
      const delivered = outcome === 'completed' && delivery && outputFormats.includes(delivery.format)
        && ['download', 'handoff'].includes(delivery.stage)
        ? { delivered_format: delivery.format, delivery_stage: delivery.stage } : undefined
      this.send(`export_${outcome}`, { format, ...context, ...delivered, duration_ms: Number.isFinite(duration_ms) ? duration_ms : 0 })
    }
  }

  /** Transport/observer failures never interrupt a user operation. */
  private send(name: string, parameters: Record<string, string | number> = {}): boolean {
    this.synchronize()
    if (!this.running || this.snapshot.status !== 'ready' || this.snapshot.choice !== 'allowed' || !this.snapshot.eligible) return false
    try { this.transport.send(name, parameters); return true } catch { return false }
  }

  /** Unavailable persistence always stops the tag, including already loaded tags. */
  private disableStorage(): void {
    this.generation++; this.transport.stop(true)
    this.publish({ ready: true, eligible: this.eligible(), storageAvailable: false, choice: 'unknown', status: 'off' })
  }

  /** Avoid React updates when the immutable record's fields did not change. */
  private publish(snapshot: AnalyticsSnapshot): void {
    if (Object.keys(snapshot).every(key => snapshot[key as keyof AnalyticsSnapshot] === this.snapshot[key as keyof AnalyticsSnapshot])) return
    this.snapshot = Object.freeze(snapshot)
    this.listeners.forEach(listener => { try { listener() } catch { /* Optional UI observer. */ } })
  }
}
