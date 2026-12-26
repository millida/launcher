/** Bedrock запускается только на Windows. В показе плитку зовут адресом: ?bedrock. */
export const BEDROCK_PLATFORM =
  typeof navigator !== 'undefined' && (/windows/i.test(navigator.userAgent) || (import.meta.env?.DEV && new URLSearchParams(globalThis.location?.search ?? '').has('bedrock')))
