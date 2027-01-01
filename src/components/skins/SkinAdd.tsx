import { Icon } from '../Icon'
import { SkinBody } from '../SkinBody'
import { usePlus } from '../../state/plus'
import { closeSkinPick } from '../../state/skinPick'
import { setScreen } from '../../state/ui'
import type { ReadSkin } from '../../lib/skinFile'
import { useT } from '../../i18n'

export type SkinArms = 'classic' | 'slim'

export interface StagedSkin {
  name: string
  data: string
  /** Определено по текстуре. */
  slim: boolean
  /** Файл был больше, чем берёт игра: слева он, справа то, что наденется. */
  was?: ReadSkin['was']
}

/** Поиск скина игрока или импорт по прямой ссылке, отдельно от каталога. */
export function SkinImport({ text, onText, busy, onFind }: {
  text: string
  onText: (v: string) => void
  busy: boolean
  onFind: () => void
}) {
  const t = useT()
  const label = t('Ник или ссылка')
  return (
    <form className="ch-add-row" id="ch-skin-import" onSubmit={(e) => { e.preventDefault(); if (!busy && text.trim()) onFind() }}>
      <div className="input sm">
        <Icon id="i-link" />
        <input aria-label={label} placeholder={label} value={text} onChange={(e) => onText(e.target.value)} />
        <span className="mk-px-ring" aria-hidden="true" />
      </div>
      <button className="btn md secondary" type="submit" data-track="skin_add_find" disabled={busy || !text.trim()}>
        {busy ? t('Ищем…') : t('Найти')}
      </button>
    </form>
  )
}

/** Предпросмотр выбранного PNG, скина игрока или скина по ссылке. */
export function SkinAdd({ staged, arms, onArms, busy, confirm, onConfirm, onCancel }: {
  staged: StagedSkin
  arms: SkinArms | null
  onArms: (a: SkinArms | null) => void
  busy: boolean
  /** Что сделает кнопка: добавит в список или сразу наденет. */
  confirm?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const t = useT()
  const slim = arms ? arms === 'slim' : staged.slim
  const plus = usePlus((s) => s.active)
  const model = slim ? 'slim' : 'default'
  const { was } = staged
  const HEIGHT = was ? 148 : 168
  return (
    <div className="ch-add" id="ch-skin-add">
      <h3 className="ch-add-title">{t('Загрузить скин')}</h3>
      <div className="ch-add-prev">
        {was ? (
          <div className="ch-add-fit">
            <figure>
              <SkinBody url={was.data} model={model} height={HEIGHT} />
              <figcaption>{was.w + '×' + was.h}</figcaption>
            </figure>
            <Icon id="i-arrow-r" />
            <figure className="on">
              <SkinBody url={staged.data} model={model} height={HEIGHT} />
              <figcaption>{was.w === was.h ? '64×64' : '64×32'}</figcaption>
            </figure>
          </div>
        ) : (
          <SkinBody url={staged.data} model={model} height={HEIGHT} />
        )}
        <div className="ch-add-side">
          <b className="ch-add-name">{staged.name}</b>
          <div className="segs" role="radiogroup" aria-label={t('Руки')}>
            {(
              [
                ['classic', t('Классические руки')],
                ['slim', t('Тонкие руки')],
              ] as [SkinArms, string][]
            ).map(([key, label]) => (
              <button key={key} role="radio" aria-checked={(slim ? 'slim' : 'classic') === key} className={'seg' + ((slim ? 'slim' : 'classic') === key ? ' on' : '')} onClick={() => onArms(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="ch-add-acts">
            <button className="btn md primary wear-on" data-track="skin_add_confirm" disabled={busy} onClick={onConfirm}>
              <Icon id="i-check" />
              {confirm || t('Добавить')}
            </button>
            <button className="btn md ghost" data-track="skin_add_cancel" onClick={onCancel}>
              {t('Отмена')}
            </button>
            {was && !plus ? (
              <button className="btn md secondary" data-track="skin_add_hd" onClick={() => (closeSkinPick(), setScreen('premium'))}>
                {t('HD с PLUS')}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
