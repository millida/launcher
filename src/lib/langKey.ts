// Cache keys for answers the API gives in the interface language. Only builds a string, no network, no disk.
import { getLocale, type Locale } from '../i18n'

/** Every language keeps its own copy: one shared key shows the previous language after a switch or a restart. */
export const langKey = (key: string, locale: Locale = getLocale()): string => key + '@' + locale
