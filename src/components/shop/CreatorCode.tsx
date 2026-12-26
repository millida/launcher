import { useEffect, useState, type FormEvent } from 'react'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { openChestFlow } from '../daily/ChestOpen'
import { showReward } from '../reward/RewardReveal'
import { openExt } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import {
  bonusUsed,
  clearCreator,
  creatorErrorText,
  CREATORS_URL,
  isNotFound,
  lateBonus,
  loadCreator,
  markBonusUsed,
  setCreator,
  SOON,
  type CreatorBonus,
  type CreatorSupport,
} from '../../lib/creator'
import { getAccount } from '../../state/accounts'
import { useDaily } from '../../state/daily'
import { usePromo } from '../../state/promo'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'

/** Сундук за код: сначала окно «что внутри», закрыли — ждёт в своих. */
function openBonusChest(b: CreatorBonus) {
  void useDaily.getState().load()
  openChestFlow([{ id: b.chestId, tier: b.tier, source: 'creator', title: '', createdAt: new Date().toISOString() }], true)
}

/**
 * «Код автора» (Support-a-Creator, задача владельца 24.09.2026): с магазина v2
 * (06.10.2026) это одна компактная строка в самом низу: поле и «Применить»;
 * если код стоит — чип «Поддерживаешь: ник» с крестиком. Код живёт на службе;
 * пока адресов нет на проде (404 на GET), строка всё равно видна, а ввод
 * честно отвечает «скоро заработают» — успехом не притворяемся.
 */
export function CreatorCode() {
  const t = useT()
  /** undefined — ещё грузим; null — никого не поддерживает. */
  const [cur, setCur] = useState<CreatorSupport | null | undefined>(undefined)
  /** Служба ответила на GET: 404 на вводе тогда значит «код не найден». */
  const [live, setLive] = useState(false)
  const [editing, setEditing] = useState(false)
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  // Сундук за первый код — сюрприз, на баннере не рекламируется (17:05).
  const [, setGift] = useState(() => !bonusUsed())

  useEffect(() => {
    let alive = true
    loadCreator()
      .then((r) => {
        if (!alive) return
        setLive(true)
        setCur(r)
        if (!r) return
        setGift(false)
        const me = getAccount()?.id
        // Сундук за код мог не прийти: служба отдаст его, если он ещё положен.
        // Включает служба (promo.creatorLate), по умолчанию выключено.
        if (me && usePromo.getState().promo.creatorLate) void lateBonus(r.code, me).then((b) => b && alive && openBonusChest(b), (e) => console.warn('creator-code late', e))
      })
      .catch((e) => {
        if (!alive) return
        setLive(false)
        setCur(null)
        if (!isNotFound(e)) console.warn('creator-code', e)
      })
    return () => {
      alive = false
    }
  }, [])

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    const c = code.trim()
    if (!c || busy) return
    setBusy(true)
    setErr('')
    try {
      const res = await setCreator(c)
      setLive(true)
      setCur({ code: res.code, name: res.name, avatarUrl: res.avatarUrl, since: res.since })
      setEditing(false)
      setCode('')
      setGift(false)
      markBonusUsed()
      const head = { name: res.name, art: <Head nick={res.name} src={res.avatarUrl} size={128} className="sh-cc-rw-head" /> }
      if (res.bonus) {
        // Сундук показывает, что внутри, и открывается здесь же; закрыли окно — он ждёт в «Моих сундуках».
        openBonusChest(res.bonus)
        showToast(t('Ты поддерживаешь {name}', { name: res.name }), 'ok')
      } else {
        showReward({
          kicker: t('Код автора'),
          title: t('Ты поддерживаешь {name}', { name: res.name }),
          sub: t('Часть с твоих покупок — автору'),
          tone: 'var(--m-danger)',
          items: [head],
          doneLabel: t('Круто'),
        })
      }
    } catch (x) {
      setErr(creatorErrorText(x, live))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      await clearCreator()
      setCur(null)
      setEditing(false)
    } catch (x) {
      showToast(isNotFound(x) ? SOON : apiErrorText(x, t('Не получилось, попробуй позже')), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (cur === undefined) return <span className="skel sv-banner-skel" aria-hidden="true" />

  const on = !!cur && !editing
  return (
    <section className="card sv-banner is-support" aria-label={t('Поддержи автора')} data-section="creator_code" data-private>
      <span className="sv-banner-art" aria-hidden="true">
        {on && cur ? (
          <Head nick={cur.name} src={cur.avatarUrl} size={128} className="sv-banner-face" />
        ) : (
          <>
            <PxIcon name="heart" size={110} className="a1" />
            <PxIcon name="user" size={56} className="a2" />
            <PxIcon name="sparkle" size={36} className="a3" />
          </>
        )}
      </span>
      <span className="sv-banner-body">
        <h2 className="sv-banner-title">{on && cur ? cur.name : t('Поддержи автора')}</h2>
        <span className="sv-banner-line">{t('Автор получит деньги с твоих покупок')}</span>
        {on && cur ? (
          <span className="sv-banner-row">
            <span className="sv-banner-on">
              <Icon id="i-heart" />
            </span>
            <button type="button" className="btn md secondary" aria-label={t('Убрать код')} disabled={busy} data-track="creator_remove" onClick={() => void remove()}>
              <Icon id="i-x" />
            </button>
          </span>
        ) : (
          <form className="sv-banner-row" onSubmit={(e) => void submit(e)}>
            <span className={'input sv-code-input' + (err ? ' is-err' : '')}>
              <input
                value={code}
                maxLength={32}
                autoFocus={editing}
                placeholder={t('КОД')}
                aria-label={t('Код автора')}
                aria-invalid={!!err}
                spellCheck={false}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase())
                  if (err) setErr('')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && editing) setEditing(false)
                }}
              />
            </span>
            <button type="submit" className="btn lg primary" disabled={!code.trim() || busy} data-track="creator_apply">
              {t('Поддержать')}
            </button>
          </form>
        )}
        {err ? (
          <span className="sv-code-err" role="alert">
            {err}
          </span>
        ) : null}
      </span>
    </section>
  )
}

/** «Стань автором»: баннер в пару к «Поддержи автора» — арт, два слова, «Хочу». Ведёт на сайт авторов. */
export function CreatorBanner() {
  const t = useT()
  return (
    <section className="card sv-banner is-become" aria-label={t('Стать автором')} data-section="creator_become">
      <span className="sv-banner-art" aria-hidden="true">
        <PxIcon name="star" size={110} className="a1" />
        <PxIcon name="cam" size={52} className="a2" />
        <PxIcon name="gem" size={40} className="a3" />
      </span>
      <span className="sv-banner-body">
        <h2 className="sv-banner-title">{t('Стань автором')}</h2>
        <span className="sv-banner-line">{t('Получай 50% с покупок по твоему коду')}</span>
        <span className="sv-banner-row">
          <button type="button" className="btn lg primary" data-sound="open" data-track="creator_become" onClick={() => openExt(CREATORS_URL)}>
            {t('Хочу')}
          </button>
        </span>
      </span>
    </section>
  )
}
