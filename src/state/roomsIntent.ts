import { create } from 'zustand'

/** Ссылка millida://room/new просит открыть «Создать комнату»: окно комнат читает флаг при открытии и сбрасывает его. */
export const useRoomsIntent = create<{ wizard: boolean }>(() => ({ wizard: false }))
