import { useEscClose } from '../ModalX'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { create } from 'zustand'
import { Milli } from './Milli'
import { PxArt } from './px'
import { PxIcon } from '../PxIcon'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { daysWord } from '../daily/track'
import { useSeasonTotals } from '../daily/passTotals'
import { chestCount } from '../daily/plusPass'
import { useDaily } from '../../state/daily'
import { closeMilli, useMilli } from '../../state/milli'
import { useUi } from '../../state/ui'
import { milliLook, milliPlanNumbers } from '../../lib/milli'
import { loadCosmeticCatalog, type PlusTier } from '../../lib/gameProfile'
import { plusPrice, useMoney } from '../../lib/useMoney'
import { PlusTermSegs, plusTermMonths, plusTermPrice, resetPlusTerm, usePlusTerm } from '../shop/PlusTerms'
import '../../styles/pixel/plus.css'
import '../../styles/pixel/milli-plus.css'
import { intlTag, t, useT } from '../../i18n'
import { liveInterval } from '../../lib/liveInterval'

/*
 * PLUS прямо в чате Милли (владелец 05.10.2026). Своего «стиля» нет: те же детали, что на экране
 * PLUS и в магазине — полосы «Без PLUS / PLUS» (lp-bars, lp-kinds), карточки наград sh-perk-card
 * (рубины, сундук), золото --m-rarity-legendary, переключатель segs и кнопки лаунчера.
 * Милли в короне — тот же спрайт (crown). Цифры живые: лимиты /catalog/milli/limits,
 * рубины и сундук — дорожка PLUS текущего сезона (как Plus.tsx).
 */

export const useMilliPlusSheet = create<{ open: boolean; src: string }>(() => ({ open: false, src: '' }))

export function openPlusSheet(src: string) {
  useMilliPlusSheet.setState({ open: true, src })
}

const closeSheet = () => useMilliPlusSheet.setState({ open: false })

const fmt = (v: number) => v.toLocaleString(intlTag())

/** Вещи для витрины: те же, что на экране PLUS (Plus.tsx LOOT), добор — самые редкие из магазина с картинкой. */
const LOOT = ['FIRE_WINGS_REMASTER', 'AXOLOTL', 'CHERRY_BLOSSOM_PARTICLES', 'NITRO_GEM', 'ANGEL_WINGS', 'CAPYBARA']
const RANK: Record<string, number> = { LEGENDARY: 0, EPIC: 1, RARE: 2, UNCOMMON: 3, COMMON: 4 }
const POOL = 12
type Loot = { id: string; name: string; preview: string; rarity: string }
let lootCache: Loot[] | null = null
function useLoot(): Loot[] {
  const [loot, setLoot] = useState<Loot[]>(lootCache ?? [])
  useEffect(() => {
    if (lootCache) return
    let alive = true
    loadCosmeticCatalog()
      .then((c) => {
        const shop = c.items.filter((i) => i.channel === 'SHOP' && !i.staffOnly && i.preview && !i.name.startsWith('('))
        const by = new Map(shop.map((i) => [((i as { baseId?: string }).baseId || i.id) as string, i]))
        const picked = LOOT.map((id) => by.get(id)).filter((i): i is NonNullable<typeof i> => !!i)
        const rest = shop.filter((i) => !picked.includes(i)).sort((a, b) => (RANK[(a.rarity || '').toUpperCase()] ?? 5) - (RANK[(b.rarity || '').toUpperCase()] ?? 5))
        for (const i of rest) if (picked.length < POOL && !picked.some((x) => x.preview === i.preview)) picked.push(i)
        lootCache = picked.map((i) => ({ id: i.id, name: i.name, preview: i.preview!, rarity: (i.rarity || '').toLowerCase() }))
        if (alive) setLoot(lootCache)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return loot
}

/**
 * Витрина «Косметика в лаунчере»: 4 ячейки, каждые ~2 с одна вещь сменяется
 * следующей из пула (по кругу, без повторов на экране) — видно, сколько всего
 * можно выбить. Без движения (reduced motion) — стоят первые четыре.
 */
function useShowcase(loot: Loot[]): (Loot | null)[] {
  const [slots, setSlots] = useState<number[]>([0, 1, 2, 3])
  const next = useRef(4)
  const tick = useRef(0)
  useEffect(() => {
    if (loot.length <= 4) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    return liveInterval(() => {
      setSlots((cur) => {
        const out = [...cur]
        let n = next.current % loot.length
        for (let g = 0; g < loot.length && out.includes(n); g++) n = (n + 1) % loot.length
        out[[0, 2, 1, 3][tick.current++ % 4]!] = n
        next.current = n + 1
        return out
      })
    }, 2100)
  }, [loot.length])
  return slots.map((i) => loot[i] ?? null)
}

const kinds = () => [
  { icon: 'sun', label: t('Шейдеры') },
  { icon: 'image', label: t('Ресурс-паки') },
  { icon: 'map', label: t('Карты') },
  { icon: 'server', label: t('Сервер в 1 клик') },
]

const planLabel = (tier: PlusTier, price = plusPrice(tier)): string => {
  const name = tier === 'DIAMOND' ? 'Diamond' : 'PLUS'
  return price ? name + ' · ' + price : name
}

export function MilliPlusSheet() {
  const t = useT()
  const season = useSeasonTotals()
  useEscClose(closeSheet, useMilliPlusSheet((s) => s.open))
  useMoney()
  const open = useMilliPlusSheet((s) => s.open)
  const src = useMilliPlusSheet((s) => s.src)
  const plans = useMilli((s) => s.plans)
  const busy = useDaily((s) => s.busy === 'plus')
  const status = useDaily((s) => s.plus)
  const months = usePlusTerm((s) => s.months)
  // Уже с PLUS — сразу вкладка Diamond: PLUS ему продавать незачем.
  const [dia, setDia] = useState(false)
  useEffect(() => {
    if (!open) return
    setDia(src === 'head_diamond' || milliLook(useMilli.getState().status) === 'plus')
    resetPlusTerm()
  }, [open, src])
  const loot = useLoot()
  const shown = useShowcase(loot)
  if (!open) return null
  const n = milliPlanNumbers(plans)
  const per = dia ? n.diamond : n.plus
  const tier: PlusTier = dia ? 'DIAMOND' : 'PLUS'
  const pick = (diamond: boolean) => {
    setDia(diamond)
    resetPlusTerm()
  }
  const buy = () => void useDaily.getState().startPlus(tier, plusTermMonths(tier))
  return (
    <div className={'mps lp' + (dia ? ' is-diamond' : '')} role="dialog" aria-label={t('Милли с PLUS')} data-src={src}>
      <button type="button" className="mps-x" aria-label={t('Закрыть')} onClick={closeSheet}>
        <PxIcon name="x" size={12} />
      </button>

      {/* Главное — сам Милли: в короне, танцует (владелец 05.10.2026) */}
      <div className="mps-hero">
        <span className="mps-rays" aria-hidden="true" />
        <Milli size={96} mode="dance" poke={false} track={false} crown={dia ? 'diamond' : 'gold'} />
      </div>
      <h3 className="mps-title">
        {t('Милли с')} <em>{dia ? 'PLUS Diamond' : 'PLUS'}</em>
      </h3>

      <div className="segs mps-segs" role="tablist" aria-label={t('Тариф')}>
        <button type="button" role="tab" aria-selected={!dia} className={'seg' + (!dia ? ' on' : '')} onClick={() => pick(false)}>
          <Icon id="i-crown" />
          {planLabel('PLUS')}
        </button>
        <button type="button" role="tab" aria-selected={dia} className={'seg' + (dia ? ' on' : '')} onClick={() => pick(true)}>
          <PxArt name="diamond" size={14} className="mci" />
          {planLabel('DIAMOND')}
        </button>
      </div>
      <PlusTermSegs tier={tier} className="mps-segs" />

      {dia ? (
        <div className="mps-all">
          <PxArt name="diamond" size={22} className="mci" />
          <span>
            <b>{t('Все награды пропуска — сразу')}</b>
            <small>{t('Не ждать {days}: рубины, сундуки и вещи в день покупки', { days: daysWord(season.days), n: season.days })}</small>
          </span>
        </div>
      ) : null}

      {/* Косметика — главное в PLUS (владелец 05.10.2026): вещи в лаунчере, носишь в игре */}
      <div className="mps-cos">
        <div className="mps-cos-head">
          <b>{t('Косметика в лаунчере')}</b>
          <span>{t('Крылья, питомцы и эффекты из сундуков PLUS — носишь прямо в игре')}</span>
        </div>
        <div className="mps-cos-row">
          {shown.map((l, k) => (
            <span key={k} className={'mps-cos-item' + (l ? '' : ' is-empty')} data-r={l?.rarity || undefined} style={{ '--k': k } as CSSProperties} title={l?.name}>
              {l ? <img key={l.id} src={l.preview} alt={l.name} draggable={false} /> : null}
            </span>
          ))}
        </div>
        <div className="mps-cos-facts">
          <span>
            <PxArt name="chest" size={22} className="mci mps-shake" />
            <b>{chestCount(season.plus)}</b>
            <small>{t('сундуков')}</small>
          </span>
          <span>
            <PxArt name="nether_star" size={22} className="mci" />
            <b>6–12%</b>
            <small>{t('шанс вещи')}</small>
          </span>
          <span>
            <Ruby size={20} />
            <b>{fmt(season.plus.rubies)}</b>
            <small>{t('рубинов')}</small>
          </span>
        </div>
      </div>

      {/* Милли: сколько сообщений и что она соберёт — сравнение полосами и 4 плитки */}
      <div className="mps-ai" key={dia ? 'dia' : 'plus'}>
        <div className="mps-ai-head">
          <b>{t('Сообщений Милли в день')}</b>
          <span className="mps-ai-x">×{Math.round(per / Math.max(1, n.free))}</span>
        </div>
        <div className="mps-ai-cmp">
          <div className="mps-ai-row">
            <span>{t('Без PLUS')}</span>
            <i>
              <s style={{ '--w': Math.max(6, (n.free / per) * 100) + '%' } as CSSProperties} />
            </i>
            <em>{n.free}</em>
          </div>
          <div className="mps-ai-row is-on">
            <span>{dia ? 'Diamond' : 'PLUS'}</span>
            <i>
              <s style={{ '--w': '100%' } as CSSProperties} />
            </i>
            <em>{per}</em>
          </div>
        </div>
        <div className="mps-ai-kinds">
          {kinds().map((k) => (
            <span key={k.icon}>
              <PxIcon name={k.icon} size={16} />
              {k.label}
            </span>
          ))}
        </div>
      </div>

      <button type="button" className="btn lg primary mps-buy" data-track="milli_plus_buy" data-src={src} data-tier={dia ? 'diamond' : 'plus'} disabled={busy} aria-busy={busy || undefined} onClick={buy}>
        {t('Оформить {plan}', { plan: planLabel(tier, plusTermPrice(status, tier, months)) })}
      </button>
      <button
        type="button"
        className="btn md secondary mps-more"
        data-track="milli_plus_more"
        onClick={() => {
          closeSheet()
          closeMilli()
          useUi.getState().setScreen('plus')
        }}
      >
        {t('Что ещё даёт PLUS · отмена в любой день')}
      </button>
    </div>
  )
}
