import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { Overlay } from '../v8/Overlay'
import { copyPictureTo, savePictureTo } from '../ImageLightbox'
import { useT } from '../../i18n'
import type { Share } from '../../lib/collection'
import { outfitShot } from '../../lib/outfitShotLazy'
import { HERO_ASPECT } from '../../lib/outfitShotMeta'
import { CARD_SIZE, playerCard } from '../../lib/playerCard'
import { profileShot } from '../../lib/profileShot'
import type { ProfileFlex } from '../../lib/profileFlex'
import type { ItemRef } from '../../lib/rubies'
import { useVariantPreview } from '../../lib/variantArt'
import { showToast } from '../../state/ui'
import { glowOf, type Look } from './ProfileHero'

const base64 = (c: HTMLCanvasElement) => c.toDataURL('image/png').split(',')[1]!

/** «Показать друзьям»: карточка игрока сразу в буфер — вставить в Discord, стоячая картинка файлом — для TikTok. */
export function ShareProfile({ nick, flex, look, tier, things, total, best, onClose }: { nick: string; flex: ProfileFlex; look: Look; tier: 'PLUS' | 'DIAMOND' | null; things: ItemRef[]; /** Сколько вещей всего; 0 — не знаем. */ total: number; best: { ref: ItemRef; share: Share | null } | null; onClose: () => void }) {
  const t = useT()
  const [card, setCard] = useState<HTMLCanvasElement | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const top = best?.ref
  // null — картинку ещё перекрашивают.
  const art = useVariantPreview(top?.preview, top?.tintFrom, top?.tintFrom ? top.color : null)
  const hero = async () => (look.skin ? ((await outfitShot(look.skin.url, look.skin.slim, look.codes ?? [], 'hero', HERO_ASPECT))?.url ?? null) : null)
  const failed = () => showToast(t('Не удалось собрать картинку'), 'error')
  useEffect(() => {
    if (top && !art && top.preview) return
    let alive = true
    void (async () => {
      const c = await playerCard({ nick, flex, best: best && { rarity: best.ref.rarity, art: art ?? null, share: best.share }, things: total, hero: await hero() })
      if (alive) setCard(c)
    })().catch(() => alive && failed())
    return () => {
      alive = false
    }
  }, [nick, flex, look, top?.code, art, total])
  useEffect(() => {
    if (card) box.current?.replaceChildren(card)
  }, [card])
  const name = 'millida-' + nick.replace(/[^\w-]/g, '')
  const tall = async () => {
    setBusy(true)
    try {
      const c = await profileShot({ nick, flex, tier, things, tone: glowOf(look.items), hero: await hero() })
      await savePictureTo({ data: base64(c), name: name + '-tiktok.png' })
    } catch {
      failed()
    }
    setBusy(false)
  }
  return (
    <Overlay center size={720} title={t('Показать друзьям')} onClose={onClose} backdrop>
      <div className="pfs">
        <span ref={box} className={card ? undefined : 'sk'} style={{ aspectRatio: `${CARD_SIZE.w} / ${CARD_SIZE.h}` }} role="img" aria-label={nick} />
        <div className="pfs-acts">
          <button type="button" className="btn lg primary" disabled={!card} data-autofocus data-track="profile_share_card" onClick={() => card && void copyPictureTo({ data: base64(card), name: name + '.png' })}>
            <Icon id="i-copy" flat /> {t('Скопировать')}
          </button>
          <button type="button" className="btn lg secondary" disabled={!card} data-track="profile_share_save" onClick={() => card && void savePictureTo({ data: base64(card), name: name + '.png' })}>
            <Icon id="i-download" flat /> {t('Сохранить')}
          </button>
          <button type="button" className="btn lg secondary" disabled={busy} data-track="profile_share_tall" onClick={() => void tall()}>
            <Icon id="i-image" flat /> TikTok
          </button>
        </div>
      </div>
    </Overlay>
  )
}
