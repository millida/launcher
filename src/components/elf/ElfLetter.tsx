import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { Icon } from '../Icon'
import { PxIcon } from '../PxIcon'
import { ItemArt, toneStyle } from '../shop/parts'
import { ItemShot } from '../shop/Today'
import { showReward } from '../reward/RewardReveal'
import { backdropClose } from '../../lib/dismiss'
import { apiErrorText } from '../../lib/apiError'
import { eventConflict } from '../../lib/eventErrors'
import { ELF_TEXT_MAX, ELF_WISHES_MAX, loadElfLetter, sendElfLetter, type ElfLetter as Letter, type ElfMood } from '../../lib/elfLetter'
import { loadCosmeticCatalog } from '../../lib/gameProfile'
import type { ItemRef, Rarity } from '../../lib/rubies'
import { openGiftPicker } from '../shop/giftPick'
import { openGiftFor } from '../../state/giftFor'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import '../../styles/pixel/shop2.css'
import '../../styles/pixel/elf-letter.css'

/** Сколько вещей показывать без поиска: зимние первыми. */
const SHOWN = 12
/** Письмо улетает в трубу, потом миг награды. */
const FLY_MS = 1100

type Pick = ItemRef & { winter: boolean }

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('m-lite')

/**
 * Письмо эльфам: «Каким ты был» — «Хорошим» или «Плохишом» (что ответят — сюрприз), свой текст
 * (его читает команда, другим не показывается) и до трёх вещей «под ёлку» (уходят в «Хочу»).
 * «Отправить эльфам» — письмо улетает в трубу, приходит вещь.
 */
function ElfLetterWindow({ onClose }: { onClose: () => void }) {
  const t = useT()
  const open = true
  const [letter, setLetter] = useState<Letter | null>(null)
  const [mood, setMood] = useState<ElfMood | null>(null)
  const [wishes, setWishes] = useState<string[]>([])
  const [text, setText] = useState('')
  const [all, setAll] = useState<Pick[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [flying, setFlying] = useState(false)
  const close = onClose

  useEffect(() => {
    if (!open) return
    setLetter(null)
    setMood(null)
    setWishes([])
    setText('')
    setQuery('')
    setFlying(false)
    loadElfLetter()
      .then(setLetter)
      .catch((e) => {
        showToast(apiErrorText(e, t('Письмо сейчас не открыть')), 'error')
        close()
      })
    loadCosmeticCatalog()
      .then((c) =>
        setAll(
          c.items
            .filter((i) => i.channel === 'SHOP' && !i.staffOnly && i.preview)
            .map((i) => ({
              code: i.id,
              name: i.name,
              slot: i.slot,
              rarity: (i.rarity ?? 'COMMON') as Rarity,
              preview: i.preview ?? null,
              winter: !!i.tags?.includes('winter'),
            })),
        ),
      )
      .catch(() => setAll([]))
  }, [open])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q) return all.filter((i) => i.name.toLowerCase().includes(q)).slice(0, SHOWN)
    return [...all.filter((i) => i.winter), ...all.filter((i) => !i.winter)].slice(0, SHOWN)
  }, [all, query])

  const toggle = (code: string) =>
    setWishes((w) => (w.includes(code) ? w.filter((c) => c !== code) : w.length < ELF_WISHES_MAX ? [...w, code] : w))
  const send = async () => {
    if (!mood) return
    setBusy(true)
    try {
      const res = await sendElfLetter(mood, wishes, text)
      const reveal = () => {
        close()
        showReward({ items: [{ name: res.item.name, preview: res.item.preview, rarity: res.item.rarity }], kicker: t('Ответ эльфов') })
      }
      if (calm()) reveal()
      else {
        setFlying(true)
        window.setTimeout(reveal, FLY_MS)
      }
    } catch (e) {
      const conflict = eventConflict(e)
      if (conflict) {
        // 409: письмо уже ушло (с другого ПК) или почта закрылась — показываем, что знает служба.
        const fresh = await loadElfLetter().catch(() => null)
        if (fresh) setLetter(fresh)
        const text = conflict.text ?? (fresh?.sent ? t('Письмо уже отправлено') : t('Почта эльфов закрыта'))
        showToast(text, 'error')
      } else showToast(apiErrorText(e, t('Письмо не ушло, попробуй ещё раз')), 'error')
    } finally {
      setBusy(false)
    }
  }

  const sent = letter?.sent
  return createPortal(
    <div className="modal-bg open vis elf-bg" {...backdropClose(close)}>
      <div className={'modal elf' + (flying ? ' is-flying' : '')} role="dialog" aria-modal="true" aria-label={t('Письмо эльфам')}>
        <button className="icon-btn elf-x" aria-label={t('Закрыть')} data-track="close" onClick={close}>
          <Icon id="i-x" />
        </button>
        <div className="elf-paper">
          <h2 className="elf-title">{t('Письмо эльфам')}</h2>
          {!letter ? (
            <span className="skel elf-skel" aria-hidden="true" />
          ) : sent ? (
            <div className="elf-sent">
              <p>{t('Письмо уже у эльфов. Их ответ:')}</p>
              <span className="elf-gift" style={toneStyle(sent.item)}>
                <ItemArt item={sent.item} size="lg" />
                <b>{sent.item.name}</b>
              </span>
              <button
                className="btn lg primary elf-send"
                data-track="elf_gift_friend"
                onClick={() => {
                  close()
                  openGiftPicker(t('Подарок другу'), (friend) => openGiftFor(friend))
                }}
              >
                <Icon id="i-gift" />
                {t('Подарить другу')}
              </button>
            </div>
          ) : !letter.open ? (
            <p className="elf-q">{t('Эльфы больше не принимают письма. Ждём тебя в следующем году!')}</p>
          ) : (
            <>
              <p className="elf-q">{t('Каким ты был в этом году?')}</p>
              <div className="elf-moods" role="radiogroup">
                {(['good', 'naughty'] as ElfMood[]).map((m) => (
                  <button key={m} className={'elf-mood' + (mood === m ? ' on' : '')} role="radio" aria-checked={mood === m} data-track="elf_mood" data-id={m} onClick={() => setMood(m)}>
                    <PxIcon name={m === 'good' ? 'gift' : 'flame'} size={36} />
                    <b>{m === 'good' ? t('Хорошим') : t('Плохишом')}</b>
                  </button>
                ))}
              </div>
              <label className="elf-q" htmlFor="elf-text">
                {t('Напиши эльфам')}
              </label>
              <textarea
                id="elf-text"
                className="input elf-text"
                rows={5}
                maxLength={ELF_TEXT_MAX}
                value={text}
                placeholder={t('Как прошёл твой год и о чём мечтаешь? Эльфы читают каждое письмо')}
                onChange={(e) => setText(e.target.value)}
              />
              <p className="elf-q">
                {t('Что хочешь под ёлку?')} <small>{t('До {n} вещей, они попадут в «Хочу»', { n: ELF_WISHES_MAX })}</small>
              </p>
              <input className="input elf-search" type="search" value={query} placeholder={t('Найти вещь')} onChange={(e) => setQuery(e.target.value)} />
              <div className="elf-wishes">
                {shown.map((it) => {
                  const on = wishes.includes(it.code)
                  return (
                    <button
                      key={it.code}
                      className={'elf-wish' + (on ? ' on' : '')}
                      style={toneStyle(it)}
                      aria-pressed={on}
                      aria-label={it.name}
                      disabled={!on && wishes.length >= ELF_WISHES_MAX}
                      title={it.name}
                      onClick={() => toggle(it.code)}
                    >
                      <ItemShot item={it} chip={false} />
                      {on ? <Icon id="i-check" /> : null}
                    </button>
                  )
                })}
              </div>
              <button className="btn lg primary elf-send" disabled={!mood || busy || flying} data-track="elf_send" onClick={() => void send()}>
                <Icon id="i-send" />
                {t('Отправить эльфам')}
              </button>
            </>
          )}
        </div>
        <span className="elf-envelope" aria-hidden="true">
          <PxIcon name="gift" size={48} />
        </span>
      </div>
    </div>,
    document.body,
  )
}

let root: Root | null = null

/** Открыть письмо: свой корень React у <body>. `onClosed` — окно закрылось (письмо могло уйти). */
export function openElfLetter(onClosed?: () => void) {
  if (root) return
  const el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  root.render(
    <ElfLetterWindow
      onClose={() => {
        root?.unmount()
        root = null
        el.remove()
        onClosed?.()
      }}
    />,
  )
}
