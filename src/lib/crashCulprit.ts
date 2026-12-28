/**
 * Что окно вылета говорит о виновнике. Мод называет только загрузчик; по стеку и «Suspected Mods» ядро
 * знает лишь подозреваемого, и в окне его имени нет.
 *
 * До 24.12.2026 подозреваемого называли и выключали сами. 19 877 вылетов unknown за неделю были с одним
 * именем: Moonlight — за ненайденную текстуру, CraftedCore — за сеть, Dynamic FPS — за частицы мода Millida.
 * Спокойная игра следующей: 37 % после такого выключения, 42 % без него. Теперь подозреваемый идёт первым
 * в поиск (bisect), где его проверяет запуск.
 */
import type { CrashInfo } from '../ipc/events'
import { isOwnMod } from './crashGuardPlan'

/** Вылет без названной причины: ядро пишет «unknown», старые события — пусто. */
export const isUnknownKind = (kind: string | null | undefined) => !kind || kind === 'unknown'

/** Подозреваемые вылета для поиска: уникальные, без мода Millida (его проверяет own_mod_trial.rs). */
export function suspectsOf(info: Pick<CrashInfo, 'culprits'>): string[] {
  return [...new Set((info.culprits ?? []).filter((f) => f && !isOwnMod(f)))]
}

export type ButtonTone = 'primary' | 'secondary' | 'ghost'

/**
 * Тон кнопок окна вылета: главная одна. Есть исправление ядра — главное оно. Причины нет: лаунчер может
 * найти мод сам (alone — падает на старте, again — не первый раз подряд) — «Починить»; иначе отчёт.
 */
export function crashTones(f: { noCause: boolean; mainFix: boolean; again: boolean }): { repair: ButtonTone; milli: ButtonTone; bisect: ButtonTone; support: ButtonTone } {
  if (f.again && !f.mainFix) return { repair: 'secondary', milli: 'ghost', bisect: 'primary', support: 'secondary' }
  if (!f.noCause) return { repair: f.mainFix ? 'secondary' : 'primary', milli: 'secondary', bisect: 'secondary', support: 'secondary' }
  return { repair: 'ghost', milli: 'ghost', bisect: 'secondary', support: f.mainFix ? 'secondary' : 'primary' }
}
