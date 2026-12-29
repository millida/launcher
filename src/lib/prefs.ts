import { hasTauri } from '../ipc/tauri'

// localStorage in the webview is committed to disk lazily, and quitting through
// the tray kills the process before the commit lands, so the last change a user
// made was silently rolled back on the next start. These keys are mirrored into
// a file the core writes atomically; the disk copy wins on boot.
const DURABLE = [
  'm-mus-vol',
  'm-mus-muted',
  'm-mus-auto',
  'm-mus-play',
  'm-mus-radio',
  'm-mus-link-0',
  'm-mus-link-1',
  'm-mus-link-2',
  'm-mus-link-3',
  'm-mus-link-4',
  'm-mus-link-5',
  'm-mus-link-6',
  'm-mus-link-7',
  'm-sound-vol',
  'm-sound-mode',
  'm-ui-sfx',
  'm-accent',
  'm-density',
  'm-onb-done',
  'm-tour-done',
  'm-mil-ever',
  'm-hint-hosting',
  'm-seen-cosmetics',
  'm-notify-msg',
  'm-notify-play',
  'm-notify-online',
  'm-notify-request',
  'm-notify-room',
  'm-notify-gift',
  'm-beta',
  'm-remote-ui-off',
  'm-anim-char',
  'm-anim-bg',
  'm-motion',
  'm-perf-mode',
  'm-ptheme',
  'm-layout',
  'm-ptheme-prev',
  'm-ptheme-auto',
  'm-ptheme-user',
  'm-app-icon',
  'm-lang',
  'm-first-run',
  // Начало первого дня: пока он идёт, лаунчер не открывает окон сам (lib/firstDay).
  'm-first-day',
  // Лаунчер сам включил запуск с системой: ядро скажет об этом при первом таком старте (background.rs).
  'm-autostart-note',
  'm-hero-numbers',
  'm-newbie-hide',
  // «Голосовать» после выхода с сервера: по каким серверам и до какого времени молчим (lib/playedVote).
  'm-vote-quiet',
  // Первые шаги (state/firstSteps): где новичок остановился и что сделал.
  'm-first-steps',
  'm-held-invite',
  'm-newbie-hello',
  'm-newbie-server',
  'm-lag-off',
  'm-lag-pending',
  'm-live-log',
  // Ядро читает при запуске игры (engine/game/livelog.rs, HIDE_NICK_PREF): ник в живом логе → Player.
  'm-log-hide-nick',
  'm-gfx-preset',
  // Новогодняя тема (lib/festive): выключенная игроком не возвращается после выхода через трей.
  'm-festive',
  'm-festive-snow',
  // Отказ от статистики: потерянная запись молча включает отправку снова.
  'm-telemetry-off',
  // Номер установки: ядро отдаёт его из своего файла (ui_prefs). Окно с чистым профилем не заводит второй.
  'm-install-id',
  // Копия списка аккаунтов (без токенов): стёртое хранилище вебвью не «забывает» аккаунт
  // (state/accounts, restoreAccounts). Подставляется, только если своего списка нет.
  'm-accounts-backup',
  // Фон лобби (state/wallpaper): выбор своего фона не откатывается выходом через трей и перезапуском после обновления.
  'm-wp',
  'm-wp-mode',
  'm-wp-custom',
  'm-wp-gallery',
  'm-bedrock-hint',
  // Читает и ядро: одни options.txt на все сборки, пока не выключено (common_share.rs).
  'm-sync-options',
  // «Вещи не видно в игре: мод выключен» (components/ModOffNote): закрытая строка молчит неделю.
  'm-modoff-hide',
  // «Добавлять серверы в список игры» (lib/autoaddPref): отказ не возвращается после обновления.
  'm-server-autoadd',
] as const

export type PrefKey = (typeof DURABLE)[number]

const WRITE_DELAY_MS = 250
const HYDRATE_TIMEOUT_MS = 1500

const pending = new Map<PrefKey, string>()
let timer: ReturnType<typeof setTimeout> | null = null

export function readPref(key: PrefKey, fallback: string): string {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : v
  } catch {
    return fallback
  }
}

export function writePref(key: PrefKey, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
  if (!hasTauri()) return
  pending.set(key, value)
  schedule()
}

function schedule() {
  if (timer || !pending.size) return
  timer = setTimeout(() => {
    timer = null
    void flushPrefs()
  }, WRITE_DELAY_MS)
}

/** Столько раз подряд пробуем записать ключ, потом бросаем: ядро, которое не пишет, не крутит повтор вечно. */
const MAX_FAILS = 5
const fails = new Map<PrefKey, number>()

export async function flushPrefs(): Promise<void> {
  if (!hasTauri() || !pending.size) return
  const batch = [...pending]
  pending.clear()
  const { setUiPref } = await ipc()
  await Promise.all(
    batch.map(([key, value]) =>
      Promise.resolve()
        .then(() => setUiPref(key, value))
        .then(
          () => void fails.delete(key),
          (e: unknown) => {
            const n = (fails.get(key) ?? 0) + 1
            fails.set(key, n)
            if (n >= MAX_FAILS) return console.warn('[prefs] ' + key + ' was not saved to disk', e)
            if (!pending.has(key)) pending.set(key, value)
          },
        ),
    ),
  )
  schedule()
}

// i18n reads prefs and the IPC layer reaches i18n through state/ui, so a static import here would close an import cycle.
const ipc = () => import('../ipc/commands')

const timeout = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function hydratePrefs(): Promise<void> {
  if (!hasTauri()) return
  await Promise.race([load(), timeout(HYDRATE_TIMEOUT_MS)])
}

async function load(): Promise<void> {
  try {
    const { uiPrefs } = await ipc()
    const stored = await uiPrefs()
    DURABLE.forEach((key) => {
      const v = stored[key]
      // Свой номер установки у окна главнее: чужой он только там, где своего нет.
      if (typeof v === 'string' && !(key === 'm-install-id' && localStorage.getItem(key))) localStorage.setItem(key, v)
    })
  } catch {}
}
