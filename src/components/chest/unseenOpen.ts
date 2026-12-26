import { loadBoughtCase } from '../../lib/rubies'
import { MILLIDA_USER_KEY } from '../../state/accounts'
import { useGameChest } from '../../state/gameChest'
import { showToast } from '../../state/ui'
import { t } from '../../i18n'

/**
 * Сундук открыт, а увидеть приз не успели: лаунчер закрылся или связь пропала. Номер открытия лежит на диске, пока приз не показан;
 * служба по нему отдаёт тот же итог и ничего не списывает (GET /rubies/bought-cases/<номер>). Бесплатный сундук она по номеру пока не находит (25.12.2026): ответ 404, и мы его забываем.
 */
export const UNSEEN_KEY = 'm-case-open'
const KEEP_MS = 24 * 3_600_000
const SHOW_MS = 20_000

export interface Unseen {
  caseId: string
  requestId: string
  user: string
  at: number
}

export function noteOpening(caseId: string, requestId: string): void {
  const user = localStorage.getItem(MILLIDA_USER_KEY)
  if (user) localStorage.setItem(UNSEEN_KEY, JSON.stringify({ caseId, requestId, user, at: Date.now() } satisfies Unseen))
}

/** Приз показан или открытия не было. Другое открытие, начатое следом, не трогаем. */
export function forgetOpening(requestId: string): void {
  if (readUnseen()?.requestId === requestId) localStorage.removeItem(UNSEEN_KEY)
}

export function readUnseen(): Unseen | null {
  try {
    const v = JSON.parse(localStorage.getItem(UNSEEN_KEY) ?? 'null') as Unseen | null
    if (v && typeof v.caseId === 'string' && typeof v.requestId === 'string' && typeof v.user === 'string' && Date.now() - v.at < KEEP_MS) return v
  } catch {}
  localStorage.removeItem(UNSEEN_KEY)
  return null
}

/** Служба ответила «нет такого»: списания не было. Сеть молчит — спросим в следующий раз. */
const never = (e: unknown) => /http 4(00|04)\b/.test(String(e))

/** Есть оплаченный и не показанный — предлагаем открыть. Сам он не открывается: человек мог уже нажать «Играть». */
export async function offerUnseen(): Promise<void> {
  const v = readUnseen()
  if (!v || v.user !== localStorage.getItem(MILLIDA_USER_KEY) || useGameChest.getState().link) return
  try {
    await loadBoughtCase(v.requestId)
  } catch (e) {
    if (never(e)) forgetOpening(v.requestId)
    return
  }
  if (readUnseen()?.requestId !== v.requestId) return
  showToast(t('Сундук готов'), 'ok', undefined, {
    label: t('Открыть сундук'),
    run: () => {
      forgetOpening(v.requestId)
      useGameChest.getState().come({ caseId: v.caseId, requestId: v.requestId, userId: v.user, nick: null, pid: null })
    },
  }, SHOW_MS)
}
