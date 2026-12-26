// Only desktop beta builds can open the real Cup without a season announcement.
export const desktopCup = import.meta.env.CUP_BETA && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
function previewScenario() {
  if (typeof window==='undefined' || '__TAURI_INTERNALS__' in window) return ''
  const params=new URLSearchParams(location.search)
  const mode=params.get('cup')
  if (!params.has('preview') || !mode || mode==='off') return ''
  return params.get('preview')==='user'?mode:'guest'
}
export const scenario = desktopCup ? 'live' : import.meta.env.DEV ? previewScenario() : ''
