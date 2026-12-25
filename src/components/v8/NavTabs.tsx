import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import { useUi, openModal } from '../../state/ui'
import type { ScreenId } from '../../state/ui'
import { useHubTab, openCatalogHome } from '../playhub/hubTab'
import { openMessages } from '../../state/chatScreen'
import { openHosting, useMyServerCount } from '../../state/hostingEntry'
import { preloadScreen } from '../../screens/registry'
import { navKeyOf } from './nav'
import type { NavKey } from './nav'
import '../../styles/17-v8-nav.css'

/**
 * Верхний уровень навигации: пять разделов и «Ещё». Один и тот же на всех экранах, в лобби стоит слева вверху поверх сцены.
 * `onFeedback` — окно отзыва открывает полоса (оно живёт в Sidebar).
 */
export function NavTabs({ onNav, onFeedback, lobby }: { onNav: (s: ScreenId) => void; onFeedback: () => void; lobby?: boolean }) {
  const t = useT()
  const screen = useUi((s) => s.screen)
  const hubAll = useHubTab((s) => s.all)
  const key0 = navKeyOf(screen, hubAll)
  const here = key0 === 'catalog' ? 'library' : key0
  const [more, setMore] = useState(false)
  const nServers = useMyServerCount()
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!more) return
    const down = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setMore(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setMore(false)
      wrap.current?.querySelector<HTMLElement>('.v8-more-btn')?.focus()
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key, true)
    wrap.current?.querySelector<HTMLElement>('.v8-more-item')?.focus()
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key, true)
    }
  }, [more])

  const go = (k: NavKey) => {
    setMore(false)
    if (k === 'lobby') onNav('play')
    else if (k === 'library') {
      useHubTab.getState().setAll(false)
      onNav('playhub')
    } else if (k === 'catalog') {
      openCatalogHome()
      onNav('playhub')
    } else if (k === 'servers') onNav('servers')
    else if (k === 'shop') onNav('rubies')
  }
  const tab = (k: NavKey, icon: string, label: string, scr: ScreenId) => (
    <button
      key={k}
      className={'btn md v8-tab ' + (here === k ? 'primary on' : 'secondary')}
      aria-current={here === k ? 'page' : undefined}
      data-sound="nav"
      data-track={'nav_' + k}
      onMouseEnter={() => preloadScreen(scr)}
      onClick={() => go(k)}
    >
      <Icon id={icon} />
      {label}
    </button>
  )
  const item = (icon: string, label: string, track: string, run: () => void, scr?: ScreenId) => (
    <button
      key={track}
      className="v8-more-item"
      role="menuitem"
      data-sound="nav"
      data-track={track}
      onMouseEnter={scr ? () => preloadScreen(scr) : undefined}
      onClick={() => {
        setMore(false)
        run()
      }}
    >
      <Icon id={icon} />
      {label}
    </button>
  )

  return (
    <nav className={'v8-tabs-nav' + (lobby ? ' is-lobby' : '')} aria-label={t('Разделы')}>
      {tab('lobby', 'i-play', t('Лобби'), 'play')}
      {/* Одна главная как PS5 (владелец 16.12.2026): свои сборки и каталог рядами на одном экране, без «Библиотека | Каталог». */}
      {tab('library', 'i-box2', t('Главная'), 'playhub')}
      {tab('servers', 'i-server', t('Серверы'), 'servers')}
      {tab('shop', 'i-shirt', t('Гардероб'), 'rubies')}
      <div className="v8-more-wrap" ref={wrap}>
        <button
          className={'btn md v8-tab v8-more-btn ' + (here === 'more' ? 'primary on' : 'secondary')}
          aria-haspopup="menu"
          aria-expanded={more}
          data-sound="open"
          data-track="nav_more"
          onClick={() => setMore((v) => !v)}
        >
          <Icon id="i-dots" />
          {t('Ещё')}
        </button>
        {more ? (
          <div className="v8-more" role="menu">
            <span className="mk-px-ring" aria-hidden="true" />
            {item('i-server-cog', t('Хостинг'), 'nav_hosting', () => onNav('hosting'), 'hosting')}
            {nServers ? item('i-server', t('Мои серверы · {n}', { n: nServers }), 'nav_my_servers', () => openHosting('nav_more')) : null}
            {item('i-trophy', t('Топ'), 'nav_top', () => onNav('top'), 'top')}
            {item('i-crown', 'PLUS', 'nav_plus', () => onNav('plus'), 'plus')}
            {item('i-msg', t('Сообщения'), 'nav_messages', () => openMessages())}
            {item('i-download', t('Импорт'), 'nav_import', () => openModal('impModal'))}
            {item('i-flag', t('Отзыв о лаунчере'), 'nav_feedback', onFeedback)}
          </div>
        ) : null}
      </div>
    </nav>
  )
}
