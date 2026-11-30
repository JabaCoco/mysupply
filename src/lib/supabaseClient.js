import { createClient } from '@supabase/supabase-js'
import { SUPABASE_KEY, SUPABASE_URL } from './supabaseConfig.js'

// Où la connexion est gardée (stockage de l'appareil). Si ce stockage est effacé, on se reconnecte simplement : les données sont dans le compte.
export const AUTH_STORAGE_KEY = 'mysupply-auth'

// Nature d'une clé : 'publishable' | 'anon' (publiques, autorisées), 'secret' (INTERDITE), 'unknown', 'none'
export function keyKind(key) {
  if (!key) return 'none'
  if (key.startsWith('sb_publishable_')) return 'publishable'
  if (key.startsWith('sb_secret_')) return 'secret'
  try {
    const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'service_role' ? 'secret' : payload.role === 'anon' ? 'anon' : 'unknown'
  } catch {
    return 'unknown'
  }
}

export const KEY_KIND = keyKind(SUPABASE_KEY)
// Les comptes ne sont actifs que si l'adresse et une clé PUBLIQUE sont renseignées (une clé secrète est toujours refusée)
export const isConfigured = Boolean(SUPABASE_URL) && (KEY_KIND === 'anon' || KEY_KIND === 'publishable')
export const configProblem = KEY_KIND === 'secret' ? 'secret' : null

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true, // la connexion est gardée dans le stockage de l'appareil
        autoRefreshToken: true,
        detectSessionInUrl: false, // pas de lien magique ni de connexion par réseau social : rien à lire dans l'adresse
        storageKey: AUTH_STORAGE_KEY,
      },
    })
  : null
