import { create } from 'zustand'

/** Зачем открыт экран входа: из хостинга — одна строка «зачем» и Telegram главной кнопкой (живой тест 06.12.2026). */
export const useLoginWhy = create<{ why: 'hosting' | 'party' | null }>(() => ({ why: null }))
