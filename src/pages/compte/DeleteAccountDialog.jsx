import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, Loader2, TriangleAlert } from 'lucide-react'
import { buildBackup } from '../../lib/revStore.js'
import { saveTextFile } from '../../lib/device.js'
import { dayKey } from '../../lib/dates.js'

// Suppression du compte, étape 2 : une fenêtre explique que c'est définitif, puis il faut taper SON pseudo exact pour activer le bouton rouge.
// « Annuler » est le bouton principal (grand, en premier) ; on peut aussi enregistrer sa sauvegarde juste avant.
export default function DeleteAccountDialog({ pseudo, onCancel, onConfirm }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const cancelRef = useRef(null)
  const matches = typed === pseudo // exactement : mêmes majuscules, aucun espace en trop

  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && !busy && onCancel()
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [busy, onCancel])

  async function exportNow() {
    const result = await saveTextFile(`sauvegarde-supply-chain-${dayKey(new Date())}.json`, await buildBackup())
    setSaved(result === 'annule' ? 'Enregistrement annulé.' : result === 'partage' ? 'Choisis « Enregistrer dans Fichiers » dans la fenêtre qui s’ouvre.' : 'Sauvegarde téléchargée ✓')
  }

  async function confirm() {
    if (!matches || busy) return
    setBusy(true)
    setError('')
    const result = await onConfirm()
    if (!result.ok) {
      setError(result.message)
      setBusy(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/70 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-labelledby="del-title" className="my-auto w-full max-w-md space-y-4 rounded-3xl border-2 border-red-500/60 bg-card p-5 shadow-2xl">
        <h2 id="del-title" className="flex items-center gap-2 text-xl font-extrabold text-red-400">
          <TriangleAlert size={22} /> Supprimer définitivement mon compte ?
        </h2>
        <div className="space-y-2 text-sm leading-relaxed">
          <p className="font-bold">C’est définitif : il n’y a aucun moyen de revenir en arrière.</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>
              Ton compte « <span className="font-bold text-fg">{pseudo}</span> » et toute ta progression <span className="font-bold text-fg">en ligne</span> sont effacés des serveurs.
            </li>
            <li>Ce pseudo pourra être pris par quelqu’un d’autre.</li>
            <li>La progression gardée sur tes appareils n’est pas effacée : elle reste dans l’appli, sans synchronisation.</li>
          </ul>
        </div>

        <button type="button" onClick={exportNow} className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-line font-semibold">
          <Download size={16} /> Enregistrer ma sauvegarde avant
        </button>
        {saved && <p className="text-center text-xs text-muted">{saved}</p>}

        <label className="block text-sm">
          <span className="font-semibold">
            Pour confirmer, tape ton pseudo exact : <span className="rounded bg-line px-1.5 py-0.5 font-mono font-bold">{pseudo}</span>
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            placeholder={pseudo}
            aria-label="Tape ton pseudo pour confirmer"
            className="mt-2 h-12 w-full rounded-2xl border border-line bg-bg px-3 text-[16px] outline-none focus:border-red-400"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-sm">
            {error}
          </p>
        )}

        <div className="grid gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy} className="h-14 w-full rounded-2xl bg-violet-500 text-lg font-extrabold text-white disabled:opacity-50">
            Annuler
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={!matches || busy}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-red-600 font-bold text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            {busy && <Loader2 size={18} className="animate-spin" />} Supprimer définitivement mon compte
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
