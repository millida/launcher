// Автономная модель января, не расчёт кошелька клиента. Суммы до трат.
export const full = 4 * 10 + 3 * 20 + 2 * 45 + 90 + 2 * (10 + 20 + 30) + 50 + 80
const rounds = [7, 7, 7, 10]

// День: полные часы игры, первые открытия игровых сундуков, совместная игра ≥30 минут.
// Для сравнения считаем открытия в день получения. Другие открытия не награждаем.
export function season(days, extras = false) {
  if (days.length !== 31) throw new Error('Нужны все дни января, включая пропуски')
  let points = 0, active = 0, friends = 0, tasks = 0, played = 0, hours = 0, offset = 0
  for (const length of rounds) {
    let n = 0, f = 0, h = 0, chests = 0, daily = 0
    const period = days.slice(offset, offset + length)
    offset += length
    for (const day of period) {
      if (!day) continue
      const { hours: time, friend = false, opened = Math.min(3, Math.floor(time)) } = day
      if (!Number.isFinite(time) || time < 0.5 || !Number.isInteger(opened) || opened < 0 || opened > Math.min(3, time)) throw new Error('Неверные данные игрового дня')
      n++
      h += time
      f += Number(friend)
      chests += opened
      hours += Math.min(3, Math.floor(time))
      points += 3 * (time >= 1) + 2 * (time >= 3) + 2 * (time >= 5) + opened + 2 * friend
      daily += (time >= 1) + (time >= 3) + (time >= 5) + (opened > 0) + Number(friend)
    }
    const weekly = 3 * (n >= 3) + 5 * (n >= 5) + 5 * (daily >= 5) + 5 * (h >= 10) + 3 * (f >= 2) + 3 * (chests >= 5)
    points += weekly
    // Оптимистичный сценарий: 3 сервера, 2 сборки и каталог в каждом активном раунде.
    if (extras && n) points += 9
    if (weekly || daily || (extras && n)) played++
    active += n
    friends += f
    tasks += daily
  }
  points += 5 * (active >= 10) + 10 * (active >= 20) + 10 * (tasks >= 20) + 10 * (played === 4) + 5 * (friends >= 5)
  if (extras && active) points += 7 // 10 серверов за сезон и новый друг
  const bonus = Math.min(hours, 30) + 5 * Math.max(0, Math.min(hours, 72) - 30)
  return { points, hours, bonus, coins: points + bonus }
}

export function profile(counts, hours, friend = false) {
  return rounds.flatMap((length, i) => Array.from({ length }, (_, j) => j < counts[i] ? { hours, friend } : null))
}
