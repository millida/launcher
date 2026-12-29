import { Head } from '../Head'
import { roomCode, roomScene } from '../servers/roomLook'
import { cleanName, roomFull, type Room } from '../../lib/rooms'
import { catName } from '../../state/servers'
import { openRoomPage } from '../../state/serverDetail'
import { copyText } from '../../lib/clipboard'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import { fmtN } from '../../lib/format'

/** Во что играют: сборка, если она своя, иначе режим по названию. */
export function roomKindText(r: Room, t: ReturnType<typeof useT>): string {
  if (r.modded) return r.modpack || r.pack.name || t('Моды')
  return catName()[roomCode(r)] || (r.mode === 'minigame' ? t('Мини-игра') : t('Выживание'))
}

/** «Кирпич, Гром и ещё 35» — знакомые ники первыми; ников нет — просто число. */
export function useWho() {
  const t = useT()
  return (names: string[], online: number, show = 2): string => {
    const head = names.slice(0, show)
    const more = online - head.length
    if (!head.length) return t('{n} в сети', { n: fmtN(online) })
    return more > 0 ? t('{names} и ещё {n}', { names: head.join(', '), n: fmtN(more) }) : head.join(', ')
  }
}

/** Столько человек — уже компания: дальше комната выглядит как все. */
const COMPANY = 4

const seats = (r: Room) => (r.max > 0 ? Math.max(0, r.max - r.online - r.reserved) : null)

/** Чипы на картинке: во что играют, версия, язык. */
function Chips({ r, lang }: { r: Room; lang: string }) {
  const t = useT()
  return (
    <span className="rfr-chips">
      <i>{roomKindText(r, t)}</i>
      {r.version ? <i>{r.version}</i> : null}
      {lang ? <i>{lang}</i> : null}
    </span>
  )
}

/** Комната: её мир, лица тех, кто внутри, свободные места и вход одним нажатием. */
export function RoomCard({ r, names, lang, busy, onGo }: { r: Room; names: string[]; lang: string; busy: boolean; onGo: () => void }) {
  const t = useT()
  const who = useWho()
  const full = roomFull(r)
  const left = seats(r)
  const scene = roomScene(r, roomCode(r))
  const open = () => openRoomPage(r)
  const quiet = !r.online && !r.private
  const faces = full ? 3 : 5
  // Своя комната, в которой ещё почти никого: пустые места и ссылка для друзей вместо «Зайти».
  const waiting = !!r.myRole && !!r.code && r.online < COMPANY ? COMPANY - r.online : 0
  const call = async () => {
    const ok = await copyText('https://millida.net/room/' + r.code)
    showToast(ok ? t('Ссылка скопирована — отправь другу') : t('Не удалось скопировать'), ok ? 'ok' : 'error')
  }
  return (
    <article className={'rfr' + (full ? ' full' : '') + (quiet ? ' quiet' : '')}>
      <button className="rfr-pic" data-tile data-track="room_open" aria-label={cleanName(r.name)} onClick={open}>
        <img className="rfr-art" src={scene.src} alt="" loading="lazy" draggable={false} style={{ objectPosition: scene.at }} />
        <Chips r={r} lang={lang} />
        {waiting ? (
          <span className="rfr-faces">
            {names.slice(0, COMPANY - waiting).map((n) => (
              <Head key={n} nick={n} size={44} />
            ))}
            {Array.from({ length: waiting }, (_, i) => (
              <i key={i} className="rfr-seat">
                <Icon id="i-plus" flat />
              </i>
            ))}
          </span>
        ) : names.length ? (
          <span className="rfr-faces">
            {names.slice(0, faces).map((n) => (
              <Head key={n} nick={n} size={44} />
            ))}
            {r.online > Math.min(faces, names.length) ? <em>+{fmtN(r.online - Math.min(faces, names.length))}</em> : null}
          </span>
        ) : null}
      </button>
      <span className="rfr-foot">
        <span>
          <b>{cleanName(r.name)}</b>
          <small>{waiting ? t('Ждём друзей') : quiet ? t('Зайди первым') : r.private ? t('По коду') : who(names, r.online, 1)}</small>
        </span>
        {waiting ? (
          <button className="rfr-in call" data-track="rooms_call_friend" onClick={() => void call()}>
            {t('Позвать')}
          </button>
        ) : full ? (
          <button className="rfr-in" data-track="rooms_join" data-kind="queue" disabled={busy} onClick={onGo}>
            {t('В очередь')}
          </button>
        ) : (
          <button className="rfr-in" data-track="rooms_join" data-kind={quiet ? 'empty' : 'live'} disabled={busy} onClick={onGo}>
            {t('Зайти')}
          </button>
        )}
      </span>
      {left !== null && !quiet && !full ? <span className="rfr-left">{t('Мест: {n}', { n: left })}</span> : null}
    </article>
  )
}
