/** Хоть одна сборка запускалась (метку m-last-<сборка> ставит launch.ts при нажатии «Играть»). */
export const hasPlayedOnce = (storage: Pick<Storage, 'length' | 'key' | 'getItem'> = localStorage): boolean => {
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key?.startsWith('m-last-') && Number(storage.getItem(key)) > 0) return true
    }
  } catch {}
  return false
}
