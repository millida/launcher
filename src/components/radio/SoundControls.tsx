import { Icon } from '../Icon'
import { radioOn, useMusic } from '../../state/music'
import { toggleSound, useSoundMode } from '../../lib/soundPrefs'
import { playUiSound } from '../../lib/uiSound'
import { useT } from '../../i18n'
import '../../styles/pixel/daily.css'

/**
 * Две кнопки сверху лобби (правка владельца 23.09.2026): «Звуки» — щелчки и
 * эффекты, «Музыка» — музыка лобби. Каждая сама по себе включается и
 * выключается. Уведомления «Звуки» не глушат: пропущенное сообщение друга
 * хуже тишины кликов.
 */
export function SoundControls() {
  const t = useT()
  const music = useMusic((s) => radioOn(s))
  const toggleMusic = useMusic((s) => s.toggleRadio)
  const ui = useSoundMode() === 'all'

  return (
    <>
      <button
        className={'wp-btn radio-btn' + (ui ? ' on' : '')}
        aria-pressed={ui}
        aria-label={ui ? t('Выключить звуки') : t('Включить звуки')}
        data-nosound
        onClick={(e) => {
          e.stopPropagation()
          toggleSound()
          playUiSound('on')
        }}
      >
        <Icon id={ui ? 'i-volume' : 'i-mute'} />
        {t('Звуки')}
      </button>
      <button
        className={'wp-btn radio-btn' + (music ? ' on' : '')}
        id="musBtn"
        aria-pressed={music}
        aria-label={music ? t('Выключить музыку') : t('Включить музыку')}
        onClick={(e) => {
          e.stopPropagation()
          toggleMusic()
        }}
      >
        <Icon id={music ? 'i-music' : 'i-music-off'} />
        {t('Музыка')}
        <span className="radio-eq" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </button>
    </>
  )
}
