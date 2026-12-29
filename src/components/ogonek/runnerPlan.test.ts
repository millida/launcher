import { describe, expect, it } from 'bun:test'
import { RUNNER_LOOP, runnerAct } from './runnerPlan'

describe('Милли на полоске загрузки', () => {
  it('идёт, лупит киркой, спотыкается, отдыхает и катится по кругу', () => {
    const poses = RUNNER_LOOP.map((a) => a.act.pose)
    expect(poses).toEqual(['walk', 'work', 'walk', 'surprise', 'sit', 'skate'])
    expect(runnerAct(0, false).pose).toBe('walk')
    const total = RUNNER_LOOP.reduce((s, a) => s + a.ms, 0)
    expect(runnerAct(total + 10, false).pose).toBe('walk')
  })
  it('проезд начинается с начала кнопки один раз', () => {
    const before = RUNNER_LOOP.slice(0, -1).reduce((s, a) => s + a.ms, 0)
    expect(runnerAct(before + 10, false).restart).toBe(true)
    expect(runnerAct(before + 500, false).restart).toBeUndefined()
  })
  it('полоска застряла — спит', () => {
    expect(runnerAct(5000, true).pose).toBe('sleep')
  })
})
