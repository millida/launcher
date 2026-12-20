import { create } from 'zustand'
import { hasTauri } from '../ipc/tauri'
import { writeVisualsPreset } from '../ipc/commands'
import { t } from '../i18n'
import { useLobby } from '../state/lobbyMode'
import type { LobbyMode } from '../state/lobbyMode'

/**
 * Набор визуалов мода Millida под стиль игры (владелец 15.12.2026): «PvP 1.8.9», «Кристаллы»,
 * «Анархии и визуалы». Выбор помнится у каждой сборки. При следующем «Играть» этой сборки ядро
 * кладёт в её папку `config/millida-preset.json` = `{"preset":"pvp189"}`; мод читает файл один раз,
 * удаляет его и включает набор на первом кадре в мире, откатить можно в игре. Поэтому файл пишется
 * один раз на выбор, а не на каждый запуск: после того как мод его удалил, лаунчер его не возвращает.
 */
export type VisualsPreset = 'pvp189' | 'crystals' | 'anarchy'

/**
 * Пока выключено (владелец 15.12.2026): мод читает набор только с PR #69 (feat/visuals-onboarding),
 * до его беты выбор ничего не делал бы в игре. Включить вместе с выпуском мода: ссылка на плашке,
 * строка в настройках и запись файла перед запуском появятся разом.
 */
export const VISUALS_PRESET_ON: boolean = false

export const VISUALS_PRESETS: readonly VisualsPreset[] = ['pvp189', 'crystals', 'anarchy']

export const isVisualsPreset = (v: unknown): v is VisualsPreset =>
  typeof v === 'string' && (VISUALS_PRESETS as readonly string[]).includes(v)

export function presetTitle(p: VisualsPreset): string {
  if (p === 'pvp189') return 'PvP 1.8.9'
  if (p === 'crystals') return t('Кристаллы')
  return t('Анархии и визуалы')
}

export function presetCaption(p: VisualsPreset): string {
  if (p === 'pvp189') return t('Метки ударов, CPS, без качки')
  if (p === 'crystals') return t('Счёт тотемов, быстрые кристаллы')
  return t('HUD цели, эффекты убийства')
}

/** Версии, под которые набор сделан, — подпись на плитке. Анархии подходят к любой. */
export function presetRange(p: VisualsPreset): string | null {
  if (p === 'pvp189') return '1.8.9'
  if (p === 'crystals') return '1.19+'
  return null
}

/** Номер версии по частям; «latest» и годовые номера (26.x) старше любой 1.x. Непонятное — null. */
function versionParts(mc: string): number[] | null {
  if (mc === 'latest') return [Number.POSITIVE_INFINITY]
  if (!/^\d+(\.\d+)*$/.test(mc)) return null
  return mc.split('.').map(Number)
}

function atLeast(mc: string, min: string): boolean | null {
  const a = versionParts(mc)
  const b = versionParts(min)
  if (!a || !b) return null
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0
    const y = b[i] || 0
    if (x !== y) return x > y
  }
  return true
}

/** Подходит ли набор к версии игры. Версия неизвестна — не спорим с игроком. */
export function presetFits(p: VisualsPreset, mc: string | null): boolean {
  if (p === 'anarchy' || !mc) return true
  if (p === 'pvp189') return mc === '1.8.9'
  return atLeast(mc, '1.19') !== false
}

/** Версия, на которую предложить перейти, если набор не подходит; null — подходит. */
export function switchVersionFor(p: VisualsPreset, mc: string | null): string | null {
  if (presetFits(p, mc)) return null
  if (p === 'pvp189') return '1.8.9'
  if (p === 'crystals') return '1.21.11'
  return null
}

/** Сборка «Minecraft <версия>», которую лобби заводит само (lib/versionBuild.ts, versionBuildName). */
const versionBuild = (version: string) => 'Minecraft ' + version

export interface VisualsTarget {
  /** Сборка, в папку которой ляжет файл. */
  profile: string
  /** Версия игры этой сборки; null — неизвестна. */
  mc: string | null
}

/**
 * Какую сборку запустит режим лобби, если это известно до «Играть»: своя сборка или сборка версии.
 * Сервер и премиум-сборка выбирают сборку при запуске — набор к ним не привязать.
 */
export function visualsTarget(mode: LobbyMode | null, profiles: readonly { name: string; version: string }[]): VisualsTarget | null {
  if (!mode) return null
  if (mode.kind === 'build') {
    const p = profiles.find((x) => x.name === mode.name)
    return { profile: mode.name, mc: p ? p.version : null }
  }
  if (mode.kind === 'version') return { profile: versionBuild(mode.version), mc: mode.version }
  return null
}

interface Choice {
  preset: VisualsPreset
  /** Файл для мода ещё не записан: запишется при ближайшем запуске сборки. */
  pending: boolean
}

type Choices = Record<string, Choice>

const KEY = 'm-visuals-preset'

export function readChoices(raw: string | null): Choices {
  const out: Choices = {}
  try {
    const v = raw ? (JSON.parse(raw) as unknown) : null
    if (!v || typeof v !== 'object') return out
    for (const [name, c] of Object.entries(v as Record<string, unknown>)) {
      const preset = c && typeof c === 'object' ? (c as { preset?: unknown }).preset : null
      if (name && isVisualsPreset(preset)) out[name] = { preset, pending: !!(c as { pending?: unknown }).pending }
    }
  } catch {}
  return out
}

function load(): Choices {
  try {
    return readChoices(localStorage.getItem(KEY))
  } catch {
    return {}
  }
}

function save(all: Choices) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {}
}

interface Picker {
  target: VisualsTarget
  /** Набор, который не подходит к версии: окно спрашивает «Переключить / Оставить». */
  offer: VisualsPreset | null
}

interface VisualsState {
  choices: Choices
  /** Открытое окно выбора. */
  picker: Picker | null
  /** Сборка, которую сейчас показывает плашка лобби (её же правит строка в настройках). */
  target: VisualsTarget | null
}

export const useVisuals = create<VisualsState>(() => ({ choices: load(), picker: null, target: null }))

function setChoices(next: Choices) {
  save(next)
  useVisuals.setState({ choices: next })
}

export const chosenPreset = (s: VisualsState, profile: string | null | undefined): VisualsPreset | null =>
  (profile && s.choices[profile]?.preset) || null

/** Плашка лобби сообщает, какую сборку она показывает. */
export function setVisualsTarget(target: VisualsTarget | null) {
  const cur = useVisuals.getState().target
  if (cur?.profile === target?.profile && cur?.mc === target?.mc) return
  useVisuals.setState({ target })
}

export function openVisualsPicker(target: VisualsTarget, offer: VisualsPreset | null = null) {
  useVisuals.setState({ picker: { target, offer } })
}

export function closeVisualsPicker() {
  useVisuals.setState({ picker: null })
}

/** Запомнить набор у сборки: файл для мода запишется при её ближайшем запуске. */
export function setVisualsPreset(profile: string, preset: VisualsPreset) {
  setChoices({ ...useVisuals.getState().choices, [profile]: { preset, pending: true } })
}

export function resetVisualsPreset(profile: string) {
  const next = { ...useVisuals.getState().choices }
  delete next[profile]
  setChoices(next)
}

/**
 * Выбор набора (плитка окна или строка настроек). Не подходит к версии — окно предлагает
 * перейти на подходящую; ничего не меняется без ответа игрока.
 */
export function pickVisuals(target: VisualsTarget, preset: VisualsPreset) {
  if (switchVersionFor(preset, target.mc)) {
    openVisualsPicker(target, preset)
    return
  }
  setVisualsPreset(target.profile, preset)
  closeVisualsPicker()
}

/** «Переключить на 1.8.9»: лобби переходит на сборку этой версии, набор запоминается у неё. */
export function switchForVisuals(target: VisualsTarget, preset: VisualsPreset) {
  const version = switchVersionFor(preset, target.mc)
  if (version) {
    useLobby.getState().pick({ kind: 'version', version })
    setVisualsPreset(versionBuild(version), preset)
  } else setVisualsPreset(target.profile, preset)
  closeVisualsPicker()
}

/** «Оставить»: версия прежняя, набор всё равно включится — что мод сможет, то применит. */
export function keepVisuals(target: VisualsTarget, preset: VisualsPreset) {
  setVisualsPreset(target.profile, preset)
  closeVisualsPicker()
}

let carried: string | null = null

/**
 * Вход на сервер может кончиться другой сборкой (моды сервера заводят свою), а выбор сделан у сборки,
 * с которой вход начинали (анархия — «Minecraft 1.21.11»). Пока идёт такой вход, выбор этой сборки
 * доезжает до той, что запустится. `null` — вход закончился.
 */
export function carryVisualsFrom(profile: string | null) {
  carried = profile
}

/**
 * Перед стартом игры: выбор, который мод ещё не получил, ложится файлом в папку сборки. Ошибка
 * записи запуск не останавливает — выбор остаётся и запишется при следующем.
 */
export async function handVisualsPreset(profile: string): Promise<void> {
  const all = useVisuals.getState().choices
  const from = all[profile]?.pending ? profile : carried && all[carried]?.pending ? carried : null
  if (!from || !hasTauri()) return
  const c = all[from]
  try {
    await writeVisualsPreset(profile, c.preset)
  } catch (e) {
    console.warn('[visuals] preset was not written', e)
    return
  }
  const now = useVisuals.getState().choices[from]
  // Пока шла запись, игрок мог выбрать другой набор: тот запишется при следующем запуске.
  if (now && now.preset === c.preset) setChoices({ ...useVisuals.getState().choices, [from]: { preset: c.preset, pending: false } })
}
