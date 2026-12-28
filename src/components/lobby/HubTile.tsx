import { useEffect, useMemo, useState } from 'react'
import { useShopTab } from '../../state/shopTab'
import { hasMillidaAccount } from '../../lib/api'
import { abArm } from '../../lib/abArm'
import { friendsTileMode } from '../../lib/hostingEntry'
import { myServerCount, noteHostingEntry, openHosting } from '../../state/hostingEntry'
import { track } from '../../lib/telemetry'
import { useUi } from '../../state/ui'
import '../../styles/pixel/hubtile.css'
import { bonusRewards, prizeName } from '../daily/bonusReward'
import { BonusCall } from './BonusCall'
import { useT } from '../../i18n'
import { quickFreeServer } from '../../state/playInviteCreate'
import { showLogin } from '../../lib/session'
import { useGiftPhase } from '../../state/welcomeGift'
import { useDaily } from '../../state/daily'
import { usePlus } from '../../state/plus'
import { useAccounts } from '../../state/accounts'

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
export type HubTileKind = 'shop' | 'server' | 'daily'

const ART: Record<HubTileKind, string> = {
  shop: '/lobby/skins@2x.png',
  server: '/lobby/pair@2x.webp',
  daily: '/lobby/daily@2x.png',
}

function go(kind: HubTileKind, src = 'lobby_tile') {
  if (kind === 'server') {
    track('hosting_open', {})
    // Новичок без сервера попадает в выбор тарифа: платные первыми, бесплатный — мелкой ссылкой внизу (приказ 09.12.2026).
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
  useShopTab.getState().setTab('shop')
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
  const shop = kind === 'shop'
  const welcome = useGiftPhase() === 'claim' && shop
  const accounts = useAccounts((s) => s.list.map((a) => a.id).join(','))
  useEffect(() => {
    if (!shop) return
    void useDaily.getState().load()
    if (hasMillidaAccount()) void usePlus.getState().load()
  }, [shop, accounts])
  // «Создать сервер», а у кого сервер уже есть — «Мои серверы» (правка 21:24).
  const [servers, setServers] = useState(0)
  const [known, setKnown] = useState(false)
  useEffect(() => {
    if (kind !== 'server') return
    let alive = true
    myServerCount()
      .then((n) => {
        if (!alive) return
        // Без аккаунта Millida серверов нет: плитка зовёт создать сервер (вход — по нажатию).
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
  // Бонус дня не забран — на верхней кромке ярлык, он ведёт в магазин к полосе «Забрать» (владелец 26.12.2026). Плитка та же, что соседние.
  const status = useDaily((s) => (shop ? s.status : null))
  const own = usePlus((s) => s.active)
  const bonus = useMemo(() => (shop && !welcome && hasMillidaAccount() ? bonusRewards(status, !!status?.plus || own)[0] : undefined), [shop, welcome, status, own, accounts])
  // «!» — только у того, что можно забрать сейчас: нимб новичка.
  const hot = welcome || (kind === 'daily' && !!daily?.hot)
  const title = daily ? daily.title : shop ? t('Магазин') : servers ? t('Мой сервер') : t('Свой сервер')
  const sub = daily ? daily.sub : shop ? (welcome ? t('Подарок') : null) : servers ? t('Открыть и играть') : t('Играй с друзьями')
  const ribbon = daily?.ribbon ?? null
  const press = () => (daily ? daily.onClick() : go(kind, hostTile ? 'tile_friends_host' : 'lobby_tile'))
  return (
    <button
      type="button"
      className={'ht ht-' + kind + (hot ? ' is-gift' : '') + (bonus ? ' has-call' : '') + (className ? ' ' + className : '')}
      data-sound="nav"
      data-track={hostTile ? 'tile_friends_host' : 'tile_' + (daily ? 'daily' : bonus ? 'bonus' : kind)}
      data-section="lobby_tiles"
      onClick={press}
      aria-label={title + (bonus ? ': ' + t('Забери бонус') : sub ? ': ' + sub : '')}
    >
      <span className="ht-frame" aria-hidden="true">
        <span className="ht-plate">
          <span className="ht-rays" />
          <span className="ht-edge-t" />
        </span>
      </span>
      <span className="ht-artbox" aria-hidden="true">
        <img className="ht-art" src={daily?.art || ART[kind]} alt="" draggable={false} />
      </span>
      <span className="ht-band">
        <b className="ht-title">
          {title}
        </b>
        {sub ? <span className="ht-sub">{sub}</span> : null}
        {ribbon ? <span className="ht-ribbon">{ribbon}</span> : null}
      </span>
      {hot ? (
        <span className="ht-gift" aria-hidden="true">
          !
        </span>
      ) : null}
      {bonus ? <BonusCall prize={prizeName(bonus)} /> : null}
    </button>
  )
}
