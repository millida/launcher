import { useMemo } from 'react'
import { apiReachability } from '../ipc/commands'
import { isOfflineNick, useAccounts, type Account } from '../state/accounts'
import { anyGameRunning } from '../state/game'
import { useInstalls } from '../state/installs'
import { hasMillidaAccount } from './api'
import { launchBusy } from './launchHold'
import { backoffDelayMs } from './net/backoff'
import { enterApp, showLogin } from './session'
import {
  RETURN_PROBE_BASE_MS,
  RETURN_PROBE_CAP_MS,
  askReachability,
  offlineEntryAllowed,
  returnStep,
  verdictFresh,
  type Reachability,
} from './offlineEntryRules'
import { t } from '../i18n'

import { useOfflineEntryState } from './offlineEntryState'

export type { Reachability } from './offlineEntryRules'
export { useOfflineEntryState }

let asking: Promise<Reachability> | null = null

export function checkOfflineEntry(): Promise<Reachability> {
  if (asking) return asking
  useOfflineEntryState.setState({ checking: true })
  asking = askReachability(apiReachability)
    .then((verdict) => {
      useOfflineEntryState.setState({ verdict, at: Date.now(), checking: false })
      return verdict
    })
    .finally(() => {
      asking = null
    })
  return asking
}

const CALM_RECHECK_MS = 3_000

let watchTimer: ReturnType<typeof setTimeout> | null = null
let probes = 0

function later(ms: number, run: () => void) {
  if (watchTimer) clearTimeout(watchTimer)
  watchTimer = setTimeout(() => {
    watchTimer = null
    run()
  }, ms)
}

function stopWatch() {
  if (watchTimer) clearTimeout(watchTimer)
  watchTimer = null
  probes = 0
}

const installing = (): boolean => Object.values(useInstalls.getState().tasks).some((task) => task.state === 'run')

async function probeAgain(): Promise<void> {
  if (!useOfflineEntryState.getState().offlineSession) return
  settle(await checkOfflineEntry())
}

function settle(verdict: Reachability): void {
  const s = useOfflineEntryState.getState()
  if (!s.offlineSession) return stopWatch()
  const step = returnStep({
    verdict,
    millidaSession: hasMillidaAccount(),
    gameRunning: anyGameRunning(),
    launching: launchBusy(),
    installing: installing(),
  })
  if (step === 'done') {
    useOfflineEntryState.setState({ offlineSession: false })
    return stopWatch()
  }
  if (step === 'probe') {
    probes++
    return later(backoffDelayMs(probes, { baseMs: RETURN_PROBE_BASE_MS, capMs: RETURN_PROBE_CAP_MS }), () => void probeAgain())
  }
  if (step === 'wait') return later(CALM_RECHECK_MS, () => settle(verdict))
  if (!verdictFresh(s.at, Date.now())) return void probeAgain()
  useOfflineEntryState.setState({ offlineSession: false })
  stopWatch()
  showLogin('back-online')
}

export type OfflinePick = { accountId: string } | { nick: string }

export async function enterWithoutSignIn(pick: OfflinePick): Promise<string | null> {
  const nick = 'nick' in pick ? pick.nick.trim() : ''
  if ('nick' in pick && !isOfflineNick(nick)) return t('Ник: латиница, цифры и _, от 3 до 16 символов')
  const s = useOfflineEntryState.getState()
  const verdict = s.verdict && verdictFresh(s.at, Date.now()) ? s.verdict : await checkOfflineEntry()
  if (!offlineEntryAllowed(verdict)) return t('Войди в аккаунт Millida — это нужно один раз')
  const accounts = useAccounts.getState()
  if ('nick' in pick) {
    accounts.add({ nick, kind: 'offline' })
  } else {
    const licence = accounts.list.find((a) => a.id === pick.accountId && a.kind === 'microsoft')
    if (!licence) return t('Лицензия не найдена — выбери другую или введи ник')
    accounts.setActive(licence.id)
  }
  useOfflineEntryState.setState({ offlineSession: true })
  stopWatch()
  enterApp()
  settle(verdict)
  return null
}

export interface OfflineEntry {
  allowed: boolean
  verdict: Reachability | null
  checking: boolean
  licences: Account[]
  lastNick: string
  enter: (pick: OfflinePick) => Promise<string | null>
}

export function useOfflineEntry(): OfflineEntry {
  const verdict = useOfflineEntryState((s) => s.verdict)
  const checking = useOfflineEntryState((s) => s.checking)
  const list = useAccounts((s) => s.list)
  const active = useAccounts((s) => s.active)
  return useMemo(() => {
    const offline = list.filter((a) => a.kind === 'offline')
    return {
      allowed: offlineEntryAllowed(verdict),
      verdict,
      checking,
      licences: list.filter((a) => a.kind === 'microsoft'),
      lastNick: (offline.find((a) => a.id === active) || offline[offline.length - 1])?.nick ?? '',
      enter: enterWithoutSignIn,
    }
  }, [verdict, checking, list, active])
}
