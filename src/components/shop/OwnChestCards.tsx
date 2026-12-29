import { useMemo, useState, type CSSProperties } from 'react'
import { ChestLive } from '../daily/ChestLive'
import { CHEST_NAME } from '../daily/rewards'
import { nightChestOf, openChestFlow, useChestOpen } from '../daily/ChestOpen'
import { chestList, useDaily } from '../../state/daily'
import type { ChestTier, PendingChest } from '../../lib/rubies'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import '../../styles/pixel/ruby-packs.css'
import '../../styles/pixel/case-card.css'

/** Цвет уровня сундука пропуска: фон карточки, рамка и пульсирующее свечение. */
const TIER_COLOR: Record<ChestTier, string> = { COMMON: '#FFCF52', RARE: '#2F8CFF', EPIC: '#A447FF', LEGEND: '#FFB020' }
const ORDER: ChestTier[] = ['LEGEND', 'EPIC', 'RARE', 'COMMON']

/**
 * Свои неоткрытые сундуки пропуска (выданные и купленные) — карточки того же вида, что ящики, первыми в ряду:
 * по одной на уровень, бейдж «×N», кнопка «Открыть (осталось N)», пульсирующее свечение. N = 0 — карточки нет.
 * Открытие — тот же вызов, что был у блока «Мои сундуки» (openChestFlow); блока больше нет.
 */
export type OwnGroup = { tier: ChestTier; chests: PendingChest[]; /** Купленный ящик магазина: ×N встаёт на его карточку. */ caseId?: string; /** Своё название отдельной карточки. */ title?: string; /** Сундук новогодней ночи: своя карточка, в общей стопке уровня он потерялся бы. */ night?: boolean }

/** Свои неоткрытые сундуки по уровням; в DEV `?casedemo=own` без настоящих — две выдуманные группы. */
/** Открыть свой сундук общей сценой; если окно не поднялось — видимая ошибка, кнопка не молчит. */
function openOwn(g: OwnGroup, look: boolean, t: (k: string) => string) {
  try {
    openChestFlow([g.chests[0]!], look)
  } catch {
    showToast(t('Сундук не открылся, попробуй позже'), 'error')
    return
  }
  window.setTimeout(() => {
    if (!useChestOpen.getState().queue.length) showToast(t('Сундук не открылся, попробуй позже'), 'error')
  }, 700)
}

/** Только DEV: сколько демо-сундуков уже открыто (ключ — caseId или уровень), счётчик уменьшается сразу. */
const demoSpent = new Map<string, number>()

export function useOwnChests(): { groups: OwnGroup[]; busy: boolean; demo: boolean; /** `look` — окна «что внутри» ещё не видели. */ open: (g: OwnGroup, look?: boolean) => void } {
  const status = useDaily((s) => s.status)
  const pending = useDaily((s) => s.pending)
  const t = useT()
  const [, tick] = useState(0)
  const busy = useChestOpen((s) => s.queue.length > 0)
  const real = useMemo(() => {
    const list = chestList({ status, pending }).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    // Группы: купленные ящики по caseId (если служба его шлёт), остальное — по уровню.
    const out: OwnGroup[] = []
    for (const c of list.filter((x) => x.caseId)) {
      const g = out.find((x) => x.caseId === c.caseId)
      if (g) g.chests.push(c)
      else out.push({ tier: c.tier, caseId: c.caseId, chests: [c] })
    }
    const night = nightChestOf(list)
    if (night) out.push({ tier: night.tier, chests: [night], title: t('Новогодняя ночь'), night: true })
    for (const tier of ORDER) {
      const own = list.filter((c) => !c.caseId && c.tier === tier && c !== night)
      if (own.length) out.push({ tier, chests: own, title: own[0]!.title })
    }
    return out
  }, [status, pending, t])
  const demo = import.meta.env.DEV && new URLSearchParams(location.search).get('casedemo') === 'own' && !real.length
  const fake = [{ tier: 'EPIC', caseId: 'dark', chests: [{}, {}] }, { tier: 'EPIC', title: 'Сундук пропуска', chests: [{}, {}, {}] }] as unknown as OwnGroup[]
  const groups = demo ? fake.map((g) => ({ ...g, chests: g.chests.slice(demoSpent.get(g.caseId ?? g.tier) ?? 0) })).filter((g) => g.chests.length) : real
  return { groups, busy, demo, open: (g, look = true) => {
      if (!demo) return openOwn(g, look, t)
      const k = g.caseId ?? g.tier
      demoSpent.set(k, (demoSpent.get(k) ?? 0) + 1)
      tick((n) => n + 1)
    } }
}

/** Цвет уровня для бейджа ×N. */
export const ownTierColor = (tier: ChestTier) => TIER_COLOR[tier]

/**
 * Отдельная карточка для своего сундука, у которого нет ящика в продаже (пропуск, награды): тот же вид, бейдж ×N,
 * «Открыть (осталось N)» у низа. Если ящик такого вида в продаже есть — ×N и кнопка живут на его карточке (Cases.tsx).
 */
export function OwnChestCards({ groups, busy, open }: { groups: OwnGroup[]; busy: boolean; open: (g: OwnGroup) => void }) {
  const t = useT()
  return (
    <>
      {groups.map((g) => {
        const { tier, chests } = g
        const color = TIER_COLOR[tier]
        return (
          <div key={g.caseId ?? (g.night ? 'night' : tier)} className="rp rp-case is-own" data-kind="own_chest" data-id={tier} style={{ ['--ct' as string]: color, ['--rt' as string]: color, ['--ri' as string]: '#0b0d12' } as CSSProperties}>
            <span className="mk-px-ring" />
            <div className="rcs-top">
              <span className="rcs-badge">×{chests.length}</span>
            </div>
            <span className="rp-art" style={{ cursor: 'default' }}>
              <span className="rcs">
                <span className="rcs-glow" aria-hidden="true">
                  {[0, 1, 2, 3].map((k) => (
                    <i key={k} style={{ ['--k' as string]: k } as CSSProperties} />
                  ))}
                </span>
                <span className="rcs-chest">
                  <ChestLive ready tier={tier} size={160} theme={g.night ? 'newyear' : undefined} />
                </span>
              </span>
            </span>
            <b className="rp-name">{g.title || CHEST_NAME[tier]}</b>
            <button className="rp-buy" disabled={busy} data-track="own_chest_open" onClick={() => open(g)}>
              <span className="rb-l">{t('Открыть')}</span>
              <span className="rb-s">{t('осталось {n}', { n: chests.length })}</span>
            </button>
            <span className="rcs-sub" />
          </div>
        )
      })}
    </>
  )
}

/** «Мои вещи»: неоткрытые сундуки первыми. Закрыл окно новогодней ночи — сундук ждёт здесь (штаб 26.12.2026). */
export function MyChests() {
  const t = useT()
  const { groups, busy, open } = useOwnChests()
  if (!groups.length) return null
  return (
    <section className="sv-sec" data-section="my_chests">
      <div className="sh-head pk-head">
        <h2>{t('Сундуки')}</h2>
      </div>
      <div className="cs2-grid">
        <OwnChestCards groups={groups} busy={busy} open={open} />
      </div>
    </section>
  )
}
