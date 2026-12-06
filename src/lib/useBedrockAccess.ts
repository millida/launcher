import { useEffect, useState } from 'react'
import { bedrockOwnership, type BedrockOwnership } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { useAccounts } from '../state/accounts'
import { ensureMsAuth } from '../state/msLogin'
import { bedrockAccessOf, licenceAccount, type BedrockAccess } from './bedrockLicence'

interface Checked {
  id: string
  attempt: number
  ownership: BedrockOwnership
}

async function ownershipOf(id: string): Promise<BedrockOwnership> {
  const account = useAccounts.getState().list.find((a) => a.id === id)
  if (!account) return 'signed_out'
  try {
    if (!(await ensureMsAuth(account))) return 'signed_out'
    return await bedrockOwnership(id)
  } catch {
    return 'unavailable'
  }
}

export function useBedrockAccess(attempt = 0): BedrockAccess {
  const account = useAccounts((s) => licenceAccount(s.list, s.active))
  const id = account ? account.id : null
  const [checked, setChecked] = useState<Checked | null>(null)
  useEffect(() => {
    if (!id || !hasTauri()) return
    let alive = true
    void ownershipOf(id).then((ownership) => {
      if (alive) setChecked({ id, attempt, ownership })
    })
    return () => {
      alive = false
    }
  }, [id, attempt])
  const current = checked && checked.id === id && checked.attempt === attempt ? checked.ownership : null
  return bedrockAccessOf(current, !!id)
}
