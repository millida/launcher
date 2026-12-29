import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useT } from '../../i18n'
import { openExt } from '../../lib/api'
import { CHAPTER, FAQ, HERO, ICONS, LINKS, LOBBY, ROUTE, TRAILER, clip, type Tile } from './content'
import './abonent.css'

const PLAY = 'M8 5.5v13l11-6.5z'
const ARROW = 'M5 12h13m-5-6l6 6-6 6'
const DISCORD =
  'M19.3 5.3A17 17 0 0 0 15 4l-.5 1.1a15.6 15.6 0 0 0-5 0L9 4a17 17 0 0 0-4.3 1.3C2 9.4 1.3 13.3 1.6 17.2A17 17 0 0 0 6.9 20l1.1-1.8c-.6-.2-1.2-.5-1.7-.9l.4-.3a12 12 0 0 0 10.6 0l.4.3c-.5.4-1.1.7-1.7.9L17.1 20a17 17 0 0 0 5.3-2.8c.4-4.6-.8-8.4-3.1-11.9zM8.5 14.8c-1 0-1.9-1-1.9-2.2s.8-2.2 1.9-2.2 1.9 1 1.9 2.2-.8 2.2-1.9 2.2zm7 0c-1 0-1.9-1-1.9-2.2s.8-2.2 1.9-2.2 1.9 1 1.9 2.2-.8 2.2-1.9 2.2z'
const TELEGRAM = 'M21.5 4.3L2.8 11.5c-1.3.5-1.3 1.2-.2 1.6l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.4l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.4-1.5zM9.7 14.6l-.4 4 -1.4-4.6 10.6-6.7z'

function Glyph({ d, fill }: { d: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

function Loop({ name }: { name: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const { video, poster } = clip(name)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void el.play().catch(() => undefined)
        else el.pause()
      },
      { threshold: 0.35 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <video ref={ref} src={video} poster={poster} muted loop playsInline preload="none" aria-hidden="true" />
}

function Frames({ tiles, kind }: { tiles: Tile[]; kind: 'grid' | 'trio' | 'quad' }) {
  const t = useT()
  return (
    <div className={'abp-' + kind}>
      {tiles.map((tile) => (
        <div key={tile.name} className="abp-frame">
          <Loop name={tile.name} />
          <span className="abp-label">{t(tile.title)}</span>
        </div>
      ))}
    </div>
  )
}

function Head({ title }: { title: string }) {
  const t = useT()
  return <h2 className="abp-h2">{t(title)}</h2>
}

function Trailer() {
  const t = useT()
  const [on, setOn] = useState(false)
  return (
    <div className="abp-trailer">
      <div className="abp-frame">
        {on ? (
          <video src={TRAILER.video} poster={TRAILER.poster} controls autoPlay playsInline />
        ) : (
          <button type="button" className="abp-trailer-cover" data-track="abonent_trailer" aria-label={t('Смотреть трейлер') + ', 0:50'} onClick={() => setOn(true)}>
            <img src={TRAILER.poster} alt="" loading="lazy" draggable={false} />
            <span className="abp-play">
              <Glyph d={PLAY} fill />
            </span>
            <span className="abp-label">{t('Смотреть трейлер') + ' · 0:50'}</span>
          </button>
        )}
      </div>
    </div>
  )
}

function Faq() {
  const t = useT()
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="abp-faq">
      {FAQ.map((f, i) => (
        <div key={f.q} className={'abp-faq-item' + (f.friends ? ' is-friends' : '')}>
          <button type="button" className="abp-faq-q" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
            {t(f.q)}
          </button>
          <div className="abp-faq-a" data-open={open === i ? '' : undefined}>
            <div>
              <p>{t(f.a)}</p>
              {f.friends ? (
                <button type="button" className="abp-btn" onClick={() => openExt(LINKS.discord)}>
                  {t('Найти напарника')}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * What the Abonent page keeps of its own: the opening shot, the rooms, the trailer. The name, the facts and the main button stand
 * in the head of every build page (stage/StagePage); `offer` is the key and the payment note.
 */
export function AbonentPage({ offer, kin }: { offer: ReactNode; kin: ReactNode }) {
  const t = useT()
  return (
    <div className="abp">
      <section className="abp-hero">
        <video className="abp-cover" src={HERO.video} poster={HERO.poster} muted loop playsInline autoPlay aria-hidden="true" />
        <p className="abp-lede">{t('Припять, май 1986. В брошенной квартире звонит телефон.')}</p>
      </section>
      <ul className="abp-facts">
        <li>
          <span className="abp-fact-flag" aria-hidden="true" />
          {t('Полная русская озвучка')}
        </li>
        <li>
          <img className="abp-fact-icon" src={ICONS.coop} alt="" />
          {t('От 1 до 4 игроков, голосовой чат встроен')}
        </li>
        <li>
          <img className="abp-fact-icon" src={ICONS.own} alt="" />
          {t('Полностью самописная сборка')}
        </li>
      </ul>
      {offer}
      {kin}

      <section className="abp-section">
        <Head title="Мини-игры, пока все собираются" />
        <Frames tiles={LOBBY} kind="grid" />
      </section>

      <section className="abp-section">
        <Head title="Полное погружение" />
        <Frames tiles={CHAPTER} kind="trio" />
      </section>

      <section className="abp-section">
        <Head title="Дорога к станции" />
        <Frames tiles={ROUTE} kind="quad" />
      </section>

      <section className="abp-section">
        <Head title="Трейлер сборки" />
        <Trailer />
      </section>

      <section className="abp-section">
        <Head title="Коротко о главном" />
        <Faq />
      </section>

      <section className="abp-section">
        <Head title="Двигайся с нами" />
        <div className="abp-social">
          <button type="button" className="abp-social-card" data-track="abonent_discord" onClick={() => openExt(LINKS.discord)}>
            <span className="abp-social-top">
              <Glyph d={DISCORD} fill />
              {t('Сообщество игроков в моды')}
            </span>
            <b>{t('Найди напарника для игры')}</b>
            <span className="abp-social-go">
              {t('Зайти в Discord')}
              <Glyph d={ARROW} />
            </span>
          </button>
          <button type="button" className="abp-social-card is-telegram" data-track="abonent_telegram" onClick={() => openExt(LINKS.telegram)}>
            <span className="abp-social-top">
              <Glyph d={TELEGRAM} fill />
              {t('Анонсы и ивенты')}
            </span>
            <b>{t('Новости в Telegram')}</b>
            <span className="abp-social-go">
              {t('Подписаться')}
              <Glyph d={ARROW} />
            </span>
          </button>
        </div>
      </section>
    </div>
  )
}
