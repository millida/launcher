import { modeIcon, type ModeIconArt } from './modeIcon'

/**
 * Какой значок режима у комнаты, когда у сервера нет своей иконки: по названию
 * цели (сервер, сборка), иначе по виду цели. Набор — mode-art.json.
 */
const RULES: [RegExp, string][] = [
  [/bed ?wars|бед ?варс|кроват/i, 'BEDWARS'],
  [/sky ?wars|скай ?варс/i, 'SKYWARS'],
  [/one ?block|ван ?блок|ванблок/i, 'ONEBLOCK'],
  [/sky ?block|скай ?блок/i, 'SKYBLOCK'],
  [/murder|мардер|мёртв|убийц/i, 'MURDER'],
  [/hide|seek|пряток|прятки/i, 'HIDE_SEEK'],
  [/lucky|лаки|удач/i, 'LUCKY'],
  [/parkour|паркур/i, 'PARKOUR'],
  [/duel|дуэл|pvp|пвп|kit ?pvp/i, 'DUELS'],
  [/horror|хоррор|ужас|страш|fnaf/i, 'HORROR'],
  [/zombi|зомби/i, 'ZOMBIES'],
  [/escape|квест|побег/i, 'ESCAPE'],
  [/puzzle|головолом/i, 'PUZZLE'],
  [/tower|оборон|башн/i, 'TOWER'],
  [/race|racing|гонк/i, 'RACING'],
  [/boss|босс|рейд|dragon|дракон/i, 'BOSS'],
  [/anarch|анарх|tnt/i, 'ANARCHY'],
  [/prison|тюрьм|призон/i, 'PRISON'],
  [/build ?battle|битва строит|creative|творч/i, 'BUILD_BATTLE'],
  [/hunger|голодн/i, 'HUNGER_GAMES'],
  [/spleef|сплиф/i, 'SPLEEF'],
  [/tnt ?run|тнт ?ран/i, 'TNTRUN'],
  [/lifesteal|лайфстил/i, 'LIFESTEAL'],
  [/faction|фракци/i, 'FACTIONS'],
  [/towny|таун/i, 'TOWNY'],
  [/cobblemon|покемон|кобблемон/i, 'COBBLEMON'],
  [/hardcore|хардкор/i, 'HARDCORE'],
  [/manhunt|охотник/i, 'MANHUNT'],
  [/bingo|бинго/i, 'BINGO'],
  [/uhc/i, 'UHC'],
  [/archery|shoot|стрельб|лук/i, 'SHOOTER'],
  [/story|сюжет|истори/i, 'STORY'],
  [/adventure|приключ|прохожд/i, 'ADVENTURE'],
  [/map|карт/i, 'MAPS'],
  [/моя сборка|своя сборка|my pack|my build/i, 'PACK'],
  [/modpack|мод|сборк|techno|техно|magic|магия|rlcraft/i, 'MODPACK'],
  [/rp\b|roleplay|рп\b|ролев/i, 'RP'],
  [/mini ?games|мини|игры/i, 'MINIGAMES'],
  [/survival|выжив|vanilla|ванил/i, 'SURVIVAL'],
  [/trade|торг|economy|экономи/i, 'EMERALD'],
]

const BY_KIND: Record<string, string> = { minigame: 'MINIGAMES', server: 'SURVIVAL', build: 'PACK', premium: 'MODPACK', version: 'VANILLA' }

export function roomModeCode(title: string, kind?: string): string {
  for (const [re, code] of RULES) if (re.test(title)) return code
  return BY_KIND[kind || 'server'] || 'MINIGAMES'
}

export function roomModeIcon(title: string, kind?: string): ModeIconArt | null {
  return modeIcon(roomModeCode(title, kind))
}
