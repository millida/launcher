/**
 * Самопочинка сборок: чистая логика, без окон и сети (их делает crashGuard.ts).
 *
 * Телеметрия 2.21.0 с 10.12.2026: 27% вылетов — повтор той же сборки с той же причиной, а причину
 * почти всегда назвал сам загрузчик (missing_deps 6 323, conflict 3 419, mixin 4 125,
 * api_mismatch 2 990, wrong_mc 1 956). План починки ядро уже собирало, но его надо было нажать.
 * Теперь известную причину чиним сами после первого вылета и запускаем игру ещё раз — один раз.
 * Повтор той же причины после починки и неизвестная причина — окну вылета.
 */
import type { CrashAction, CrashInfo, OwnModTrial } from '../ipc/events'
import { pluralForm, t } from '../i18n'

/** Вердикты, где причину назвал сам загрузчик, а не догадка по стеку. */
export const PLAN_KINDS: readonly string[] = ['missing_deps', 'old_loader', 'wrong_mc', 'wrong_loader', 'missing_renderer']
/** Конфликты модов: чиним, только если загрузчик назвал моды поимённо (`loaderNamed`). */
export const CONFLICT_KINDS: readonly string[] = ['conflict', 'mixin', 'api_mismatch', 'mod_loading']
/** Шаги, которые только добавляют или подбирают версию. Выключение — отдельно, с «Вернуть». */
const SAFE_STEPS: readonly string[] = ['install-dep', 'install-deps', 'add-mod', 'set-mod-version', 'update-loader']

/** Вылет позже этого — уже не отказ загрузчика на старте. */
export const START_WINDOW_MS = 4 * 60_000
/** Та же причина после автопочинки в этот срок — окно, а не вторая починка по кругу. */
export const REPEAT_MS = 15 * 60_000
/** Вылет в этот срок после автопочинки — «recrash» в телеметрии: починка не помогла. */
export const RECRASH_MS = 10 * 60_000
/** Нехватка памяти приходит и после долгой игры: поднять кучу можно и через полчаса, это ничего не ломает. */
export const RAM_WINDOW_MS = 30 * 60_000
/** Больше автопочинок после вылета за REPEAT_MS не делаем даже с разными причинами. */
const MAX_AUTO = 2
/** Больше модов разом сами не выключаем: такую сборку разбирает человек. */
export const MAX_OFF = 5

export type GuardAction = 'auto_after_crash' | 'auto_prelaunch' | 'auto_startup' | 'manual' | 'revert' | 'force'
export type Step = [kind: string, arg: string]

export type GuardMove =
  /** План ядра: шаги и файлы, которые он выключит (для «Вернуть»). */
  | { do: 'plan'; steps: Step[]; off: string[] }
  /** Плана нет, загрузчик назвал моды: выключаем их. */
  | { do: 'disable'; off: string[] }
  /** Нехватка памяти Java: ядро предложило больше, ставим сами. */
  | { do: 'ram'; mb: number }
  | { do: 'window'; why: 'unknown' | 'late' | 'repeat' | 'nofix' }

export interface GuardAttempt {
  at: number
  action: GuardAction
  kind: string
  steps: string
  /** Уже отправлен recrash по этой починке. */
  recrash?: boolean
}

/** Наш мод не трогаем никогда: у него свой карантин по вылетам. */
export const isOwnMod = (file: string) => /(^|[-_])millida-mod-/i.test(file)

/** Имя мода без версии и расширения: sodium-fabric-0.5.3+mc1.20.1.jar → sodium-fabric. */
export const modName = (file: string) => file.replace(/\.jar(\.disabled)?$/i, '').replace(/[-_+ ]v?\d.*$/, '') || file

const stepFile = ([kind, arg]: Step) => (kind === 'disable-mod' || kind === 'set-mod-version' ? arg.split('|')[0] : '')

/** Шаги fix-plan ядра или null, если плана нет или он нечитаем. */
export function planSteps(actions: readonly CrashAction[] | null | undefined): Step[] | null {
  const plan = (actions ?? []).find((a) => a.kind === 'fix-plan')
  if (!plan?.arg) return null
  let raw: unknown
  try {
    raw = JSON.parse(plan.arg)
  } catch {
    return null
  }
  if (!Array.isArray(raw) || !raw.length) return null
  const out: Step[] = []
  for (const s of raw) {
    if (!Array.isArray(s) || typeof s[0] !== 'string' || typeof s[1] !== 'string') return null
    out.push([s[0], s[1]])
  }
  return out
}

/** Объём из кнопки `set-ram` ядра при нехватке памяти (МБ), 0 — кнопки нет или объём негодный. */
export function ramOffer(kind: string | undefined, actions: readonly CrashAction[] | null | undefined): number {
  if (kind !== 'oom') return 0
  const mb = Number((actions ?? []).find((a) => a.kind === 'set-ram')?.arg)
  return Number.isInteger(mb) && mb >= 512 && mb <= 65536 ? mb : 0
}

/** Гигабайты для человека так же, как в ядре: 6144 → 6, 5120 → 5. */
export const gbLabel = (mb: number) => Math.floor((mb + 512) / 1024)

export const ramText = (mb: number) => t('Не хватило памяти — дали {n} ГБ', { n: gbLabel(mb) })

export interface CrashFacts {
  info: Pick<CrashInfo, 'profile' | 'kind' | 'actions' | 'culprits' | 'loaderNamed'>
  /** Когда игра стартовала; 0 — неизвестно. */
  startedAt: number
  now: number
  /** Прошлые автопочинки этой сборки. */
  history: readonly GuardAttempt[]
  /** Моды, которые игрок вернул кнопкой «Вернуть»: сами их больше не выключаем. */
  kept: readonly string[]
}

/** Что делать с вылетом: починить самим (план или выключение) или показать окно вылета. */
export function guardMove({ info, startedAt, now, history, kept }: CrashFacts): GuardMove {
  const kind = info.kind ?? ''
  const conflict = CONFLICT_KINDS.includes(kind)
  const ram = ramOffer(kind, info.actions)
  if (!info.profile || (!ram && !conflict && !PLAN_KINDS.includes(kind))) return { do: 'window', why: 'unknown' }
  if (!(startedAt > 0 && now - startedAt < (ram ? RAM_WINDOW_MS : START_WINDOW_MS))) return { do: 'window', why: 'late' }
  const recent = history.filter((a) => a.action === 'auto_after_crash' && now - a.at < REPEAT_MS)
  if (recent.length >= MAX_AUTO || recent.some((a) => a.kind === kind)) return { do: 'window', why: 'repeat' }
  if (ram) return { do: 'ram', mb: ram }
  // Конфликт по догадке (стек, «Suspected Mods») — не повод менять сборку без человека.
  if (conflict && !info.loaderNamed) return { do: 'window', why: 'nofix' }
  const offOk = (off: string[]) => off.length <= MAX_OFF && (!off.length || !!info.loaderNamed) && !off.some((f) => kept.includes(f))
  const steps = planSteps(info.actions)
  if (steps) {
    const mine = steps.filter((s) => !isOwnMod(stepFile(s)))
    const off = mine.filter((s) => s[0] === 'disable-mod').map((s) => s[1])
    const known = mine.every((s) => SAFE_STEPS.includes(s[0]) || s[0] === 'disable-mod')
    return mine.length && known && offOk(off) ? { do: 'plan', steps: mine, off } : { do: 'window', why: 'nofix' }
  }
  if (conflict) {
    const off = [...new Set(info.culprits ?? [])].filter((f) => f && !isOwnMod(f))
    if (off.length && offOk(off)) return { do: 'disable', off }
  }
  return { do: 'window', why: 'nofix' }
}

/** Шаг «Вернуть, как работало» в телеметрии и в памяти о починках. */
export const GOOD_STEP = 'restore-good'
/** С какого вылета подряд возвращаем рабочие моды сами: первый игрок ещё может поправить сам. */
export const GOOD_ROW = 2
/** Вылеты, в которых моды сборки ни при чём: память, видеокарта, Java, файлы игры. */
const NOT_MODS: readonly string[] = ['disk_full', 'oom', 'system_memory', 'jvm_fatal', 'java_version', 'java_repaired', 'java_headless', 'auth_cert', 'app_control', 'corrupt_files', 'no_log', 'resourcepack', 'audio']

/** Сборка падает на старте второй раз подряд, а с прежними модами работала: возвращаем их сами. */
export function goodMove(info: Pick<CrashInfo, 'profile' | 'kind' | 'actions' | 'row' | 'ranS'>, history: readonly GuardAttempt[], keptBroken: boolean): boolean {
  const kind = info.kind ?? ''
  if (keptBroken || (info.row ?? 0) < GOOD_ROW || NOT_MODS.includes(kind) || kind.startsWith('gpu') || kind.endsWith('_driver')) return false
  if ((info.ranS ?? 0) * 1000 > START_WINDOW_MS) return false
  return (info.actions ?? []).some((a) => a.kind === GOOD_STEP) && !history.some((a) => a.steps === GOOD_STEP)
}

/** Шаги коротко для телеметрии: install-dep:sodium,disable:iris. */
export function stepsCode(steps: readonly Step[]): string {
  const one = ([kind, arg]: Step) => {
    const head = arg.split('|')[0]
    if (kind === 'disable-mod') return 'disable:' + modName(head)
    if (kind === 'set-mod-version') return 'version:' + modName(head)
    if (kind === 'update-loader') return 'loader:' + head
    return head ? kind + ':' + head : kind
  }
  return steps.map(one).join(',').slice(0, 200)
}

export interface Healed {
  installed: string[]
  moved: string[]
  off: string[]
  /** Моды, которым сменили версию, уже словами: «Iris 1.8.14 → 1.8.12». */
  swapped?: string[]
}

const KNOWN: Record<string, string> = { 'fabric-api': 'Fabric API', fabric_api: 'Fabric API', 'cloth-config': 'Cloth Config', 'cloth_config': 'Cloth Config', architectury: 'Architectury API', geckolib: 'GeckoLib', sodium: 'Sodium', iris: 'Iris', jei: 'JEI', mezz_config: 'JEI', 'forge-config-api-port': 'Forge Config API Port', fabric_language_kotlin: 'Fabric Language Kotlin', 'fabric-language-kotlin': 'Fabric Language Kotlin', modmenu: 'Mod Menu', yacl: 'YACL', yet_another_config_lib_v3: 'YACL', balm: 'Balm', puzzleslib: 'Puzzles Lib', sable: 'Sable', create: 'Create' }

/** Название зависимости для человека: известное — как у автора, иначе id словами с заглавной. */
export function depTitle(id: string): string {
  const k = id.trim().toLowerCase()
  return KNOWN[k] ?? k.split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
}

/** Что сделал план — для уведомления. */
export function healedBy(steps: readonly Step[]): Healed {
  const h: Healed = { installed: [], moved: [], off: [] }
  for (const [kind, arg] of steps) {
    const head = arg.split('|')[0]
    if (kind === 'install-dep' || kind === 'add-mod') h.installed.push(depTitle(head))
    else if (kind === 'install-deps') h.installed.push(t('зависимости'))
    else if (kind === 'set-mod-version') h.moved.push(modName(head))
    else if (kind === 'update-loader') h.moved.push(t('загрузчик'))
    else if (kind === 'disable-mod') h.off.push(modName(head))
  }
  return h
}

const names = (list: readonly string[]) => {
  const uniq = [...new Set(list)]
  const head = uniq.slice(0, 3).join(', ')
  return uniq.length > 3 ? t('{names} и ещё {n}', { names: head, n: uniq.length - 3 }) : head
}

/** «Починили сборку: докачали X; выключили Y». Пусто — сказать нечего. */
export function healedText(h: Healed): string {
  const parts = [
    h.installed.length ? t('докачали {list}', { list: names(h.installed) }) : '',
    h.swapped?.length ? t('сменили версию {list}', { list: names(h.swapped) }) : '',
    h.moved.length ? t('обновили {list}', { list: names(h.moved) }) : '',
    h.off.length ? t('выключили {list}', { list: names(h.off) }) : '',
  ].filter(Boolean)
  return parts.length ? t('Починили сборку: {what}', { what: parts.join('; ') }) : ''
}

/** Номер версии без хвоста про игру и загрузчик: «1.8.14-beta.1+mc1.21.1» → «1.8.14-beta.1», «1.21.1-5.4.4» как есть. */
const shortNumber = (v: string) => v.replace(/\+.*$/, '')

/** «Iris 1.8.14-beta.1 → 1.8.12»: человек видит, что на что поменяли. Номера одинаковы без хвоста — показываем целиком. */
export function swapNames(swaps: readonly { title: string; from: string; to: string }[]): string[] {
  return swaps.map((s) => {
    const [from, to] = shortNumber(s.from) === shortNumber(s.to) ? [s.from, s.to] : [shortNumber(s.from), shortNumber(s.to)]
    return from && to ? `${s.title} ${from} → ${to}` : s.title
  })
}

/** Одна строка о смене версий для итога обхода сборок. */
export const swapsText = (swaps: readonly { title: string; from: string; to: string }[]) => t('сменили версию {list}', { list: names(swapNames(swaps)) })

/** Моды, которые сменили версию, но прежний файл не сохранился: о них говорим без «Вернуть». */
export const movedOnly = (n: { moved: readonly string[]; swaps?: readonly { title: string }[] }): string[] =>
  (n.swaps?.length ?? 0) >= n.moved.length ? [] : n.moved.filter((x) => !n.swaps?.some((s) => s.title === x))

/** «Включили Sodium — без него не запустятся: Sodium Extra». */
export function switchedOnText(mods: readonly { title: string; by: readonly string[] }[]): string {
  const mod = names(mods.map((m) => m.title))
  const back = new Set(mods.map((m) => m.title))
  const by = mods.flatMap((m) => m.by).filter((x) => !back.has(x))
  return by.length ? t('Включили {mod} — без него не запустятся: {list}', { mod, list: names(by) }) : t('Включили {mod}', { mod })
}

export const sweepText = (n: number) => t('Починили {n} {builds}', { n, builds: pluralForm(n, t('сборку'), t('сборки'), t('сборок')) })

/** Вид поломки до запуска для телеметрии: missing_dep, wrong_version или оба. */
export function prelaunchKind(n: { installed: readonly string[]; moved: readonly string[]; failed: readonly string[] }): string {
  return [n.installed.length ? 'missing_dep' : '', n.moved.length || n.failed.length ? 'wrong_version' : ''].filter(Boolean).join('+') || 'none'
}

// ─── Память о починках ─────────────────────────────────────────────────────

const KEY = 'm-crash-guard'
const KEPT_KEY = 'm-crash-guard-kept'
const TTL_MS = 24 * 3600_000
const KEEP = 5
const KEPT_MAX = 40

function readAll<T>(key: string): Record<string, T> {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

function writeAll(key: string, all: Record<string, unknown>) {
  try {
    localStorage.setItem(key, JSON.stringify(all))
  } catch {}
}

export function guardHistory(profile: string, now = Date.now()): GuardAttempt[] {
  const list = readAll<GuardAttempt[]>(KEY)[profile]
  return Array.isArray(list) ? list.filter((a) => a && now - a.at < TTL_MS) : []
}

export function recordAttempt(profile: string, a: Omit<GuardAttempt, 'at'>, now = Date.now()) {
  if (!profile) return
  const all = readAll<GuardAttempt[]>(KEY)
  for (const k of Object.keys(all)) {
    all[k] = (Array.isArray(all[k]) ? all[k] : []).filter((x) => x && now - x.at < TTL_MS)
    if (!all[k].length) delete all[k]
  }
  all[profile] = [...(all[profile] ?? []), { ...a, at: now }].slice(-KEEP)
  writeAll(KEY, all)
}

/**
 * Вылет сборки в RECRASH_MS после её автопочинки: возвращает эту починку один раз
 * (для телеметрии recrash) и помечает её.
 */
export function takeRecrash(profile: string, now = Date.now()): GuardAttempt | null {
  const all = readAll<GuardAttempt[]>(KEY)
  const list = Array.isArray(all[profile]) ? all[profile] : []
  const hit = [...list].reverse().find((a) => a && a.action.startsWith('auto_') && !a.recrash && now - a.at < RECRASH_MS)
  if (!hit) return null
  hit.recrash = true
  writeAll(KEY, all)
  return hit
}

/** Сборка отыграла спокойно: прошлые починки помогли, счёт начинается заново. */
export function clearGuard(profile: string) {
  if (keptBroken(profile)) {
    const { [profile]: _, ...rest } = readAll<number>(BROKEN_KEY)
    writeAll(BROKEN_KEY, rest)
  }
  const all = readAll<GuardAttempt[]>(KEY)
  if (!all[profile]) return
  delete all[profile]
  writeAll(KEY, all)
}

export function keptMods(profile: string): string[] {
  const list = readAll<string[]>(KEPT_KEY)[profile]
  return Array.isArray(list) ? list.filter((f) => typeof f === 'string') : []
}

/** Игрок вернул моды: это его решение, сами их больше не выключаем. */
export function keepMods(profile: string, files: readonly string[]) {
  if (!profile || !files.length) return
  const all = readAll<string[]>(KEPT_KEY)
  all[profile] = [...new Set([...(Array.isArray(all[profile]) ? all[profile] : []), ...files])].slice(-KEPT_MAX)
  writeAll(KEPT_KEY, all)
}

const BROKEN_KEY = 'm-crash-guard-broken'

/** Игрок отменил возврат: новые моды ему нужны, сами их больше не меняем до следующей удачной игры. */
export function keepBroken(profile: string) {
  if (!profile) return
  writeAll(BROKEN_KEY, { ...readAll<number>(BROKEN_KEY), [profile]: 1 })
}

export const keptBroken = (profile: string) => readAll<number>(BROKEN_KEY)[profile] === 1

// ─── Обход сборок после старта ─────────────────────────────────────────────

const SWEEP_KEY = 'm-crash-guard-sweep'
/** Обходим сборки не чаще: сеть не долбим, диск не читаем на каждом открытии. */
export const SWEEP_EVERY_MS = 6 * 3600_000
const MODDED = ['fabric', 'quilt', 'forge', 'neoforge']

export function sweepDue(now = Date.now()): boolean {
  try {
    return now - Number(localStorage.getItem(SWEEP_KEY) || 0) >= SWEEP_EVERY_MS
  } catch {
    return false
  }
}

export function markSwept(now = Date.now()) {
  try {
    localStorage.setItem(SWEEP_KEY, String(now))
  } catch {}
}

/** Сборки с модами — только у них есть что докачать. */
export function sweepList(profiles: readonly { name: string; fabric?: boolean; loader?: string | null }[]): string[] {
  return profiles.filter((p) => p.name && (MODDED.includes((p.loader ?? '').toLowerCase()) || (!p.loader && p.fabric))).map((p) => p.name)
}

/** Помогла ли проверка без мода Millida: нашли виновника, сборка падает и без него, ответа нет. */
export function trialResult(verdict: OwnModTrial['result']): 'ok' | 'recrash' | 'fail' {
  if (verdict === 'guilty') return 'ok'
  return verdict === 'unclear' ? 'fail' : 'recrash'
}
