import { useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CheckCircle2, CloudOff, Download, Loader2, LogOut, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import Page from '../../components/Page.jsx'
import SubHeader from '../../components/SubHeader.jsx'
import { configProblem, isConfigured } from '../../lib/supabaseClient.js'
import { deleteAccount, signIn, signOut, signUp, useAuth } from '../../lib/auth.js'
import { chooseAttach, forgetAccount, syncNow, useSyncState } from '../../lib/sync.js'
import { buildBackup } from '../../lib/revStore.js'
import { saveTextFile } from '../../lib/device.js'
import { dayKey, timeAgo } from '../../lib/dates.js'
import { PASSWORD_MIN, PSEUDO_MAX, PSEUDO_MIN } from '../../lib/accountRules.js'
import DeleteAccountDialog from './DeleteAccountDialog.jsx'

const card = 'space-y-3 rounded-3xl border border-line bg-card p-4'
const primary = 'flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-violet-500 font-bold text-white disabled:opacity-50'
const secondary = 'flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-line font-semibold disabled:opacity-50'

// Page « Mon compte » : connexion par pseudo + mot de passe, synchronisation entre appareils, suppression du compte
export default function Compte() {
  const auth = useAuth()
  const sync = useSyncState()
  // Géré ici (pas dans « connecté ») : à la suppression, la déconnexion remplace tout l'écran, mais le message doit rester
  const [deleted, setDeleted] = useState(false)
  return (
    <Page>
      <SubHeader back="/" title="Mon compte" subtitle="Retrouve ta progression sur tous tes appareils" />
      <div className="space-y-4">
        {deleted && (
          <section className={card} role="status">
            <p className="flex items-center gap-2 font-bold text-emerald-400">
              <CheckCircle2 size={18} /> Compte supprimé
            </p>
            <p className="text-sm text-muted">Ton compte et ta progression en ligne ont été effacés. Ta progression reste sur cet appareil, sans synchronisation.</p>
          </section>
        )}
        {!isConfigured ? <NotConfigured /> : auth.status === 'loading' ? <p className="text-sm text-muted">Chargement…</p> : auth.status === 'in' ? <SignedIn auth={auth} sync={sync} onDeleted={() => setDeleted(true)} /> : <SignedOut onCreated={() => setDeleted(false)} />}
        {isConfigured && <Privacy />}
      </div>
    </Page>
  )
}

function NotConfigured() {
  return (
    <section className={card}>
      <p className="flex items-center gap-2 font-bold">
        <CloudOff size={18} /> Les comptes ne sont pas activés
      </p>
      {configProblem === 'secret' ? (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-sm">
          ⛔ Une clé SECRÈTE de Supabase a été trouvée dans la configuration : elle est refusée (elle donnerait accès à toutes les données). Remplace-la par la clé publique (« anon » ou « publishable ») dans <span className="font-mono">src/lib/supabaseConfig.js</span> et change la clé secrète dans Supabase.
        </p>
      ) : (
        <p className="text-sm text-muted">Cette version de l’appli fonctionne sans compte : tout est gardé sur cet appareil, et tu peux passer d’un appareil à l’autre avec la sauvegarde (Révisions → Sauvegarde).</p>
      )}
      <Link to="/revisions/sauvegarde" className={secondary}>
        <Download size={16} /> Sauvegarde et import
      </Link>
    </section>
  )
}

// ───────────── Connexion / création ─────────────
function SignedOut({ onCreated }) {
  const [mode, setMode] = useState('in') // 'in' = se connecter · 'up' = créer un compte
  const [pseudo, setPseudo] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const creating = mode === 'up'

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError('')
    if (creating && password !== confirm) {
      setError('Les deux mots de passe sont différents.')
      return
    }
    setBusy(true)
    const result = creating ? await signUp(pseudo, password) : await signIn(pseudo, password)
    setBusy(false)
    if (!result.ok) setError(result.message)
    else {
      setPassword('') // le mot de passe ne reste jamais affiché ni gardé en mémoire de la page
      onCreated()
    }
  }

  const input = 'h-12 w-full rounded-2xl border border-line bg-bg px-3 text-[16px] outline-none focus:border-violet-400'
  return (
    <section className={card}>
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-line bg-bg p-1" role="tablist">
        {[
          ['in', 'Se connecter'],
          ['up', 'Créer un compte'],
        ].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => { setMode(id); setError('') }} className={`h-10 rounded-xl text-sm font-bold ${mode === id ? 'bg-violet-500 text-white' : 'text-muted'}`}>
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm font-semibold">
          Pseudo
          <input value={pseudo} onChange={(e) => setPseudo(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required className={`mt-1 ${input}`} />
          {creating && (
            <span className="mt-1 block text-xs font-normal text-muted">
              {PSEUDO_MIN} à {PSEUDO_MAX} caractères : lettres sans accent, chiffres, « - » et « _ ». Pas de majuscules (elles sont converties).
            </span>
          )}
        </label>
        <label className="block text-sm font-semibold">
          Mot de passe
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={creating ? 'new-password' : 'current-password'} required className={`mt-1 ${input}`} />
          {creating && <span className="mt-1 block text-xs font-normal text-muted">Au moins {PASSWORD_MIN} caractères.</span>}
        </label>
        {creating && (
          <label className="block text-sm font-semibold">
            Mot de passe (encore une fois)
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required className={`mt-1 ${input}`} />
          </label>
        )}
        {creating && (
          <p className="flex items-start gap-2 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-400" />
            <span>
              <span className="font-bold">Pas de « mot de passe oublié ».</span> Il n’y a pas d’e-mail : si tu perds ton mot de passe, ce compte est perdu. Note-le quelque part, et garde ta sauvegarde (Révisions → Sauvegarde).
            </span>
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-sm">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={primary}>
          {busy && <Loader2 size={18} className="animate-spin" />} {creating ? 'Créer mon compte' : 'Me connecter'}
        </button>
      </form>
      <p className="text-xs text-muted">Sans compte, l’appli marche très bien : tes données restent sur cet appareil. Le compte sert surtout à les retrouver sur un autre appareil.</p>
    </section>
  )
}

// ───────────── Connecté ─────────────
function SignedIn({ auth, sync, onDeleted }) {
  const [askDelete, setAskDelete] = useState(false)

  async function confirmDelete() {
    const result = await deleteAccount()
    if (result.ok) {
      // (la déconnexion qui suit remplace cet écran : on prévient la page avant tout)
      onDeleted()
      await forgetAccount()
    }
    return result
  }

  return (
    <>
      <section className={card}>
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-violet-500 text-white">
            <UserRound size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">Connecté en tant que</p>
            <p className="truncate text-lg font-extrabold">{auth.pseudo}</p>
          </div>
          <button type="button" onClick={signOut} className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-semibold">
            <LogOut size={15} /> Déconnexion
          </button>
        </div>
        {auth.offline && <p className="text-xs text-muted">Hors ligne : tu restes connecté, la synchronisation reprendra au retour du réseau.</p>}
      </section>

      <SyncCard sync={sync} />

      <section className={card}>
        <p className="flex items-center gap-2 font-bold">
          <ShieldCheck size={18} className="text-emerald-400" /> Ton filet de sécurité
        </p>
        <p className="text-sm text-muted">Garde de temps en temps un fichier de sauvegarde : c’est la seule protection si tu perds ton mot de passe.</p>
        <Link to="/revisions/sauvegarde" className={secondary}>
          <Download size={16} /> Exporter / importer une sauvegarde
        </Link>
      </section>

      <section className="space-y-3 rounded-3xl border border-red-500/40 bg-card p-4">
        <p className="flex items-center gap-2 font-bold text-red-400">
          <Trash2 size={18} /> Supprimer mon compte
        </p>
        <p className="text-sm text-muted">Efface définitivement ton pseudo et ta progression en ligne. La progression gardée sur tes appareils reste.</p>
        <button type="button" onClick={() => setAskDelete(true)} className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border-2 border-red-500/70 font-bold text-red-400">
          Supprimer mon compte…
        </button>
      </section>

      {askDelete && <DeleteAccountDialog pseudo={auth.pseudo} onCancel={() => setAskDelete(false)} onConfirm={confirmDelete} />}
    </>
  )
}

// Phrase qui résume ce que contient l'appareil
function describe(summary) {
  if (!summary) return ''
  const c = summary.counts
  const parts = [
    summary.xp ? `${summary.xp.toLocaleString('fr-FR')} XP` : null,
    c.lessons ? `${c.lessons} leçon${c.lessons > 1 ? 's' : ''} de cours` : null,
    c.workshop ? `${c.workshop} élément${c.workshop > 1 ? 's' : ''} de l’Atelier` : null,
    c.english ? `${c.english} élément${c.english > 1 ? 's' : ''} d’anglais` : null,
    c.rvLots ? `${c.rvLots} lot${c.rvLots > 1 ? 's' : ''} de révisions` : null,
    c.rvProgress ? `${c.rvProgress} carte${c.rvProgress > 1 ? 's' : ''} suivie${c.rvProgress > 1 ? 's' : ''}` : null,
    c.badges ? `${c.badges} badge${c.badges > 1 ? 's' : ''}` : null,
    c.favorites ? `${c.favorites} favori${c.favorites > 1 ? 's' : ''}` : null,
  ].filter(Boolean)
  return parts.join(' · ')
}

function SyncCard({ sync }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const run = async (fn) => {
    setBusy(true)
    await fn()
    setBusy(false)
  }
  async function backupFirst() {
    const result = await saveTextFile(`sauvegarde-supply-chain-${dayKey(new Date())}.json`, await buildBackup())
    setNote(result === 'annule' ? 'Enregistrement annulé.' : result === 'partage' ? 'Choisis « Enregistrer dans Fichiers » dans la fenêtre qui s’ouvre.' : 'Sauvegarde téléchargée ✓')
  }

  if (sync.phase === 'checking' || sync.phase === 'off') {
    return (
      <section className={card}>
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" /> Vérification de cet appareil…
        </p>
      </section>
    )
  }

  if (sync.phase === 'decision' && sync.situation === 'premier-envoi') {
    return (
      <section className={`${card} border-violet-500/60`} aria-label="Première connexion">
        <p className="font-extrabold">Envoyer ma progression sur mon compte ?</p>
        <p className="text-sm">Cet appareil contient déjà de la progression :</p>
        <p className="rounded-2xl bg-bg p-3 text-sm font-semibold">{describe(sync.summary)}</p>
        {sync.remoteCount > 0 && <p className="text-sm text-muted">Ton compte contient déjà {sync.remoteCount} élément{sync.remoteCount > 1 ? 's' : ''} (autre appareil) : tout sera <span className="font-bold text-fg">fusionné</span>, en gardant à chaque fois la progression la plus avancée. Rien n’est perdu.</p>}
        {!sync.remoteCount && <p className="text-sm text-muted">Elle sera envoyée sur ton compte, sans rien effacer ici.</p>}
        {sync.error && <p role="alert" className="text-sm text-red-400">{sync.error}</p>}
        <button type="button" disabled={busy} onClick={() => run(() => chooseAttach('fusionner'))} className={primary}>
          {busy && <Loader2 size={18} className="animate-spin" />} Envoyer et synchroniser (recommandé)
        </button>
        <button type="button" disabled={busy} onClick={backupFirst} className={secondary}>
          <Download size={16} /> Enregistrer d’abord une sauvegarde
        </button>
        {note && <p className="text-center text-xs text-muted">{note}</p>}
        <button type="button" disabled={busy} onClick={() => run(() => chooseAttach('pause'))} className="h-10 w-full text-sm font-semibold text-muted underline">
          Pas maintenant
        </button>
      </section>
    )
  }

  if (sync.phase === 'decision' && sync.situation === 'autre-compte') {
    return (
      <section className={`${card} border-amber-400/60`} aria-label="Données d'un autre compte">
        <p className="flex items-center gap-2 font-extrabold">
          <AlertTriangle size={18} className="text-amber-400" /> Cet appareil contient la progression d’un autre compte
        </p>
        <p className="rounded-2xl bg-bg p-3 text-sm font-semibold">{describe(sync.summary)}</p>
        <p className="text-sm text-muted">Pour ne pas mélanger deux personnes, elle sera remplacée par celle de ton compte{sync.remoteCount === 0 ? ' (qui est vide pour l’instant)' : ''}. Enregistre d’abord une sauvegarde si tu veux la garder.</p>
        <button type="button" disabled={busy} onClick={backupFirst} className={secondary}>
          <Download size={16} /> Enregistrer d’abord une sauvegarde
        </button>
        {note && <p className="text-center text-xs text-muted">{note}</p>}
        <button type="button" disabled={busy} onClick={() => run(() => chooseAttach('remplacer'))} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 font-bold text-slate-900 disabled:opacity-50">
          {busy && <Loader2 size={18} className="animate-spin" />} Remplacer par la progression de mon compte
        </button>
        <button type="button" disabled={busy} onClick={signOut} className="h-10 w-full text-sm font-semibold text-muted underline">
          Annuler et me déconnecter
        </button>
      </section>
    )
  }

  if (sync.phase === 'paused') {
    return (
      <section className={card}>
        <p className="font-bold">Synchronisation en pause</p>
        <p className="text-sm text-muted">Rien n’est envoyé ni reçu pour l’instant. Cet appareil garde tout.</p>
        <button type="button" disabled={busy} onClick={() => run(() => chooseAttach('fusionner'))} className={primary}>
          {busy && <Loader2 size={18} className="animate-spin" />} Reprendre (envoie et fusionne)
        </button>
      </section>
    )
  }

  const line =
    sync.status === 'syncing'
      ? ['Synchronisation…', 'text-muted', <Loader2 key="i" size={16} className="animate-spin" />]
      : sync.status === 'offline'
        ? ['Hors ligne : tes données sont gardées ici et seront envoyées au retour du réseau.', 'text-amber-400', <CloudOff key="i" size={16} />]
        : sync.status === 'error'
          ? [`Problème de synchronisation : ${sync.error ?? 'inconnu'}. Elle réessaiera toute seule.`, 'text-red-400', <AlertTriangle key="i" size={16} />]
          : [sync.lastSync ? `Synchronisé ${timeAgo(new Date(sync.lastSync))}` : 'Synchronisation prête', 'text-emerald-400', <CheckCircle2 key="i" size={16} />]
  return (
    <section className={card}>
      <p className={`flex items-center gap-2 text-sm font-bold ${line[1]}`} role="status">
        {line[2]} {line[0]}
      </p>
      <p className="text-xs text-muted">XP, série, badges, favoris, cours, Atelier, anglais, Power Query / Power BI et révisions sont synchronisés automatiquement. Sans réseau, tout continue de marcher.</p>
      <button type="button" disabled={sync.status === 'syncing'} onClick={() => syncNow('manuel')} className={secondary}>
        <RefreshCw size={16} /> Synchroniser maintenant
      </button>
    </section>
  )
}

function Privacy() {
  return (
    <details className="rounded-3xl border border-line bg-card p-4 text-sm">
      <summary className="cursor-pointer font-bold">Confidentialité : ce qui est envoyé</summary>
      <div className="mt-3 space-y-2 text-muted">
        <p>
          <span className="font-bold text-fg">Seulement le strict nécessaire :</span> ton pseudo et ta progression (XP, séries, cours, Atelier, anglais, badges, favoris, lots de révisions que tu importes et progression des cartes). Pas d’e-mail, pas de nom, pas de localisation, pas de publicité, pas de classement.
        </p>
        <p>Ton mot de passe n’est jamais écrit dans l’appli : il est envoyé en HTTPS à Supabase, qui n’en garde qu’une empreinte (impossible à relire). Chaque compte ne peut lire que ses propres données.</p>
        <p>
          <span className="font-bold text-fg">Si le projet Supabase est mis en pause</span> (après environ 7 jours sans activité sur l’offre gratuite) : la connexion et la synchronisation sont indisponibles tant qu’il n’est pas relancé, mais rien n’est effacé, et l’appli continue de marcher avec les données de ton appareil. Elles seront synchronisées à la réactivation.
        </p>
      </div>
    </details>
  )
}
