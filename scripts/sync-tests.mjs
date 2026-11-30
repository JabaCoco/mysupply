// Tests de la synchronisation (appelés par `npm run verify`) : règles de fusion et moteur avec deux faux appareils.
// Aucun réseau : le « compte » est remplacé par une fausse table en mémoire, les « appareils » sont deux bases Dexie dans une fausse IndexedDB.
import 'fake-indexeddb/auto'
import { indexedDB, IDBKeyRange } from 'fake-indexeddb'
import { createDb } from '../src/db.js'
import { createSync } from '../src/lib/syncEngine.js'
import { SYNC_TABLES, canon, hashRow, isSynced, keyOf, mergeRecord, sameRow } from '../src/lib/syncMerge.js'
import { mergeRow } from '../src/lib/revBackup.js'

// ───── Petit générateur aléatoire (repérable : même graine = mêmes tests) ─────
let seed = 20261130
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1))
const pick = (list) => list[int(0, list.length - 1)]
const maybe = (p, v) => (rnd() < p ? v : undefined)
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
const day = () => `2026-11-${String(int(1, 28)).padStart(2, '0')}`

// Une ligne au hasard pour chaque table (avec la même clé des deux côtés)
const GEN = {
  activity: (k) => clean({ date: k, xp: maybe(0.9, int(0, 200)), celebrated: maybe(0.5, rnd() < 0.5), daily: maybe(0.3, true) }),
  lessons: (k) => clean({ id: k, bestScore: int(0, 5), total: maybe(0.9, pick([4, 5])), attempts: maybe(0.8, int(1, 6)), completedAt: maybe(0.8, int(1, 1e6)) }),
  english: (k) => (k.startsWith('word/') ? clean({ id: k, status: pick(['seen', 'known', 'review']), updatedAt: int(1, 1e6) }) : clean({ id: k, bestScore: int(0, 8), total: maybe(0.9, 8), completedAt: maybe(0.8, int(1, 1e6)) })),
  workshop: (k) =>
    k.startsWith('bi/ent/')
      ? clean({ id: k, status: pick(['known', 'review']), updatedAt: int(1, 1e6) })
      : clean({ id: k, solved: maybe(0.5, int(0, 9)), attempts: maybe(0.5, int(0, 9)), bestScore: maybe(0.5, int(0, 100)), max: maybe(0.3, 5), games: maybe(0.5, int(1, 5)), completedAt: maybe(0.5, int(1, 1e6)), bestGap: maybe(0.4, int(0, 50)), bestService: maybe(0.4, int(50, 100)), lastXpDay: maybe(0.5, day()) }),
  rvLots: (k) => clean({ id: k, title: pick(['A', 'B', 'C']), updatedAt: int(1, 1e6), items: maybe(0.7, [{ id: 'x', type: 'fiche' }]) }),
  rvProgress: (k) => clean({ id: k, lotId: 'L', itemId: 'i', dir: 'f', box: int(0, 6), due: day(), reps: int(0, 9), lapses: int(0, 3), last: maybe(0.9, day()), xpDay: maybe(0.5, day()) }),
  seen: (k) => clean({ id: k, at: int(1, 1e6), manual: maybe(0.5, true) }),
  badges: (k) => ({ id: k, at: int(1, 1e6) }),
  favorites: (k) => clean({ id: k, type: 'word', title: pick(['a', 'b']), on: rnd() < 0.5, at: int(1, 1e6), updatedAt: int(1, 1e6) }),
}
const KEYS = { activity: ['2026-11-05'], lessons: ['bases/a'], english: ['word/x', 'lesson/u/1'], workshop: ['excel/a', 'calc/b', 'cas/c', 'simulateur', 'biere', 'chargement', 'bi/ent/q1', 'bi/lesson'], rvLots: ['l1'], rvProgress: ['L|i|f'], seen: ['yt:abc'], badges: ['serie-3'], favorites: ['word:x'] }

// ───── Faux compte (table en mémoire) ─────
function fakeRemote() {
  const rows = new Map()
  let tick = 0
  const stamp = () => new Date(Date.UTC(2026, 10, 30, 10, 0, 0) + ++tick * 1000).toISOString()
  const calls = { pull: 0, push: 0, pushed: 0, maxBatch: 0 }
  const remote = {
    calls,
    rows,
    failNext: null,
    async pull(since) {
      calls.pull++
      if (remote.failNext === 'pull') { remote.failNext = null; throw new TypeError('Failed to fetch') }
      return [...rows.values()].filter((r) => !since || r.updated_at >= since).map((r) => structuredClone(r)).sort((a, b) => a.updated_at.localeCompare(b.updated_at))
    },
    async push(batch) {
      calls.push++
      if (remote.failNext === 'push') { remote.failNext = null; throw new TypeError('Failed to fetch') }
      calls.pushed += batch.length
      calls.maxBatch = Math.max(calls.maxBatch, batch.length)
      for (const r of batch) rows.set(`${r.tbl}|${r.key}`, { tbl: r.tbl, key: r.key, data: structuredClone(r.data), deleted: r.deleted, updated_at: stamp() })
    },
    async count() {
      return rows.size
    },
    // Simule un autre appareil qui écrase une ligne du compte (avec l'horloge du serveur, qui ne recule jamais)
    force(tbl, key, data) {
      rows.set(`${tbl}|${key}`, { tbl, key, data, deleted: false, updated_at: stamp() })
    },
  }
  return remote
}

// ───── Un « appareil » : sa base + son moteur ─────
let deviceCount = 0
function device() {
  const db = createDb(`test-appareil-${++deviceCount}`, { indexedDB, IDBKeyRange })
  return { db, engine: createSync({ db, now: () => 1_700_000_000_000 }) }
}
const byKey = (t) => (a, b) => keyOf(t, a).localeCompare(keyOf(t, b))
async function snapshot(d) {
  const out = {}
  for (const t of SYNC_TABLES) out[t] = (await d.db.table(t).toArray()).filter((r) => isSynced(t, r)).sort(byKey(t))
  return out
}
const sameSnap = (a, b) => canon(a) === canon(b)
const put = (d, t, row) => d.db.table(t).put(row)

export async function syncTests(fail) {
  const w = 'Synchronisation'

  // ═════ 1. Propriétés de la fusion : même résultat quel que soit l'ordre, jamais de recul ═════
  let fuzz = 0
  for (const t of SYNC_TABLES) {
    for (let n = 0; n < 400; n++) {
      const k = pick(KEYS[t])
      const [a, b, c] = [GEN[t](k), GEN[t](k), GEN[t](k)]
      const ab = mergeRecord(t, a, b)
      const ba = mergeRecord(t, b, a)
      if (!sameRow(ab, ba)) { fail(w, `fusion ${t} : l'ordre change le résultat (${canon(a)} + ${canon(b)})`); break }
      if (!sameRow(mergeRecord(t, a, a), a)) { fail(w, `fusion ${t} : fusionner une ligne avec elle-même doit la laisser intacte`); break }
      if (!sameRow(mergeRecord(t, ab, b), ab) || !sameRow(mergeRecord(t, ab, a), ab)) { fail(w, `fusion ${t} : refusionner une des deux versions doit donner le même résultat`); break }
      if (!sameRow(mergeRecord(t, ab, c), mergeRecord(t, a, mergeRecord(t, b, c)))) { fail(w, `fusion ${t} : le regroupement change le résultat (${canon(a)} | ${canon(b)} | ${canon(c)})`); break }
      fuzz++
    }
  }
  // règles précises
  const m = (t, a, b) => mergeRecord(t, a, b)
  if (m('activity', { date: 'd', xp: 30 }, { date: 'd', xp: 50, daily: true }).xp !== 50 || m('activity', { date: 'd', xp: 60, celebrated: true }, { date: 'd', xp: 50 }).celebrated !== true || m('activity', { date: 'd', xp: 1 }, { date: 'd', xp: 2, daily: true }).daily !== true) fail(w, 'activité : XP le plus haut, célébration et défi du jour conservés')
  const ls = m('lessons', { id: 'a', bestScore: 3, total: 4, attempts: 5, completedAt: 10 }, { id: 'a', bestScore: 4, total: 4, attempts: 2, completedAt: 20 })
  if (ls.bestScore !== 4 || ls.attempts !== 5 || ls.completedAt !== 20) fail(w, 'leçons : meilleur score et essais les plus hauts, fin la plus récente')
  const ws = m('workshop', { id: 'simulateur', bestGap: 12, bestService: 90, games: 3, lastXpDay: '2026-11-02' }, { id: 'simulateur', bestGap: 8, bestService: 95, games: 2, lastXpDay: '2026-11-05' })
  if (ws.bestGap !== 8 || ws.bestService !== 95 || ws.games !== 3 || ws.lastXpDay !== '2026-11-05') fail(w, 'simulateur : meilleur écart (le plus bas) avec son taux de service, parties et dernier jour')
  if (m('workshop', { id: 'excel/a', completedAt: 50 }, { id: 'excel/a', completedAt: 20 }).completedAt !== 20) fail(w, 'atelier : première réussite = la plus ancienne')
  if (m('workshop', { id: 'bi/ent/q', status: 'known', updatedAt: 5 }, { id: 'bi/ent/q', status: 'review', updatedAt: 9 }).status !== 'review') fail(w, 'entretien : le dernier choix gagne')
  if (m('english', { id: 'word/a', status: 'known', updatedAt: 5 }, { id: 'word/a', status: 'review', updatedAt: 9 }).status !== 'review') fail(w, 'mot d\'anglais : le dernier choix gagne')
  if (m('rvProgress', { last: '2026-11-02', box: 3, reps: 9 }, { last: '2026-11-04', box: 1, reps: 2 }).box !== 1) fail(w, 'carte : la dernière révision gagne')
  if (m('rvProgress', { last: '2026-11-04', box: 3, reps: 4 }, { last: '2026-11-04', box: 4, reps: 5 }).box !== 4) fail(w, 'carte : même jour, le plus de répétitions gagne')
  if (m('badges', { id: 'a', at: 100 }, { id: 'a', at: 40 }).at !== 40) fail(w, 'badge : le plus ancien gagne')
  const fav = m('favorites', { id: 'f', type: 'x', title: 't', on: true, updatedAt: 10 }, { id: 'f', type: 'x', title: 't', on: false, updatedAt: 20 })
  if (fav.on !== false) fail(w, 'favori : la modification la plus récente gagne')
  if (m('seen', { id: 'yt:a', at: 9, manual: true }, { id: 'yt:a', at: 5 }).manual === true) fail(w, 'vidéo : « vue à la main » seulement si les deux le sont')
  if (m('meta', { key: 'a', value: 1 }, { key: 'a', value: 2 }).value !== 1) fail(w, 'tables non synchronisées : on garde l\'existant')
  // l'import de sauvegarde (Fusionner) suit les mêmes règles
  if (mergeRow('lessons', { id: 'a', bestScore: 2 }, { id: 'a', bestScore: 4 }).bestScore !== 4) fail(w, 'import « Fusionner » : mêmes règles que la synchronisation')
  if (hashRow({ a: 1, b: 2 }) !== hashRow({ b: 2, a: 1 }) || hashRow({ a: 1 }) === hashRow({ a: 2 })) fail(w, 'empreinte d\'une ligne : indépendante de l\'ordre des champs, sensible au contenu')
  if (isSynced('seen', { id: 'scm:https://x' }) || !isSynced('seen', { id: 'yt:a' }) || isSynced('feeds', { id: 'x' }) || isSynced('meta', { key: 'x' })) fail(w, 'tables ou lignes à synchroniser mal choisies')

  // ═════ 2. Deux appareils et un compte ═════
  const remote = fakeRemote()
  const A = device()
  const B = device()
  const U = 'user-1'
  const lot = { id: 'lot1', title: 'Lot', matiere: 'M', cours: 'C', createdAt: 1, updatedAt: 10, items: [{ id: 'f1', type: 'flashcard', recto: 'Q', verso: 'R' }] }
  await put(A, 'activity', { date: '2026-11-05', xp: 60, celebrated: true })
  await put(A, 'lessons', { id: 'bases/a', bestScore: 3, total: 4, attempts: 1, completedAt: 100 })
  await put(A, 'workshop', { id: 'excel/a', completedAt: 200 })
  await put(A, 'workshop', { id: 'simulateur', bestGap: 10, bestService: 90, games: 1, lastXpDay: '2026-11-05' })
  await put(A, 'favorites', { id: 'word:x', type: 'word', title: 'x', on: true, at: 5, updatedAt: 5 })
  await put(A, 'badges', { id: 'serie-3', at: 300 })
  await put(A, 'rvLots', lot)
  await put(A, 'rvProgress', { id: 'lot1|f1|f', lotId: 'lot1', itemId: 'f1', dir: 'f', box: 1, due: '2026-11-06', reps: 1, lapses: 0, last: '2026-11-05' })
  await put(A, 'seen', { id: 'yt:abc', at: 400 })
  await put(A, 'seen', { id: 'scm:https://x/1', at: 401, manual: true }) // état « lu » d'un article : reste sur l'appareil
  await put(A, 'meta', { key: 'daily', value: { n: 1 } }) // réglages : restent sur l'appareil

  // 2.1 situations à la connexion
  if ((await A.engine.inspect(U)).situation !== 'premier-envoi') fail(w, 'un appareil avec de la progression et sans compte doit proposer le premier envoi')
  if ((await B.engine.inspect(U)).situation !== 'vide') fail(w, 'un appareil vide doit simplement récupérer le compte')
  const sum = await A.engine.localSummary()
  if (sum.total !== 9 || sum.xp !== 60) fail(w, `résumé de l'appareil faux : ${canon(sum)} (attendu 9 lignes, 60 XP : l'article lu et les réglages ne comptent pas)`)
  // pause : rien n'est échangé
  const paused = await A.engine.attach(U, 'pause', remote)
  if (paused.skipped !== 'pause' || remote.calls.pull + remote.calls.push !== 0) fail(w, 'en pause, aucun échange avec le compte')
  const ran = await A.engine.run(U, remote)
  if (ran.skipped !== 'pause') fail(w, 'une synchronisation en pause doit être ignorée')

  // 2.2 premier envoi puis récupération sur le 2e appareil
  const r1 = await A.engine.attach(U, 'fusionner', remote)
  if (r1.pushed !== 9 || remote.rows.size !== 9) fail(w, `premier envoi : 9 lignes attendues, reçu ${r1.pushed} / ${remote.rows.size}`)
  if ([...remote.rows.values()].some((r) => r.tbl === 'meta' || r.key.startsWith('scm:'))) fail(w, 'les réglages et l\'état « lu » des articles ne doivent jamais partir')
  await B.engine.attach(U, 'fusionner', remote)
  if (!sameSnap(await snapshot(A), await snapshot(B))) fail(w, 'après la première synchronisation, les deux appareils doivent avoir les mêmes données')
  if ((await B.db.meta.toArray()).length) fail(w, 'le 2e appareil ne doit pas recevoir les réglages du 1er')
  // idempotence : rien à refaire
  const again1 = await A.engine.run(U, remote)
  const pushedBefore = remote.calls.pushed
  const again2 = await A.engine.run(U, remote)
  if (again1.pushed !== 0 || again2.pushed !== 0 || remote.calls.pushed !== pushedBefore || again2.written !== 0) fail(w, `une synchronisation sans changement ne doit rien envoyer ni écrire (${canon(again2)})`)
  if (await A.engine.hasDirty()) fail(w, 'hasDirty doit être faux quand tout est synchronisé')

  // 2.3 modifications croisées hors ligne, puis conflits résolus
  await put(A, 'activity', { date: '2026-11-05', xp: 80, celebrated: true })
  await put(A, 'lessons', { id: 'bases/a', bestScore: 4, total: 4, attempts: 2, completedAt: 500 })
  await put(A, 'workshop', { id: 'simulateur', bestGap: 6, bestService: 95, games: 2, lastXpDay: '2026-11-07' })
  await put(B, 'activity', { date: '2026-11-05', xp: 70, celebrated: true, daily: true })
  await put(B, 'lessons', { id: 'bases/a', bestScore: 2, total: 4, attempts: 5, completedAt: 450 })
  await put(B, 'workshop', { id: 'simulateur', bestGap: 12, bestService: 80, games: 4, lastXpDay: '2026-11-06' })
  await put(B, 'favorites', { id: 'word:x', type: 'word', title: 'x', on: false, at: 5, updatedAt: 50 }) // retiré sur B
  await put(B, 'favorites', { id: 'word:y', type: 'word', title: 'y', on: true, at: 60, updatedAt: 60 }) // nouveau sur B
  await put(B, 'badges', { id: 'serie-3', at: 250 }) // débloqué plus tôt sur B
  await put(B, 'badges', { id: 'xp-100', at: 700 })
  await put(A, 'badges', { id: 'serie-7', at: 800 })
  if (!(await A.engine.hasDirty())) fail(w, 'hasDirty doit être vrai après une modification')
  await A.engine.run(U, remote)
  await B.engine.run(U, remote)
  await A.engine.run(U, remote)
  await B.engine.run(U, remote)
  const sa = await snapshot(A)
  const sb = await snapshot(B)
  if (!sameSnap(sa, sb)) fail(w, 'après croisement hors ligne, les deux appareils doivent converger vers les mêmes données')
  const get = (s, t, k) => s[t].find((r) => keyOf(t, r) === k)
  const act = get(sa, 'activity', '2026-11-05')
  if (act.xp !== 80 || act.daily !== true || act.celebrated !== true) fail(w, `XP : le plus haut (80) et le défi du jour conservés, reçu ${canon(act)}`)
  const les = get(sa, 'lessons', 'bases/a')
  if (les.bestScore !== 4 || les.attempts !== 5 || les.completedAt !== 500) fail(w, `leçon : meilleur score 4, essais 5, reçu ${canon(les)}`)
  const sim = get(sa, 'workshop', 'simulateur')
  if (sim.bestGap !== 6 || sim.bestService !== 95 || sim.games !== 4 || sim.lastXpDay !== '2026-11-07') fail(w, `simulateur : reçu ${canon(sim)}`)
  if (get(sa, 'favorites', 'word:x').on !== false || get(sa, 'favorites', 'word:y')?.on !== true) fail(w, 'favoris : retrait le plus récent appliqué, nouveau favori ajouté')
  if (get(sa, 'badges', 'serie-3').at !== 250 || !get(sa, 'badges', 'xp-100') || !get(sa, 'badges', 'serie-7')) fail(w, 'badges : déblocage le plus ancien gardé, aucun perdu')
  if (get(sa, 'workshop', 'excel/a')?.completedAt !== 200 || !get(sa, 'rvLots', 'lot1') || !get(sa, 'seen', 'yt:abc')) fail(w, 'rien ne doit se perdre pendant la fusion')
  // le compte est à jour lui aussi : un 3e appareil récupère exactement la même chose
  const C = device()
  await C.engine.attach(U, 'fusionner', remote)
  if (!sameSnap(sa, await snapshot(C))) fail(w, 'un 3e appareil doit récupérer exactement la progression fusionnée')

  // 2.4 un appareil qui ne fait rien ne recule jamais, même si le compte a une version plus faible (écrasement par un autre appareil)
  remote.force('activity', '2026-11-05', { date: '2026-11-05', xp: 10 })
  await A.engine.run(U, remote)
  const afterClobber = await snapshot(A)
  if (get(afterClobber, 'activity', '2026-11-05').xp !== 80) fail(w, 'une version plus faible venue du compte ne doit jamais faire reculer l\'appareil')
  if (remote.rows.get('activity|2026-11-05').data.xp !== 80) fail(w, 'l\'appareil doit réparer la version plus faible du compte en renvoyant la fusion')

  // 2.5 lot supprimé : annoncé au compte, supprimé sur les autres appareils, jamais ressuscité
  await B.db.transaction('rw', B.db.rvLots, B.db.rvProgress, B.db.syncLog, async () => {
    await B.db.rvLots.delete('lot1')
    await B.db.rvProgress.where('lotId').equals('lot1').delete()
    await B.engine.markLotDeleted('lot1')
  })
  await B.engine.run(U, remote)
  if (!remote.rows.get('rvLots|lot1').deleted) fail(w, 'la suppression d\'un lot doit être annoncée au compte')
  await A.engine.run(U, remote)
  const sa2 = await snapshot(A)
  if (sa2.rvLots.length || sa2.rvProgress.length) fail(w, 'le lot supprimé sur un appareil doit disparaître sur l\'autre (avec sa progression)')
  await B.engine.run(U, remote)
  await A.engine.run(U, remote)
  if ((await snapshot(B)).rvLots.length || (await snapshot(A)).rvLots.length) fail(w, 'un lot supprimé ne doit jamais revenir')
  if ((await B.db.syncLog.where('id').startsWith('del|').toArray()).length) fail(w, 'l\'annonce de suppression doit être effacée une fois envoyée')
  // une suppression locale d'une autre sorte (ex. « Tout remplacer » d'une sauvegarde) n'efface jamais le compte : la ligne revient
  await put(A, 'lessons', { id: 'bases/z', bestScore: 1, total: 4, attempts: 1, completedAt: 9 })
  await A.engine.run(U, remote)
  await A.db.lessons.delete('bases/z')
  await A.engine.run(U, remote)
  if (!(await A.db.lessons.get('bases/z')) || remote.rows.get('lessons|bases/z').deleted) fail(w, 'une ligne supprimée localement sans annonce doit revenir du compte, sans rien effacer en ligne')

  // 2.6 réseau coupé : rien ne se perd, tout repart ensuite
  await put(A, 'lessons', { id: 'bases/n', bestScore: 5, total: 5, attempts: 1, completedAt: 77 })
  remote.failNext = 'push'
  let threw = false
  try { await A.engine.run(U, remote) } catch { threw = true }
  if (!threw || !(await A.db.lessons.get('bases/n')) || remote.rows.has('lessons|bases/n')) fail(w, 'un envoi qui échoue doit lever une erreur, garder la donnée ici et ne rien envoyer')
  if (!(await A.engine.hasDirty())) fail(w, 'après un échec, la ligne doit rester « à envoyer »')
  remote.failNext = 'pull'
  threw = false
  try { await A.engine.run(U, remote) } catch { threw = true }
  if (!threw) fail(w, 'une récupération qui échoue doit lever une erreur')
  if (!(await A.engine.getState()).lastError) fail(w, 'l\'erreur doit être notée dans l\'état')
  await A.engine.run(U, remote)
  if (remote.rows.get('lessons|bases/n')?.data.bestScore !== 5 || (await A.engine.getState()).lastError) fail(w, 'au retour du réseau, la donnée doit partir et l\'erreur disparaître')

  // 2.7 changement de compte sur le même appareil
  if ((await A.engine.inspect('user-2')).situation !== 'autre-compte') fail(w, 'un appareil rattaché à un compte doit le signaler quand quelqu\'un d\'autre se connecte')
  if ((await A.engine.run('user-2', remote)).skipped !== 'autre-compte') fail(w, 'on ne synchronise jamais avec un compte qui n\'est pas celui de l\'appareil')
  const remote2 = fakeRemote()
  const other = device()
  await put(other, 'activity', { date: '2026-11-09', xp: 55 })
  await other.engine.attach('user-2', 'fusionner', remote2)
  await A.engine.attach('user-2', 'remplacer', remote2)
  const snapA = await snapshot(A)
  if (snapA.activity.length !== 1 || snapA.activity[0].date !== '2026-11-09' || snapA.lessons.length || snapA.rvLots.length) fail(w, 'remplacer : l\'appareil doit contenir exactement la progression du compte choisi')
  if ([...remote.rows.values()].length === 0 || remote.rows.get('activity|2026-11-05').data.xp !== 80) fail(w, 'remplacer ne doit rien changer à l\'ancien compte')
  // supprimer le compte : l'appareil oublie le rattachement mais garde ses données
  await A.engine.forget()
  if ((await A.engine.getState()) !== null || (await A.db.activity.count()) !== 1) fail(w, 'après suppression du compte, l\'appareil garde ses données et oublie le rattachement')

  // ═════ 3. Beaucoup de données ═════
  const big = device()
  const rows = Array.from({ length: 3000 }, (_, i) => ({ id: `L|c${i}|f`, lotId: 'L', itemId: `c${i}`, dir: 'f', box: i % 7, due: '2026-12-01', reps: 1 + (i % 5), lapses: 0, last: '2026-11-20' }))
  await big.db.rvProgress.bulkPut(rows)
  const remote3 = fakeRemote()
  const t0 = Date.now()
  const rb = await big.engine.attach('user-3', 'fusionner', remote3)
  const dt = Date.now() - t0
  if (rb.pushed !== 3000 || remote3.rows.size !== 3000 || remote3.calls.maxBatch > 150) fail(w, `3 000 lignes : envoi par paquets de 150 au plus (reçu ${rb.pushed}, paquet max ${remote3.calls.maxBatch})`)
  const rb2 = await big.engine.run('user-3', remote3)
  if (rb2.pushed !== 0) fail(w, 'après un gros envoi, rien ne doit repartir')
  const big2 = device()
  await big2.engine.attach('user-3', 'fusionner', remote3)
  if ((await big2.db.rvProgress.count()) !== 3000) fail(w, 'un 2e appareil doit récupérer les 3 000 lignes')
  if (dt > 20000) fail(w, `3 000 lignes : synchronisation trop lente (${dt} ms)`)

  console.log(`Synchronisation : fusion vérifiée sur ${fuzz} cas aléatoires (ordre, répétition, regroupement), 2 appareils qui se croisent hors ligne, suppression de lot, pannes réseau, changement de compte, 3 000 lignes en ${dt} ms`)
}
