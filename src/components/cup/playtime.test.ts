import { expect, test } from 'bun:test'
import { quests, visibleQuests } from './quests'
import type { Quest } from './types'

const isPlaytime = ({ id }: Quest) => id === 'hour' || id === 'three' || id === 'five'

test.each([
  [0, 'hour', 0],
  [59, 'hour', 59],
  [60, 'three', 60],
  [179, 'three', 179],
  [180, 'five', 180],
  [299, 'five', 299],
  [300, 'five', 300],
  [301, 'five', 300],
] as const)('при %i мин. виден только %s с прогрессом %i', (minutes, id, progress) => {
  const tasks = quests().reverse().map((quest) => isPlaytime(quest)
    ? { ...quest, progress: Math.min(minutes, quest.target) }
    : quest.id === 'friend' ? { ...quest, progress: 12 } : quest)
  const other = tasks.filter((quest) => !isPlaytime(quest))
  const visible = visibleQuests(tasks)

  expect(visible.filter(isPlaytime).map((quest) => [quest.id, quest.progress])).toEqual([[id, progress]])
  const visibleOther = visible.filter((quest) => !isPlaytime(quest))
  expect(visibleOther).toHaveLength(other.length)
  expect(visibleOther).toEqual(expect.arrayContaining(other))
})
