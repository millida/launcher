import { HostPlanPicker } from '../HostPlanPicker'

/**
 * «Создать свой сервер»: один мастер внутри HostPlanPicker (1 во что играем · 2 сколько вас · 3 тариф · 4 название и оплата).
 * Все ответы хранятся там, поэтому «Назад» ничего не теряет.
 */
export function CreateServer({ onClose, onDone, onOpenServer, freeServer }: { onClose: () => void; onDone: () => void; onOpenServer?: (id: string) => void; freeServer?: { id: string; name?: string } | null }) {
  return <HostPlanPicker mode="create" focus="paid" freeServer={freeServer ?? null} onClose={onClose} onDone={onDone} onOpenServer={onOpenServer} />
}
