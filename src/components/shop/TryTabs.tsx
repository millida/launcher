import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { Ruby } from '../Ruby'
import { intlTag, useT } from '../../i18n'
import { useEffect, useRef, useState } from 'react'
import { LOOK_EVENT, loadWardrobe } from '../../lib/gameProfile'
import type { ItemRef } from '../../lib/rubies'
import { apiErrorText } from '../../lib/apiError'
import { showToast } from '../../state/ui'
import { CapeFace } from './CapeFace'
import { ItemCardArt } from './ItemCardArt'
import { rarityProps } from './rarity'
import { catAnchor, type Cat } from './wardrobeLayout'
import { CLOTHES_SLOTS, LOOK_SLOTS, buyLook, lookSlotOf, lookTotal, toBuy, useShopLook, type LookSlot } from '../../state/shopLook'
import { useShopSale } from '../../state/shopSale'
import { useShopTab } from '../../state/shopTab'
import '../../styles/pixel/try-tabs.css'

const ICON: Record<LookSlot, string> = { body: 'shirt', top: 'shirt', pants: 'shirt', shoes: 'shirt', arms: 'shirt', cape: 'cape', wings: 'wings', back: 'backpack', hat: 'hat', pet: 'paw', aura: 'flame' }
const SECTION: Record<LookSlot, Cat> = { body: 'body', top: 'body', pants: 'body', shoes: 'body', arms: 'body', cape: 'cape', wings: 'wings', back: 'back', hat: 'hat', pet: 'pet', aura: 'fx' }
/** Столько «Вернуть» стоит под рядом. */
const UNDO_MS = 5000

/** Плащ аккаунта (Millida или лицензии): он всегда на фигуре, поэтому и его ячейка не пустая. */
function useAccountCape(): [string, (url: string) => void] {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let alive = true
    const read = () => void loadWardrobe().then((w) => alive && setUrl(w.active.capeUrl || '')).catch(() => {})
    read()
    window.addEventListener(LOOK_EVENT, read)
    return () => {
      alive = false
      window.removeEventListener(LOOK_EVENT, read)
    }
  }, [])
  return [url, setUrl]
}

/** Раздел с вещами этого места: занято — в своих вещах, там первой «снять»; пусто — в магазине, там есть что надеть. */
function openSection(slot: LookSlot, held: boolean) {
  useShopTab.getState().setTab(held ? 'mine' : 'shop')
  const id = catAnchor(SECTION[slot])
  window.setTimeout(() => void import('./shopJump').then((m) => m.jumpToSection(() => document.getElementById(id), id)), 80)
}

/**
 * Ряд под фигурой: что на герое по местам. Навёл — крестик «Снять» и название; крестик или правая кнопка снимают сразу, под рядом
 * пять секунд «Вернуть»; сама ячейка ведёт в свой раздел (владелец 26.12.2026: «навожусь на плащ — не могу его снять»).
 * Примеренное чужое снимается только с фигуры, надетое — и на аккаунте.
 * Одна кнопка «Купить за N»: N — сумма всех примеренных ещё не купленных вещей (одна вещь — её цена).
 */
export default function TryTabs({ own }: { own: readonly ItemRef[] }) {
  const t = useT()
  const tried = useShopLook((s) => s.tried)
  const drop = useShopLook((s) => s.drop)
  const put = useShopLook((s) => s.put)
  const [cape, setCape] = useAccountCape()
  const [over, setOver] = useState<LookSlot | null>(null)
  const [undo, setUndo] = useState<{ name: string; run: () => Promise<void> } | null>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const label: Record<LookSlot, string> = { body: t('Костюм'), top: t('Верх'), pants: t('Низ'), shoes: t('Обувь'), arms: t('Руки'), cape: t('Плащ'), wings: t('Крылья'), back: t('За спиной'), hat: t('Шапки'), pet: t('Питомец'), aura: t('Аура') }

  const worn: Partial<Record<LookSlot, ItemRef>> = {}
  for (const i of own) {
    const k = lookSlotOf(i.slot, i.name)
    if (k && !worn[k]) worn[k] = i
  }
  const itemOf = (k: LookSlot): ItemRef | undefined => tried[k]?.item ?? worn[k]
  const held = (k: LookSlot) => !!itemOf(k) || (k === 'cape' && !!cape)
  const nameOf = (k: LookSlot) => itemOf(k)?.name ?? label[k]
  // Один ряд: одежда занимает место пустых мест — полоска не растёт, фигура над ней не двигается.
  const clothes = CLOTHES_SLOTS.filter((k) => held(k))
  const empty = LOOK_SLOTS.filter((k) => !held(k))
  const room = Math.max(0, empty.length - clothes.length)
  const slots = [...LOOK_SLOTS.filter((k) => held(k) || empty.indexOf(k) < room), ...clothes]
  const bill = toBuy(tried)
  const sale = useShopSale()
  const { total, was } = lookTotal(bill, !!sale)

  const offer = (name: string, run: () => Promise<void>) => {
    setUndo({ name, run })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setUndo(null), UNDO_MS)
  }
  const fail = (e: unknown) => showToast(apiErrorText(e, t('Не удалось снять')), 'error')
  const off = (k: LookSlot) => {
    const fit = tried[k]
    const mine = worn[k]
    const name = nameOf(k)
    setOver(null)
    const onAccount = mine && (!fit || fit.item.code.split('~')[0] === mine.code.split('~')[0])
    if (onAccount) {
      if (fit) drop(k)
      void import('../../lib/takeOff').then((m) => m.takeOffBack(mine.code.split('~')[0]!)).then((back) => {
        if (!back) return fit && put(fit)
        offer(name, async () => {
          if (fit) put(fit)
          await back()
        })
      })
      return
    }
    if (fit) {
      drop(k)
      return offer(name, async () => put(fit))
    }
    if (k !== 'cape' || !cape) return
    const url = cape
    setCape('')
    void import('../../lib/capeOff').then((m) => m.takeOffCape()).then(
      (back) =>
        offer(name, async () => {
          setCape(url)
          await back()
        }),
      (e) => {
        setCape(url)
        fail(e)
      },
    )
  }
  const back = () => {
    window.clearTimeout(timer.current)
    const now = undo
    setUndo(null)
    if (now) void now.run().catch(fail)
  }

  return (
    <div className="tt">
      <div className="tt-tabs" role="group" aria-label={t('Образ')} onPointerLeave={() => setOver(null)}>
        {slots.map((k) => {
          const x = itemOf(k)
          const on = held(k)
          const name = nameOf(k)
          return (
            <span
              key={k}
              className={'tt-tab' + (on ? ' on' : '')}
              onPointerEnter={() => setOver(k)}
              onContextMenu={(e) => {
                if (!on) return
                e.preventDefault()
                off(k)
              }}
              {...(x ? rarityProps(x.rarity) : null)}
            >
              <button type="button" className="tt-go" title={name} aria-label={on ? label[k] + ': ' + name : label[k]} data-track={'shop_slot_open_' + k} onClick={() => openSection(k, on)} onFocus={() => setOver(k)}>
                <span className="tt-art">{x ? <ItemCardArt item={x} /> : on ? <CapeFace url={cape} /> : <PxIcon name={ICON[k]} size={22} />}</span>
                {on ? null : (
                  <span className="tt-plus" aria-hidden="true">
                    <Icon id="i-plus" flat />
                  </span>
                )}
              </button>
              {on ? (
                <button type="button" className="tt-x" title={t('Снять')} aria-label={t('Снять') + ': ' + name} data-track={'shop_try_drop_' + k} onClick={() => off(k)}>
                  <Icon id="i-x" flat />
                </button>
              ) : null}
              <i className="mk-px-ring tt-ring" aria-hidden="true" />
            </span>
          )
        })}
      </div>
      <div className="tt-line">
        {undo ? (
          <button type="button" className="tt-back" data-track="shop_slot_undo" onClick={back}>
            <Icon id="i-restart" />
            {t('Вернуть')}
            <bdi>{undo.name}</bdi>
          </button>
        ) : over ? (
          <span>{held(over) ? nameOf(over) : label[over]}</span>
        ) : null}
      </div>
      {bill.length >= 1 ? (
        <button className="btn md danger tt-take" data-track="shop_try_take" onClick={() => buyLook(bill)}>
          {t('Купить за')} <Ruby size={16} /> {total.toLocaleString(intlTag())}
          {was > total ? <s>{was.toLocaleString(intlTag())}</s> : null}
        </button>
      ) : null}
    </div>
  )
}
