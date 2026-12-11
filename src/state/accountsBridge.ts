// What the core tells this window about the account list and the game's account menu (engine/accounts/bridge.rs):
// the list the game changed, the sign-in screen the game asked for, a game that was started again under another account.
import { runningGames } from '../ipc/commands'
import {
  listenAccountsAdd,
  listenAccountsChanged,
  listenAccountsSwitched,
  listenAccountsSwitchFailed,
} from '../ipc/events'
import type { UnlistenFn } from '../ipc/tauri'
import { setGameSession, showLaunchError } from '../lib/launch'
import { t } from '../i18n'
import { showToast } from './ui'
import { refreshSessionState } from '../lib/secure'
import { openAccountAdd } from './accountAdd'
import { hydrateAccountsFromCore, type CoreBook } from './accounts'
import { useGame } from './game'

export function startAccountsBridge(): () => void {
  const stops: Array<UnlistenFn | null> = []
  let off = false
  const keep = (p: Promise<UnlistenFn | null>) =>
    void p.then((u) => {
      if (off) u?.()
      else stops.push(u)
    })

  keep(
    listenAccountsChanged((book) => {
      // A removed account's session is gone from the core too: the session flags are asked again.
      void hydrateAccountsFromCore(book as unknown as CoreBook).then((changed) => (changed ? refreshSessionState() : undefined))
    }),
  )
  keep(listenAccountsAdd(() => openAccountAdd()))
  keep(
    listenAccountsSwitched(({ profile }) => {
      // The core started the build again without this window: the session and the running list are told here.
      void runningGames()
        .then((list) => useGame.getState().setList(list || []))
        .catch(() => {})
      setGameSession(profile)
    }),
  )
  keep(
    listenAccountsSwitchFailed(({ error }) => {
      // The core names the one failure that is not a launch error by a code; the words are already translated texts.
      if (error === 'game-not-closed') showToast(t('Не удалось остановить игру: {error}', { error: t('Не отвечает') }), 'error')
      else showLaunchError(error)
    }),
  )
  return () => {
    off = true
    for (const u of stops) u?.()
  }
}
