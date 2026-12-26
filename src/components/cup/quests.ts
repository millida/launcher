import type { Quest } from './types'

// Time targets use minutes; other targets count confirmed actions or thresholds.
const definitions: readonly Omit<Quest, 'progress'>[] = [
  { id: 'hour', group: 'daily', period: 'day', target: 60, points: 3, minutes: true },
  { id: 'three', group: 'daily', period: 'day', target: 180, points: 2, minutes: true },
  { id: 'five', group: 'daily', period: 'day', target: 300, points: 2, minutes: true },
  { id: 'chest', group: 'daily', period: 'day', target: 1, points: 1, repeat: true },
  { id: 'friend', group: 'daily', period: 'day', target: 30, points: 2, minutes: true },

  { id: 'week-days-three', group: 'weekly', period: 'round', target: 3, points: 3 },
  { id: 'week-days-five', group: 'weekly', period: 'round', target: 5, points: 5 },
  { id: 'week-dailies', group: 'weekly', period: 'round', target: 5, points: 5 },
  { id: 'week-hours', group: 'weekly', period: 'round', target: 600, points: 5, minutes: true },
  { id: 'week-friends', group: 'weekly', period: 'round', target: 2, points: 3 },
  { id: 'week-chests', group: 'weekly', period: 'round', target: 5, points: 3 },
  { id: 'week-servers', group: 'weekly', period: 'round', target: 3, points: 3 },
  { id: 'week-builds', group: 'weekly', period: 'round', target: 2, points: 3 },

  { id: 'banner', group: 'season', period: 'season', target: 10, points: 0 },
  { id: 'season-days-ten', group: 'season', period: 'season', target: 10, points: 5 },
  { id: 'season-days-twenty', group: 'season', period: 'season', target: 20, points: 10 },
  { id: 'season-dailies', group: 'season', period: 'season', target: 20, points: 10 },
  { id: 'season-rounds', group: 'season', period: 'season', target: 4, points: 10 },
  { id: 'season-servers', group: 'season', period: 'season', target: 10, points: 5 },
  { id: 'season-friends', group: 'season', period: 'season', target: 5, points: 5 },

  // Pending launcher entries require a new or extended confirmation signal.
  { id: 'own-build', group: 'launcher', period: 'season', target: 1, points: 5, pending: true },
  { id: 'install-mod', group: 'launcher', period: 'season', target: 1, points: 3, pending: true },
  { id: 'catalog-build', group: 'launcher', period: 'round', target: 1, points: 3 },
  { id: 'install-shader', group: 'launcher', period: 'season', target: 1, points: 3, pending: true },
  { id: 'new-world', group: 'launcher', period: 'season', target: 1, points: 2, pending: true },
  { id: 'add-friend', group: 'launcher', period: 'season', target: 1, points: 2 },
  { id: 'friend-room', group: 'launcher', period: 'round', target: 1, points: 3, pending: true },
  { id: 'rating-server', group: 'launcher', period: 'round', target: 1, points: 2, pending: true },
  { id: 'save-outfit', group: 'launcher', period: 'season', target: 1, points: 2, pending: true },
]

export function quests(): Quest[] {
  return definitions.map((quest) => ({ ...quest, progress: 0 }))
}

const playtimeIds = new Set(['hour', 'three', 'five'])

// В журнале и карточке показываем один этап, не меняя задания для начисления очков.
export function visibleQuests(tasks: readonly Quest[]): Quest[] {
  const stages = tasks.filter(task => playtimeIds.has(task.id)).sort((a, b) => a.target - b.target)
  const current = stages.find(task => task.progress < task.target) ?? stages[stages.length - 1]
  const others = tasks.filter(task => !playtimeIds.has(task.id))
  return current ? [current, ...others] : others
}
