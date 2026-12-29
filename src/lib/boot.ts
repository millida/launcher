const MIN_VISIBLE_MS = 520

const startedAt = typeof performance !== 'undefined' ? performance.now() : 0
let hidden = false

/** The opening film over the boot layer (public/intro.js): it runs before the bundle and answers when the layer may go. */
interface Intro {
  whenOver(cb: () => void): void
  /** The sound of the film has died away: it may play on over the lobby. */
  whenQuiet(cb: () => void): void
  report(): { end: string; began: number }
  clean(): void
}
const intro = (): Intro | undefined => (globalThis as { __intro?: Intro }).__intro

/** The film has ended, was skipped or never was: from here the launcher may sound and show windows of its own. */
export const introOver = (): Promise<void> => new Promise((done) => (intro() ? intro()!.whenOver(done) : done()))

/** The music of the lobby comes in after the sound of the film, never over it. */
export const introQuiet = (): Promise<void> => new Promise((done) => (intro() ? intro()!.whenQuiet(done) : done()))

/** How the opening went and when the lobby was ready under it: sent with the start-up numbers. */
export function introReport(): { end: string; began: number; ready: number } | null {
  const i = intro()
  return i ? { ...i.report(), ready: Math.round(readyAt) } : null
}
let readyAt = 0

export function hideBoot() {
  if (hidden) return
  hidden = true
  readyAt = typeof performance !== 'undefined' ? performance.now() : 0
  globalThis.performance?.mark?.('lobby-ready')
  endUpdateScreen()
  const el = document.getElementById('boot')
  if (!el) return
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : MIN_VISIBLE_MS) - startedAt
  const wait = Math.max(0, MIN_VISIBLE_MS - elapsed)
  // The lobby is ready under the film: it waits for the logo to come to rest, never the other way round.
  void introOver().then(() =>
    setTimeout(() => {
      const film = el.classList.contains('has-film')
      el.classList.add('gone')
      setTimeout(() => {
        el.remove()
        intro()?.clean()
      }, film ? 460 : 400)
    }, wait),
  )
}

/** The interface is ready under the screen of a finished update. */
function endUpdateScreen(doc: Document = document) {
  const root = doc.documentElement
  if (!root?.hasAttribute?.('data-upd')) return
  root.removeAttribute('data-upd')
  const el = doc.getElementById('upd')
  if (!el) return
  el.classList.add('gone')
  setTimeout(() => el.remove(), 400)
}

/// The splash is a full-screen opaque layer in `index.html`. Only the main
/// window ever hides it, so any other window that loads the same bundle - the
/// overlay - has to drop it before it paints over the whole screen.
export function dropBootSplash(doc: Pick<Document, 'getElementById'>) {
  doc.getElementById('boot')?.remove()
  doc.getElementById('upd')?.remove()
}
