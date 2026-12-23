import type { CSSProperties } from 'react'
import { t } from '../i18n'
/// Подарки приглашённому: плитки в онбординге и на вкладке «Пригласить».
export interface InviteeGift {
  id: 'shards' | 'rubies' | 'chest' | 'plus'
  icon: string
  title: string
}

export const INVITEE_PLUS_DAYS = 2

const CHEST: InviteeGift = { id: 'chest', icon: 'i-chest', get title() { return t('Сундук') } }
const PLUS: InviteeGift = { id: 'plus', icon: 'i-crown', get title() { return t('{n} дня PLUS', { n: INVITEE_PLUS_DAYS }) } }

/**
 * Подарки приглашённому. Валюта — только из данных службы (`invitee.shards` / `invitee.rubies`):
 * числа в клиенте нет, и если службе нечего назвать, плитки валюты нет.
 */
export function inviteeGifts(from?: { shards?: number | null; rubies?: number | null } | null): InviteeGift[] {
  const shards = from?.shards ?? 0
  const rubies = from?.rubies ?? 0
  const money: InviteeGift[] =
    shards > 0
      ? [{ id: 'shards', icon: 'i-gem', title: t('{n} осколков', { n: shards }) }]
      : rubies > 0
        ? [{ id: 'rubies', icon: 'i-gem', title: t('{n} рубинов', { n: rubies }) }]
        : []
  return [...money, CHEST, PLUS]
}

export const giftColumns = (gifts: readonly InviteeGift[]): CSSProperties => ({ '--gifts': gifts.length }) as CSSProperties
