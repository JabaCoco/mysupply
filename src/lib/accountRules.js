// Règles du compte : pseudo, mot de passe, adresse interne, messages d'erreur. Fonctions pures (testées par `npm run verify`).
//
// Le pseudo est transformé en adresse e-mail FICTIVE (pseudo@mysupply.invalid) pour utiliser la connexion intégrée de Supabase.
// « .invalid » est un domaine réservé qui n'existe pas : aucun e-mail n'est jamais envoyé (la confirmation par e-mail est désactivée).
export const EMAIL_DOMAIN = 'mysupply.invalid'
export const PSEUDO_MIN = 3
export const PSEUDO_MAX = 20
export const PASSWORD_MIN = 8

export const normalizePseudo = (raw) => String(raw ?? '').trim().toLowerCase()
export const emailOf = (pseudo) => `${normalizePseudo(pseudo)}@${EMAIL_DOMAIN}`
export const pseudoOf = (user) => user?.user_metadata?.pseudo ?? String(user?.email ?? '').split('@')[0]

// Renvoie un message d'erreur, ou null si le pseudo est valable
export function checkPseudo(raw) {
  const p = normalizePseudo(raw)
  if (p.length < PSEUDO_MIN || p.length > PSEUDO_MAX) return `Le pseudo doit faire entre ${PSEUDO_MIN} et ${PSEUDO_MAX} caractères.`
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(p)) return 'Le pseudo ne peut contenir que des lettres (sans accent), des chiffres, « - » et « _ », et commencer par une lettre ou un chiffre.'
  return null
}

export function checkPassword(password) {
  const pw = String(password ?? '')
  if (pw.length < PASSWORD_MIN) return `Le mot de passe doit faire au moins ${PASSWORD_MIN} caractères.`
  if (new TextEncoder().encode(pw).length > 72) return 'Le mot de passe est trop long (72 caractères au maximum).'
  return null
}

// Traduit une erreur de Supabase en message clair
export function friendlyAuthError(error) {
  const code = error?.code ?? ''
  const message = String(error?.message ?? error ?? '')
  const status = error?.status
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(message)) return 'Pseudo ou mot de passe incorrect.'
  if (code === 'user_already_exists' || /already (been )?registered|already exists/i.test(message)) return 'Ce pseudo est déjà pris. Choisis-en un autre.'
  if (code === 'email_address_invalid' || /email address .* is invalid|invalid.*email/i.test(message)) return "Supabase refuse l'adresse interne fabriquée à partir du pseudo. Ce n'est pas ta faute : il faut changer le domaine interne (voir A_VERIFIER.md)."
  if (code === 'weak_password' || /password.*(weak|short|at least)/i.test(message)) return 'Mot de passe refusé par Supabase (trop faible ou trop court).'
  if (code === 'signup_disabled' || /signups? (are )?(not allowed|disabled)/i.test(message)) return "Les inscriptions sont désactivées dans Supabase (Authentication → Sign In / Providers → « Allow new users to sign up »)."
  if (status === 429 || /rate limit|too many/i.test(code + message)) return 'Trop d’essais en peu de temps. Attends quelques minutes puis réessaie.'
  if (error?.name === 'AuthRetryableFetchError' || /failed to fetch|network|load failed|fetch/i.test(message)) return 'Pas de connexion à Internet (ou Supabase injoignable). Réessaie quand tu es en ligne : l’appli reste utilisable sans connexion.'
  return `Erreur : ${message || 'inconnue'}`
}

// Erreur de réseau (hors ligne) plutôt que vrai refus du serveur ?
export const isNetworkError = (error) => error?.name === 'AuthRetryableFetchError' || error?.name === 'TypeError' || /failed to fetch|network|load failed|fetch/i.test(String(error?.message ?? error ?? ''))
