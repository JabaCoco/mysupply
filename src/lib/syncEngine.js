// Moteur de synchronisation entre l'appareil (Dexie) et le compte (table `sync_rows` de Supabase).
// Il ne connaît pas Supabase : il reçoit un « distant » (voir supabaseRemote dans sync.js, ou un faux distant dans les tests).
//
//   distant.pull(since)  → lignes { tbl, key, data, deleted, updated_at } modifiées depuis `since` (ISO) — toutes si since = null
//   distant.push(rows)   → envoie des lignes { tbl, key, data, deleted } (le serveur fixe updated_at)
//   distant.count()      → nombre de lignes du compte
//
// Principe (« local d'abord ») :
//   1. on RÉCUPÈRE ce qui a changé sur le compte depuis la dernière fois, et on le FUSIONNE dans la base locale
//      (règles de syncMerge.js : la progression la plus avancée gagne, sans jamais reculer) ;
//   2. on ENVOIE les lignes locales modifiées depuis le dernier envoi (repérées par une empreinte, sans rien surveiller en continu) ;
//   3. un lot de révisions supprimé est annoncé au compte (ligne « supprimée »), les autres suppressions ne sont pas propagées
//      (la synchronisation n'efface jamais de progression : au pire elle revient).
// Si le réseau tombe, rien n'est perdu : l'appareil garde tout et réessaie plus tard.
import { SYNC_TABLES, hashRow, isSynced, keyField, keyOf, mergeRecord, sameRow } from './syncMerge.js'

const OVERLAP_MS = 2 * 60_000 // on relit les 2 dernières minutes à chaque fois (la fusion est sans danger si on relit)
const CHUNK = 150 // lignes par envoi
const STATE = 'state'
const hashId = (tbl, key) => `h|${tbl}|${key}`

export function createSync({ db, now = () => Date.now() }) {
  // Une seule synchronisation à la fois
  let chain = Promise.resolve()
  const serial = (fn) => {
    const result = chain.then(fn, fn)
    chain = result.catch(() => {})
    return result
  }

  const getState = async () => (await db.syncLog.get(STATE)) ?? null
  const patchState = (patch) =>
    db.transaction('rw', db.syncLog, async () => {
      const state = (await db.syncLog.get(STATE)) ?? {}
      await db.syncLog.put({ ...state, ...patch, id: STATE })
    })
  const clearHashes = () => db.syncLog.where('id').startsWith('h|').delete()
  const pendingDeletes = async () => (await db.syncLog.where('id').startsWith('del|rvLots|').toArray()).map((e) => e.id.slice('del|rvLots|'.length))

  // ───── Ce que contient l'appareil ─────
  async function localSummary() {
    const counts = {}
    let total = 0
    for (const tbl of SYNC_TABLES) {
      const n = (await db.table(tbl).toArray()).filter((row) => isSynced(tbl, row)).length
      counts[tbl] = n
      total += n
    }
    const xp = (await db.activity.toArray()).reduce((sum, r) => sum + (r.xp ?? 0), 0)
    return { counts, total, xp }
  }

  // ───── 1. Récupérer et fusionner ─────
  async function applyRemote(rows) {
    const stats = { written: 0, deleted: 0 }
    const known = rows.filter((r) => SYNC_TABLES.includes(r.tbl))
    if (!known.length) return stats
    // Lots à ne pas (re)créer ici : ceux que cet appareil vient de supprimer, et ceux que le compte annonce supprimés
    // (leur progression non plus : sinon elle reviendrait pendant la relecture de sécurité de 2 minutes)
    const skipLots = new Set([...(await pendingDeletes()), ...known.filter((r) => r.tbl === 'rvLots' && r.deleted).map((r) => r.key)])
    // Une seule transaction pour toutes les tables : les écrans (badges…) voient un état cohérent, jamais à moitié
    await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.syncLog], async () => {
      for (const tbl of SYNC_TABLES) {
        const table = db.table(tbl)
        const list = known.filter((r) => r.tbl === tbl)
        if (!list.length) continue
        if (tbl === 'rvLots') {
          for (const r of list.filter((x) => x.deleted)) {
            await table.delete(r.key)
            await db.rvProgress.where('lotId').equals(r.key).delete()
            await db.syncLog.bulkDelete([hashId(tbl, r.key), `del|rvLots|${r.key}`])
            stats.deleted++
          }
        }
        const kf = keyField(tbl)
        const live = list.filter(
          (r) =>
            !r.deleted &&
            r.data &&
            isSynced(tbl, r.data) &&
            keyOf(tbl, r.data) === r.key &&
            !(tbl === 'rvLots' && skipLots.has(r.key)) &&
            !(tbl === 'rvProgress' && skipLots.has(r.data.lotId)),
        )
        const locals = await table.bulkGet(live.map((r) => r.data[kf]))
        const toPut = []
        const clean = []
        const dirty = []
        live.forEach((r, i) => {
          const merged = locals[i] ? mergeRecord(tbl, locals[i], r.data) : r.data
          if (merged !== locals[i]) toPut.push(merged)
          // Si le résultat est identique à la version du compte, la ligne est « à jour » ; sinon elle repartira au prochain envoi
          if (sameRow(merged, r.data)) clean.push({ id: hashId(tbl, r.key), h: hashRow(merged) })
          else dirty.push(hashId(tbl, r.key))
        })
        if (toPut.length) await table.bulkPut(toPut)
        if (clean.length) await db.syncLog.bulkPut(clean)
        if (dirty.length) await db.syncLog.bulkDelete(dirty)
        stats.written += toPut.length
      }
    })
    return stats
  }

  // ───── 2. Envoyer ce qui a changé ici ─────
  async function collectDirty() {
    const dirty = []
    for (const tbl of SYNC_TABLES) {
      const rows = (await db.table(tbl).toArray()).filter((row) => isSynced(tbl, row))
      const stored = new Map((await db.syncLog.where('id').startsWith(`h|${tbl}|`).toArray()).map((e) => [e.id, e.h]))
      const live = new Set()
      for (const row of rows) {
        const key = keyOf(tbl, row)
        const id = hashId(tbl, key)
        const h = hashRow(row)
        live.add(id)
        if (stored.get(id) !== h) dirty.push({ tbl, key, data: row, h, id })
      }
      const stale = [...stored.keys()].filter((id) => !live.has(id)) // ménage : lignes qui n'existent plus ici
      if (stale.length) await db.syncLog.bulkDelete(stale)
    }
    return dirty
  }

  async function pushAll(remote) {
    const dirty = await collectDirty()
    const tombs = await pendingDeletes()
    const items = [
      ...dirty.map((d) => ({ out: { tbl: d.tbl, key: d.key, data: d.data, deleted: false }, log: { id: d.id, h: d.h } })),
      ...tombs.map((id) => ({ out: { tbl: 'rvLots', key: id, data: null, deleted: true }, drop: `del|rvLots|${id}` })),
    ]
    let pushed = 0
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = items.slice(i, i + CHUNK)
      await remote.push(batch.map((b) => b.out))
      // On note l'empreinte de ce qui a été envoyé (pas celle d'aujourd'hui : si la ligne a encore changé entre-temps, elle repartira)
      await db.transaction('rw', db.syncLog, async () => {
        await db.syncLog.bulkPut(batch.filter((b) => b.log).map((b) => b.log))
        await db.syncLog.bulkDelete(batch.filter((b) => b.drop).map((b) => b.drop))
      })
      pushed += batch.length
    }
    return pushed
  }

  // ───── Une synchronisation complète : récupérer, fusionner, envoyer ─────
  function run(userId, remote) {
    return serial(async () => {
      const state = await getState()
      if (!state || state.userId !== userId) return { skipped: 'autre-compte' }
      if (state.paused) return { skipped: 'pause' }
      try {
        const since = state.cursor ? new Date(Date.parse(state.cursor) - OVERLAP_MS).toISOString() : null
        const pulled = await remote.pull(since)
        const applied = await applyRemote(pulled)
        let cursor = state.cursor
        for (const r of pulled) if (r.updated_at && (!cursor || Date.parse(r.updated_at) > Date.parse(cursor))) cursor = r.updated_at
        await patchState({ cursor })
        const pushed = await pushAll(remote)
        await patchState({ lastSync: now(), lastError: null })
        return { pulled: pulled.length, written: applied.written, deleted: applied.deleted, pushed }
      } catch (error) {
        await patchState({ lastError: String(error?.message ?? error) })
        throw error
      }
    })
  }

  // ───── Rattacher cet appareil à un compte ─────
  // Que faire à la connexion ? 'pret' (déjà rattaché), 'vide' (rien à envoyer : on récupère simplement),
  // 'premier-envoi' (l'appareil a de la progression : on propose de l'envoyer), 'autre-compte' (données d'un autre compte).
  async function inspect(userId) {
    const state = await getState()
    if (state?.userId === userId) return { situation: 'pret', paused: Boolean(state.paused) }
    const summary = await localSummary()
    if (state?.userId && state.userId !== userId && summary.total > 0) return { situation: 'autre-compte', summary }
    return { situation: summary.total > 0 ? 'premier-envoi' : 'vide', summary }
  }

  // mode 'fusionner' : on garde les données de l'appareil ET celles du compte (tout est envoyé, tout est récupéré)
  // mode 'remplacer' : les données de l'appareil sont remplacées par celles du compte
  // mode 'pause' : compte connecté mais rien n'est échangé pour l'instant
  function attach(userId, mode, remote) {
    return serial(async () => {
      if (mode === 'remplacer') {
        await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.syncLog], async () => {
          for (const tbl of SYNC_TABLES) await db.table(tbl).clear()
          await db.syncLog.clear()
        })
      } else {
        await clearHashes() // tout ce qui est ici sera (re)envoyé et fusionné
      }
      await patchState({ userId, cursor: null, paused: mode === 'pause', lastError: null })
    }).then(() => (mode === 'pause' ? { skipped: 'pause' } : run(userId, remote)))
  }

  // Y a-t-il quelque chose à envoyer ? (évite d'appeler le réseau pour rien après une simple lecture)
  const hasDirty = async () => (await collectDirty()).length > 0 || (await pendingDeletes()).length > 0

  // Quand un lot est supprimé ici, on l'annonce au compte (les autres appareils le supprimeront aussi)
  const markLotDeleted = (lotId) => db.syncLog.put({ id: `del|rvLots|${lotId}`, at: now() })

  // Compte supprimé : on oublie le rattachement (les données de l'appareil restent)
  const forget = () => db.syncLog.clear()

  return { run, inspect, attach, localSummary, getState, hasDirty: () => serial(hasDirty), markLotDeleted, forget, remoteCount: (remote) => remote.count() }
}
