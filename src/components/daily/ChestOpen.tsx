import { lazy, Suspense, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { RARITY_TONE } from '../shop/rarity'
import type { CaseReward, ChestDrop, ChestTier, ItemRef, PendingChest } from '../../lib/rubies'
import { playSound } from '../../lib/sound'
import { useDaily } from '../../state/daily'
import { createOpenOnce } from './openOnce'
import { chestsToReplay, forgetUnseen, markUnseen, readUnseen } from './unseenChests'
import { showToast } from '../../state/ui'
import { TIER_ORDER, viewOf } from './chestDrops'
import { CHEST_NAME } from './rewards'
import { isNightChest } from './nightChest'
import '../../styles/pixel/chestopen.css'
import { topUpFragments } from '../shop/topUp'
import { wearNow } from '../../state/wearIntent'
import { intlTag, useT } from '../../i18n'
import { loadCosmeticOwned, bumpLook } from '../../lib/gameProfile'
import { missingGrantedCodes, grantedCodes } from './rewardOwnership'

/*
 * Очередь и запрос открытия сундуков бонуса, пропуска, за игру и подарков. Само открытие — chest/ChestFilm,
 * одно на весь лаунчер. Запрос к службе уходит сразу при показе.
 */


interface Flow {
  queue: PendingChest[]
  /** Смонтированные окна (бонус в магазине и окно бонуса): рисует последнее. */
  hosts: number[]
  /** Первый в очереди ещё не открывают: на экране окно «что внутри» с одной кнопкой. */
  look: boolean
  start: (list: PendingChest[], look?: boolean) => void
  next: () => void
  close: () => void
}

/** Очередь сундуков на открытие: один за другим, окно одно. */
export const useChestOpen = create<Flow>((set, get) => ({
  queue: [],
  hosts: [],
  look: false,
  start: (list, look = false) => {
    if (!list.length || get().queue.length) return
    set({ queue: list.slice(), look })
  },
  next: () => set({ queue: get().queue.slice(1), look: false }),
  close: () => set({ queue: [], look: false }),
}))

/**
 * Один путь для всех сундуков (владелец 25.12.2026): нажал на сундук — окно «что внутри», нажал в нём кнопку — ролик идёт с первого кадра.
 * `look` — этого окна человек ещё не видел (пропуск, задание, подарок, свои сундуки). Закрыл его — сундук остаётся в своих.
 */
export const openChestFlow = (list: PendingChest[], look = false) => useChestOpen.getState().start(list, look)

/** Один запрос на сундук, даже если окно смонтируется дважды. */
const openOnce = createOpenOnce((id) => useDaily.getState().openOne(id))

const offered = new Set<string>()

// The open may have committed while its answer was lost or the window was closed: once the
// server stops listing such a chest as pending, replay it so the stored rewards are shown.
function replayUnseen(pending: PendingChest[]) {
  if (useChestOpen.getState().queue.length) return
  const due = chestsToReplay(readUnseen(), pending, offered)
  if (!due.length) return
  for (const c of due) offered.add(c.id)
  openChestFlow(due)
}

useDaily.subscribe((s, prev) => {
  if (s.pending !== prev.pending) replayUnseen(s.pending)
})

/** Выпадение сундука → награда общего открытия (chest/ChestFilm). */
export function dropReward(d: ChestDrop): CaseReward {
  if (d.kind === 'SHARDS') return { kind: 'shards', amount: d.amount }
  if (d.kind === 'RUBIES') return { kind: 'rubies', amount: d.amount }
  const v = d.variant
  const item: ItemRef | undefined = d.item
    ? {
        // Служба уже отдаёт код вещи-расцветки («CAPE~red»): второй суффикс давал
        // «CAPE~red~red», и «Докупить» отвечало «Такой вещи нет» (разбор 20.10.2026).
        code: d.item.code.includes('~') || !v?.name ? d.item.code : d.item.code + '~' + v.name,
        name: d.item.name,
        slot: d.item.slot,
        rarity: d.rarity,
        preview: d.item.previewUrl,
        ...(v?.from ? { tintFrom: v.from.replace('#', ''), color: v.color.replace('#', ''), variant: v.name } : v ? { variant: v.name } : {}),
      }
    : undefined
  if (d.kind === 'FRAGMENTS') {
    // Все вещи редкости уже есть — фрагменты ушли осколками.
    if (!item) return { kind: 'shards', amount: d.shards }
    return { kind: 'fragments', item, amount: d.amount, frag: { have: d.have, need: d.need, done: d.completed || d.have >= d.need } }
  }
  if (!item) return { kind: 'shards', amount: d.shards }
  return d.duplicate ? { kind: 'item', item, dup: true, amount: d.rubies || d.shards } : { kind: 'item', item }
}

export const nightChestOf = (list: readonly PendingChest[]): PendingChest | null => list.find(isNightChest) ?? null

let still = false
/** Выключатель службы (объявление ночи, `film: false`): сломался ролик у людей — сундуки открываются прежней сценой. */
export const filmsOff = (v: boolean): void => void (still = v)

/** Ролик сундука — по его уровню; новогодний сундучок открывается в новогодней деревне. */
export const filmKeyOf = (chest: Pick<PendingChest, 'theme' | 'tier'>): string => (still ? '' : chest.theme === 'newyear' && chest.tier === 'COMMON' ? 'newyear' : chest.tier)

/** Цвет сундука до ударов — его уровень. */
const TIER_TONE: Record<ChestTier, string> = {
  COMMON: '#ffcf52',
  RARE: RARITY_TONE.RARE,
  EPIC: RARITY_TONE.EPIC,
  LEGEND: RARITY_TONE.LEGENDARY,
}

/**
 * Одно открытие сундука бонуса, пропуска, за игру и т.п. — такое же,
 * как у ящиков магазина (chest/ChestFilm). Фрагменты в итоге можно докупить.
 */
/** Одно открытие на весь лаунчер: то же, что у ящиков магазина (грузится лениво вместе со стилями). */
const ChestFilm = lazy(() => import('../chest/ChestFilm'))
const OwnChestWindow = lazy(() => import('../shop/OwnChestWindow'))

function Opening({ chest, left, onDone, onNext }: { chest: PendingChest; left: number; onDone: () => void; onNext: () => void }) {
  const t = useT()
  const tier = chest.tier
  const [drops, setDrops] = useState<ChestDrop[]>([])
  const [bought, setBought] = useState<Set<number>>(() => new Set())
  const [buying, setBuying] = useState(-1)
  const request = (attempt: number) => {
    markUnseen(chest)
    return openOnce(chest.id, attempt > 0).then((a) => {
      if (!('ok' in a)) throw new Error(a.error)
      const view = viewOf(a.ok)
      setDrops(view.drops)
      if (grantedCodes(view.drops).length) {
        void (async () => {
          // The ownership read may briefly lag the committed chest response.
          for (let retry = 0; retry < 3; retry++) {
            if (retry) await new Promise((resolve) => setTimeout(resolve, 1000 * retry))
            const owned = await loadCosmeticOwned().catch(() => null)
            if (!owned) return // A failed check says nothing about the grant.
            const missing = missingGrantedCodes(view.drops, owned.items)
            if (!missing.length) { bumpLook(); return }
            if (retry === 2) {
              showToast(t('Вещь пока не появилась в гардеробе. Напиши в поддержку: сундук {id}, вещь {code}', { id: chest.id, code: missing.join(', ') }), 'error')
            }
          }
        })()
      }
      return view.drops.map(dropReward)
    })
  }
  const wear = () => {
    onDone()
    useDaily.getState().setModal(false)
    wearNow(
      drops.flatMap((d) =>
        (d.kind === 'ITEM' && !d.duplicate && d.item) || (d.kind === 'FRAGMENTS' && d.completed && d.item)
          ? [{ code: d.item!.code, variant: d.variant?.name }]
          : [],
      ),
    )
  }
  return (
    <Suspense fallback={null}>
    <ChestFilm
      chest={filmKeyOf(chest)}
      title={(isNightChest(chest) && chest.title) || t('{tier} сундук', { tier: CHEST_NAME[tier] })}
      color={TIER_TONE[tier]}
      daily={/^daily$/i.test(chest.source)}
      request={request}
      onFail={(e) => {
        playSound('error')
        showToast(e instanceof Error ? e.message : t('Сундук не открылся, попробуй позже'), 'error')
        onDone()
      }}
      onDone={(shown) => shown && forgetUnseen(chest.id)}
      onClose={onDone}
      onWear={() => wear()}
      again={left > 0 ? { primary: true, onClick: onNext, node: <>{t('Открыть ещё (осталось {n})', { n: left })}</> } : undefined}
      extra={(_r, i) => {
        const d = drops[i]
        const topUp = d && d.kind === 'FRAGMENTS' && d.item && !d.completed && d.topUp ? d.topUp : 0
        if (!d || d.kind !== 'FRAGMENTS' || !topUp) return null
        // «Докупить» — только у фрагментов, с объяснением одной строкой: остаток за рубины, и вещь твоя сразу (владелец 20.12).
        return bought.has(i) ? (
          <span className="co-topup-done">
            <Icon id="i-check" /> {t('Твоё')}
          </span>
        ) : (
          <span className="co-topup-row">
            <small>{t('Остаток сразу — вещь твоя')}</small>
            <button
              type="button"
              className="btn sm secondary co-topup"
              disabled={buying === i}
              data-track="chest_topup"
              onClick={async () => {
                setBuying(i)
                const res = await topUpFragments(dropReward(d).item!, topUp)
                setBuying(-1)
                if (res) setBought((was) => new Set(was).add(i))
              }}
            >
              {t('Докупить')} <Ruby size={14} /> {topUp.toLocaleString(intlTag())}
            </button>
          </span>
        )
      }}
    />
    </Suspense>
  )
}

/** Окно открытия поверх всего: живёт, пока в очереди есть сундуки. */
let hostSeq = 0

export function ChestOpenHost() {
  const [me] = useState(() => ++hostSeq)
  const queue = useChestOpen((s) => s.queue)
  const last = useChestOpen((s) => s.hosts[s.hosts.length - 1])
  useEffect(() => {
    useChestOpen.setState((s) => ({ hosts: [...s.hosts, me] }))
    return () => useChestOpen.setState((s) => ({ hosts: s.hosts.filter((h) => h !== me) }))
  }, [me])
  const look = useChestOpen((s) => s.look)
  const chest = last === me ? queue[0] : undefined
  useEffect(() => {
    if (!chest) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [!!chest])
  if (!chest) return null
  if (look)
    return (
      <Suspense fallback={null}>
        <OwnChestWindow chest={chest} count={queue.length} onOpen={() => useChestOpen.setState({ look: false })} onClose={() => useChestOpen.getState().close()} />
      </Suspense>
    )
  return createPortal(
    <Opening
      key={chest.id}
      chest={chest}
      left={queue.length - 1}
      onDone={() => useChestOpen.getState().close()}
      onNext={() => useChestOpen.getState().next()}
    />,
    document.body,
  )
}

export { TIER_ORDER }
