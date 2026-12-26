import { inCubic, inQuad, outBack, outCubic } from '../clock'
import { KNOCK_STOP_MS } from '../plan'
import { at, cols, type Acts, type Kit } from './kit'

const DUST = cols(['#565d69', '#7b8290', '#3c424d'])
const STONE = cols(['#8b94a3'])[0]!

/** Сундук уровня: падает, прыгает от толчков изнутри, приседает и распахивается. Он же подарок в лобби. */
export function classicActs(k: Kit): Acts {
  const { st, clock, room, bits } = k
  const dust = (n: number, side = 34) => bits.emit({ n, at: at(0, 0.6, 0), around: 9, side, up: 16, g: 70, size: [0.6, 1.4], life: [360, 700], colors: DUST })

  return {
    async arrive(ms) {
      st.y = 46
      k.sound({ t: 'rumble' })
      await clock.tween(ms * 0.62, (q) => (st.y = 46 * (1 - q)), inQuad)
      room.wave(STONE, clock.now, 3.2, 0.13, 14, 700)
      k.shake(0.5, 160)
      dust(16)
      st.squash = 0.8
      await k.num('squash', 1, ms * 0.38, outBack(3))
    },

    async knock(rarity, ms, i) {
      const c = k.toneOf(rarity)
      await k.num('squash', 0.88, ms * 0.28, outCubic)
      k.sound({ t: 'hit', i, last: false })
      k.sound({ t: 'up', rarity })
      k.tone(rarity)
      room.glow = 0.55 + i * 0.12
      st.slit = 1
      const h = 3.4 + i * 1.6
      const side = i % 2 ? 1 : -1
      bits.emit({ n: 6 + i * 5, at: at(0, 10, 4), around: 5, side: 26, up: 46 + i * 8, colors: k.sparksOf(rarity), size: [0.6, 1.3], life: [420, 820] })
      await clock.tween(ms * 0.5, (q) => {
        const hop = Math.sin(q * Math.PI)
        st.y = hop * h
        st.squash = 1 + hop * 0.1
        st.roll = side * hop * 0.1
        st.lid = hop * (0.34 + i * 0.1)
      })
      st.y = st.roll = st.lid = 0
      st.squash = 0.86
      room.wave(c, clock.now, 3 + i, 0.13, 14, 700)
      k.shake(0.35 + i * 0.25, 160)
      dust(5 + i * 2)
      clock.freeze(KNOCK_STOP_MS)
      st.slit = 0.4
      room.glow *= 0.7
      await k.num('squash', 1, ms * 0.22, outBack(2.4))
    },

    async charge(hush, squash, rank, bolt) {
      if (hush) {
        // Тишина: свет гаснет.
        void k.roomTo('glow', 0.06, hush * 0.5)
        await k.roomTo('level', 0.16, hush)
      }
      if (bolt) {
        k.bolt('#ffffff')
        room.level = 1.8
        k.sound({ t: 'hit', i: 2, last: true })
        await clock.wait(70)
        k.boltOff()
        room.level = 0.15
        await clock.wait(50)
        k.bolt('#ff8a7d')
        room.level = 1.4
        await clock.wait(70)
        k.boltOff()
      }
      // Антиципация: сундук приседает и дрожит всё сильнее.
      k.sound({ t: 'charge', ms: squash })
      void clock.tween(squash, (q) => (st.jitter = q * (0.25 + rank * 0.1)), inCubic)
      await k.num('squash', 0.72, squash, outCubic)
    },

    strike() {},
    open() {},
    close: (ms) => k.num('lid', 0, ms, inQuad),
  }
}
