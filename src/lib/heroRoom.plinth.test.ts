import { expect, test } from 'bun:test'
import { PLINTH_LIFT, dockFeetAt } from './heroRoom'
import { lobbyFigureBox } from './lobbyFrame'

test('on a pedestal the hero stands higher by its height, keeps his size and does not leave the window', () => {
  for (const [w, h] of [[1280, 720], [1440, 900], [1920, 1080], [2560, 1440]] as const) {
    const at = dockFeetAt(h, w)
    const floor = lobbyFigureBox(h, 0, h, at, 1)
    const up = lobbyFigureBox(h, 0, h, (floor.feet - PLINTH_LIFT * floor.tall) / h, 1)
    expect(floor.feet - up.feet).toBeCloseTo(PLINTH_LIFT * floor.tall, 1)
    expect(up.tall / floor.tall).toBeGreaterThan(0.8)
    expect(up.feet - up.tall).toBeGreaterThan(40)
  }
})
