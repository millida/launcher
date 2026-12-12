import { useEffect, useState } from 'react'
import { api } from './api'

/**
 * Комнаты, как в Goose Goose Duck: живые серверы — наши (Millida SMP, Анархия MCRU) и серверы клиентов
 * хостинга Millida на платном тарифе, которые включили «Показывать сервер в комнатах». Клик по строке —
 * сразу в игре на этом сервере. Отдаёт `GET /v2/rooms` → `{rooms, total}` (millida-services, hosting-rooms).
 */
export interface Room {
  id: string
  /** Закрытая комната: вход по коду, адрес не отдаётся. */
  private: boolean
  source: 'millida' | 'hosting'
  name: string
  address: string
  online: number
  /** Слоты сервера; 0 — неизвестно (наши серверы). */
  max: number
  version: string
  modded: boolean
  loader: string | null
  modpack: string | null
  /** Режим: 'minigame' — мини-игра (BedWars, прятки…); пусто — по сборке. */
  mode: string
  /** Язык комнаты: ru, en, uk, kk… */
  lang: string
  /** Регион сервера для оценки пинга: msk, fra, ams… */
  region: string
  /** Сборка: ванилла, из каталога Millida/Modrinth или своя у игрока. */
  pack: RoomPack
  /** Сервер пускает только лицензию. */
  onlineMode: boolean
  /** Размер сборки в байтах; null — неизвестен (своя сборка игрока). */
  packSize: number | null
  /** Моды не из Millida и не с Modrinth — их и считаем в предупреждении. */
  unknownMods: number
  /** Когда комната открыта, мс; 0 — неизвестно. */
  createdAt: number
  /** Логотип сервера (адрес картинки); пусто — заглушка. */
  icon: string
  /** Моя роль в комнате (`myRole` из `GET /v2/rooms`): хозяин или модератор. */
  myRole: '' | 'owner' | 'mod'
  /** Код приглашения — отдаётся хозяину и модератору. */
  code: string
  /** Когда на сервере появился первый игрок, мс; 0 — сейчас пусто или неизвестно (`sessionStartedAt`). */
  sessionStartedAt: number
  /** Забронировано мест (на время загрузки у входящих), без ников. */
  reserved: number
  /** Служба считает комнату полной с учётом броней. */
  full: boolean
  /** Пинг, мс; null — не мерили. */
  ping: number | null
}

export interface RoomPack {
  type: 'vanilla' | 'catalog' | 'custom'
  verified: boolean
  name: string
  catalogId: string | null
}

const str = (v: unknown, max = 64): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const int = (v: unknown): number => Math.max(0, Math.floor(Number(v) || 0))

const parsePack = (v: unknown, modded: boolean, modpack: string | null): RoomPack => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const type = o.type === 'catalog' || o.type === 'custom' || o.type === 'vanilla' ? o.type : modded ? (modpack ? 'catalog' : 'custom') : 'vanilla'
  return { type, verified: type !== 'custom' || o.verified === true, name: str(o.name) || modpack || '', catalogId: str(o.catalogId) || null }
}

/** Ответ службы в строки: битые и повторные выпадают, наши серверы первыми, дальше по онлайну. У закрытой комнаты адреса нет. */
export function parseRooms(raw: unknown): Room[] {
  const items = Array.isArray((raw as { rooms?: unknown })?.rooms) ? (raw as { rooms: unknown[] }).rooms : []
  const seen = new Set<string>()
  const out: Room[] = []
  for (const it of items) {
    const o = (it || {}) as Record<string, unknown>
    const address = str(o.address, 255).toLowerCase()
    const name = str(o.name)
    const priv = o.private === true
    const id = str(o.id, 64) || address
    const key = id || address
    if ((!address && !priv) || !name || !key || seen.has(key)) continue
    seen.add(key)
    const modded = o.modded === true
    const modpack = str(o.modpack) || null
    const size = Number(o.packSize)
    const ping = Number(o.ping)
    out.push({
      id,
      private: priv,
      source: o.source === 'hosting' ? 'hosting' : 'millida',
      name,
      address,
      online: int(o.online),
      max: int(o.max),
      version: str(o.version, 16),
      modded,
      loader: str(o.loader, 24) || null,
      modpack,
      mode: str(o.mode, 24).toLowerCase(),
      lang: str(o.lang, 8).toLowerCase(),
      region: str(o.region, 16).toLowerCase(),
      pack: parsePack(o.pack, modded, modpack),
      onlineMode: o.onlineMode === true,
      packSize: Number.isFinite(size) && size > 0 ? size : null,
      unknownMods: int(o.unknownMods),
      createdAt: Number(o.createdAt) || Date.parse(str(o.createdAt, 40)) || 0,
      myRole: o.myRole === 'owner' || o.myRole === 'mod' ? o.myRole : '',
      code: /^[A-Za-z0-9]{4,12}$/.test(str(o.code, 16)) ? str(o.code, 16).toUpperCase() : '',
      sessionStartedAt: Number(o.sessionStartedAt) || Date.parse(str(o.sessionStartedAt, 40)) || 0,
      reserved: int(o.reserved),
      full: o.full === true,
      icon: /^(https:\/\/|data:image\/)/.test(str(o.icon || o.logo, 600)) ? str(o.icon || o.logo, 600) : '',
      ping: Number.isFinite(ping) && ping > 0 ? Math.round(ping) : null,
    })
  }
  return out.sort((a, b) => (a.source === b.source ? b.online - a.online : a.source === 'millida' ? -1 : 1))
}

/** Перед входом спросить: в сборке моды, которых нет ни в Millida, ни на Modrinth. */
export const roomRisky = (r: Room): boolean => r.unknownMods > 0 && !r.pack.verified

/** Код ошибки службы: `{code,message}` в теле; в приложении ядро отдаёт «http 403: текст [CODE]». */
export function roomErrorCode(e: unknown): string {
  const err = e as { code?: unknown; message?: unknown } | null
  if (err && typeof err.code === 'string' && err.code) return err.code
  const raw = String(err?.message ?? e ?? '')
  const m = /\b(ROOM_[A-Z_]+|CHAT_[A-Z_]+|INVITE_[A-Z_]+|FREE_PLAN_UNAVAILABLE|TRIAL_USED|WIZARD_NO_PLAN|PARTY_SHOWCASE_PAID_ONLY)\b/.exec(raw)
  return m ? m[1]! : ''
}

/** Мат и оскорбления в названии — звёздочками: корни, не слова целиком. */
const BAD = /(х[уy][йеёяию]|п[иi][зz]д|[её]б[аaлнуы]|бл[яa]д|сук[аи]|муд[аи]к|пид[оаe]р|залуп|шлюх|fuck|shit|bitch|nigg)/gi
export const cleanName = (name: string): string => name.replace(BAD, (w) => w[0] + '*'.repeat(Math.max(1, w.length - 1)))

/** Строка поиска совпадает с названием, версией, ядром или сборкой. */
export function roomMatches(r: Room, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [r.name, r.version, r.loader || '', r.modpack || '', r.pack.name].join(' ').toLowerCase().includes(q)
}

/** Комната заполнена: слоты известны и заняты все. */
export const roomFull = (r: Room): boolean => r.full || r.max > 0 && r.online + r.reserved >= r.max

let cache: { at: number; rooms: Room[] } | null = null
const FRESH_MS = 30_000

export async function loadRooms(force = false): Promise<Room[]> {
  if (!force && cache && Date.now() - cache.at < FRESH_MS) return cache.rooms
  const rooms = parseRooms(await api<unknown>('/rooms'))
  cache = { at: Date.now(), rooms }
  return rooms
}

/** Список комнат для экрана: null — грузится, ошибка — пустой список и текст. */
export function useRooms(on: boolean): { rooms: Room[] | null; failed: boolean; reload: () => void } {
  const [rooms, setRooms] = useState<Room[] | null>(cache?.rooms || null)
  const [failed, setFailed] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!on) return
    let live = true
    loadRooms(tick > 0)
      .then((r) => {
        if (!live) return
        setRooms(r)
        setFailed(false)
      })
      .catch(() => {
        if (!live) return
        setRooms((x) => x || [])
        setFailed(true)
      })
    return () => {
      live = false
    }
  }, [on, tick])
  return { rooms, failed, reload: () => setTick((n) => n + 1) }
}
