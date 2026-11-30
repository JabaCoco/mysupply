import { useEffect } from 'react'
import { useAuth } from '../lib/auth.js'
import { refreshAccount } from '../lib/sync.js'

// Invisible. Quand la connexion change (connexion, déconnexion, démarrage de l'appli avec une session gardée),
// met la synchronisation à jour : vérifie l'appareil, propose le premier envoi, puis synchronise tout seul.
export default function SyncRunner() {
  const { status, user } = useAuth()
  const userId = user?.id ?? null
  useEffect(() => {
    if (status === 'loading' || status === 'off') return
    refreshAccount(status === 'in' ? user : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on ne relance que si le compte change
  }, [status, userId])
  return null
}
