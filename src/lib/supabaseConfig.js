// Connexion à ton projet Supabase.
//
// ⚠ Ici, SEULEMENT deux informations PUBLIQUES (faites pour être dans une appli web) :
//   - l'adresse du projet (ex. https://abcdefgh.supabase.co)
//   - la clé publique : « anon » (commence par eyJ…) ou « publishable » (commence par sb_publishable_…)
// Elles ne donnent aucun droit particulier : c'est la sécurité de la base (Row Level Security, voir supabase/schema.sql)
// qui empêche de lire ou modifier les données d'un autre compte.
//
// ⛔ JAMAIS la clé secrète (« service_role » ou « sb_secret_… ») : elle donnerait accès à TOUTES les données.
//    L'appli la refuse, et `npm run verify` signale toute clé secrète trouvée dans le code.
//
// Pour les tests uniquement : les variables VITE_SUPABASE_URL / VITE_SUPABASE_KEY (fichier .env.local, jamais envoyé sur GitHub)
// remplacent les deux valeurs ci-dessous.
const env = import.meta.env ?? {}
export const SUPABASE_URL = env.VITE_SUPABASE_URL || 'https://zqzhggubxmzpwdubnscb.supabase.co'
export const SUPABASE_KEY = env.VITE_SUPABASE_KEY || 'sb_publishable_bdfM_tCgfu5nS_r_bWmJWg_TT_f0bht'
