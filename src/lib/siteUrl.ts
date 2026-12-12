import { getLocale, type Locale } from '../i18n'

const SITE_PREFIX: Partial<Record<Locale, string>> = { ru: '', en: '/en', 'pt-BR': '/pt-br', es: '/es', de: '/de', tr: '/tr', pl: '/pl' }

/// The site keeps Russian at the root (`/ru/...` is a 404 there); a language the site lacks opens in English.
export const siteUrl = (path: string, locale: Locale = getLocale()): string => 'https://millida.net' + (SITE_PREFIX[locale] ?? '/en') + path
