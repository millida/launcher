import { useState } from 'react'
import { Tile } from '../v8/Tile'
import { TileGrid } from '../v8/TileGrid'
import { Section } from '../v8/Section'
import { useRooms } from '../../lib/rooms'
import { useRoomsIntent } from '../../state/roomsIntent'
import { usePartyStore } from '../../state/party'
import { useT } from '../../i18n'
import { dressRooms } from './roomLook'
import { openRooms, RoomTile } from './RoomTile'

const create = () => {
  useRoomsIntent.setState({ wizard: true })
  usePartyStore.getState().set({ roomsOpen: true })
}

/** «Комнаты»: первой плиткой «Своя комната», дальше открытые комнаты других игроков (источник тот же, что у окна комнат). */
export function RoomsShelf({ on, min }: { on: boolean; min: number }) {
  const t = useT()
  const { rooms } = useRooms(on)
  const [over, setOver] = useState(false)
  const items = dressRooms(openRooms(rooms).slice(0, 60)).map(({ r, code }) => <RoomTile key={r.id} r={r} code={code} />)
  return (
    <Section title={t('Комнаты')} arrow onAll={over ? () => usePartyStore.getState().set({ roomsOpen: true }) : undefined} track="rooms_shelf_all">
      <TileGrid onOverflow={setOver} min={min} items={items} rows={1} lead={
          <Tile
            add
            title={t('Своя комната')}
            sub={t('Создать комнату')}
            track="rooms_banner_create"
            onClick={create}
            stage={{ key: 'room:new', item: { title: t('Своя комната'), scene: null, object: <img className="svs-duo" src="/lobby/duo@2x.webp" alt="" />, enter: create } }}
          />
        } data="servers" attrs={{ 'data-src': 'servers_rooms' }} />
    </Section>
  )
}
