import { coreNetHint } from './apiError'
import { brokenFile, errorText } from './downloadFail'
import { uiChoice } from '../state/confirm'
import { t, tx } from '../i18n'

export interface Rescue {
  kind: string
  title: string
  retry: () => void
  /** The previous whole version for the same build. */
  previous?: { version: string; install: () => void } | null
  /** The build that can be played without it: absent for a map and for what another mod needs. */
  play?: string | null
}

/** «Не скачался мод»: again, the previous version, or play without it. */
export async function askAfterFailedDownload(e: unknown, o: Rescue): Promise<void> {
  const hint = coreNetHint(errorText(e))
  const why = brokenFile(e) ? t('Файл повреждён на сервере') : hint ? t('Нет связи с Millida: {hint}', { hint: tx(hint) }) : t('Загрузка оборвалась')
  const choice = await uiChoice(why, {
    title: o.kind === 'mod' ? t('Не скачался мод «{name}»', { name: o.title }) : t('Не скачалось: «{name}»', { name: o.title }),
    confirmLabel: t('Попробовать снова'),
    altLabel: o.previous ? t('Поставить {version}', { version: o.previous.version }) : undefined,
    cancelLabel: o.play ? t('Играть без него') : t('Закрыть'),
    danger: false,
  })
  if (choice === 'yes') o.retry()
  else if (choice === 'alt') o.previous?.install()
  // The launch code stays out of the catalog's modules: it pulls the accounts and the game with it.
  else if (choice === 'no' && o.play) void import('./launch').then((m) => m.realLaunch(o.play!))
}
