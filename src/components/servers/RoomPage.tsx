import { useState } from 'react'
import { Icon } from '../Icon'
import { StagePage } from '../../stage/StagePage'
import { cleanName, roomFull, roomRisky, useRooms, type Room } from '../../lib/rooms'
import { usePartyStore } from '../../state/party'
import { useRoomQueue } from '../../state/roomQueue'
import { PageMenu, type MenuItem } from '../../stage/PageMenu'
import { RoomChat } from '../rooms/RoomChat'
import { RoomManage } from '../rooms/RoomManage'
import { useRoomEntry } from '../rooms/useRoomEntry'
import { fmtSize } from '../../lib/format'
import { useServerDetail } from '../../state/serverDetail'
import { useT } from '../../i18n'
import { RoomFacts, RoomIcon, dressRooms, roomCode, roomScene } from './roomLook'
import { openRooms, RoomTile } from './RoomTile'
import { Stat } from './Stat'

/** Страница комнаты: что за сборка, сколько людей и о чём они сейчас пишут. Вход — только кнопкой здесь. */
export function RoomPage({ r }: { r: Room }) {
  const t = useT()
  const close = useServerDetail((s) => s.close)
  const { rooms } = useRooms(true)
  const code = roomCode(r)
  const others = openRooms(rooms).filter((x) => x.id !== r.id).slice(0, 6)
  const pack = r.pack.type === 'vanilla' ? t('Без модов') : r.pack.name || t('Своя сборка игрока')
  const [manage, setManage] = useState(false)
  const queue = useRoomQueue()
  const waiting = queue.room?.id === r.id
  const entry = useRoomEntry(
    () => {
      close()
      usePartyStore.getState().set({ roomsOpen: false })
    },
    close,
  )
  const hosted = r.source === 'hosting'
  const menu: MenuItem[] = [
    ...(r.myRole ? [{ icon: 'i-settings', label: t('Управление'), track: 'rooms_gear', run: () => setManage(true) }] : []),
    ...(hosted ? [{ icon: 'i-flag', label: t('Пожаловаться'), run: () => entry.askReport(r) }] : []),
  ]
  const look = { scene: roomScene(r, code), icon: <RoomIcon r={r} code={code} />, title: cleanName(r.name) }
  if (manage)
    return <RoomManage room={r} look={look} back={() => setManage(false)} closed={close} />
  return (
    <StagePage
      key="room"
      {...look}
      line={<RoomFacts r={r} />}
      onClose={close}
      section="room_detail"
      acts={
        <>
          <button className="btn lg primary sp-play" data-track="rooms_join" data-autofocus disabled={entry.busy === r.id || waiting} onClick={() => entry.enter(r)}>
            <Icon id={roomFull(r) ? 'i-clock' : r.private ? 'i-key' : 'i-play'} flat /> {waiting ? t('В очереди') : roomFull(r) ? t('Ждать место') : r.private ? t('По коду') : t('Зайти')}
          </button>
          {menu.length ? <PageMenu track="room_menu" items={menu} /> : null}
        </>
      }
    >
      <div className="sdp" data-kind="room" data-id={r.id}>
        {roomRisky(r) ? (
          <p className="cat-warn">
            <Icon id="i-alert" />
            {t('Непроверенных модов: {n}', { n: r.unknownMods })}
          </p>
        ) : null}
        <div className="sdp-stats">
          <Stat v={r.max > 0 ? r.online + ' / ' + r.max : String(r.online)} label={t('Играют сейчас')} />
          <Stat v={pack} label={t('Сборка')} />
          <Stat v={r.version || null} label={t('Версия')} />
          <Stat v={r.packSize ? fmtSize(r.packSize) : null} label={t('Размер')} />
        </div>
        {/* Чат этой комнаты: что пишут игроки в ней и в игре. У закрытой — нет. */}
        {hosted && !r.private ? <RoomChat room={r} /> : null}
        {others.length ? (
          <section>
            <h2 className="v8-sc-h">{t('Комнаты')}</h2>
            <div className="sdp-sim">
              {dressRooms(others).map((x) => (
                <RoomTile key={x.r.id} r={x.r} code={x.code} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
      {entry.sheets}
    </StagePage>
  )
}
