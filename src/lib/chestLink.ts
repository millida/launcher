/** Сундук, купленный в игре: millida://chest/<caseId>?open=<requestId>&u=<userId>&n=<ник>&pid=<процесс игры>. */
export interface ChestLink {
  caseId: string
  /** Покупка в службе. Нет — открываем просто раздел сундуков. */
  requestId: string | null
  /** На кого куплен: только для понятного сообщения, решает служба. */
  userId: string | null
  nick: string | null
  /** Процесс игры, из которой пришли: туда ведёт «Вернуться в игру». */
  pid: number | null
}

const CASE_ID = /^[a-z0-9_]{1,32}$/
const REQUEST_ID = /^[A-Za-z0-9_-]{8,40}$/
/** Номер игрока в службе — cuid2: строчные буквы и цифры. */
const USER_ID = /^[a-z0-9]{20,32}$/
const NICK = /^[\p{L}\p{N}_ .-]{1,32}$/u

/**
 * Ссылку может открыть любая страница, поэтому она ничего не покупает и не списывает, а всё, что не похоже на наш вид,
 * отбрасывается. Неверный caseId — не наша ссылка целиком.
 */
export function parseChestLink(rest: string, q: URLSearchParams): ChestLink | null {
  const parts = rest.split('/').filter(Boolean)
  if (parts.length !== 1 || !CASE_ID.test(parts[0]!)) return null
  const only = (key: string, shape: RegExp) => {
    const v = q.get(key) ?? ''
    return shape.test(v) ? v : null
  }
  const pid = Number(only('pid', /^[1-9][0-9]{0,9}$/) ?? NaN)
  return {
    caseId: parts[0]!,
    requestId: only('open', REQUEST_ID),
    userId: only('u', USER_ID),
    nick: only('n', NICK),
    pid: Number.isSafeInteger(pid) && pid <= 0xffffffff ? pid : null,
  }
}
