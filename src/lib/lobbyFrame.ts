/*
 * Геометрия фигуры лобби без three.js: по ней ставит фигуру 3D-сцена (LobbyCharacter)
 * и на то же место кладёт заглушку стартовый код (LobbyFigure, lib/lobbyStill).
 */

/** Ноги — за полкой «Сегодня играем»: она стоит перед героем, видны он по колено и выше (макет 24.12.2026). */
const LOBBY_FEET_AT = 0.87
const LOBBY_DOCK_PX = 138
/** Первые шаги: под ногами кнопки шага, поэтому герой выше обычного. Их высота в пикселях не меняется, и в низком окне линия ног поднимается ещё. */
export const stepsFeetAt = (scene: number): number => Math.min(0.722, 1 - 180 / scene)
const LOBBY_MAX_FILL_Y = 0.56
/** Над макушкой: ник (~25px) и зазор до края сцены. */
// Ника над головой больше нет (владелец 24.09.2026, 13:23) — место под рост.
const LOBBY_HEAD_ROOM_PX = 150
/** В низком окне (Windows с масштабом 125–150 %) место над головой отдаём телу. */
const LOBBY_HEAD_ROOM = 0.2
/** Герой виден целиком (lib/heroRoom), рост — как в выпущенной 2.27.0. */
const WHOLE_MAX_FILL_Y = 0.5

/**
 * Кадр фигуры в сцене высотой h, стоящей на top от верха сцены высотой scene. `k` — герой виден целиком и во столько раз
 * меньше обычного роста (lib/heroRoom); без него — прежний кадр: первые шаги и снимки старых версий.
 */
export function lobbyFrame(h: number, top: number, scene: number, feetAt?: number, k?: number): { fillY: number; offsetY: number } {
  const line = feetAt === undefined ? Math.min(LOBBY_FEET_AT * scene, scene - LOBBY_DOCK_PX) : feetAt * scene
  const feetPx = Math.min(h - 4, Math.max(0, line - top))
  const feet = 1 - (2 * feetPx) / h
  const head = 1 - (2 * (k === undefined ? LOBBY_HEAD_ROOM_PX : Math.min(LOBBY_HEAD_ROOM_PX, LOBBY_HEAD_ROOM * scene))) / h
  const fillY = Math.max(0.3, Math.min(k === undefined ? LOBBY_MAX_FILL_Y : WHOLE_MAX_FILL_Y, (head - feet) / 2)) * (k ?? 1)
  return { fillY, offsetY: feet + fillY }
}

/** Где фигура в пикселях сцены: линия ног от верха и рост (только тело, без вещей). */
export function lobbyFigureBox(h: number, top: number, scene: number, feetAt?: number, k?: number): { feet: number; tall: number } {
  const { fillY, offsetY } = lobbyFrame(h, top, scene, feetAt, k)
  return { feet: ((1 - (offsetY - fillY)) / 2) * h, tall: fillY * h }
}
