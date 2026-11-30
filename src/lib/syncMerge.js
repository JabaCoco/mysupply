// Fusion de deux versions d'une même ligne (PC et téléphone, ou sauvegarde et appareil). Fonctions pures, testées par `npm run verify`.
//
// Règle d'or : la fusion est « monotone » (on ne recule jamais) et donne le MÊME résultat quel que soit l'ordre
// (merge(a, b) = merge(b, a), merge(a, a) = a, merge(merge(a, b), c) = merge(a, merge(b, c))). C'est ce qui garantit que
// deux appareils qui échangent leurs lignes finissent toujours par avoir exactement les mêmes données.
//
// Principe par table :
//   activity    XP du jour : le plus haut ; objectif célébré / défi du jour réussi : un seul « oui » suffit
//   lessons     meilleur score le plus haut, nombre d'essais le plus haut, dernière fin de leçon la plus récente
//   english     leçon : meilleur score ; mot (word/…) : le dernier choix gagne (updatedAt)
//   workshop    meilleurs scores et compteurs les plus hauts, meilleur écart (bestGap) le plus BAS,
//               première réussite (completedAt) la plus ancienne, question d'entretien : le dernier choix gagne
//   rvLots      lot modifié en dernier
//   rvProgress  carte révisée en dernier (puis le plus de répétitions)
//   seen        première vue la plus ancienne ; « vue à la main » seulement si les deux le sont
//   badges      déblocage le plus ancien
//   favorites   modification la plus récente (ajout ou retrait)

// Tables synchronisées avec le compte (les autres, ex. `feeds` et `meta`, restent sur l'appareil)
export const SYNC_TABLES = ['activity', 'lessons', 'workshop', 'english', 'rvLots', 'rvProgress', 'seen', 'badges', 'favorites']

// Clé primaire de chaque table
export const keyField = (table) => (table === 'activity' ? 'date' : 'id')
export const keyOf = (table, row) => String(row[keyField(table)])

// Une ligne est-elle à synchroniser ? (l'état « lu » des articles reste sur l'appareil : il peut être annulé, donc sans trace de retrait)
export const isSynced = (table, row) => SYNC_TABLES.includes(table) && row != null && row[keyField(table)] != null && (table !== 'seen' || String(row.id).startsWith('yt:'))

// Texte canonique d'une valeur (clés triées) : sert à comparer et à départager de façon stable
export function canon(value) {
  if (value === undefined) return 'undefined'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`
  return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(value[k])}`).join(',')}}`
}
export const sameRow = (a, b) => canon(a) === canon(b)

// Empreinte courte d'un texte (cyrb53) : sert à repérer les lignes modifiées depuis la dernière synchronisation
export function hashText(text) {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}
export const hashRow = (row) => hashText(canon(row))

// ───── Outils de comparaison ─────
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)
const pickNum = (a, b, better) => (isNum(a) && isNum(b) ? better(a, b) : isNum(a) ? a : isNum(b) ? b : (a ?? b))
const maxNum = (a, b) => pickNum(a, b, Math.max)
const minNum = (a, b) => pickNum(a, b, Math.min)
const maxStr = (a, b) => (a == null ? b : b == null ? a : a >= b ? a : b)
const orBool = (a, b) => (a || b ? true : (a ?? b))
// Valeur par défaut pour un champ sans règle : s'il n'est que d'un côté on le garde, sinon le plus grand texte canonique (stable)
const either = (a, b) => (a === undefined ? b : b === undefined ? a : canon(a) >= canon(b) ? a : b)

// Fusion champ par champ : `rules[champ](a, b)`, sinon `either`
function byFields(a, b, rules) {
  const out = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const v = (rules[k] ?? either)(a[k], b[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

// La ligne la plus récente gagne (selon `rank`, puis départage stable)
function newest(a, b, rank) {
  const ra = rank(a)
  const rb = rank(b)
  for (let i = 0; i < ra.length; i++) {
    const x = ra[i]
    const y = rb[i]
    if (x === y) continue
    if (x == null) return b // la ligne qui a une valeur l'emporte sur celle qui n'en a pas
    if (y == null) return a
    return x > y ? a : b
  }
  return canon(a) >= canon(b) ? a : b
}

// ───── Une règle par table ─────
function mergeWorkshop(a, b) {
  const id = String(a.id ?? b.id)
  if (id.startsWith('bi/ent/')) return newest(a, b, (r) => [r.updatedAt])
  const out = byFields(a, b, {
    solved: maxNum, attempts: maxNum, bestScore: maxNum, max: maxNum, games: maxNum,
    completedAt: minNum, bestGap: minNum, lastXpDay: maxStr,
    bestService: () => undefined, // recalculé ci-dessous : il va avec le meilleur écart
  })
  // bestService appartient à la partie du meilleur écart (le plus bas)
  const wa = isNum(a.bestGap) ? a.bestGap : Infinity
  const wb = isNum(b.bestGap) ? b.bestGap : Infinity
  const src = wa === wb ? (maxNum(a.bestService, b.bestService) !== undefined ? { bestService: maxNum(a.bestService, b.bestService) } : {}) : wa < wb ? a : b
  if (src.bestService !== undefined) out.bestService = src.bestService
  return out
}

const RULES = {
  activity: (a, b) => byFields(a, b, { xp: maxNum, celebrated: orBool, daily: orBool }),
  lessons: (a, b) => byFields(a, b, { bestScore: maxNum, total: maxNum, attempts: maxNum, completedAt: maxNum }),
  english: (a, b) => (String(a.id ?? b.id).startsWith('word/') ? newest(a, b, (r) => [r.updatedAt]) : byFields(a, b, { bestScore: maxNum, total: maxNum, completedAt: maxNum })),
  workshop: mergeWorkshop,
  rvLots: (a, b) => newest(a, b, (r) => [r.updatedAt]),
  rvProgress: (a, b) => newest(a, b, (r) => [r.last, r.reps]),
  seen: (a, b) => byFields(a, b, { at: minNum, manual: (x, y) => (x && y ? true : undefined) }),
  badges: (a, b) => byFields(a, b, { at: minNum }),
  favorites: (a, b) => newest(a, b, (r) => [r.updatedAt]),
}

// Fusionne la ligne locale `a` et la ligne reçue `b`. Renvoie `a` lui-même si rien ne change (pas d'écriture inutile).
export function mergeRecord(table, a, b) {
  if (a == null) return b
  if (b == null) return a
  const rule = RULES[table]
  if (!rule) return a // tables non synchronisées : on garde ce qui existe
  const merged = rule(a, b)
  return sameRow(merged, a) ? a : merged
}
