/** Capture on the viewport's own document before canvas placement, including
 * detached windows. Preserve the first click on other controls and dialogs. */
export function listenToViewMenu(root: HTMLElement, dismiss: () => void, escape: (event: KeyboardEvent) => void) {
  const doc = root.ownerDocument
  const overlay = (el: Element) => el.closest('dialog[open], [aria-label="2.5D settings"], [role="listbox"]')
  const outside = (event: PointerEvent) => {
    const target = event.target as Element | null
    if (!target?.closest || root.contains(target) || event.composedPath().includes(root) || overlay(target)) return
    if (target.closest('[data-testid="canvas-viewport"]') && !target.closest('button, a, input, select, textarea, [role="button"]')) {
      event.preventDefault()
      event.stopPropagation()
    }
    dismiss()
  }
  const key = (event: KeyboardEvent) => {
    const target = event.target as Element | null
    if (event.key === 'Escape' && !event.defaultPrevented && !(target?.closest && overlay(target))) escape(event)
  }
  doc.addEventListener('pointerdown', outside, true)
  doc.addEventListener('keydown', key, true)
  return () => {
    doc.removeEventListener('pointerdown', outside, true)
    doc.removeEventListener('keydown', key, true)
  }
}
