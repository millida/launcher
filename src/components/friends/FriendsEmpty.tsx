import { Icon } from '../Icon'
import { MilliSays } from '../ogonek/MilliSays'
import { useT } from '../../i18n'

/**
 * Пустой список. Поиск стоит в шапке экрана — пустое состояние только ставит
 * в него курсор. Под ним — свой сервер: с него друзья обычно и начинаются.
 */
export function FriendsEmpty({ myNick, onFind }: { myNick: string; onFind: () => void }) {
  const t = useT()
  return (
    <>
      <div className="fr-blank">
        <MilliSays state="wave" text={t('Позовём друга?')}>
          <button className="btn md primary" data-track="friends_find" onClick={onFind}>
            <Icon id="i-search" />
            {t('Найти по нику')}
          </button>
          {myNick ? <span className="ms-hint ms-hint-row">{t('Тебя найдут по нику {nick}', { nick: myNick })}</span> : null}
        </MilliSays>
      </div>
    </>
  )
}
