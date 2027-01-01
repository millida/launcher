import { classifyError, earlyExitSummary } from './errorKind'
import { maskValues } from './errorReport'
import { errorCode, scrubText } from './telemetryPrivacy'

/// Поля провала запуска: code — как раньше (дашборды), kind — класс, stage —
/// последний этап прогресса, detail — выжимка раннего выхода JVM без шума
/// authlib-injector. Имя сборки и ник вырезаны.
export function launchFailure(
  err: unknown,
  stage: string,
  masks: Array<[string | null | undefined, string]>,
): { code: string; kind: string; stage: string; detail?: string; text: string } {
  const raw = String(err && (err as Error).message ? (err as Error).message : err).replace(/^Error:\s*/, '')
  let text = maskValues(raw, masks)
  // maskValues не трогает имена короче 4 символов, а «Версия про не найдена»
  // выдаёт сборку игрока и так: короткие имена меняем целым словом.
  for (const [v, ph] of masks) {
    const t = (v || '').trim()
    if (!t || t.length >= 4) continue
    const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    text = text.replace(new RegExp('(^|[\\s«"\'(])' + esc + '(?=$|[\\s»"\'),.:])', 'g'), '$1' + ph)
  }
  const kind = classifyError(text)
  const out: { code: string; kind: string; stage: string; detail?: string; text: string } = {
    code: errorCode(text),
    kind,
    stage: stage || 'prepare',
    text,
  }
  if (kind === 'jvm_early_exit') out.detail = earlyExitSummary(scrubText(text))
  return out
}

const ANTIVIRUS_NAMED = /антивирус/i
const NO_CONNECTION = /нет связи \(/i
const TLS_INTERCEPTED = /подменяет антивирус/i

export type LaunchErrorDialog = 'virus' | 'antivirus' | 'network' | null

const INFECTED = /«(.+)» нашли вирус/i

/// The mods the core took out of the build before the game could run them (threats.rs).
export const infectedMods = (msg: string): string[] => INFECTED.exec(msg)?.[1]?.split('», «') ?? []

export function launchErrorDialog(msg: string): LaunchErrorDialog {
  if (INFECTED.test(msg)) return 'virus'
  if (NO_CONNECTION.test(msg)) return TLS_INTERCEPTED.test(msg) ? 'antivirus' : 'network'
  return ANTIVIRUS_NAMED.test(msg) ? 'antivirus' : null
}
