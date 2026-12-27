import { Component, Suspense, type ReactNode } from 'react'
import { track } from '../lib/telemetry'
import { uiConfirm } from '../state/confirm'
import { t } from '../i18n'
import { useUi } from '../state/ui'

const lostCode = (error: unknown) => /dynamically imported module|importing a module script|unable to preload css/i.test(String(error))

/**
 * Код куска не скачался: файлы сменились под открытым окном (обновление). Повтор не поможет — lazy() помнит отказ,
 * поэтому окно перезагружается само, но не чаще раза в минуту.
 */
/** Окно открывается заново, только если сама страница отвечает: иначе вместо сломанного куска осталось бы белое окно. */
async function reopen(): Promise<void> {
  const alive = await fetch(location.pathname, { cache: 'no-store' }).then((r) => r.ok, () => false)
  if (alive) location.reload()
}

export function reloadOnLostCode(error: unknown, now = Date.now()): boolean {
  if (!lostCode(error)) return false
  try {
    if (now - Number(sessionStorage.getItem('m-code-reload') || 0) < 60_000) return false
    sessionStorage.setItem('m-code-reload', String(now))
  } catch {
    return false
  }
  void reopen()
  return true
}

/**
 * Ловит падение куска интерфейса.
 *
 * Без неё любая ошибка в отрисовке гасит всё окно: React снимает дерево, и
 * человек видит серый прямоугольник без единой подсказки, что случилось. Здесь
 * же остаётся окно, а на месте сломанного куска - причина и кнопка вернуться.
 */
export class Guard extends Component<
  { children: ReactNode; what: string; silent?: boolean; open?: boolean; onError?: (error: unknown) => void },
  { failed: string | null }
> {
  state: { failed: string | null } = { failed: null }

  static getDerivedStateFromError(error: unknown) {
    return { failed: error instanceof Error ? error.message : String(error) }
  }

  /** Окно открыли заново — упавшее в прошлый раз получает новую попытку. */
  componentDidUpdate(before: { open?: boolean }) {
    if (this.props.open && !before.open && this.state.failed !== null) this.setState({ failed: null })
  }

  componentDidCatch(error: unknown) {
    console.error('Сломался кусок интерфейса: ' + this.props.what, error)
    // Хозяин куска может сам решить, что показать вместо него (LobbyKeeper возвращает заглушку).
    try {
      this.props.onError?.(error)
    } catch {}
    // Сбой блока виден нам, а не только игроку (владелец 25.09.2026: «логировать всё»).
    try {
      track('error', { where: 'ui_block', block: this.props.what.slice(0, 40), code: String(error instanceof Error ? error.message : error).slice(0, 160) }, { ok: false })
    } catch {}
    reloadOnLostCode(error)
  }

  render() {
    if (this.state.failed === null) return this.props.children
    // Блок внутри экрана: сломанный кусок просто пропадает, экран живёт.
    if (this.props.silent) return null
    // Кусок не скачался: lazy() помнит отказ, поэтому «ещё раз» открывает окно заново.
    const lost = lostCode(this.state.failed)
    return (
      <div className="card" style={{ display: 'grid', gap: '10px' }}>
        <b>{t('{what} не открылся', { what: t(this.props.what) })}</b>
        {lost ? null : <span className="side-cap">{this.state.failed}</span>}
        <span style={{ display: 'flex', gap: '8px' }}>
          <button className="btn sm primary" onClick={() => (lost ? void reopen() : this.setState({ failed: null }))}>
            {lost ? t('Обновить окно') : t('Попробовать снова')}
          </button>
          <button className="btn sm secondary" onClick={() => useUi.getState().setScreen('play')}>
            {t('Лобби')}
          </button>
        </span>
      </div>
    )
  }
}

/**
 * Окно поверх экрана. Сломалось — закрывается одно оно, а лаунчер остаётся и предлагает обновиться:
 * раньше незагрузившийся файл окна гасил всё целиком.
 */
export function WindowGuard({ what, open, close, children }: { what: string; open: boolean; close: () => void; children: ReactNode }) {
  const fail = () => {
    close()
    void uiConfirm(t('Обнови окно лаунчера и попробуй ещё раз'), {
      title: t('Окно не открылось'),
      confirmLabel: t('Обновить окно'),
      cancelLabel: t('Не сейчас'),
      danger: false,
    }).then((ok) => (ok ? reopen() : undefined))
  }
  return (
    <Guard what={what} silent open={open} onError={fail}>
      <Suspense fallback={null}>{children}</Suspense>
    </Guard>
  )
}
