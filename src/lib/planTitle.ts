/** Имя тарифа с сервера приходит по-русски («4 ГБ»): единицу берём из перевода интерфейса. */
export function planTitle(name: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*ГБ\s*$/.exec(name)
  return m ? t('{n} ГБ', { n: m[1] }) : name
}
