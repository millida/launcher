/**
 * Копия millida-web `src/lib/hosting-plan-norms.ts` (ветка feat/hosting-plan-fit, 2a48d5117) — менять только вместе с сайтом.
 *
 * Нормы подбора тарифа хостинга — одно место для сайта (мастер, лендинг) и лаунчера.
 * Чистые функции без React и сети: лаунчер копирует этот файл как есть, цифры совпадают.
 *
 * Игроки на память — как у BisectHosting («Recommended for N players», снято 09.12.2026):
 * 2 ГБ — 3, 3 — 4, 4 — 6, 5 — 8, 6 — 12, 8 — 16, 10 — 24, 12 — 36, 14 — 42, 16 — 48, 20 — 64, 24 — 90, 28 — 100+.
 * У Bisect 28 ГБ — «100+». У нас (владелец 10.12.2026) от 100 игроков сразу 64 ГБ: 32 ГБ — до 99,
 * 64 ГБ — до 250+ (продолжение кривой, наша оценка).
 * Моды — от 6 ГБ: у Bisect с 6 ГБ «Great for modded servers».
 * Кроссплей (Geyser + Floodgate): переводит пакеты Bedrock на лету и держит вторую сетевую
 * сессию на игрока — считаем, что съедает четверть памяти (тариф тянет как на 1/1,25 его памяти).
 */

export type PlanMode = 'vanilla' | 'mods';

export type NormPlan = { code: string; ramMb: number };

const MARKET: ReadonlyArray<readonly [number, number]> = [
  [2, 3], [3, 4], [4, 6], [5, 8], [6, 12], [8, 16], [10, 24], [12, 36], [14, 42], [16, 48], [20, 64], [24, 90],
  [32, 99], [64, 250],
];

export const MODDED_MIN_GB = 6;
export const CROSSPLAY_RAM_FACTOR = 1.25;

/** Шаги ползунка «Сколько вас?»: мелкие числа часто, большие — реже. Последний — «250+». */
export const PLAYER_STEPS: readonly number[] = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250];
export const PLAYERS_TOP = PLAYER_STEPS[PLAYER_STEPS.length - 1];

/**
 * Память, при которой задача идёт ровно, на одного игрока — та же модель, что `needRamMb(1, …)`
 * в plan-advisor: ваниль 2 ГБ, плагины 3 ГБ, сборка модов 7 ГБ.
 */
export const NEED_MB: Readonly<Record<'none' | 'plugins' | 'modpack', number>> = { none: 2048, plugins: 3072, modpack: 7168 };

const effectiveGb = (ramMb: number, crossplay: boolean) => ramMb / 1024 / (crossplay ? CROSSPLAY_RAM_FACTOR : 1);

/** Сколько игроков тариф тянет по нормам рынка. */
export function marketPlayers(ramMb: number, crossplay = false): number {
  const gb = effectiveGb(ramMb, crossplay);
  let best = 0;
  for (const [g, n] of MARKET) if (gb >= g) best = n;
  return best;
}

/**
 * Владелец 10.12.2026: «Подходит вам» на тарифе младше 8 ГБ — только если человек сам поставил меньше 8 игроков;
 * от 8 игроков совет не ниже 8 ГБ, что бы ни говорила таблица рынка.
 */
export const ADVISE_MIN_MB = 8192;
export const ADVISE_MIN_FROM_PLAYERS = 8;

/** Самый дешёвый тариф, который по нормам тянет столько игроков (и моды, если нужны); иначе самый большой. */
export function marketFit<P extends NormPlan>(
  paid: readonly P[],
  players: number,
  mode: PlanMode,
  crossplay = false,
  minRamMb = 0,
): P | null {
  const need = Math.min(players, PLAYERS_TOP);
  return (
    paid.find(
      (p) =>
        p.ramMb >= Math.max(minRamMb, players >= ADVISE_MIN_FROM_PLAYERS ? ADVISE_MIN_MB : 0) &&
        (mode !== 'mods' || effectiveGb(p.ramMb, crossplay) >= MODDED_MIN_GB) &&
        marketPlayers(p.ramMb, crossplay) >= need,
    ) ??
    paid[paid.length - 1] ??
    null
  );
}

/**
 * Шкалы карточки (владелец 10.12.2026): шесть понятных параметров, где старшие тарифы
 * выигрывают ступенями, без обвала у младших: 4 ГБ на ваниль для компании — нормально (3 из 5),
 * красный 1 из 5 только там, где правда не потянет (тяжёлые сборки на 4 ГБ). 5 из 5 — только у 64 ГБ. Порог — память (ГБ, после поправки на
 * кроссплей), с которой параметр получает следующий кубик: уровень = 1 + число взятых порогов.
 */
export type MeterUse = 'smooth' | 'world' | 'modpack' | 'plugins' | 'network' | 'geyser';
const TOP_GB = 48;
const STEPS_GB: Record<Exclude<MeterUse, 'smooth'> | 'smoothVanilla' | 'smoothMods', readonly number[]> = {
  smoothVanilla: [2, 4, 12, TOP_GB],
  smoothMods: [4, 10, 16, TOP_GB],
  world: [3, 8, 16, TOP_GB],
  modpack: [6, 8, 16, TOP_GB],
  plugins: [2, 4, 12, TOP_GB],
  network: [3, 8, 24, TOP_GB],
  geyser: [3, 6, 16, TOP_GB],
};

export function meterFor(ramMb: number, use: MeterUse, mode: PlanMode, crossplay = false): number {
  const key = use === 'smooth' ? (mode === 'mods' ? 'smoothMods' : 'smoothVanilla') : use;
  const gb = effectiveGb(ramMb, crossplay);
  return 1 + STEPS_GB[key].filter((t) => gb >= t).length;
}

/** Метки-категории как «Top Vanilla / Modded / Community Plan» у Bisect (расстановка владельца 09.12.2026). */
export type PlanTop = 'vanilla' | 'mods' | 'community';
export function planTopOf(ramMb: number): PlanTop | null {
  const gb = ramMb / 1024;
  if (gb === 8) return 'vanilla';
  if (gb === 16) return 'mods';
  if (gb === 32) return 'community';
  return null;
}
