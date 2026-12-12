'use client'

import { useEffect, useRef } from 'react'
import { toast } from '@/lib/toast/toast'
import { desktopExamples, type ExampleSelection } from './desktopExamples'

/** Drain launches announced by the native process. Pull once when mounting
 * so cold-start and reload deliveries do not depend on an IPC event listener
 * having been installed. Each open holds the native update guard until finish. */
export function useDesktopExampleLaunch(open: (selection: ExampleSelection) => Promise<boolean>) {
  const currentOpen = useRef(open)
  currentOpen.current = open
  useEffect(() => {
    const api = desktopExamples()
    if (!api) return
    let disposed = false
    let running = false
    let requested = false
    const receive = async () => {
      requested = true
      if (running || disposed) return
      running = true
      try {
        while (requested && !disposed) {
          requested = false
          const selection = await api.take()
          if (selection) {
            try {
              if (!disposed) await currentOpen.current(selection)
            } finally {
              await api.finish()
            }
            requested = true
          }
        }
      } catch (error) {
        if (!disposed) toast.error('Could not open example', { detail: (error as Error).message })
      } finally { running = false }
    }
    const unsubscribe = api.onAvailable(() => { void receive() })
    queueMicrotask(() => { void receive() })
    return () => { disposed = true; unsubscribe() }
  }, [])
}
