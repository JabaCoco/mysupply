// Test de la VRAIE sécurité de ton projet Supabase, avec deux comptes d'essai : npm run test:supabase
// (à lancer à la main après avoir collé supabase/schema.sql et renseigné src/lib/supabaseConfig.js ; ce n'est pas dans `npm run verify`, qui reste hors ligne)
//
// Il crée 2 comptes jetables (pseudo « essai-… »), vérifie que chacun ne voit, ne modifie et ne supprime QUE ses propres données,
// que les non connectés n'ont aucun accès, que la suppression de compte ne touche que le compte demandé, puis supprime les comptes d'essai.
// Il n'utilise que la clé PUBLIQUE (la même que l'appli). Il refuse de tourner si on lui donne une clé secrète.
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_KEY, SUPABASE_URL } from '../src/lib/supabaseConfig.js'
import { keyKind } from '../src/lib/supabaseClient.js'
import { emailOf } from '../src/lib/accountRules.js'

const url = process.env.SUPABASE_URL || SUPABASE_URL
const key = process.env.SUPABASE_KEY || SUPABASE_KEY
if (!url || !key) {
  console.error('❌ Renseigne d’abord l’adresse et la clé publique dans src/lib/supabaseConfig.js.')
  process.exit(1)
}
if (keyKind(key) === 'secret') {
  console.error('⛔ C’est une clé SECRÈTE. Ce test (comme l’appli) n’accepte que la clé publique.')
  process.exit(1)
}

let failed = 0
let total = 0
const ok = (cond, label) => {
  total++
  if (!cond) failed++
  console.log(`${cond ? '✓' : '❌'} ${label}`)
}
const client = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
const rand = () => Math.random().toString(36).slice(2, 8)
const row = (userId, tbl, k, data) => ({ user_id: userId, tbl, key: k, data, deleted: false })

async function newUser(label) {
  const c = client()
  const pseudo = `essai-${label}-${rand()}`
  const { data, error } = await c.auth.signUp({ email: emailOf(pseudo), password: `Essai-${rand()}-${rand()}`, options: { data: { pseudo } } })
  return { c, pseudo, id: data?.user?.id, session: data?.session, error }
}

const A = await newUser('a')
ok(!A.error, `Création d'un compte avec l'adresse interne « …@mysupply.invalid » acceptée par Supabase${A.error ? ` (refus : ${A.error.message})` : ''}`)
if (A.error) {
  console.log('\nSi Supabase refuse l’adresse en .invalid, dis-le à Claude : il faut changer le domaine interne (src/lib/accountRules.js).')
  process.exit(1)
}
ok(Boolean(A.session), 'Compte créé AVEC une session (la confirmation par e-mail est bien désactivée)')
if (!A.session) {
  console.log('\nDésactive « Confirm email » dans Supabase : Authentication → Sign In / Providers → Email.')
  process.exit(1)
}
const B = await newUser('b')
ok(Boolean(B.session) && B.id !== A.id, 'Deuxième compte créé')

try {
  // ───── Chacun écrit chez soi
  const rowsA = [row(A.id, 'activity', '2026-11-30', { date: '2026-11-30', xp: 99 }), row(A.id, 'favorites', 'word:secret', { id: 'word:secret', type: 'word', title: 'secret-de-A', on: true })]
  const up = await A.c.from('sync_rows').upsert(rowsA, { onConflict: 'user_id,tbl,key' })
  ok(!up.error, `A peut écrire ses lignes${up.error ? ` (${up.error.message})` : ''}`)
  const mineA = await A.c.from('sync_rows').select('tbl,key,data,updated_at')
  ok(!mineA.error && mineA.data.length === 2, 'A relit ses 2 lignes')
  const stamp = mineA.data?.find((r) => r.tbl === 'activity')?.updated_at
  ok(stamp && Date.now() - Date.parse(stamp) < 120_000, 'L’heure de mise à jour est fixée par le serveur')
  // l'appareil ne peut pas tricher sur l'heure
  await A.c.from('sync_rows').upsert([{ ...row(A.id, 'activity', '2026-11-30', { date: '2026-11-30', xp: 100 }), updated_at: '2000-01-01T00:00:00Z' }], { onConflict: 'user_id,tbl,key' })
  const again = await A.c.from('sync_rows').select('updated_at,data').eq('tbl', 'activity')
  ok(again.data?.[0]?.data.xp === 100 && Date.now() - Date.parse(again.data[0].updated_at) < 120_000, 'Une heure envoyée par l’appareil est ignorée (le serveur décide)')

  // ───── B ne voit rien de A
  const seenByB = await B.c.from('sync_rows').select('*')
  ok(!seenByB.error && seenByB.data.length === 0, 'B ne voit AUCUNE ligne de A')
  const sneaky = await B.c.from('sync_rows').select('*').eq('user_id', A.id)
  ok(!sneaky.error && sneaky.data.length === 0, 'B ne voit rien même en demandant explicitement les lignes de A')
  const cnt = await B.c.from('sync_rows').select('key', { count: 'exact', head: true })
  ok(cnt.count === 0, 'Le compteur de B ne compte pas les lignes de A')

  // ───── B ne peut ni écrire chez A, ni modifier, ni supprimer
  const forged = await B.c.from('sync_rows').upsert([row(A.id, 'favorites', 'word:piege', { id: 'word:piege', type: 'word', title: 'piège', on: true })], { onConflict: 'user_id,tbl,key' })
  ok(Boolean(forged.error), `B ne peut pas écrire une ligne au nom de A (${forged.error?.message ?? 'accepté !'})`)
  const overwrite = await B.c.from('sync_rows').upsert([row(A.id, 'activity', '2026-11-30', { date: '2026-11-30', xp: 1 })], { onConflict: 'user_id,tbl,key' })
  ok(Boolean(overwrite.error), 'B ne peut pas écraser une ligne de A')
  const upd = await B.c.from('sync_rows').update({ data: { hacked: true } }).eq('user_id', A.id).select()
  ok(!upd.error && upd.data.length === 0, 'B ne peut modifier aucune ligne de A (0 ligne touchée)')
  const del = await B.c.from('sync_rows').delete().eq('user_id', A.id).select()
  ok(!del.error && del.data.length === 0, 'B ne peut supprimer aucune ligne de A (0 ligne touchée)')
  const stolen = await B.c.from('sync_rows').update({ user_id: B.id }).eq('user_id', A.id).select()
  ok(!stolen.error && stolen.data.length === 0, 'B ne peut pas s’approprier une ligne de A')
  const check = await A.c.from('sync_rows').select('data').eq('tbl', 'activity')
  ok(check.data?.[0]?.data.xp === 100 && !check.data?.[0]?.data.hacked, 'Les données de A sont intactes après toutes ces tentatives')
  const moveToB = await A.c.from('sync_rows').update({ user_id: B.id }).eq('tbl', 'activity').select()
  ok(Boolean(moveToB.error) || moveToB.data.length === 0, 'A ne peut pas non plus déplacer une de ses lignes vers B')

  // ───── Les non connectés n'ont aucun accès
  const anon = client()
  const anonRead = await anon.from('sync_rows').select('*')
  ok(Boolean(anonRead.error) || anonRead.data.length === 0, `Sans connexion : aucune lecture possible (${anonRead.error?.message ?? 'liste vide'})`)
  const anonWrite = await anon.from('sync_rows').upsert([row(A.id, 'activity', 'x', { date: 'x' })], { onConflict: 'user_id,tbl,key' })
  ok(Boolean(anonWrite.error), 'Sans connexion : aucune écriture possible')
  const anonDelete = await anon.rpc('delete_my_account')
  ok(Boolean(anonDelete.error), 'Sans connexion : la suppression de compte est refusée')

  // ───── Les règles de contenu
  const badTable = await B.c.from('sync_rows').upsert([row(B.id, 'meta', 'x', { key: 'x' })], { onConflict: 'user_id,tbl,key' })
  ok(Boolean(badTable.error), 'Une table qui n’existe pas dans l’appli est refusée (« meta »)')
  const empty = await B.c.from('sync_rows').upsert([{ user_id: B.id, tbl: 'badges', key: 'x', data: null, deleted: false }], { onConflict: 'user_id,tbl,key' })
  ok(Boolean(empty.error), 'Une ligne sans contenu qui n’est pas une suppression est refusée')
  const tomb = await B.c.from('sync_rows').upsert([{ user_id: B.id, tbl: 'rvLots', key: 'lot-supprime', data: null, deleted: true }], { onConflict: 'user_id,tbl,key' })
  ok(!tomb.error, 'Une ligne « supprimée » (lot de révisions) est acceptée')
  const big = await B.c.from('sync_rows').upsert([row(B.id, 'rvLots', 'gros', { pad: 'x'.repeat(1_600_000) })], { onConflict: 'user_id,tbl,key' })
  ok(Boolean(big.error), 'Une ligne de plus de 1,5 Mo est refusée')

  // ───── Suppression de compte : seulement le sien, avec toutes ses données
  await B.c.from('sync_rows').upsert([row(B.id, 'badges', 'serie-3', { id: 'serie-3', at: 1 })], { onConflict: 'user_id,tbl,key' })
  const delA = await A.c.rpc('delete_my_account')
  ok(!delA.error, `A supprime son compte${delA.error ? ` (${delA.error.message})` : ''}`)
  const relog = await client().auth.signInWithPassword({ email: emailOf(A.pseudo), password: 'nimporte' })
  ok(Boolean(relog.error), 'Le compte de A n’existe plus')
  const bStill = await B.c.from('sync_rows').select('tbl,key')
  ok(!bStill.error && bStill.data.some((r) => r.tbl === 'badges') && bStill.data.length >= 2, 'Le compte et les données de B sont intacts après la suppression du compte de A')
  const recreate = await newUser('a2')
  ok(!recreate.error && Boolean(recreate.session), 'Un nouveau compte peut être créé après une suppression')
  await recreate.c.rpc('delete_my_account')
} finally {
  // ménage : on supprime B (et on s'assure qu'A est parti)
  await B.c.rpc('delete_my_account')
  await A.c.rpc('delete_my_account')
}
const gone = await client().auth.signInWithPassword({ email: emailOf(B.pseudo), password: 'nimporte' })
ok(Boolean(gone.error), 'Ménage : les comptes d’essai sont supprimés')

console.log(`\n${total - failed} / ${total} vérifications réussies${failed ? ' — ⚠ des protections ne fonctionnent pas : ne pas utiliser les comptes avant correction' : ' — la sécurité fonctionne comme prévu ✅'}`)
process.exit(failed ? 1 : 0)
