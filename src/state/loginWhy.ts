import { create } from 'zustand'

/** `back` — вход открыли из работающего лаунчера, а не вместо него: человек может передумать (25.12.2026). */
/** Зачем открыт экран входа: из хостинга — одна строка «зачем» и Telegram главной кнопкой (живой тест 06.12.2026). */
export const useLoginWhy = create<{ why: 'hosting' | 'party' | null; back: boolean }>(() => ({ why: null, back: false }))
