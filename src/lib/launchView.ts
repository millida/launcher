import { FIRST_WINDOW_MS } from './windowEta'

export const PL_STAGES = ['Проверка файлов', 'Java', 'Ассеты и библиотеки', 'Запуск игры']

export const REPAIR_STAGES = ['Файлы игры', 'Java', 'Ассеты и библиотеки', 'Моды и контент']

export interface PrelaunchView {
  open: boolean
  stage: number
  pct: number
  mode: 'launch' | 'repair'
  label?: string | null
  msg?: string | null
  waiting?: string
  waitingSince?: number
  waitingMs?: number
}

/// The files counter of the core's message: "Ассеты 1200/3577" → "1200/3577". It moves when a percent does not.
export const prelaunchCounter = (msg?: string | null): string => /\d+\/\d+/.exec(msg ?? '')?.[0] ?? ''

export function prelaunchStageName(pl: Pick<PrelaunchView, 'stage' | 'mode' | 'label'>): string {
  if (pl.label) return pl.label
  const stages = pl.mode === 'repair' ? REPAIR_STAGES : PL_STAGES
  const at = Math.max(0, Math.min(Math.floor(pl.stage) || 0, stages.length - 1))
  return stages[at]!
}

/** С числом файлов рядом полное имя этапа не влезало: у новичка на первой установке «Ассеты и библиоте… 1200/3577». */
const COUNTED: Readonly<Record<string, string>> = { 'Ассеты и библиотеки': 'Файлы игры' }

export const prelaunchPct = (pct: number): number => Math.max(0, Math.min(100, Math.round(Number.isFinite(pct) ? pct : 0)))

export type PlayButtonState =
  | { kind: 'play' }
  | { kind: 'installing'; stage: string; pct: number; count?: string }
  | { kind: 'opening'; profile: string; since: number; expected: number }
  | { kind: 'stop'; profile: string }

export interface PlayButtonInput {
  modeKind: 'build' | 'version' | 'premium' | 'server' | null
  selected: string | null
  running: readonly string[]
  prelaunch: PrelaunchView
}

/// A game already running for the chosen mode turns the launch button into its stop
/// button: a second copy of the same build shares its worlds. A preparation in
/// progress wins over both, so the button never flips to "stop" under the cursor
/// in the moment between "the process started" and "the progress closed".
export function playButtonState({ modeKind, selected, running, prelaunch }: PlayButtonInput): PlayButtonState {
  if (prelaunch.open && prelaunch.waiting && prelaunch.waitingSince)
    return { kind: 'opening', profile: prelaunch.waiting, since: prelaunch.waitingSince, expected: prelaunch.waitingMs || FIRST_WINDOW_MS }
  if (prelaunch.open) {
    const count = prelaunchCounter(prelaunch.msg)
    const stage = prelaunchStageName(prelaunch)
    return { kind: 'installing', stage: (count && COUNTED[stage]) || stage, pct: prelaunchPct(prelaunch.pct), ...(count ? { count } : {}) }
  }
  if (modeKind === 'build') return selected && running.includes(selected) ? { kind: 'stop', profile: selected } : { kind: 'play' }
  if (modeKind && running.length) return { kind: 'stop', profile: running[running.length - 1]! }
  return { kind: 'play' }
}
