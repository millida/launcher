import { lazy, Suspense, useState } from 'react'
import { Icon } from '../Icon'
import { useT } from '../../i18n'

const AddToServer = lazy(() => import('./AddToServer'))

/** Кнопка «Добавить на сервер»; каталог грузится по нажатию. */
export function AddToServerButton({ servers, startId, className = 'btn md secondary', section, label, track = 'host_add_to_server', icon = 'i-plus' }: { servers: { id: string; name: string }[]; startId?: string; className?: string; section?: 'maps'; label?: string; track?: string; icon?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!servers.length) return null
  return (
    <>
      <button className={className} data-track={track} onClick={() => setOpen(true)}>
        <Icon id={icon} /> {label ?? t('Добавить на сервер')}
      </button>
      {open ? (
        <Suspense fallback={null}>
          <AddToServer servers={servers} startId={startId} section={section} onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  )
}
