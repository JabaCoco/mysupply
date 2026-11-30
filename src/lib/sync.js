// Synchronisation automatique de l'appareil avec le compte : branchement du moteur (syncEngine.js) sur la vraie base,
// le vrai Supabase, et les moments où synchroniser. L'appli reste utilisable sans réseau : la base locale est toujours la référence.
import { useSyncExternalStore } from 'react'
import Dexie from 'dexie'
import { db } from '../db.js'
import { supabase } from './supabaseClient.js'
import { createSync } from './syncEngine.js'
import { SYNC_TABLES } from './syncMerge.js'
import { isNetworkError } from './accountRules.js'

export const engine = createSync({ db })

// Le « distant » : table `sync_rows` de Supabase (protégée par Row Level Security : chacun ne voit que ses lignes)
export function supabaseRemote(client, userId) {
  const PAGE = 1000
  return {
    async pull(since) {
      const rows = []
      for (let from = 0; ; from += PAGE) {
        let query = client.from('sync_rows').select('tbl,key,data,deleted,updated_at').order('updated_at', { ascending: true }).order('tbl').order('key').range(from, from + PAGE - 1)
        if (since) query = query.gte('updated_at', since)
        const { data, error } = await query
        if (error) throw error
        rows.push(...data)
        if (data.length < PAGE) break
      }
      return rows
    },
    async push(rows) {
      const { error } = await client.from('sync_rows').upsert(
        rows.map((r) => ({ user_id: userId, tbl: r.tbl, key: r.key, data: r.data, deleted: r.deleted })),
        { onConflict: 'user_id,tbl,key' },
      )
      if (error) throw error
    },
    async count() {
      const { count, error } = await client.from('sync_rows').select('key', { count: 'exact', head: true })
      if (error) throw error
      return count ?? 0
    },
  }
}

// ───── État visible par les écrans ─────
// phase : 'off' (pas connecté) · 'checking' · 'decision' (il faut choisir : envoyer la progression, ou changer de compte)
//         · 'active' · 'paused'
// status : 'idle' | 'syncing' | 'offline' | 'error'
let ui = { phase: 'off', situation: null, summary: null, remoteCount: null, status: 'idle', lastSync: null, error: null }
const listeners = new Set()
const setUi = (patch) => {
  ui = { ...ui, ...patch }
  listeners.forEach((l) => l())
}
export const useSyncState = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => ui)

let currentUser = null // identifiant du compte connecté
let stopAuto = null

const remoteFor = () => supabaseRemote(supabase, currentUser)

// Une synchronisation (récupérer, fusionner, envoyer). Ne plante jamais : les erreurs vont dans l'état affiché.
let running = false
let again = false
export async function syncNow(reason = 'manuel') {
  if (!supabase || !currentUser || ui.phase !== 'active') return null
  if (running) {
    again = true
    return null
  }
  if (reason === 'mutation' && !(await engine.hasDirty())) return null
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setUi({ status: 'offline' })
    return null
  }
  running = true
  setUi({ status: 'syncing', error: null })
  try {
    const result = await engine.run(currentUser, remoteFor())
    setUi({ status: 'idle', lastSync: Date.now(), error: null })
    return result
  } catch (error) {
    setUi(isNetworkError(error) ? { status: 'offline' } : { status: 'error', error: String(error?.message ?? error) })
    return null
  } finally {
    running = false
    if (again) {
      again = false
      setTimeout(() => syncNow('mutation'), 1500)
    }
  }
}

// Lance les synchronisations automatiques : au démarrage, après chaque modification (avec un petit délai),
// toutes les minutes, au retour du réseau et quand on revient sur l'appli.
function startAuto() {
  if (stopAuto) return
  let timer = null
  const later = (ms, reason) => {
    clearTimeout(timer)
    timer = setTimeout(() => syncNow(reason), ms)
  }
  const onMutation = (parts) => {
    // Seules comptent les modifications des tables synchronisées (pas le cache des flux, ni nos propres notes techniques)
    const keys = Object.keys(parts ?? {})
    if (keys.length && !keys.some((k) => SYNC_TABLES.some((t) => k.includes(`/${t}/`) || k.endsWith(`/${t}`)))) return
    later(4000, 'mutation')
  }
  const onVisible = () => document.visibilityState === 'visible' && later(500, 'retour')
  const onOnline = () => later(500, 'reseau')
  Dexie.on.storagemutated.subscribe(onMutation)
  window.addEventListener('online', onOnline)
  document.addEventListener('visibilitychange', onVisible)
  const interval = setInterval(() => document.visibilityState === 'visible' && syncNow('minuteur'), 60_000)
  later(300, 'demarrage')
  stopAuto = () => {
    clearTimeout(timer)
    clearInterval(interval)
    Dexie.on.storagemutated.unsubscribe(onMutation)
    window.removeEventListener('online', onOnline)
    document.removeEventListener('visibilitychange', onVisible)
    stopAuto = null
  }
}

// À appeler quand la connexion change (connexion, déconnexion, démarrage de l'appli avec une session gardée)
export async function refreshAccount(user) {
  if (stopAuto) stopAuto()
  currentUser = user?.id ?? null
  if (!supabase || !currentUser) {
    setUi({ phase: 'off', situation: null, summary: null, remoteCount: null, status: 'idle', error: null })
    return
  }
  setUi({ phase: 'checking', error: null })
  try {
    // Demande au navigateur de ne pas effacer nos données (iPhone : sinon Safari peut les supprimer après une longue absence)
    navigator.storage?.persist?.().catch?.(() => {})
    const check = await engine.inspect(currentUser)
    if (check.situation === 'pret') {
      setUi({ phase: check.paused ? 'paused' : 'active', situation: null })
      if (!check.paused) startAuto()
    } else if (check.situation === 'vide') {
      // Rien sur cet appareil : on récupère simplement le compte
      setUi({ phase: 'active', situation: null, summary: check.summary })
      await engine.attach(currentUser, 'fusionner', remoteFor()).catch((e) => setUi(isNetworkError(e) ? { status: 'offline' } : { status: 'error', error: String(e?.message ?? e) }))
      setUi({ lastSync: Date.now() })
      startAuto()
    } else {
      let remoteCount = null
      try {
        remoteCount = await engine.remoteCount(remoteFor())
      } catch {
        // pas grave : on ne saura pas combien il y a sur le compte
      }
      setUi({ phase: 'decision', situation: check.situation, summary: check.summary, remoteCount })
    }
  } catch (error) {
    setUi({ phase: 'off', error: String(error?.message ?? error) })
  }
}

// Choix de l'utilisateur après la connexion : 'fusionner' (envoyer / mélanger sans rien perdre), 'remplacer' (reprendre le compte), 'pause'
export async function chooseAttach(mode) {
  if (!supabase || !currentUser) return
  setUi({ status: 'syncing', error: null })
  try {
    await engine.attach(currentUser, mode, remoteFor())
    setUi({ phase: mode === 'pause' ? 'paused' : 'active', situation: null, status: 'idle', lastSync: mode === 'pause' ? ui.lastSync : Date.now() })
    if (mode !== 'pause') startAuto()
  } catch (error) {
    // Le rattachement est fait ; seul le réseau a manqué : la synchronisation reprendra toute seule
    setUi({ phase: mode === 'pause' ? 'paused' : 'active', situation: null, ...(isNetworkError(error) ? { status: 'offline' } : { status: 'error', error: String(error?.message ?? error) }) })
    if (mode !== 'pause') startAuto()
  }
}

// Compte supprimé : on oublie le rattachement
export async function forgetAccount() {
  if (stopAuto) stopAuto()
  await engine.forget()
  currentUser = null
  setUi({ phase: 'off', situation: null, summary: null, remoteCount: null, status: 'idle', lastSync: null, error: null })
}
