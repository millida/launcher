// По id мода из его файла — страница в каталоге. Своего адреса у id нет: мод farmersdelight живёт на
// farmers-delight, а «fabric-resource-loader-v0» — часть Fabric API. Нет страницы — ищем словами.
import { MODRINTH_API, sharedFetch } from './api'

/** Часть Fabric API со своим id: отдельной страницы у неё нет. */
const FABRIC_API_PART = /^fabric[-_](api[-_]base|.+[-_]v\d+)$/i

/** id из файла мода → адрес страницы. Те же пары, что в ядре (`ID_TO_SLUG`, content/deps.rs): тест сверяет. */
export const ID_TO_SLUG: Record<string, string> = {
  yet_another_config_lib_v3: 'yacl',
  cloth_config: 'cloth-config',
  sophisticatedcore: 'sophisticated-core',
  fabric: 'fabric-api',
  architectury: 'architectury-api',
  forgeconfigapiport: 'forge-config-api-port',
  geckolib3: 'geckolib',
  'balm-fabric': 'balm',
  puzzleslib: 'puzzles-lib',
  yungsapi: 'yungs-api',
  creative_core: 'creativecore',
  roughlyenoughitems: 'rei',
  kotlinforforge: 'kotlin-for-forge',
  ritchiesprojectilelib: 'rpl',
  'cloth-config2': 'cloth-config',
  farmersdelight: 'farmers-delight',
  irons_spellbooks: 'irons-spells-n-spellbooks',
  supermartijn642corelib: 'supermartijn642s-core-lib',
  supermartijn642configlib: 'supermartijn642s-config-lib',
  createbigcannons: 'create-big-cannons',
  entity_texture_features: 'entitytexturefeatures',
  codechickenlib: 'codechicken-lib',
  cofh_core: 'cofh-core',
  voicechat: 'simple-voice-chat',
  voicechat_api: 'simple-voice-chat',
  superbwarfare: 'superb-warfare',
  tacz: 'timeless-and-classics-zero',
  cataclysm: 'l_enders-cataclysm',
  taczmeshloader: 'tacz-mesh-loader',
  owo: 'owo-lib',
  gamestages: 'game-stages',
  resourcefullib: 'resourceful-lib',
  resourcefulconfig: 'resourceful-config',
  xaeroworldmap: 'xaeros-world-map',
  xaerominimap: 'xaeros-minimap',
  mousetweaks: 'mouse-tweaks',
  cristellib: 'cristel-lib',
  valkyrienskies: 'valkyrien-skies',
  epicfight: 'epic-fight',
  sodiumdynamiclights: 'sodium-dynamic-lights',
  cyclopscore: 'cyclops-core',
  prettypipes: 'pretty-pipes',
  octolib: 'shatterbyte-lib',
  ohthetreesyoullgrow: 'oh-the-trees-youll-grow',
  kleiders_custom_renderer: 'kleiders-custom-renderer-api',
  lostcities: 'the-lost-cities',
}

/** Адреса, по которым мод может жить, от вероятного к запасному. */
export function projectGuesses(id: string): string[] {
  const low = id.trim().toLowerCase()
  const known = ID_TO_SLUG[low]
  if (typeof known === 'string') return [known]
  if (FABRIC_API_PART.test(low) && !/permissions/.test(low)) return ['fabric-api']
  const dashed = low.replace(/[_\s]+/g, '-')
  return [...new Set([dashed, low])].filter((s) => /^[\w!@$().+,"\-']{2,64}$/.test(s))
}

/** Что вписать в поиск каталога: «irons_spellbooks» → «irons spellbooks». */
export const searchText = (id: string): string => id.replace(/[_\-.|]+/g, ' ').replace(/\s+/g, ' ').trim()

const exists = async (slug: string): Promise<boolean> => {
  const p = await sharedFetch(MODRINTH_API + '/v2/project/' + encodeURIComponent(slug)).then((r) => (r.ok ? r.json() : null))
  return !!p?.id && p.project_type === 'mod'
}

/** Адрес существующей страницы мода или null. Сеть не ответила — тоже null: поиск покажет, что есть. */
export async function findProject(id: string, has: (slug: string) => Promise<boolean> = exists): Promise<string | null> {
  for (const slug of projectGuesses(id)) {
    if (await has(slug).catch(() => false)) return slug
  }
  return null
}
