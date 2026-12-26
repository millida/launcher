import { create } from 'zustand'
import type { SnapshotServer } from '../lib/snapshot'
import type { Room } from '../lib/rooms'

/** Страница поверх экрана: сервер рейтинга или открытая комната игрока. */
interface State {
  sv: SnapshotServer | null
  room: Room | null
  open: (sv: SnapshotServer) => void
  close: () => void
}

export const useServerDetail = create<State>((set) => ({
  sv: null,
  room: null,
  open: (sv) => set({ sv, room: null }),
  close: () => set({ sv: null, room: null }),
}))

export const openServerDetail = (sv: SnapshotServer) => useServerDetail.getState().open(sv)
export const openRoomPage = (room: Room) => useServerDetail.setState({ room, sv: null })
