/**
 * «Починить» для сборки, которая вылетает раз за разом: поиск мода-виновника без участия игрока.
 * Чистая логика; окно — modals/BisectWizard, половины и ход поиска — ядро (engine/content/bisect.rs).
 *
 * 14 083 человека с 4+ вылетами дают 79 % вылетов (23.12.2026), а мастер просил их самих запускать игру
 * до восьми раз и отвечать на вопрос. Теперь лаунчер запускает сам, а «запустилось» — это прожить дольше
 * секунды, на которой сборка падала.
 */

/** Вылет позже — уже в игре, от действий игрока: без него он не повторится. */
export const AUTO_MAX_RAN_S = 240
const SURVIVE_MIN_S = 60
const SURVIVE_OVER_S = 30
/** Игра так и не появилась: установка встала или запуск ждёт ответа. Дальше — игрок. */
export const NO_GAME_MS = 6 * 60_000

export interface AutoSearch {
  /** check — вся сборка целиком: падает ли она сама; search — половины. */
  stage: 'check' | 'search'
  /** Столько секунд в игре — «запустилось». */
  survive: number
  /** Подозреваемые вылета: их проверяем первыми, но не называем, пока запуск не подтвердил. */
  first: string[]
}

/** Можно ли искать без игрока: сборка падает сама, на старте. */
export const canSearchAlone = (ranS: number | undefined) => typeof ranS === 'number' && ranS > 0 && ranS <= AUTO_MAX_RAN_S

export const autoSearch = (ranS: number, first: string[] = []): AutoSearch => ({ stage: 'check', survive: Math.max(SURVIVE_MIN_S, ranS + SURVIVE_OVER_S), first })

export type AutoStep =
  | 'wait'
  /** Запустить игру. */
  | 'launch'
  /** Вся сборка упала сама: ядро делит моды пополам. */
  | 'split'
  /** Вся сборка прожила дольше обычного: без игрока вылет не повторяется. */
  | 'hand-over'
  /** Ответить ядру за этот запуск. */
  | 'crashed'
  | 'started'
  /** Виновник один: ещё запуск без него одного. */
  | 'verify'
  /** Виновник подтверждён. */
  | 'finish'
  /** Поиск упёрся: показать игроку, что вышло. */
  | 'show'

export interface AutoFacts {
  auto: AutoSearch
  /** Фаза ядра; null — поиск ещё не начинали. */
  phase: 'test' | 'found' | 'stuck' | 'notMods' | null
  verified: boolean
  /** Этот шаг уже запускали. */
  launched: boolean
  running: boolean
  /** Вылет этого запуска пойман. */
  crashed: boolean
  /** Секунд в игре. */
  ranS: number
}

/** Что делать сейчас. Вызывается на каждое изменение и раз в секунду, пока идёт игра. */
export function autoStep(f: AutoFacts): AutoStep {
  if (f.auto.stage === 'search' && f.phase !== 'test') {
    if (f.phase === 'found') return f.verified ? 'finish' : 'verify'
    return f.phase === null ? 'split' : 'show'
  }
  const check = f.auto.stage === 'check'
  if (f.crashed) return check ? 'split' : 'crashed'
  if (f.running) return f.ranS >= f.auto.survive ? (check ? 'hand-over' : 'started') : 'wait'
  return f.launched ? 'wait' : 'launch'
}

/** Минут осталось, с запасом: запуски × (загрузка и проверка). */
export const minutesLeft = (runs: number, survive: number) => Math.max(1, Math.ceil(((runs + 1) * (survive + 30)) / 60))
