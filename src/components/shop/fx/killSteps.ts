/** Сцена убийства растёт с серией: кости и частицы с именем x2_…x5_ входят в неё с этого шага. Правило то же, что в моде (KillStage.joins). */
export const KILL_STEPS = 5

export const joinsStep = (name: string, step: number) => !/^x[2-9]_/.test(name) || Number(name[1]) <= step

type Bones = { name: string }[]
type Clips = Record<string, { bones?: Record<string, unknown>; particle_effects?: Record<string, { effect: string }[]> }>

const clipsAt = (clips: Clips, step: number) => {
  for (const clip of Object.values(clips)) {
    if (clip.bones) clip.bones = Object.fromEntries(Object.entries(clip.bones).filter(([n]) => joinsStep(n, step)))
    if (clip.particle_effects) clip.particle_effects = Object.fromEntries(Object.entries(clip.particle_effects).map(([t, list]) => [t, list.filter((q) => joinsStep(q.effect.slice(q.effect.indexOf(':') + 1), step))]))
  }
}

/** Файл модели с движением на нужном шаге серии. Меняет разобранный JSON на месте. */
export function sceneAtStep<T extends { geometry: { 'minecraft:geometry': { bones: Bones }[] }; animations: { animations: Clips } }>(file: T, step: number): T {
  for (const g of file.geometry['minecraft:geometry']) g.bones = g.bones.filter((b) => joinsStep(b.name, step))
  clipsAt(file.animations.animations, step)
  return file
}

/** Набор частиц той же сцены на нужном шаге. */
export function particlesAtStep<T extends { animations: Clips }>(pack: T, step: number): T {
  clipsAt(pack.animations, step)
  return pack
}
