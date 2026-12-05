import { api } from '../lib/api'
import { apiErrorText } from '../lib/apiError'
import { setScreen, showToast } from './ui'
import { t } from '../i18n'
import { deliverPendingInvite, inviteServer, loadMyServers, queueInvites, sendServerInvite, usePlayInvite } from './playInvite'
import type { InviteTarget } from './playInvite'

/**
 * «Создать свой сервер и позвать» одной кнопкой (29.11.2026): сервер есть — приглашения уходят сразу;
 * нет — создаётся бесплатный (как в плашке тарифов, без выбора), а приглашения уходят, когда у него
 * появится адрес, не выводя человека из «Друзей». Любой отказ (лимит бесплатных, антиабьюз, сеть)
 * сервер объясняет сам; тогда открывается обычное создание, а приглашения ждут там.
 */
export async function createAndInvite(targets: InviteTarget[]): Promise<void> {
  if (!targets.length) return
  const list = await loadMyServers(15_000)
  const s = inviteServer(list)
  if (s) {
    for (const x of targets) await sendServerInvite(x, s)
    return
  }
  queueInvites(targets)
  if (list.length) {
    // Сервер есть, но ещё не запущен: подождём адрес здесь.
    watchForServer()
    showToast(t('Сервер запускается — позовём, как будет готов'))
    return
  }
  try {
    const srv = await api<{ id?: string }>('/hosting/servers', { method: 'POST', body: JSON.stringify({ playKind: 'vanilla' }) })
    // Бесплатный сервер открыт для офлайн-ников: друг без лицензии зайдёт тоже (так же делает плашка тарифов).
    if (srv?.id) await api('/hosting/servers/' + srv.id + '/settings', { method: 'PATCH', body: JSON.stringify({ onlineMode: false }) }).catch(() => {})
  } catch (e) {
    showToast(apiErrorText(e, t('Не получилось — попробуй ещё раз')), 'error')
    setScreen('hosting')
    return
  }
  usePlayInvite.setState({ servers: null, at: 0 })
  showToast(t('Сервер создаётся — позовём, как будет готов'))
  watchForServer()
}

let watching = 0

/** Пока ждём адрес нового сервера, спрашиваем список раз в 4 с, не дольше трёх минут. */
function watchForServer() {
  if (watching) return
  const until = Date.now() + 3 * 60_000
  watching = window.setInterval(() => {
    if (Date.now() > until || !usePlayInvite.getState().pending.length) {
      window.clearInterval(watching)
      watching = 0
      return
    }
    void loadMyServers(0).then((l) => deliverPendingInvite(l))
  }, 4000)
}

