import { create } from 'zustand'
import { readPref, writePref } from '../lib/prefs'

/**
 * Первые шаги (23.12.2026): настройка персонажа в самом лобби вместо боковой карточки и мастера.
 * Скин -> нимб -> друг -> игра, один шаг на экране. Здесь только состояние: где игрок и что сделано.
 * Награды платит служба (state/newbie), интерфейс — components/lobby/FirstSteps и Hotbar.
 */
export const STEP_IDS = ['skin', 'halo', 'friend', 'play'] as const
export type StepId = (typeof STEP_IDS)[number]
export type Mark = 'done' | 'skip'
export type Marks = Partial<Record<StepId, Mark>>
/** off — пути нет; on — шаги на экране; paused — в лобби стоит хотбар. */
export type StepsPhase = 'off' | 'on' | 'paused'

const SAVE_KEY = 'm-first-steps'
/** Путь пройден или закрыт: лобби больше его не предлагает. */
const OVER = 'over'
const DONE_KEY = 'm-onb-done'
const HIDE_KEY = 'm-newbie-hide'

export interface FirstStepsState {
  phase: StepsPhase
  step: StepId
  marks: Marks
  /** Первый показ ждёт ответов службы: иначе старожилу мелькнул бы шаг, который у него сделан. */
  settled: boolean
  /** Осколки, что пришли только что: всплывают над своей ячейкой. */
  gain: { step: StepId; n: number } | null
}

export const useFirstSteps = create<FirstStepsState>(() => ({ phase: 'off', step: 'skin', marks: {}, settled: false, gain: null }))

/** Гостю без аккаунта Millida скин, нимб и друзья недоступны: у него один шаг — игра. */
export const GUEST_CLOSED: readonly StepId[] = ['skin', 'halo', 'friend']

/** Следующий нетронутый шаг после `from`, затем нетронутые раньше него; потом игра, если не сыграна. null — всё сделано. */
export function nextStep(marks: Marks, from: StepId | null = null, closed: readonly StepId[] = []): StepId | null {
  const start = from ? STEP_IDS.indexOf(from) + 1 : 0
  const round = [...STEP_IDS.slice(start), ...STEP_IDS.slice(0, start)]
  const fresh = round.find((id) => !marks[id] && !closed.includes(id))
  if (fresh) return fresh
  return marks.play === 'done' ? null : 'play'
}

/** С чего продолжить из лобби: первый несделанный, пропущенные тоже. */
export const resumeStep = (marks: Marks, closed: readonly StepId[] = []): StepId | null =>
  STEP_IDS.find((id) => marks[id] !== 'done' && !closed.includes(id)) ?? null

export const doneCount = (marks: Marks): number => STEP_IDS.filter((id) => marks[id] === 'done').length

export interface StepFacts {
  /** Гардероб ответил и своего скина нет; null — не ответил. */
  bare: boolean | null
  gift: 'asking' | 'ready' | 'gone' | 'failed'
  friends: number
  played: boolean
}

/** Что уже сделано по ответам службы и этого компьютера. Сделанное не снимается. */
export function marksOf(marks: Marks, f: StepFacts): Marks {
  const next: Marks = { ...marks }
  if (f.bare === false) next.skin = 'done'
  if (f.gift === 'gone') next.halo = 'done'
  if (f.friends > 0) next.friend = 'done'
  if (f.played) next.play = 'done'
  return next
}

const sameMarks = (a: Marks, b: Marks) => STEP_IDS.every((id) => a[id] === b[id])

interface Saved {
  phase: 'on' | 'paused'
  step: StepId
  marks: Marks
}

export function parseSaved(raw: string): Saved | null {
  try {
    const v = JSON.parse(raw) as Partial<Saved> | null
    if (!v || (v.phase !== 'on' && v.phase !== 'paused') || !STEP_IDS.includes(v.step as StepId)) return null
    const marks: Marks = {}
    for (const id of STEP_IDS) {
      const m = v.marks?.[id]
      if (m === 'done' || m === 'skip') marks[id] = m
    }
    return { phase: v.phase, step: v.step as StepId, marks }
  } catch {
    return null
  }
}

function save() {
  const { phase, step, marks } = useFirstSteps.getState()
  writePref(SAVE_KEY, phase === 'off' ? OVER : JSON.stringify({ phase, step, marks }))
}

function put(patch: Partial<FirstStepsState>) {
  useFirstSteps.setState(patch)
  save()
}

/** Столько на старте ждём службу: дольше место под хотбар по одной записи не держим. */
const HOLD_MS = 12_000
/** Путь впереди или начат: под героем стоит хотбар (на старте — по записанному, пока служба не ответила). */
export const stepsAhead = (sinceStart = performance.now()): boolean =>
  useFirstSteps.getState().phase !== 'off' || (sinceStart < HOLD_MS && !!parseSaved(readPref(SAVE_KEY, '')))

/** Служба ответила, что новичком он больше не считается: брошенный путь забываем, иначе лобби держит место под хотбар. */
export function dropFirstSteps(): void {
  if (useFirstSteps.getState().phase === 'off' && parseSaved(readPref(SAVE_KEY, ''))) writePref(SAVE_KEY, '')
}

/** Герой запрыгивает в портал, потом путь закрывается. */
const PLAYED_AFTER_MS = 1100
let watching = false
function watchGame() {
  if (watching || typeof window === 'undefined') return
  watching = true
  window.addEventListener('mc-started', () => setTimeout(firstStepsPlayed, PLAYED_AFTER_MS))
}

/** Первый вход в лаунчер: новый путь с начала, прерванный — с того же места. */
export function openFirstSteps(): void {
  if (useFirstSteps.getState().phase !== 'off') return
  watchGame()
  const was = parseSaved(readPref(SAVE_KEY, ''))
  put(was ? { ...was, settled: false, gain: null } : { phase: 'on', step: 'skin', marks: {}, settled: false, gain: null })
}

/** Аккаунт новичка, который прошёл старый мастер: шаги ждут его хотбаром в лобби, сами не открываются. */
export function offerFirstSteps(facts: StepFacts): void {
  const saved = readPref(SAVE_KEY, '')
  if (useFirstSteps.getState().phase !== 'off' || saved === OVER || readPref(HIDE_KEY, '') === '1') return
  const was = parseSaved(saved)
  const marks = marksOf(was?.marks ?? {}, facts)
  const step = resumeStep(marks)
  if (!step) return
  watchGame()
  put({ phase: 'paused', step, marks, settled: true, gain: null })
}

/** Факты пришли: сделанное отмечено, первый показ встаёт на первый несделанный шаг. */
export function settleFirstSteps(facts: StepFacts, closed: readonly StepId[] = []): void {
  const s = useFirstSteps.getState()
  if (s.phase === 'off') return
  const marks = marksOf(s.marks, facts)
  if (s.settled) {
    if (!sameMarks(marks, s.marks)) put({ marks })
    return
  }
  const here = marks[s.step] !== 'done' && !closed.includes(s.step) ? s.step : null
  const step = here ?? (s.phase === 'on' ? nextStep(marks, null, closed) : resumeStep(marks, closed))
  if (!step || STEP_IDS.every((id) => marks[id] === 'done')) {
    useFirstSteps.setState({ marks, settled: true })
    return finishFirstSteps()
  }
  put({ marks, step, settled: true })
}

function move(marks: Marks, closed: readonly StepId[]) {
  const { step } = useFirstSteps.getState()
  const next = nextStep(marks, step, closed)
  if (!next) put({ marks, phase: resumeStep(marks, closed) ? 'paused' : 'off' })
  else put({ marks, step: next })
}

export function markStep(id: StepId, mark: Mark): void {
  const { marks } = useFirstSteps.getState()
  if (marks[id] === 'done' || marks[id] === mark) return
  put({ marks: { ...marks, [id]: mark } })
}

/** Шаг сделан — дальше. */
export function completeStep(id: StepId, closed: readonly StepId[] = []): void {
  markStep(id, 'done')
  move(useFirstSteps.getState().marks, closed)
}

/** «Пропустить»: шаг остаётся в хотбаре и доступен позже. Пропуск игры — уход в лобби. */
export function skipStep(closed: readonly StepId[] = []): void {
  const { step, marks } = useFirstSteps.getState()
  if (step === 'play') return pauseFirstSteps()
  move(marks[step] ? marks : { ...marks, [step]: 'skip' }, closed)
}

export function goStep(step: StepId): void {
  put({ step, phase: 'on', settled: true })
}

export function pauseFirstSteps(): void {
  if (useFirstSteps.getState().phase === 'on') put({ phase: 'paused' })
}

/** Игра запустилась: главное сделано. Мастера больше нет; несделанное ждёт хотбаром в лобби. */
export function firstStepsPlayed(): void {
  writePref(DONE_KEY, '1')
  const s = useFirstSteps.getState()
  if (s.phase === 'off') return
  const marks: Marks = { ...s.marks, play: 'done' }
  const left = resumeStep(marks)
  put(left ? { marks, step: left, phase: 'paused' } : { marks, phase: 'off' })
}

export function finishFirstSteps(): void {
  writePref(DONE_KEY, '1')
  put({ phase: 'off' })
}

/** Крестик у хотбара в лобби: больше не показывать. */
export function hideFirstSteps(): void {
  writePref(HIDE_KEY, '1')
  finishFirstSteps()
}

let gainTimer: ReturnType<typeof setTimeout> | undefined
export function showGain(step: StepId, n: number): void {
  if (n <= 0) return
  useFirstSteps.setState({ gain: { step, n } })
  clearTimeout(gainTimer)
  gainTimer = setTimeout(() => useFirstSteps.setState({ gain: null }), 1800)
}
