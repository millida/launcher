import type { ItemRef } from '../../lib/rubies'
import { wearNow } from '../../state/wearIntent'
import { t } from '../../i18n'
import { openSheet } from './BuySheet'
import { ItemStage } from './Today'

/**
 * Окно вещи, как у витрины: модель на игроке, имя, «Надеть» для своей вещи или «Примерить» для чужой.
 * Так открываются вещи, которые не продаются отдельно: награды события, вещь в предложении месяца.
 */
export function openItemPreview(item: ItemRef, opts: { kind: string; owned?: boolean }) {
  openSheet({
    kind: opts.kind,
    name: item.name,
    art: <ItemStage item={item} />,
    confirm: opts.owned ? t('Надеть') : t('Примерить'),
    wear: opts.owned ? 'on' : undefined,
    run: async () => {
      wearNow([{ code: item.code, variant: item.variant }])
      return null
    },
  })
}
