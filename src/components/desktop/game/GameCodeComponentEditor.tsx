'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { GAME_CODE_SOURCE_LIMIT } from '@/lib/game/behavior/authoring'
import type { GameBehaviorGraph } from '@/lib/game/behavior/types'
import type { GameSourceEdit } from './gameAuthoring'
import { useGameBehaviorDebug, type GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'
import styles from './gameBehaviorEditor.module.css'
import dialogStyles from './gameSetup.module.css'

/** Edit an uncommitted TypeScript draft. Validate and Apply share the compiler;
 * Reload submits only saved source to the existing paused-world transaction. */
export function GameCodeComponentEditor({ graph, disabled, debug, canReload, animationEvents, onEdit, onClose }: {
  graph: GameBehaviorGraph; disabled: boolean; debug?: GameBehaviorDebugBridge; canReload: boolean
  animationEvents?: ReactNode
  onEdit: GameSourceEdit; onClose(): void
}) {
  const [draft, setDraft] = useState<string>()
  const [diagnostic, setDiagnostic] = useState<{ error: boolean; message: string }>()
  const [busy, setBusy] = useState(false)
  const token = useRef(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const title = useId()
  const existing = graph.code?.text ?? ''
  const value = draft ?? existing
  const current = useRef({ graph, disabled })
  const { reload } = useGameBehaviorDebug(debug)
  current.current = { graph, disabled }
  useNativeModal(dialog, '[data-game-code-text]')
  useEffect(() => () => { token.current++ }, [])

  /** Discard a result from a closed dialog or an obsolete source revision. */
  const validate = async (apply: boolean) => {
    const id = ++token.current
    setBusy(true)
    setDiagnostic(undefined)
    try {
      const { compileGameCodeComponent } = await import('@/lib/game/behavior/codeCompiler')
      if (token.current !== id) return
      if (current.current.graph !== graph || current.current.disabled) throw new Error('The source changed. Validate the current draft again.')
      const candidate = compileGameCodeComponent(graph, value)
      if (apply && onEdit('Apply Code Component', source => {
        if (!source || source.behaviorGraphs?.find(item => item.id === graph.id) !== graph) {
          throw new Error('The Code Component source changed during editing.')
        }
        return { ...source, behaviorGraphs: source.behaviorGraphs.map(item => item === graph ? candidate : item) }
      }) === false) throw new Error('Could not apply the Code Component.')
      if (apply) setDraft(undefined)
      setDiagnostic({ error: false, message: apply ? 'Compiled and saved to the project.' : 'Compiled successfully.' })
    } catch (cause) {
      if (token.current === id) setDiagnostic({ error: true, message: (cause as Error).message })
    } finally {
      if (token.current === id) setBusy(false)
    }
  }

  /** Move the caret to the compiler's source location when it is available. */
  const focusIssue = () => {
    const match = diagnostic?.message.match(/^(\d+):(\d+)/)
    if (!match || !input.current) return
    const rows = value.split('\n')
    const offset = rows.slice(0, Number(match[1]) - 1).reduce((sum, row) => sum + row.length + 1, 0) + Number(match[2]) - 1
    input.current.focus()
    input.current.setSelectionRange(offset, offset)
  }
  return <dialog className={`${dialogStyles.dialog} ${styles.dialog}`} aria-labelledby={title} data-game-code-component ref={dialog}
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className={dialogStyles.form}>
      <header className={styles.header}>
        <div className={styles.heading}><h2 id={title}>Code Component</h2><p>{graph.name} · TypeScript</p></div>
        <button type="button" className="desktop-project-button" disabled={busy || disabled} onClick={() => void validate(false)}>Validate</button>
        <button type="button" className="desktop-primary desktop-project-submit" disabled={busy || disabled || value === existing}
          onClick={() => void validate(true)}>Apply</button>
        {canReload && <button type="button" className="desktop-project-button" disabled={busy || value !== existing}
          onClick={() => debug?.reload(graph)}>Reload</button>}
        <button type="button" className="desktop-project-button" onClick={onClose}>Close Code Component</button>
      </header>
      <div className={styles.scroll}>
        <label className={styles.codeSource}><span>TypeScript source</span>
          <textarea data-game-code-text ref={input} value={value} readOnly={disabled || busy} spellCheck={false}
            maxLength={GAME_CODE_SOURCE_LIMIT} onChange={event => { setDraft(event.currentTarget.value); setDiagnostic(undefined) }} />
        </label>
        {animationEvents}
        <details className={styles.output}><summary>Supported events and calls</summary>
          <p>Use <code>onEnter()</code>, <code>onInteract()</code>, <code>onTimelineEvent()</code> or <code>onHudCommand()</code>. Bind Actor inputs in the Actor Inspector.</p>
          <p>Use <code>game.emitHudEvent(compositionId, portId)</code> for a published Motion event input. Route Motion command outputs in the HUD Inspector.</p>
          <pre>{'if (game.parameter("enabled") === true) {\n  game.setParameter("enabled", false);\n  game.showHint("Activated");\n}'}</pre>
          <p>Read a named chain on this Actor with <code>ikTargetActive</code>, <code>ikTargetDistance</code> or <code>distance2d</code> between two <code>ikTipPosition</code> values. Guard a distance to target with nested conditions.</p>
          <pre>{'if (game.ikTargetActive("arm-upper")) {\n  if (game.ikTargetDistance("arm-upper") <= 5) {\n    game.clearIKTarget("arm-upper");\n  }\n}'}</pre>
          <p>Other calls include <code>setCollider</code>, <code>playSound</code>, <code>pauseGame</code>, <code>finishGame(&quot;won&quot;)</code> and <code>moveHinge</code>.</p>
        </details>
        {diagnostic && <div className={styles.output}>
          <p role={diagnostic.error ? 'alert' : 'status'}>{diagnostic.message}</p>
          {/^\d+:\d+/.test(diagnostic.message) && <button type="button" className="desktop-project-button" onClick={focusIssue}>Go to issue</button>}
        </div>}
        {canReload && reload?.graphId === graph.id && <p className={styles.output} role="status">{reload.kind === 'applied'
          ? `Reloaded at tick ${reload.tick}.` : reload.message}</p>}
      </div>
    </div>
  </dialog>
}
