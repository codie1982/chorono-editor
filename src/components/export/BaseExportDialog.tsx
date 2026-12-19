'use client'
import { createContext, useContext, useLayoutEffect, useId, type ReactNode } from 'react'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import type { DocumentationTopic } from '@/components/help/documentation'

/** Labelled section used inside export dialogs. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="text-[10px] text-gray-500 uppercase tracking-wide mb-1.5">{label}</div>
      {children}
    </div>
  )
}

interface Props {
  title: string
  /** Guide for this output format; opening it never closes the dialog. */
  helpTopic?: DocumentationTopic
  onClose: () => void
  /** Block overlay + ✕ close (e.g. while an export is running). */
  closeDisabled?: boolean
  /** Report active output to the desktop shell without changing web dismissal. */
  embeddedBusy?: boolean
  /** Panel max-width utility class. Default 'max-w-md'. */
  maxWidth?: string
  /** Dialog body (Fields, options…). */
  children: ReactNode
  /** Right-aligned action buttons (Cancel / Export…). */
  footer: ReactNode
}

/** Desktop Export supplies a single dockable surface. Embedded forms report when
 * their existing output operation must keep that window and format selection open. */
export const EmbeddedExportBusyContext = createContext<((busy: boolean) => void) | null>(null)

/**
 * Shared modal shell for export dialogs (raster / SVG / sequence): backdrop,
 * centred panel, header with ✕, body, and a right-aligned footer. Each dialog
 * supplies its own options, action buttons and format-specific help topic.
 */
export default function BaseExportDialog({
  title, helpTopic, onClose, closeDisabled = false, embeddedBusy = closeDisabled, maxWidth = 'max-w-md', children, footer,
}: Props) {
  const titleId = useId()
  const reportBusy = useContext(EmbeddedExportBusyContext)
  useLayoutEffect(() => { reportBusy?.(embeddedBusy) }, [reportBusy, embeddedBusy])
  if (reportBusy) return <section aria-labelledby={titleId} className="flex min-w-0 flex-1 flex-col p-4 sm:p-5">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h3 id={titleId} className="text-sm font-semibold text-gray-100">{title}</h3>
      {helpTopic && <DocumentationHelp topic={helpTopic} />}
    </div>
    <div className="min-w-0 flex-1">{children}</div>
    <div className="flex flex-wrap justify-end gap-2 pt-3">{footer}</div>
  </section>
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={closeDisabled ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`max-h-[calc(100dvh-2rem)] overflow-y-auto bg-gray-900 border border-gray-700 rounded-lg shadow-2xl ${maxWidth} w-full mx-4 p-5`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id={titleId} className="text-sm font-semibold text-gray-200 uppercase tracking-wider">{title}</h2>
          {helpTopic && <DocumentationHelp topic={helpTopic} className="ml-auto mr-2" />}
          <button
            type="button"
            aria-label={`Close ${title}`}
            onClick={onClose}
            disabled={closeDisabled}
            className="text-gray-500 hover:text-gray-300 text-lg leading-none disabled:opacity-40"
          >
            ✕
          </button>
        </div>

        {children}

        <div className="flex justify-end gap-2 pt-3">{footer}</div>
      </div>
    </div>
  )
}
