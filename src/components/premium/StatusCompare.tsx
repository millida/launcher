import { guestLook } from '../../lib/guestHero'
import { hasMillidaAccount } from '../../lib/api'
import { MillidaLogo } from '../MillidaLogo'
import { useEffect, useState } from 'react'
import { LOOK_EVENT } from '../../lib/gameProfile'
import { useLookTick } from '../../lib/useLookTick'
import { SkinBody } from '../SkinBody'
import { loadWardrobe } from '../../lib/gameProfile'
import { nickSkinUrl } from '../../lib/characterStage'
import { getAccount } from '../../state/accounts'
import { useGameNick } from '../../state/gameNick'
import { useFestive } from '../../lib/festiveStore'
import { useT } from '../../i18n'
import '../../styles/pixel/nametag.css'
import '../../styles/pixel/status-compare.css'

/**
 * «Как тебя видят в игре» (владелец 06.10.2026): персонажи с табличкой ника
 * как в Minecraft. Знак — картинки мода (millida-mod 0.2.53,
 * textures/font/badge_*.png, 32×32, без перекраски): зелёный у игрока с
 * лаунчером, золотой с PLUS, голубой с Diamond. Стоит перед ником и в
 * табличке над головой, и в TAB — его видят все на сервере.
 */

/** Снежинка вместо обычного знака с 01.12 по 20.01 (lib/festive, season): та же сетка 8×8 и те же даты у мода, без плитки. */
const SNOWFLAKE = ['...##...', '.#.##.#.', '..####..', '########', '########', '..####..', '.#.##.#.', '...##...']

function path(rows: string[], dx = 0, dy = 0) {
  let d = ''
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] === '#') d += `M${x + dx} ${y + dy}h1v1h-1z`
  })
  return d
}

/** Цвета снежинки в моде: картинка уже цветная, тень игра рисует сама (цвет / 4). */
const SNOW_COLOR = { launcher: ['#5ACE66', '#163319'], plus: ['#DEAE3C', '#372B0F'], diamond: ['#4FB8FF', '#132E3F'] } as const

type BadgeTier = keyof typeof SNOW_COLOR

/** Знак у ника: картинка мода 32×32, под ней тень игры — те же пиксели, цвет / 4, сдвиг на пиксель сетки 8×8. */
export function BadgeGlyph({ plus, diamond, size = 16 }: { plus?: boolean; diamond?: boolean; size?: number }) {
  const tier: BadgeTier = diamond ? 'diamond' : plus ? 'plus' : 'launcher'
  const snow = useFestive((s) => s.season !== null)
  // Снежинка вместо знака тира отменена (владелец 18.12.2026): всегда логотип в цвет тира.
  if (snow && false) {
    const [color, shadow] = SNOW_COLOR[tier]
    return (
      <svg className="mc-badge" viewBox="0 0 9 9" width={size} height={size} shapeRendering="crispEdges" aria-hidden="true">
        <path d={path(SNOWFLAKE, 1, 1)} fill={shadow} />
        <path d={path(SNOWFLAKE)} fill={color} />
      </svg>
    )
  }
  // Официальный пиксельный логотип в цвет тира, без скруглённых png (владелец 18.12.2026).
  return (
    <span className="mc-badge is-img" style={{ width: size, height: size }} aria-hidden="true">
      <MillidaLogo tone={tier === 'diamond' ? 'diamond' : tier === 'plus' ? 'plus' : 'green'} size={size} />
    </span>
  )
}

let skinAsked: Promise<string | null> | null = null
if (typeof window !== 'undefined') window.addEventListener(LOOK_EVENT, () => (skinAsked = null))
function useOwnSkin(): string {
  const nick = (getAccount() || { nick: '' }).nick || 'MHF_Steve'
  const lookTick = useLookTick()
  const [url, setUrl] = useState('')
  useEffect(() => {
    let alive = true
    if (!skinAsked)
      skinAsked = loadWardrobe()
        .then((w) => w.active.skinUrl || null)
        .catch(() => {
          skinAsked = null
          return null
        })
    void skinAsked.then((u) => alive && setUrl(u || guestLook(hasMillidaAccount())?.skin || nickSkinUrl(nick)))
    return () => {
      alive = false
    }
  }, [nick, lookTick])
  return url
}

export function StatusCompare({ compact = false, row = false }: { compact?: boolean; row?: boolean }) {
  const t = useT()
  const gameName = useGameNick((s) => s.name)
  const nick = gameName || (getAccount() || { nick: '' }).nick || 'Steve'
  const skin = useOwnSkin()
  const h = row ? 80 : compact ? 96 : 132
  const snow = useFestive((s) => s.season !== null)
  const fig = (plus: boolean, diamond = false) => (
    <figure className={'sc-fig' + (plus ? ' is-plus' : '') + (diamond ? ' is-diamond' : '')}>
      <span className="sc-stage">
        <span className="mc-nametag sc-tag">
          <BadgeGlyph plus={plus} diamond={diamond} size={compact ? 14 : 17} />
          <span>{nick}</span>
        </span>
        {skin ? <SkinBody url={skin} height={h} /> : <span className="skel" style={{ width: h / 2, height: h }} />}
      </span>
      <figcaption>{diamond ? t('С Diamond') : plus ? t('С PLUS') : t('Обычные игроки')}</figcaption>
    </figure>
  )
  return (
    <div className={'sc' + (compact || row ? ' is-compact' : '') + (row ? ' is-row' : '')}>
      <div className="sc-pair">
        {fig(false)}
        {fig(true)}
        {fig(true, true)}
      </div>
      <p className="sc-line">{snow ? t('Снежинка у ника в игре') : t('Знак у ника в игре')}</p>
    </div>
  )
}

/**
 * Одна табличка ника для плитки PLUS (владелец 06.10.2026: «компактно, в одну
 * строку»): знак у ника переключается — зелёный «без PLUS» → золотой «с PLUS»
 * и обратно. Знак — тот же глиф мода (BadgeGlyph). Без движения — два чипа рядом.
 */
export function NickFlip() {
  const t = useT()
  const gameName = useGameNick((s) => s.name)
  const nick = gameName || (getAccount() || { nick: '' }).nick || 'Steve'
  const face = (plus: boolean) => (
    <span className={'nf-face' + (plus ? ' is-plus' : '')}>
      <small>{plus ? t('с PLUS') : t('без PLUS')}</small>
      <span className="mc-nametag nf-tag">
        <BadgeGlyph plus={plus} size={14} />
        <span>{nick}</span>
      </span>
    </span>
  )
  return (
    <span className="nf" aria-label={t('Золотой знак у ника в игре')}>
      {face(false)}
      {face(true)}
    </span>
  )
}
