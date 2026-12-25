import type { ScreenId } from '../../state/ui'

/**
 * Схема навигации v8: один верхний уровень на всех экранах.
 *
 *   Лобби · Библиотека · Каталог · Серверы · Магазин · Ещё ▾            поиск · друзья · ник · настройки
 *
 * «Ещё» — вторичное: Гардероб, Хостинг, Топ, PLUS, Сообщения, Импорт, Мои серверы, Отзыв.
 * Справа: лупа (поиск по библиотеке и каталогу), друзья (в сети), ник (меню аккаунтов), шестерёнка (настройки).
 */
export type NavKey = 'lobby' | 'library' | 'catalog' | 'servers' | 'shop' | 'more'

/** Какой раздел подсвечен: по экрану и по вкладке хаба («Каталог» — тот же экран playhub, all=true). */
export function navKeyOf(screen: ScreenId, hubAll: boolean): NavKey | null {
  switch (screen) {
    case 'play':
      return 'lobby'
    case 'playhub':
      return hubAll ? 'catalog' : 'library'
    case 'builds':
      return 'library'
    case 'mods':
      return 'catalog'
    case 'servers':
      return 'servers'
    case 'rubies':
      return 'shop'
    case 'skins':
    case 'hosting':
    case 'top':
    case 'plus':
    case 'premium':
    case 'chat':
      return 'more'
    default:
      return null
  }
}
