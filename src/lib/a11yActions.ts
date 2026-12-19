import type { KeyboardEvent, MouseEvent } from 'react'

/**
 * Enter and Space trigger the same action as a click on a custom role="button"
 * element. Nested controls handle their own keys, so only the element itself
 * reacts.
 */
export function activateOnKey(action: () => void) {
  return (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      action()
    }
  }
}

/**
 * Click handler for a non-interactive surface (overlay background, popover
 * shell that swallows clicks, a delegated image zoom). Spread it so the markup
 * does not pretend the container itself is a button.
 */
export function surfaceClick<E extends Element = Element>(handler: (e: MouseEvent<E>) => void) {
  return { onClick: handler }
}

/** Swallow a click at an event boundary without making the container interactive. */
export function stopClick() {
  return surfaceClick((e) => e.stopPropagation())
}
