// Моды голосового чата в сборке: игрок может выключить их одним переключателем. Узнаём по имени файла
// и названию: те же метки, что launch.rs ищет в логе (VOICE_MOD_MARKS), плюс аддоны.
import type { ModFile } from '../ipc/commands'

const MARKS = ['voicechat', 'voice-chat', 'voice_chat', 'plasmovoice', 'plasmo-voice', 'plasmo_voice']

export function isVoiceMod(m: Pick<ModFile, 'name' | 'title'>): boolean {
  const hay = `${m.name} ${m.title ?? ''}`.toLowerCase().replace(/\s+/g, '-')
  return MARKS.some((x) => hay.includes(x))
}

/** Файлы голосового чата и включены ли они: «включён», если включён хоть один. */
export function voiceState(mods: ModFile[]): { files: string[]; on: boolean } | null {
  const voice = mods.filter(isVoiceMod)
  if (!voice.length) return null
  return { files: voice.map((m) => m.name), on: voice.some((m) => m.enabled) }
}
