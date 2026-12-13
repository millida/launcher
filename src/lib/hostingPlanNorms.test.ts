// Те же проверки, что у сайта (millida-web src/lib/hosting-plan-norms.test.ts): цифры подбора совпадают.
import { describe, expect, it } from 'bun:test';
import { ADVISE_MIN_MB, marketFit, marketPlayers, meterFor, NEED_MB, PLAYERS_TOP, planTopOf } from './hostingPlanNorms';

const gb = (n: number) => ({ code: `mc-${n}`, ramMb: n * 1024 });
const LINE = [4, 8, 12, 16, 32, 64].map(gb);

describe('нормы подбора тарифа', () => {
  it('память под задачу — та же модель, что на сайте: ваниль 2 ГБ, плагины 3, сборка 7', () => {
    expect([NEED_MB.none, NEED_MB.plugins, NEED_MB.modpack]).toEqual([2048, 3072, 7168]);
  });

  it('игроки как у Bisect: 4 ГБ — 6, 8 — 16, 16 — 48; 64 ГБ — до верха ползунка', () => {
    expect(marketPlayers(4096)).toBe(6);
    expect(marketPlayers(8192)).toBe(16);
    expect(marketPlayers(16384)).toBe(48);
    expect(marketPlayers(65536)).toBe(PLAYERS_TOP);
  });

  it('10 друзей ведут на 8 ГБ, с модами тоже; 200 — на 64 ГБ', () => {
    expect(marketFit(LINE, 10, 'vanilla')?.code).toBe('mc-8');
    expect(marketFit(LINE, 10, 'mods')?.code).toBe('mc-8');
    expect(marketFit(LINE, 200, 'vanilla')?.code).toBe('mc-64');
    expect(marketFit(LINE, 100, 'vanilla')?.code).toBe('mc-64');
    expect(marketFit(LINE, 75, 'vanilla')?.code).toBe('mc-32');
    expect(marketFit(LINE, 1, 'mods')?.code).toBe('mc-8');
  });

  it('граница 7/8 игроков: младше 8 ГБ советуем только при меньше 8 игроках', () => {
    expect(marketFit(LINE, 6, 'vanilla')?.code).toBe('mc-4');
    expect(marketFit(LINE, 1, 'vanilla')?.code).toBe('mc-4');
    for (const mode of ['vanilla', 'mods'] as const) {
      for (const cp of [false, true]) {
        for (let n = 8; n <= 250; n++) expect(marketFit(LINE, n, mode, cp)!.ramMb).toBeGreaterThanOrEqual(ADVISE_MIN_MB);
      }
    }
    expect(marketFit(LINE, 7, 'vanilla')!.ramMb).toBeLessThanOrEqual(ADVISE_MIN_MB);
    expect(marketFit(LINE, 8, 'vanilla')?.code).toBe('mc-8');
  });

  it('кроссплей поднимает рекомендацию на ступень', () => {
    expect(marketFit(LINE, 16, 'vanilla')?.code).toBe('mc-8');
    expect(marketFit(LINE, 16, 'vanilla', true)?.code).toBe('mc-12');
  });

  it('шкалы разводят тарифы до верха: 5 из 5 только у 64 ГБ, в том числе с кроссплеем', () => {
    const uses = ['smooth', 'world', 'modpack', 'plugins', 'network', 'geyser'] as const;
    for (const use of uses) {
      for (const cross of [false, true]) {
        const lv = [4, 8, 12, 16, 32, 64].map((n) => meterFor(n * 1024, use, 'vanilla', cross));
        expect(lv[5], `${use} ${cross}`).toBe(5);
        expect(lv.slice(0, 5).every((x) => x < 5), `${use} ${cross}`).toBe(true);
        expect([...lv].sort((x, y) => x - y)).toEqual(lv);
      }
    }
    expect(meterFor(4096, 'modpack', 'vanilla')).toBe(1);
    expect(meterFor(8192, 'smooth', 'vanilla')).toBeGreaterThan(meterFor(8192, 'smooth', 'mods'));
  });

  it('метки: 8 — ваниль, 16 — моды, 32 — сообщество', () => {
    expect([4, 8, 16, 32, 64].map((n) => planTopOf(n * 1024))).toEqual([null, 'vanilla', 'mods', 'community', null]);
  });
});

describe('цена тарифа «от»', () => {
  it('минимальная — месяц при оплате за год, рубли целыми', async () => {
    const { fromPrice } = await import('./hostingPlans');
    const base = { code: 'mc-4', name: '4 ГБ', ramMb: 4096, priceKopecks: 38900, cur: 'RUB' as const, monthMinor: 38900, month: null, holiday: null };
    const year = { months: 12, listKopecks: 466800, payKopecks: 280100, perMonthKopecks: 23342, discountBps: 4000 };
    const p = fromPrice({ ...base, year });
    expect(p.from).toBe(true);
    expect(p.text.replace(/\s/g, ' ')).toContain('233');
    expect(fromPrice({ ...base, year: null }).from).toBe(false);
  });
});
