import { useEffect, useState } from 'react'
import { hasTauri } from '../../ipc/tauri'
import { pickTexture } from '../../ipc/commands'
import { hasMillidaAccount } from '../../lib/api'
import { nickSkinUrl } from '../../lib/characterStage'
import { addToWardrobe, applyWardrobeItem } from '../../lib/gameProfile'
import { PICK_HEROES } from '../../lib/guestHero'
import { BARE_FACE } from '../../lib/heads'
import { toPngBase64 } from '../../lib/localLook'
import { showLogin } from '../../lib/session'
import { dataUrlOf, readSkin, skinFailed } from '../../lib/skinFile'
import { playSound } from '../../lib/sound'
import { closeSkinPick, useSkinPick } from '../../state/skinPick'
import { setScreen, showToast } from '../../state/ui'
import { useT } from '../../i18n'
import { Head } from '../Head'
import { Overlay } from '../v8/Overlay'
import { SkinAdd, type SkinArms, type StagedSkin } from './SkinAdd'
import '../../styles/pixel/character.css'
import '../../styles/pixel/skin-pick.css'

const NICK_RE = /^[A-Za-z0-9_]{3,16}$/

/** «Твой скин» (владелец 29.12.2026): нажал на скин — сразу надел. Ещё по нику, своим файлом и из всего каталога. */
export function SkinPick() {
  const t = useT()
  const open = useSkinPick((s) => s.open)
  const [nick, setNick] = useState('')
  const [busy, setBusy] = useState('')
  /** Файл пришлось уменьшить: сначала человек видит, каким он станет. */
  const [staged, setStaged] = useState<StagedSkin | null>(null)
  const [arms, setArms] = useState<SkinArms | null>(null)
  const drop = () => {
    setStaged(null)
    setArms(null)
  }
  useEffect(() => {
    if (!open) drop()
  }, [open])

  const put = async (from: string, name: string, get: () => Promise<{ data: string; slim: boolean } | null>) => {
    if (busy) return
    if (!hasMillidaAccount()) return showLogin()
    setBusy(from)
    try {
      const skin = await get()
      if (!skin) return
      const made = await addToWardrobe({ kind: 'skin', name, pngBase64: await toPngBase64(skin.data), slim: skin.slim })
      await applyWardrobeItem(made.id)
      playSound('success')
      setNick('')
      closeSkinPick()
    } catch (e) {
      skinFailed(from.startsWith('hero:') ? 'pick_hero' : 'pick_' + from, e)
    } finally {
      setBusy('')
    }
  }
  const checked = async (data: string) => {
    const skin = await readSkin(data)
    if (!skin) showToast(t('Это не скин. Нужен PNG 64×64'), 'error')
    return skin
  }
  const byNick = () => {
    if (!NICK_RE.test(nick)) return showToast(t('Ник — 3–16 символов: буквы, цифры и подчёркивание'), 'error')
    void put('nick', nick, async () => checked(await dataUrlOf(nickSkinUrl(nick))))
  }
  const byFile = () => {
    if (!hasTauri()) return showToast(t('Загрузка скина доступна в приложении'), 'error')
    void put('file', t('Мой скин'), async () => {
      const p = await pickTexture()
      const skin = p && (await checked(p.data))
      if (!p || !skin?.was) return skin
      setStaged({ name: p.name, ...skin })
      return null
    })
  }

  if (!open) return null
  return (
    <Overlay onClose={closeSkinPick} title={t('Твой скин')} center size={860} backdrop>
      {staged ? (
        <SkinAdd
          staged={staged}
          arms={arms}
          onArms={setArms}
          busy={!!busy}
          confirm={t('Надеть')}
          onConfirm={() => void put('file', staged.name.replace(/\.png$/i, ''), async () => ({ data: staged.data, slim: arms ? arms === 'slim' : staged.slim }))}
          onCancel={drop}
        />
      ) : null}
      <div className="skp-grid" hidden={!!staged}>
        {PICK_HEROES.map(({ code, look }) => (
          <button key={code} className={'skp-card' + (busy === 'hero:' + code ? ' now' : '')} aria-label={t('Надеть скин')} aria-busy={busy === 'hero:' + code || undefined} data-sound="select" data-track="skin_pick" data-id={code} onClick={() => void put('hero:' + code, 'Millida ' + code, async () => ({ data: look.skin, slim: look.slim }))}>
            <img src={'/skins/pick/' + code + '.webp'} alt="" draggable={false} />
            {busy === 'hero:' + code ? <span className="spin" aria-hidden="true" /> : null}
            <span className="mk-px-ring" aria-hidden="true" />
          </button>
        ))}
      </div>
      <form
        className="skp-row"
        hidden={!!staged}
        data-private
        onSubmit={(e) => {
          e.preventDefault()
          byNick()
        }}
      >
        <label className="input skp-nick">
          <Head nick={NICK_RE.test(nick) ? nick : undefined} src={NICK_RE.test(nick) ? null : BARE_FACE} size={32} />
          <input aria-label={t('Скин по нику')} placeholder={t('Скин по нику')} value={nick} maxLength={16} spellCheck={false} autoComplete="off" onChange={(e) => setNick(e.target.value.trim())} />
        </label>
        {nick ? (
          <button className="btn lg primary wear-on" type="submit" data-track="skin_pick_nick" disabled={!!busy}>
            {t('Надеть')}
          </button>
        ) : (
          <button className="btn lg secondary" type="button" data-track="skin_pick_file" disabled={!!busy} onClick={byFile}>
            {t('Свой файл')}
          </button>
        )}
        <button
          className="btn lg secondary"
          type="button"
          data-track="skin_pick_all"
          onClick={() => {
            closeSkinPick()
            setScreen('skins')
          }}
        >
          {t('Все скины')}
        </button>
      </form>
    </Overlay>
  )
}
