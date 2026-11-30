// Connexion au compte (pseudo + mot de passe) avec le système intégré de Supabase.
// Le mot de passe n'est jamais gardé ni écrit nulle part : il est envoyé tel quel à Supabase (en HTTPS), qui n'en garde qu'une empreinte.
import { useSyncExternalStore } from 'react'
import { AUTH_STORAGE_KEY, isConfigured, supabase } from './supabaseClient.js'
import { checkPassword, checkPseudo, emailOf, friendlyAuthError, normalizePseudo, pseudoOf } from './accountRules.js'

// État : { status: 'off' | 'loading' | 'out' | 'in', user, offline }
//   off = comptes pas configurés · in = connecté (même sans réseau : la session est gardée dans l'appareil)
let state = { status: isConfigured ? 'loading' : 'off', user: null, offline: false }
let started = false
const listeners = new Set()
const set = (next) => {
  state = next
  listeners.forEach((l) => l())
}

// Session gardée dans l'appareil (si on est hors ligne au démarrage, supabase-js ne la rend pas toujours : on la relit nous-mêmes)
function storedUser() {
  try {
    const raw = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null')
    return raw?.user?.id ? raw.user : null
  } catch {
    return null
  }
}

function start() {
  if (started || !supabase) return
  started = true
  supabase.auth
    .getSession()
    .then(({ data }) => {
      if (data.session) set({ status: 'in', user: data.session.user, offline: false })
      else {
        const user = storedUser()
        set(user ? { status: 'in', user, offline: true } : { status: 'out', user: null, offline: false })
      }
    })
    .catch(() => {
      const user = storedUser()
      set(user ? { status: 'in', user, offline: true } : { status: 'out', user: null, offline: false })
    })
  // Ne rien appeler de Supabase dans cette fonction (sinon blocage) : on note seulement le nouvel état
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION' && !session) return // géré par getSession ci-dessus
    set(session ? { status: 'in', user: session.user, offline: false } : { status: 'out', user: null, offline: false })
  })
}

function subscribe(listener) {
  start()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAuth() {
  const s = useSyncExternalStore(subscribe, () => state)
  return { ...s, pseudo: pseudoOf(s.user) }
}

const fail = (error) => ({ ok: false, message: friendlyAuthError(error) })

// Créer un compte. Renvoie { ok: true } ou { ok: false, message }
export async function signUp(rawPseudo, password) {
  if (!supabase) return { ok: false, message: 'Les comptes ne sont pas activés.' }
  const pseudoError = checkPseudo(rawPseudo)
  if (pseudoError) return { ok: false, message: pseudoError }
  const passwordError = checkPassword(password)
  if (passwordError) return { ok: false, message: passwordError }
  const pseudo = normalizePseudo(rawPseudo)
  const { data, error } = await supabase.auth.signUp({ email: emailOf(pseudo), password, options: { data: { pseudo } } })
  if (error) return fail(error)
  if (!data.session) {
    // Pas de session = la confirmation par e-mail est encore demandée (ou le pseudo existe déjà : Supabase reste volontairement flou dans ce cas)
    return { ok: false, message: 'Compte non créé : soit ce pseudo est déjà pris, soit la confirmation par e-mail est encore activée dans Supabase (Authentication → Sign In / Providers → Email → désactive « Confirm email »).' }
  }
  return { ok: true }
}

export async function signIn(rawPseudo, password) {
  if (!supabase) return { ok: false, message: 'Les comptes ne sont pas activés.' }
  const pseudoError = checkPseudo(rawPseudo)
  if (pseudoError) return { ok: false, message: pseudoError }
  const { error } = await supabase.auth.signInWithPassword({ email: emailOf(rawPseudo), password: String(password ?? '') })
  return error ? fail(error) : { ok: true }
}

// Déconnexion : seulement sur cet appareil. Les données restent ici, et dans le compte.
export async function signOut() {
  if (!supabase) return
  await supabase.auth.signOut({ scope: 'local' })
}

// Suppression définitive du compte et de toutes ses données en ligne (fonction `delete_my_account` de supabase/schema.sql).
// Les données de CET appareil restent. L'appelant doit avoir demandé la double confirmation.
export async function deleteAccount() {
  if (!supabase) return { ok: false, message: 'Les comptes ne sont pas activés.' }
  const { error } = await supabase.rpc('delete_my_account')
  if (error) return { ok: false, message: friendlyAuthError(error) }
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  return { ok: true }
}
