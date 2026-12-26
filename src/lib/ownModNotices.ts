// Уведомления о моде Millida, который запуск оставил без сборки: выключен после вылетов или проверяется,
// не в нём ли дело (own_mod_trial.rs). Грузится через import() сразу после старта, в стартовый набор не входит.
import { liftMillidaModQuarantine, loadProfileSettings } from '../ipc/commands'
import { on, type OwnModReturned, type OwnModTrial } from '../ipc/events'
import { useBisect } from '../state/bisect'
import { openBuildSettings } from '../state/instance'
import { showToast, type ToastAction } from '../state/ui'
import { t, tx } from '../i18n'
import { trialResult } from './crashGuardPlan'
import { track } from './telemetry'
import { buildTag } from './telemetryPrivacy'

const TOAST_MS = 30_000

interface OwnModOff {
  profile: string
  message: string
}

/** Запуск без мода Millida после двух вылетов подряд кончился: итог в телеметрию, выключенный мод — игроку. */
function trialEnded(n: OwnModTrial) {
  const result = trialResult(n.result)
  track('crash_guard', { action: 'own_mod_trial', kind: n.kind || 'quit', steps: n.result, result }, { ok: result === 'ok' })
  if (n.result !== 'guilty') return
  // «Починить» запустило сборку без мода Millida, и она ожила: искать больше нечего.
  if (useBisect.getState().profile === n.profile && useBisect.getState().auto) useBisect.getState().close()
  const giveBack: ToastAction = {
    label: t('Вернуть'),
    run: () => {
      void liftMillidaModQuarantine(n.profile)
        .then(() => showToast(t('Косметика Millida вернётся в сборку при следующем запуске'), 'ok'))
        .catch((e) => showToast(tx(e), 'error'))
    },
  }
  showToast(t('Косметика Millida в этой сборке выключена: с ней игра вылетала'), 'error', undefined, giveBack, TOAST_MS)
}

/** Мод вернулся сам. Сборка в событии: по ней видно, как она запускалась и вылетала после этого. */
function returned(n: OwnModReturned) {
  void loadProfileSettings(n.profile)
    .catch(() => null)
    .then((s) => {
      // Не crash_guard: приёмник статистики такого события не знает и отбрасывает его.
      track('perf', { what: 'own_mod_returned', ver: n.version, build: buildTag(n.profile, s?.catalogPackSlug || null) || 'default' })
    })
  if (n.tell) showToast(t('Millida снова включён'), 'ok')
}

/** Подписка на события ядра; возвращает отписку. */
export function watchOwnMod(): () => void {
  const subs = [
    on<OwnModOff>('launch-own-mod-off', (n) =>
      showToast(n.message, 'error', undefined, { label: t('Вернуть мод'), run: () => openBuildSettings(n.profile, 'content') }),
    ),
    on<OwnModTrial>('own-mod-trial', trialEnded),
    on<OwnModReturned>('own-mod-returned', returned),
  ]
  return () => subs.forEach((s) => void s.then((off) => off?.()))
}
