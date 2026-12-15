import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { api, hasMillidaAccount } from '../../lib/api'
import { quickJoin } from '../../lib/joinServer'
import { roomErrorCode, useRooms, type Room } from '../../lib/rooms'
import { RoomsBrowser } from './RoomsBrowser'
import { RoomManage } from './RoomManage'
import { useRoomsIntent } from '../../state/roomsIntent'
import { RoomWizard, type WizardPick, type WizardRoom } from './RoomWizard'
import { openHosting } from '../../state/hostingEntry'
import { showToast } from '../../state/ui'
import { useConfirm } from '../../state/confirm'
import { useEscClose } from '../ModalX'
import { backdropClose } from '../../lib/dismiss'
import { useT } from '../../i18n'
import '../../styles/pixel/party-invite.css'
import '../../styles/pixel/rooms.css'
import '../../styles/pixel/rooms-v4.css'

/** Мой сервер хостинга в выборе «Создать комнату»: `GET /v2/rooms/mine`. */
interface MineServer {
  id: string
  name: string
  address: string
  /** Платный тариф: из сервера можно сделать комнату. */
  canCreateRoom: boolean
  /** Сервер уже стоит в комнатах. */
  isRoom: boolean
  running: boolean
  /** id комнаты, если сервер уже в комнатах. */
  roomId: string
  /** Конец оплаченного срока, мс; 0 — неизвестно. */
  tariffEndsAt: number
}

const parseMine = (raw: unknown): MineServer[] => {
  const list = Array.isArray((raw as { servers?: unknown })?.servers) ? (raw as { servers: unknown[] }).servers : []
  return list
    .map((x) => (x || {}) as Record<string, unknown>)
    .filter((o) => typeof o.id === 'string')
    .map((o) => ({
      id: String(o.id),
      name: typeof o.name === 'string' && o.name ? o.name : String(o.id),
      address: typeof o.address === 'string' ? o.address : '',
      canCreateRoom: o.canCreateRoom === true,
      isRoom: o.isRoom === true,
      running: o.running !== false,
      roomId: typeof o.roomId === 'string' ? o.roomId : '',
      tariffEndsAt: Number(o.tariffEndsAt) || Date.parse(String(o.tariffEndsAt || '')) || 0,
    }))
}

const DAY = 86_400_000
/** Дней до конца тарифа, если осталось меньше трёх; иначе null. */
const endsSoon = (sv: MineServer): number | null => {
  if (!sv.isRoom || !sv.tariffEndsAt) return null
  const left = sv.tariffEndsAt - Date.now()
  return left > 0 && left < 3 * DAY ? Math.max(1, Math.ceil(left / DAY)) : null
}

/**
 * Комнаты как в Goose Goose Duck: список живых серверов, поиск и фильтр, клик по строке — сразу в игре.
 * «Создать комнату» — свой сервер на платном хостинге Millida встаёт в список; нет его — купить хостинг
 * или идти в чужие комнаты.
 */
export function RoomsMenu({ close }: { close: () => void }) {
  const t = useT()
  const { rooms, failed, reload } = useRooms(true)
  const [mine, setMine] = useState<MineServer[] | null>(null)
  const [manage, setManage] = useState<Room | null>(null)
  const [wizard, setWizard] = useState(false)
  const [busy, setBusy] = useState('')
  useEscClose(() => {
    if (!useConfirm.getState().open) close()
  }, wizard && !manage)

  useEffect(() => {
    if (!useRoomsIntent.getState().wizard) return
    useRoomsIntent.setState({ wizard: false })
    void pickServer()
    // Только при открытии окна.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * «Создать комнату» открывает мастер сразу: новый сервер — главный путь, вход в Millida нужен только на оплате.
   * Свои серверы подтягиваются фоном для ссылки «На моём сервере» и без входа просто пусты. Раньше мастер ждал
   * `/rooms/mine` и без сессии Millida (активный игровой аккаунт — офлайн) не открывался совсем (09.12.2026).
   */
  const pickServer = async () => {
    setWizard(true)
    setMine((m) => m || [])
    if (!hasMillidaAccount()) return
    try {
      setMine(parseMine(await api<unknown>('/rooms/mine')))
    } catch {}
  }

  const makeRoom = async (sv: MineServer) => {
    if (busy) return
    setBusy(sv.id)
    try {
      const res = await api<{ room?: { address?: string; name?: string } }>('/rooms', { method: 'POST', body: JSON.stringify({ serverId: sv.id }) })
      setMine(null)
      reload()
      const address = res?.room?.address || sv.address
      // Комната открыта — и ты сразу в ней.
      if (address) void quickJoin(address, sv.name).then(close).catch(() => showToast(t('{name} теперь в комнатах', { name: sv.name })))
    } catch (e) {
      const why = roomErrorCode(e) || String((e as Error)?.message || '')
      if (/PARTY_SHOWCASE_PAID_ONLY|\bhttp 403\b/.test(why)) setMine((l) => (l ? l.map((x) => (x.id === sv.id ? { ...x, canCreateRoom: false } : x)) : l))
      else if (/ROOM_SERVER_NOT_RUNNING|\bhttp 409\b/.test(why)) setMine((l) => (l ? l.map((x) => (x.id === sv.id ? { ...x, running: false } : x)) : l))
      else showToast(t('Не удалось открыть комнату'), 'error')
    } finally {
      setBusy('')
    }
  }

  const createFromWizard = async (w: { id: string }, pick: WizardPick): Promise<WizardRoom | null> => {
    const sv = (mine || []).find((x) => x.id === w.id)
    if (!sv) return null
    try {
      const res = await api<{ room?: { address?: string; name?: string; code?: string } }>('/rooms', {
        method: 'POST',
        body: JSON.stringify({ serverId: sv.id, name: pick.name, lang: pick.lang, version: pick.version, slots: pick.slots, kind: pick.kind, item: pick.item }),
      })
      reload()
      return { address: res?.room?.address || sv.address, code: res?.room?.code || '', name: pick.name || sv.name }
    } catch {
      return null
    }
  }

  const startServer = async (sv: MineServer) => {
    if (busy) return
    setBusy(sv.id)
    try {
      await api('/hosting/servers/' + encodeURIComponent(sv.id) + '/start', { method: 'POST' })
      showToast(t('Сервер запускается'))
      setMine((l) => (l ? l.map((x) => (x.id === sv.id ? { ...x, running: true } : x)) : l))
    } catch {
      showToast(t('Не удалось запустить сервер'), 'error')
    } finally {
      setBusy('')
    }
  }

  const closeRoom = async (sv: MineServer) => {
    const room = roomOf(sv)
    if (busy || !room) return
    setBusy(sv.id)
    try {
      await api('/rooms/' + encodeURIComponent(room.id), { method: 'DELETE' })
      setMine((list) => (list ? list.map((x) => (x.id === sv.id ? { ...x, isRoom: false } : x)) : list))
      reload()
    } catch {
      showToast(t('Не удалось закрыть комнату'), 'error')
    } finally {
      setBusy('')
    }
  }

  const roomOf = (sv: MineServer): Room | null =>
    (rooms || []).find((r) => (sv.roomId && r.id === sv.roomId) || (!!sv.address && r.address === sv.address.toLowerCase())) || null

  /** «Назад» слева сверху: на шаг выше, из списка — закрыть окно. */
  const goBack = () => {
    if (manage) setManage(null)
    else if (mine) {
      setMine(null)
      setWizard(false)
    } else close()
  }

  const toHosting = () => {
    close()
    openHosting('rooms_create')
  }

  return (
    <div className="prm-back" {...backdropClose(close)}>
      <div className="prm-win rooms-win" role="dialog" aria-modal="true" aria-label={t('Комнаты')} data-section="rooms" onPointerDown={(e) => e.stopPropagation()}>
        <section className="prm-main rooms-main">
          <div className="rooms-head">
            {wizard && !manage ? null : (
              <button className="btn secondary rooms-back" data-track="rooms_back" onClick={goBack}>
                <Icon id="i-chev-l" />
                {t('Назад')}
              </button>
            )}
            <h2 className="prm-h">{manage ? manage.name : wizard ? t('Создать комнату') : t('Комнаты')}</h2>
            {wizard && !manage ? (
              <button className="btn secondary rooms-x" aria-label={t('Закрыть')} data-track="rooms_wizard_close" onClick={close}>
                <Icon id="i-x" />
              </button>
            ) : null}
          </div>

          {manage ? (
            <RoomManage
              room={manage}
              back={() => setManage(null)}
              closed={() => {
                setManage(null)
                setMine(null)
                reload()
              }}
            />
          ) : mine && wizard ? (
            <RoomWizard
              servers={mine}
              create={createFromWizard}
              toHosting={toHosting}
              back={() => {
                setMine(null)
                setWizard(false)
              }}
            />
          ) : mine ? (
            <div className="rooms-list" role="list" aria-label={t('Твои серверы')}>
              {mine.length ? (
                mine.map((sv) => (
                  <div key={sv.id} role="listitem" className={'rooms-mine' + (sv.canCreateRoom ? '' : ' locked')}>
                    <span className="rooms-ico">
                      <Icon id={sv.canCreateRoom ? 'i-server' : 'i-lock'} />
                    </span>
                    <span className="rooms-text">
                      <b>{sv.name}</b>
                      <i className={endsSoon(sv) ? 'warn' : ''}>{endsSoon(sv) ? t('Комната закроется — тариф истекает через {n} дн.', { n: endsSoon(sv) ?? 0 }) : sv.isRoom ? t('Комната открыта') : !sv.canCreateRoom ? t('Нужен платный тариф') : !sv.running ? t('Сервер выключен') : sv.address}</i>
                    </span>
                    {!sv.canCreateRoom ? (
                      <button className="btn secondary" data-track="rooms_upgrade" onClick={toHosting}>
                        {t('Улучшить')}
                      </button>
                    ) : !sv.running && !sv.isRoom ? (
                      <button className="btn secondary" data-track="rooms_start" disabled={!!busy} onClick={() => void startServer(sv)}>
                        {t('Запустить')}
                      </button>
                    ) : sv.isRoom ? (
                      <span className="rooms-mine-acts">
                        {endsSoon(sv) ? (
                          <button className="btn primary" data-track="rooms_renew" onClick={toHosting}>
                            {t('Продлить')}
                          </button>
                        ) : null}
                        <button className="btn primary" data-track="rooms_manage" disabled={!!busy} onClick={() => setManage(roomOf(sv))}>
                          <Icon id="i-settings" />
                          {t('Управление')}
                        </button>
                        <button className="btn secondary" data-track="rooms_close" disabled={!!busy} onClick={() => void closeRoom(sv)}>
                          {t('Закрыть')}
                        </button>
                      </span>
                    ) : (
                      <button className="btn primary" data-track="rooms_make" disabled={!!busy} onClick={() => void makeRoom(sv)}>
                        {t('Сделать комнату')}
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <div className="rooms-upsell" role="group" aria-label={t('Своя комната')}>
                  <Icon id="i-server" className="icon rooms-upsell-ico" />
                  <div className="rooms-upsell-text">
                    <b>{t('Комната — это свой сервер')}</b>
                    <span>{t('Сервер на хостинге Millida встанет в этот список')}</span>
                  </div>
                  <button className="btn primary" data-track="rooms_buy_hosting" onClick={toHosting}>
                    {t('Купить хостинг')}
                  </button>
                  <button className="btn secondary" data-track="rooms_back" onClick={() => setMine(null)}>
                    {t('В чужие комнаты')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <RoomsBrowser onManage={setManage} rooms={rooms} failed={failed} reload={reload} onCreate={() => void pickServer()} onBuy={toHosting} close={close} />
          )}
        </section>
      </div>
    </div>
  )
}
