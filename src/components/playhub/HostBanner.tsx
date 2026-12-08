import { abArm } from '../../lib/abArm'
import { openHosting, useMyServerCount } from '../../state/hostingEntry'
import { useT } from '../../i18n'
import { Icon } from '../Icon'

/** Баннер хостинга первым на экране хаба (опыт host_banner, группа b): та же зелёная плитка «Свой сервер», во всю ширину. */
export function HostBanner() {
  const t = useT()
  const n = useMyServerCount()
  if (abArm('host_banner') !== 'b') return null
  return (
    <div className="hb-host" data-section="host_banner">
      <button
        className="hs-host2"
        data-sound="open"
        data-track="hub_host_banner"
        data-kind="hosting"
        data-id={n ? 'my_servers' : 'create_server'}
        data-pos={0}
        data-src="hub_banner"
        onClick={() => openHosting('hub_banner')}
      >
        <img className="hs-host2-img" src="/lobby/duo@2x.webp" alt="" draggable={false} />
        <span className="hs-host2-copy">
          <b>{t('Свой сервер')}</b>
          <span>{t('Играй с друзьями — запуск за минуту')}</span>
          <span className="btn md primary hs-host2-btn">
            {n ? t('Мои серверы · {n}', { n }) : <><Icon id="i-plus" /> {t('Создать')}</>}
          </span>
        </span>
      </button>
    </div>
  )
}
