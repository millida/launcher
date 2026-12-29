import { getLocale, type Locale } from '../i18n'

/// The site keeps Russian at the root (`/ru/...` is a 404 there) and has every other language of the launcher under its code
/// in small letters: checked for all twenty on 29.12.2026 with the site's own rule `pageOpens`.
export const siteUrl = (path: string, locale: Locale = getLocale()): string => 'https://millida.net' + (locale === 'ru' ? '' : '/' + locale.toLowerCase()) + path

/// Pages where one pays. The Ukrainian ones count in rubles and the English ones in dollars, so a Ukrainian keeps the English
/// page as before: the currency is the owner's decision, not a matter of language.
export const payUrl = (path: string, locale: Locale = getLocale()): string => siteUrl(path, locale === 'uk' ? 'en' : locale)
