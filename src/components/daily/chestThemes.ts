/** Свои сундуки ящиков. Отдельно от красок (chestSkins.ts): магазину нужны только имена, а не весь код рисования. */
export const THEMES = ['flame', 'dark', 'mythic', 'wings', 'future', 'pets', 'emotes', 'effects', 'capes', 'hats', 'shards', 'newyear', 'banners', 'starter', 'cozy'] as const
export type Theme = (typeof THEMES)[number]
export const isTheme = (id: string | undefined): id is Theme => !!id && (THEMES as readonly string[]).includes(id)
/** Ящик службы → свой сундук. У магазина для некоторых свои короткие имена. */
const ALIAS: Record<string, Theme> = { fx: 'effects', ny: 'newyear', shards_small: 'shards' }
export const themeOf = (caseId: string): Theme | undefined => ALIAS[caseId] ?? (isTheme(caseId) ? caseId : undefined)
