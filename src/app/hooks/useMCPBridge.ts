'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { editorAnalytics } from '@/lib/editor/analytics'
import type { AnalyticsWorkspace } from '@/lib/editor/analytics/events'
import type { MCPHost } from '@/lib/mcp/editor'
import { SourceDocumentTracker, type SourceDraft } from '@/lib/mcp/source/SourceDocument'
import { INITIAL_2D_SCENE_ID } from '@/lib/editor/session/Project2DWorkspace'
import {withEditorReply} from '@/lib/mcp/output/EditorReply'
import type { BridgeJob } from '@/lib/mcp/protocol'
import { mcpPhysicsBakeJobs } from '@/lib/mcp/bake/MCPPhysicsBakeJobManager'

type Pair = { id: string; token: string }

/** Release an active or late pairing without waiting for broker expiry. */
async function release(pair: Pair) {
  await fetch('/api/mcp', { method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pair.token}` },
    body: JSON.stringify({ op: 'disconnect', sessionId: pair.id }) }).catch(() => {})
}

/** Own one desktop pairing and poll lifetime. Web mounts stay idle. Aborted
 * requests cannot publish an old session or report a failed user action. */
export function useMCPBridge(host: MCPHost, workspace: AnalyticsWorkspace, desktop: boolean, draft: SourceDraft | null = null) {
  const hostRef = useRef(host)
  const [owner] = useState(() => new SourceDocumentTracker())
  useLayoutEffect(() => {
    if (!desktop) return
    owner.update(host.editor.getCommittedHistory().workspace2D?.activeId ?? INITIAL_2D_SCENE_ID, draft)
    hostRef.current = { ...host, getSourceDocument: () => owner.read() }
  }, [desktop, host, draft, owner])
  const [enabled, setEnabled] = useState(false)
  const [connection, setConnection] = useState<Pair | null>(null)
  const [status, setStatus] = useState('Disconnected')
  const [error, setError] = useState('')
  const abortRef = useRef<AbortController>()
  const connectionRef = useRef(connection)
  const pairing = useRef<AbortController>()

  useEffect(() => {
    if (!desktop) return
    const controller = new AbortController()
    fetch('/api/mcp?op=status', { signal: controller.signal }).then(r => r.json()).then(data => {
      if (!controller.signal.aborted) setEnabled(data.enabled === true)
    }).catch(() => {})
    return () => {
      controller.abort()
      pairing.current?.abort()
      abortRef.current?.abort()
      if (connectionRef.current) {
        mcpPhysicsBakeJobs.cancelAll()
        void release(connectionRef.current)
        connectionRef.current = null
      }
    }
  }, [desktop])

  const disconnect = useCallback(async () => {
    if (!desktop) return
    pairing.current?.abort()
    pairing.current = undefined
    abortRef.current?.abort()
    const current = connectionRef.current
    connectionRef.current = null
    setConnection(null)
    setStatus('Disconnected')
    mcpPhysicsBakeJobs.cancelAll()
    hostRef.current.isolateTimelines(null)
    hostRef.current.setRuntimeTest(false)
    if (current) await release(current)
  }, [desktop])

  const connect = useCallback(async () => {
    if (!desktop || !enabled || pairing.current || connectionRef.current) return
    const controller = new AbortController()
    pairing.current = controller
    try {
      setError(''); setStatus('Connecting…')
      const response = await fetch('/api/mcp', { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'pair', label: hostRef.current.editor.getScene().composition.id || 'Chorono scene' }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      if (controller.signal.aborted) return release(data)
      connectionRef.current = data
      setConnection(data)
      setStatus('Connected')
      editorAnalytics.milestone('mcp_connected', workspace)
    } catch (error) {
      if (controller.signal.aborted) return
      editorAnalytics.milestone('mcp_connection_failed', workspace)
      setError((error as Error).message); setStatus('Disconnected')
    } finally { if (pairing.current === controller) pairing.current = undefined }
  }, [desktop, enabled, workspace])

  useEffect(() => {
    if (!desktop || !connection) return
    const controller = new AbortController()
    abortRef.current = controller
    let stopped = false
    async function run() {
      while (!controller.signal.aborted && !stopped) {
        try {
          const response = await fetch(`/api/mcp?sessionId=${connection!.id}`, { headers: { Authorization: `Bearer ${connection!.token}` }, signal: controller.signal })
          const data = await response.json()
          if (!response.ok) throw new Error(data.error)
          const job: BridgeJob | null = data.job
          if (controller.signal.aborted) return
          if (!job) continue
          setStatus(`Running ${job.method}`)
          const {error}=await withEditorReply(job,hostRef.current,connection!.id,async(body,signal)=>{
            const reply=await fetch('/api/mcp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${connection!.token}`},body,signal})
            await reply.body?.cancel()
            if(!reply.ok)throw new Error('Unable to deliver MCP result; read the scene before retrying')
          },{signal:controller.signal})
          if (controller.signal.aborted) return
          setStatus('Connected')
          setError(error ?? '')
        } catch (failure) {
          if (!controller.signal.aborted) {
            connectionRef.current = null
            void release(connection!)
            mcpPhysicsBakeJobs.cancelAll()
            setError((failure as Error).message); setStatus('Connection lost'); stopped = true; setConnection(null)
          }
        }
      }
    }
    void run()
    return () => { controller.abort() }
  }, [desktop, connection])

  return { enabled, connected: !!connection, sessionId: connection?.id, status, error, connect, disconnect }
}
