import { useEffect, useState } from 'react'
import { useShopGiftReady } from '../shop'
import { dailyReady, useDaily } from '../../state/daily'
import { hasMillidaAccount } from '../../lib/api'
import { abArm } from '../../lib/abArm'
import { friendsTileMode } from '../../lib/hostingEntry'
import { myServerCount, noteHostingEntry, openHosting } from '../../state/hostingEntry'
import { track } from '../../lib/telemetry'
import { useUi } from '../../state/ui'
import { useAccounts } from '../../state/accounts'
import { isNewYear, nextResetAt, timerText } from '../daily/track'
import { ladderOf } from '../daily/streak'
import { useCountdown } from '../daily/useCountdown'
import { useCalendarAutoOpen } from '../daily/calendarAuto'
import { calendarTileText } from '../daily/calendarTile'
import { openPvp } from '../../state/pvp'
import '../../styles/pixel/hubtile.css'
import { useT } from '../../i18n'
import { formatMoney } from '../../lib/money'
import { accountCurrency } from '../../lib/useMoney'
import { quickFreeServer } from '../../state/playInviteCreate'
import { showLogin } from '../../lib/session'

/**
 * Плитка раздела под сундуком лобби (23.09.2026, «сделайте всё остальное
 * точно так же», как Battle Pass). Ширина — как у <DailyChest hero/>, 196 px.
 *
 * Язык тот же, что у окна наград (docs/DESIGN-JUICE.md):
 * - рамка слоями: тёмный силуэт → плита цвета раздела → грани света и тени,
 *   каждый слой со своим срезом, поэтому линия не рвётся на ступеньке;
 * - за артом — жёсткие лучи (стопы без растушёвки);
 * - арт СТОИТ на плитке: прижат к низу, крупно, над верхней кромкой выходят
 *   только головы (правка владельца 23.09.2026: «вылезают слишком высоко»);
 * - подпись — на плотной плашке поверх низа арта, одна строка;
 * - в покое ничего не движется, на наведении арт подпрыгивает ступенями.
 */
export type HubTileKind = 'shop' | 'server' | 'daily' | 'wardrobe' | 'pvp'

const ART: Record<HubTileKind, string> = {
  shop: '/lobby/skins@2x.png',
  server: '/lobby/duo@2x.webp',
  daily: '/lobby/daily@2x.png',
  wardrobe: '/lobby/capes@2x.png',
  // PvP — свой раздел лаунчера (12.10.2026): герой с мечом из рендеров тир-листа.
  pvp: '/mode-art/kit-rigs/sword.webp',
}

/** Свой скин уже открывали — «!» на «Моём скине» гаснет. */
const SKIN_SEEN_KEY = 'm-skin-seen'
const skinSeen = () => {
  try {
    return localStorage.getItem(SKIN_SEEN_KEY) === '1'
  } catch {
    return true
  }
}

function go(kind: HubTileKind, src = 'lobby_tile') {
  if (kind === 'pvp') {
    openPvp('play')
    return
  }
  if (kind === 'wardrobe') {
    try {
      localStorage.setItem(SKIN_SEEN_KEY, '1')
    } catch {}
    useUi.getState().setScreen('skins')
    return
  }
  if (kind === 'server') {
    track('hosting_open', {})
    // Плитка обещает «Бесплатно»: новичок без сервера получает его сразу, без списка тарифов (живой тест 06.12.2026).
    if (src === 'tile_friends_host') {
      if (!hasMillidaAccount()) {
        noteHostingEntry(src)
        return showLogin('hosting')
      }
      void quickFreeServer(src)
      return
    }
    openHosting(src)
    return
  }
  useUi.getState().setScreen('rubies')
}


/** Плитка «Бонус за вход» — тот же вид, данные и клик отдаёт DailyChest. */
export interface HubTileDaily {
  title: string
  sub: string
  ribbon: string | null
  hot: boolean
  onClick: () => void
  /** Свой арт вместо картинки раздела (пиксельный сундук). */
  art?: string
}

export function HubTile({ kind, className, daily }: { kind: HubTileKind; className?: string; daily?: HubTileDaily }) {
  const t = useT()
  const shopGiftRaw = useShopGiftReady()
  const shop = kind === 'shop'
  // Ежедневный бонус внутри магазина: не забран — «!» и «Бонус ждёт».
  const bonus = useDaily((s) => dailyReady(s.status))
  // Вход и список аккаунтов приходят позже первого кадра: без них бонус не загружался до открытия магазина.
  const logged = useUi((s) => s.logged)
  const accounts = useAccounts((s) => s.list.map((a) => a.id).join(','))
  useEffect(() => {
    if (kind === 'shop' && hasMillidaAccount()) void useDaily.getState().load()
  }, [kind, logged, accounts])
  const shopGift = shopGiftRaw || bonus
  // Декабрь: пропуск в магазине — новогодний календарь, кнопка магазина зовёт в него (вход один).
  const calStatus = useDaily((s) => (isNewYear(s.status) || ladderOf(s.status) ? s.status : null))
  const calLeft = useCountdown(nextResetAt(calStatus), shop && !!calStatus && !bonus)
  useCalendarAutoOpen()
  // «Создать сервер», а у кого сервер уже есть — «Мои серверы» (правка 21:24).
  const [servers, setServers] = useState(0)
  const [known, setKnown] = useState(false)
  useEffect(() => {
    if (kind !== 'server') return
    let alive = true
    myServerCount()
      .then((n) => {
        if (!alive) return
        // Без аккаунта Millida серверов нет: плитка зовёт за бесплатным (вход — по нажатию).
        if (n === null) n = hasMillidaAccount() ? null : 0
        if (n === null) return
        setServers(n)
        setKnown(true)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [kind])
  const hostTile = kind === 'server' && !daily && friendsTileMode(abArm('host_friends_tile'), known ? servers : null) === 'host'
  const gift = shop && shopGift
  const skin = kind === 'wardrobe'
  const skinNew = skin && !skinSeen()
  const hot = gift || !!daily?.hot || skinNew
  // «Мой скин» вместо «Гардероба»: школьнику сразу ясно, где загрузить свой
  // скин (правка владельца 23.09.2026, 21:31).
  // Хостинг продаётся через друзей (владелец 24.09.2026, 13:33): плитка зовёт
  // играть вместе, а не «Мои серверы». Друзья в сети — живым числом.
  const pvp = kind === 'pvp'
  const title = daily ? daily.title : pvp ? t('Тиры PvP') : skin ? t('Мой скин') : shop ? t('Магазин') : t('Играть с друзьями')
  const sub = daily
    ? daily.sub
    : skin
      ? skinNew
        ? t('Загрузи свой')
        : null
      : shop
      ? calStatus
        ? calendarTileText(calStatus) + (bonus ? '' : ' · ' + timerText(calLeft))
        : bonus
        ? t('Бонус ждёт')
        : gift
          ? t('Есть новое')
          : null
      : kind === 'server'
        ? // Плитка называет хостинг: слова «сервер» в лобби не было нигде (QA 24.10.2026).
          servers
          ? t('Мои серверы')
          : hostTile
            ? t('Свой сервер') + ' · ' + formatMoney(0, accountCurrency() ?? 'RUB')
            : t('Свой сервер')
        : null
  const ribbon = pvp ? t('Новое') : daily || skin || shop ? null : servers ? null : t('Бесплатно')
  return (
    <button
      type="button"
      className={'ht ht-' + kind + (hot ? ' is-gift' : '') + (className ? ' ' + className : '')}
      data-sound="nav"
      data-track={hostTile ? 'tile_friends_host' : 'tile_' + (daily ? 'daily' : kind)}
      data-section="lobby_tiles"
      onClick={() => (daily ? daily.onClick() : go(kind, hostTile ? 'tile_friends_host' : 'lobby_tile'))}
      aria-label={title + (sub ? ': ' + sub : '')}
    >
      <span className="ht-frame" aria-hidden="true">
        <span className="ht-plate">
          <span className="ht-rays" />
          <span className="ht-edge-t" />
        </span>
      </span>
      {kind === 'server' && !daily ? <span className="px-run-ring ht-run" aria-hidden="true" /> : null}
      <span className="ht-artbox" aria-hidden="true">
        <img className="ht-art" src={daily?.art || ART[kind]} alt="" draggable={false} />
      </span>
      <span className="ht-band">
        <b className="ht-title">{title}</b>
        {sub ? <span className="ht-sub">{sub}</span> : null}
        {ribbon ? <span className="ht-ribbon">{ribbon}</span> : null}
      </span>
      {hot ? (
        <span className="ht-gift" aria-hidden="true">
          !
        </span>
      ) : null}
    </button>
  )
}
