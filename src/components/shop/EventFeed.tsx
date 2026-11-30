import { useEffect, useState } from 'react'
import { PxIcon } from '../PxIcon'
import { showReward, type RewardEntry } from '../reward/RewardReveal'
import { EventAchievements, ParcelBlock, WeeklyPathBlock } from './Earn'
import { openGiftPicker } from './giftPick'
import { Timer } from './parts'
import { HeroSet } from './SetsV2'
import { boostWeekly, loadWeeklyAny, type WeeklyPath } from './weekly'
import { api } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import { loadElfLetter, type ElfLetter } from '../../lib/elfLetter'
import { claimWeekly, FRAGMENTS_CHANGED, loadEconomyProgress, type Achievement, type ItemRef, type WeeklyParcel } from '../../lib/rubies'
import { trackFailure } from '../../lib/telemetry'
import { uiConfirm } from '../../state/confirm'
import { openGiftFor } from '../../state/giftFor'
import { showToast } from '../../state/ui'
import { wearNow } from '../../state/wearIntent'
import type { Shop } from './ShopKit'
import { intlTag, useT } from '../../i18n'
import '../../styles/pixel/event-shop.css'

/** Золотая расцветка за все вещи Мастерской. */
const pickWeeklyGold = (code: string) =>
  api<{ path: WeeklyPath; granted: ItemRef }>('/rubies/weekly/gold', { method: 'POST', body: JSON.stringify({ code }) })

const entry = (it: ItemRef): RewardEntry => ({ name: it.name, preview: it.preview, rarity: it.rarity })
const wear = (it: ItemRef) => wearNow([{ code: it.code, variant: it.variant }])

/**
 * Блоки события в ленте магазина: «Мастерская Деда Мороза» (путь со звёздами,
 * до 01.12 — посылка недели), письмо эльфам, новогодние достижения. Каждый
 * появляется, только когда служба его прислала: без поля блока нет.
 */
export default function EventFeed({ s }: { s: Shop }) {
  const t = useT()
  const { on, signedIn, weekly, setWeekly, setDay, doWeekly, sets, setsAt, setActs, reloadSets } = s
  const bundles = sets?.filter((x) => x.bundle) ?? []
  const [parcel, setParcel] = useState<WeeklyParcel | null>(null)
  const [ach, setAch] = useState<Achievement[]>([])
  const [elf, setElf] = useState<ElfLetter | null>(null)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (!on || !signedIn) return
    loadWeeklyAny()
      .then((w) => setParcel(w?.parcel ?? null))
      .catch(() => setParcel(null))
    loadEconomyProgress()
      .then((p) => setAch((p.achievements ?? []).filter((a) => a.group === 'newyear')))
      .catch(() => setAch([]))
  }, [on, signedIn])

  const loadElf = () =>
    void loadElfLetter()
      .then(setElf)
      .catch(() => setElf(null))
  useEffect(() => {
    if (on && signedIn) loadElf()
  }, [on, signedIn])
  // Окно письма — свой чанк; закрылось — перечитываем, ушло ли письмо.
  const writeLetter = () => void import('../elf/ElfLetter').then((m) => m.openElfLetter(loadElf))

  const fail = (e: unknown) => {
    trackFailure('shop', e, { step: 'action' })
    showToast(apiErrorText(e, t('Магазин не ответил, попробуй позже')), 'error')
  }

  /** Докупить недостающие звёзды пути: только последние 30 %, цену называет служба. */
  const doBoost = async (stars: number) => {
    const price = weekly?.boost?.price ?? 0
    const ok = price > 0 && (await uiConfirm(t('Докупить звёзд: {n} за {price} рубинов?', { n: stars, price: price.toLocaleString(intlTag()) }), { danger: false, confirmLabel: t('Докупить') }))
    if (!ok) return
    setBusy('weekly-boost')
    try {
      const res = await boostWeekly(stars)
      setWeekly(res.path)
      setDay((d) => (d ? { ...d, balance: res.balance } : d))
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  /** Золотая расцветка за все вещи Мастерской: одна на выбор. */
  const doGold = async (item: ItemRef) => {
    if (!(await uiConfirm(t('Взять золотую расцветку «{name}»? Выбрать можно одну.', { name: item.name }), { danger: false, confirmLabel: t('Взять') }))) return
    setBusy('weekly-gold')
    try {
      const res = await pickWeeklyGold(item.code)
      setWeekly(res.path)
      showReward({ items: [entry(res.granted)], onWear: () => wear(res.granted) })
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  /** Посылка недели: фрагменты выбранной вещи. */
  const doParcel = async (item: ItemRef) => {
    setBusy('weekly')
    try {
      const res = await claimWeekly(item.code)
      setParcel((p) => (p ? { ...p, claimedAt: new Date().toISOString(), ready: false } : p))
      window.dispatchEvent(new Event(FRAGMENTS_CHANGED))
      const f = res.fragments
      showReward({ level: 'mid', items: [entry(res.item)], title: f ? t('{n} фрагм. «{name}»', { n: f.amount, name: res.item.name }) : res.item.name })
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      {bundles.length ? (
        <section className="sv-sec sv-bundles" data-section="ny_bundle">
          {bundles.map((bundle) => (
            <HeroSet key={bundle.id} set={bundle} refreshAt={setsAt} onEnd={() => void reloadSets()} on={on} acts={setActs} />
          ))}
        </section>
      ) : null}

      {weekly || parcel ? (
        <section className="sv-sec" data-section="weekly">
          {weekly ? (
            <WeeklyPathBlock data={weekly} busy={busy || s.busy} onClaim={(at) => void doWeekly(at)} onBoost={(n) => void doBoost(n)} onGold={(it) => void doGold(it)} />
          ) : parcel ? (
            <ParcelBlock data={parcel} busy={busy} onClaim={(it) => void doParcel(it)} />
          ) : null}
        </section>
      ) : null}

      {elf?.open && !elf.sent ? (
        <section className="sv-sec" data-section="elf_letter">
          <button className="card sh-elf" data-track="elf_open" onClick={writeLetter}>
            <PxIcon name="gift" size={48} />
            <span className="sh-elf-txt">
              <b>{t('Письмо эльфам')}</b>
              <small>{t('Расскажи, каким ты был, и попроси до трёх вещей. Эльфы ответят подарком')}</small>
            </span>
            <Timer to={elf.endsAt} label={t('До')} />
            <span className="btn md primary">{t('Написать')}</span>
          </button>
        </section>
      ) : null}

      {signedIn ? (
        <section className="sv-sec" data-section="gift_friend">
          <button className="card sh-elf" data-track="event_gift_friend" onClick={() => openGiftPicker(t('Подарок другу'), (friend) => openGiftFor(friend))}>
            <PxIcon name="gift" size={48} />
            <span className="sh-elf-txt">
              <b>{t('Подарить другу')}</b>
              <small>{t('PLUS или рубины')}</small>
            </span>
            <span className="btn md primary">{t('Выбрать')}</span>
          </button>
        </section>
      ) : null}

      {ach.length ? <EventAchievements list={ach} /> : null}
    </>
  )
}
