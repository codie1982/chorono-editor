import { editorResourceBudget } from '@/lib/resources/budget'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'

const documents = new WeakMap<AbortSignal, ParticleSimulationSession>()

/**
 * Composition root: native UI, viewport and MCP borrow one simulation owner
 * per editor document identity. Replacement/unmount abort disposes every
 * runtime/capture; scene edits and undo retain the same document owner.
 * Weak keys and source-independent signals do not retain document history.
 */
export function particleSessionForDocument(signal: AbortSignal): ParticleSimulationSession {
  let session = documents.get(signal)
  if (!session) {
    session = new ParticleSimulationSession(editorResourceBudget)
    documents.set(signal, session)
    const owned = session
    if (signal.aborted) owned.dispose()
    else signal.addEventListener('abort', () => owned.dispose(), { once: true })
  }
  return session
}
