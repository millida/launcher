import { ModalX } from './ModalX'
import { Icon } from './Icon'
import { backdropClose } from '../lib/dismiss'
import { useT } from '../i18n'
import {
  VISUALS_PRESETS,
  chosenPreset,
  closeVisualsPicker,
  keepVisuals,
  pickVisuals,
  presetCaption,
  presetFits,
  presetRange,
  presetTitle,
  resetVisualsPreset,
  switchForVisuals,
  switchVersionFor,
  useVisuals,
  type VisualsPreset,
} from '../lib/visualsPreset'
import '../styles/pixel/visuals.css'

/** Риги режимов из каталога (public/mode-art/rigs): рыцарь — PvP 1.8.9, лайфстил — кристаллы, иссушитель — анархия. */
const RIG: Record<VisualsPreset, { src: string; w: number; h: number }> = {
  pvp189: { src: '/mode-art/rigs/PVP.webp', w: 373, h: 400 },
  crystals: { src: '/mode-art/rigs/LIFESTEAL.webp', w: 304, h: 400 },
  anarchy: { src: '/mode-art/rigs/ANARCHY.webp', w: 388, h: 400 },
}

function Rig({ p }: { p: VisualsPreset }) {
  const r = RIG[p]
  return <img className="vp-rig" src={r.src} width={r.w} height={r.h} alt="" draggable={false} />
}

/**
 * «Визуалы под…» — набор мода Millida под стиль игры (lib/visualsPreset.ts). Открывается ссылкой
 * «Под PvP» на плашке лобби и строкой «Набор визуалов» в настройках.
 */
export function VisualsPicker() {
  const t = useT()
  const picker = useVisuals((s) => s.picker)
  const chosen = useVisuals((s) => chosenPreset(s, s.picker?.target.profile))
  if (!picker) return null
  const { target, offer } = picker
  const to = offer ? switchVersionFor(offer, target.mc) : null

  return (
    <div className="modal-bg open vis" {...backdropClose(closeVisualsPicker)}>
      <div className={'modal vp' + (offer ? ' is-offer' : '')} role="dialog" aria-label={t('Визуалы под')} data-section="visuals">
        <ModalX onClick={closeVisualsPicker} esc track="visuals_close" />
        {offer ? (
          <div className="vp-offer">
            <span className={'vp-tile vp-mini vp-' + offer} aria-hidden="true">
              <Rig p={offer} />
              <span className="vp-foot">
                <b>{presetTitle(offer)}</b>
              </span>
            </span>
            <div className="vp-offer-body">
              <h3>{t('{name} не для {version}', { name: presetTitle(offer), version: target.mc || '' })}</h3>
              <div className="vp-bar">
                {to ? (
                  <button className="btn md primary" autoFocus data-track="visuals_switch" data-id={offer} onClick={() => switchForVisuals(target, offer)}>
                    {t('Переключить на {version}', { version: to })}
                  </button>
                ) : null}
                <button className="btn md secondary" data-track="visuals_keep" data-id={offer} onClick={() => keepVisuals(target, offer)}>
                  {t('visuals|Оставить')}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <h3>{t('Визуалы под')}</h3>
            <div className="vp-tiles">
              {VISUALS_PRESETS.map((p) => {
                const on = chosen === p
                const range = presetRange(p)
                return (
                  <button
                    key={p}
                    type="button"
                    className={'vp-tile vp-' + p + (on ? ' on' : '')}
                    aria-pressed={on}
                    data-track="visuals_pick"
                    data-id={p}
                    data-sound="nav"
                    onClick={() => pickVisuals(target, p)}
                  >
                    <Rig p={p} />
                    {range || on ? (
                      <span className="vp-top">
                        {on ? (
                          <span className="vp-on" aria-hidden="true">
                            <Icon id="i-check" flat />
                          </span>
                        ) : null}
                        {range ? <span className={'vp-tag' + (presetFits(p, target.mc) ? '' : ' off')}>{range}</span> : null}
                      </span>
                    ) : null}
                    <span className="vp-foot">
                      <b>{presetTitle(p)}</b>
                      <small>{presetCaption(p)}</small>
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="vp-bar">
              <button className="btn md ghost" data-track="visuals_later" onClick={closeVisualsPicker}>
                {t('Не сейчас')}
              </button>
              {chosen ? (
                <button
                  className="btn md secondary"
                  data-track="visuals_reset"
                  data-id={chosen}
                  onClick={() => {
                    resetVisualsPreset(target.profile)
                    closeVisualsPicker()
                  }}
                >
                  {t('Сбросить')}
                </button>
              ) : null}
              <span className="vp-note">{t('Включится при следующем «Играть» · можно отменить в игре')}</span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
