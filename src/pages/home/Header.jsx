import { useEffect, useRef } from 'react'
import { useAnimate } from 'motion/react'
import { Link } from 'react-router'
import { Heart, Moon, Sun, UserRound } from 'lucide-react'
import { isConfigured } from '../../lib/supabaseClient.js'
import { useAuth } from '../../lib/auth.js'
import { useSyncState } from '../../lib/sync.js'
import { longDate } from '../../lib/dates.js'
import { useTheme } from '../../lib/theme.js'
import Flame from './Flame.jsx'

// Accès à « Mon compte » (visible seulement si les comptes sont activés). Pastille : verte = synchronisé, orange = action ou problème.
function AccountLink() {
  const { status, pseudo } = useAuth()
  const sync = useSyncState()
  const dot = status !== 'in' ? null : sync.phase === 'decision' || sync.phase === 'paused' || sync.status === 'error' ? 'bg-amber-400' : sync.status === 'offline' ? 'bg-slate-400' : 'bg-emerald-400'
  return (
    <Link to="/compte" className="relative grid size-9 place-items-center rounded-full border border-line bg-card text-fg transition-transform active:scale-90" aria-label={status === 'in' ? `Mon compte (${pseudo})` : 'Se connecter ou créer un compte'}>
      <UserRound size={16} />
      {dot && <span className={`absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-bg ${dot}`} aria-hidden="true" />}
    </Link>
  )
}

export default function Header({ streak }) {
  const { theme, toggle } = useTheme()
  const now = new Date()
  const greeting = now.getHours() >= 18 ? 'Bonsoir !' : 'Bonjour !'

  // Quand la série augmente, le badge flamme fait un petit "saut"
  const [scope, animate] = useAnimate()
  const previous = useRef(streak)
  useEffect(() => {
    if (streak > previous.current) {
      animate(scope.current, { scale: [1, 1.4, 1] }, { duration: 0.6 })
    }
    previous.current = streak
  }, [streak, animate, scope])

  return (
    <header className="flex items-start justify-between gap-3">
      <div>
        <p className="text-sm text-muted">{longDate(now)}</p>
        <h1 className="text-3xl font-extrabold tracking-tight">{greeting}</h1>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <div
          ref={scope}
          className="flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 font-bold text-orange-400"
          aria-label={`Série de ${streak} jours`}
        >
          <Flame size={16} />
          {streak}
        </div>
        {isConfigured && <AccountLink />}
        <Link
          to="/favoris"
          className="grid size-9 place-items-center rounded-full border border-line bg-card text-rose-400 transition-transform active:scale-90"
          aria-label="Mes favoris"
        >
          <Heart size={16} />
        </Link>
        <button
          type="button"
          onClick={toggle}
          className="grid size-9 place-items-center rounded-full border border-line bg-card text-fg transition-transform active:scale-90"
          aria-label={theme === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre'}
        >
          {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
        </button>
      </div>
    </header>
  )
}
