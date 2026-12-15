import { useEffect, useState } from 'react'
import { tauri } from '../ipc/tauri'
import '../styles/pixel/resize-edges.css'

const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const

export function ResizeEdges() {
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const win = tauri()?.window?.getCurrentWindow()
    if (!win) return
    let live = true
    const sync = () =>
      void win.isMaximized().then(
        (maximized) => live && setShown(!maximized),
        (e: unknown) => {
          console.warn('[window] isMaximized', e)
          if (live) setShown(true)
        },
      )
    sync()
    window.addEventListener('resize', sync)
    return () => {
      live = false
      window.removeEventListener('resize', sync)
    }
  }, [])

  if (!shown) return null
  return (
    <div className="win-edges" aria-hidden="true">
      {EDGES.map((edge) => (
        <i key={edge} data-edge={edge} />
      ))}
    </div>
  )
}
