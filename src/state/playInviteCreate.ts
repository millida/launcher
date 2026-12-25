import { showToast } from './ui'
import { t } from '../i18n'
import { deliverPendingInvite, inviteServer, loadMyServers, queueInvites, sendServerInvite, usePlayInvite } from './playInvite'
import type { InviteTarget } from './playInvite'
import { openHostingPlans } from './hostingEntry'
import { awakeInterval } from '../lib/renderGate'

/**
 * «Создать свой сервер и позвать» одной кнопкой (29.11.2026): сервер есть — приглашения уходят сразу;
 * нет — открывается выбор тарифа (платные первыми, бесплатный внизу), а приглашения уходят, когда у
 * созданного сервера появится адрес (владелец 09.12.2026: бесплатный сервер сам не создаём).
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
  // Без сервера — выбор тарифа (платные первыми, бесплатный внизу); приглашения ждут адрес нового сервера.
  watchForServer()
  openHostingPlans('invite_create')
}

/** Плитка «Играть с друзьями» у новичка без сервера: выбор тарифа, платные первыми. */
export function quickFreeServer(src: string): Promise<void> {
  openHostingPlans(src)
  return Promise.resolve()
}

let watching: ReturnType<typeof setInterval> | undefined

/** Пока ждём адрес нового сервера, спрашиваем список раз в 4 с, не дольше трёх минут. */
function watchForServer() {
  if (watching) return
  const until = Date.now() + 3 * 60_000
  watching = awakeInterval(() => {
    if (Date.now() > until || !usePlayInvite.getState().pending.length) {
      window.clearInterval(watching)
      watching = undefined
      return
    }
    void loadMyServers(0).then((l) => deliverPendingInvite(l))
  }, 4000)
}

