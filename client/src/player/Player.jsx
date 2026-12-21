import React, { useEffect, useRef, useState } from 'react'
import { useGameSocket, playerName } from '../socket.js'
import Logo from '../components/Logo.jsx'
import Hearts from '../components/Hearts.jsx'

const STORE = 'wf-player'
const loadSession = () => {
  try { return JSON.parse(localStorage.getItem(STORE)) } catch { return null }
}
const saveSession = (s) => (s ? localStorage.setItem(STORE, JSON.stringify(s)) : localStorage.removeItem(STORE))

export default function Player({ initialCode }) {
  const [session, setSession] = useState(() => {
    const s = loadSession()
    // Neuer QR-Code für einen anderen Raum? Dann alte Sitzung ignorieren.
    if (s && initialCode && s.code !== initialCode) return null
    return s
  })
  const sessionRef = useRef(session)
  sessionRef.current = session
  const [resumeError, setResumeError] = useState('')

  const { state, setState, connected, emit } = useGameSocket((socket) => {
    const s = sessionRef.current
    if (!s) return
    socket.emit('player:resume', s, (res) => {
      if (!res?.ok) {
        saveSession(null)
        setSession(null)
        setState(null)
        setResumeError(res?.error || '')
      }
    })
  })

  const join = async (code, name) => {
    const res = await emit('player:join', { code, name })
    if (res.ok) {
      const s = { code: res.code, token: res.token }
      saveSession(s)
      setSession(s)
      setResumeError('')
      if (window.location.pathname !== '/') window.history.replaceState(null, '', '/')
    }
    return res
  }

  const leave = () => {
    emit('player:leave')
    saveSession(null)
    setSession(null)
    setState(null)
  }

  // Bildschirm wach halten, solange man im Spiel ist
  useEffect(() => {
    if (!session || !('wakeLock' in navigator)) return
    let lock
    const grab = () => navigator.wakeLock.request('screen').then((l) => (lock = l)).catch(() => {})
    grab()
    const vis = () => document.visibilityState === 'visible' && grab()
    document.addEventListener('visibilitychange', vis)
    return () => {
      document.removeEventListener('visibilitychange', vis)
      lock?.release?.()
    }
  }, [session])

  let content
  if (!session) content = <JoinForm initialCode={initialCode} onJoin={join} notice={resumeError} />
  else if (!state || state.role !== 'player') content = <div className="m-wait"><div className="spinner" />Verbinde …</div>
  else if (state.kicked) content = <Kicked onBack={leave} />
  else content = <PlayerGame state={state} emit={emit} onLeave={leave} />

  return (
    <div className="mobile">
      {session && !connected && <div className="m-offline">Verbindung weg – verbinde automatisch neu …</div>}
      {content}
    </div>
  )
}

function JoinForm({ initialCode, onJoin, notice }) {
  const [code, setCode] = useState(initialCode || '')
  const [name, setName] = useState(() => localStorage.getItem('wf-name') || '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    localStorage.setItem('wf-name', name.trim())
    const res = await onJoin(code, name)
    setBusy(false)
    if (!res.ok) setError(res.error)
  }
  return (
    <form className="m-join" onSubmit={submit}>
      <Logo size={52} />
      {notice && <div className="m-notice">{notice}</div>}
      <label className="m-label">Raumcode</label>
      <input
        className="input big-code"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        placeholder="1234"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        autoFocus={!initialCode}
      />
      <label className="m-label">Dein Name</label>
      <input
        className="input big"
        maxLength={16}
        autoComplete="nickname"
        placeholder="z. B. Alex"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus={Boolean(initialCode)}
      />
      {error && <div className="error">{error}</div>}
      <button className="btn primary huge" disabled={busy || code.length !== 4 || !name.trim()}>
        {busy ? 'Moment …' : 'Mitspielen'}
      </button>
      <p className="m-hint">Kein Account nötig. Den Code siehst du auf dem großen Bildschirm.</p>
    </form>
  )
}

function Kicked({ onBack }) {
  return (
    <div className="m-center">
      <div className="m-big-emoji">🚪</div>
      <h2>Du wurdest aus der Lobby entfernt.</h2>
      <button className="btn primary huge" onClick={onBack}>Neu beitreten</button>
    </div>
  )
}

function vibrate(pattern) {
  try { navigator.vibrate?.(pattern) } catch { /* egal */ }
}

function PlayerGame({ state, emit, onLeave }) {
  const me = state.me
  const myTurn = state.currentPlayerId === me.id && (state.phase === 'round' || state.phase === 'final')
  const prevTurn = useRef(false)
  useEffect(() => {
    if (myTurn && !prevTurn.current) vibrate([120, 60, 120])
    prevTurn.current = myTurn
  }, [myTurn])
  const prevPhase = useRef(state.phase)
  useEffect(() => {
    if (state.phase === 'vote' && prevPhase.current !== 'vote' && state.vote?.canVote) vibrate(200)
    prevPhase.current = state.phase
  }, [state.phase, state.vote?.canVote])

  const header = (
    <div className="m-header">
      <div>
        <div className="m-me">{me.name}</div>
        <div className="m-room">Raum {state.code}</div>
      </div>
      {state.phase !== 'lobby' && <Hearts lives={me.lives} max={state.startLives} size={26} />}
    </div>
  )

  let body
  const phase = state.phase
  if (phase === 'lobby') {
    body = (
      <div className="m-center">
        <div className="m-big-emoji">🎉</div>
        <h2>Du bist drin!</h2>
        <p>Warte, bis der Quizmaster startet.</p>
        <div className="m-chips">
          {state.players.map((p) => <span key={p.id} className={'chip' + (p.id === me.id ? ' me' : '')}>{p.name}</span>)}
        </div>
        <button className="btn ghost small" onClick={onLeave}>Raum verlassen</button>
      </div>
    )
  } else if (phase === 'vote' && state.vote) {
    body = <VotePanel state={state} emit={emit} />
  } else if (myTurn) {
    body = (
      <div className="m-center my-turn">
        <div className="m-turn-label">DU BIST DRAN!</div>
        <p>Hör gut zu und antworte laut.</p>
      </div>
    )
  } else {
    body = <StatusPanel state={state} />
  }
  return (
    <div className={'m-game' + (me.out ? ' is-out' : '')}>
      {header}
      {body}
    </div>
  )
}

function StatusPanel({ state }) {
  const me = state.me
  const phase = state.phase
  const e = state.elimination
  if (phase === 'winner') {
    const won = state.winnerId === me.id
    return (
      <div className="m-center">
        <div className="m-big-emoji">{won ? '👑' : '🏁'}</div>
        <h2>{won ? 'Du hast gewonnen!' : `${playerName(state, state.winnerId)} gewinnt!`}</h2>
        <p>{won ? 'Klügster Kopf des Abends.' : 'Nächste Runde wird abgerechnet.'}</p>
      </div>
    )
  }
  if (phase === 'elimination' && e) {
    const mine = e.playerId === me.id
    return (
      <div className="m-center">
        <div className="m-big-emoji">{mine ? (e.out ? '💀' : '💔') : '😮‍💨'}</div>
        <h2>{mine ? (e.out ? 'Du fliegst raus!' : 'Du verlierst ein Leben.') : `${playerName(state, e.playerId)} ${e.out ? 'fliegt raus!' : 'verliert ein Leben.'}`}</h2>
        {!mine && <p>Puh. Diesmal nicht du.</p>}
      </div>
    )
  }
  if (me.out) {
    return (
      <div className="m-center">
        <div className="m-big-emoji">👻</div>
        <h2>Du bist raus.</h2>
        <p>{state.settings.ghostVoting ? 'Als Geist stimmst du weiter mit ab.' : 'Lehn dich zurück und genieß das Drama.'}</p>
      </div>
    )
  }
  const texts = {
    'round-ready': ['⏱️', `Runde ${state.roundNo} startet gleich`, 'Konzentrier dich.'],
    round: ['🎤', 'Runde läuft', `Gerade dran: ${playerName(state, state.currentPlayerId)}`],
    review: ['📺', 'Rückblick', 'Schau auf den großen Bildschirm – gleich wird abgestimmt.'],
    reveal: ['🥁', 'Auszählung …', 'Daumen drücken.'],
    tie: ['⚖️', 'Gleichstand!', 'Gleich gibt es eine Stichwahl.'],
    'host-decide': ['🎩', 'Wieder Gleichstand', 'Der Quizmaster entscheidet.'],
    'final-ready': ['🔥', 'Finale!', 'Die letzten zwei treten gegeneinander an.'],
    final: ['🔥', 'Finale läuft', `Gerade dran: ${playerName(state, state.currentPlayerId)}`],
  }
  const [emoji, title, sub] = texts[phase] || ['👀', 'Schau auf den Bildschirm', '']
  return (
    <div className="m-center">
      <div className="m-big-emoji">{emoji}</div>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
  )
}

function VotePanel({ state, emit }) {
  const v = state.vote
  const me = state.me
  const [error, setError] = useState('')
  const [pending, setPending] = useState(null)
  if (!v.canVote) {
    return (
      <div className="m-center">
        <div className="m-big-emoji">🗳️</div>
        <h2>Abstimmung läuft</h2>
        <p>{me.out ? 'Ausgeschiedene stimmen nicht mit.' : 'Du stimmst diesmal nicht mit.'}</p>
      </div>
    )
  }
  const choose = async (id) => {
    setPending(id)
    setError('')
    const res = await emit('player:vote', { targetId: id })
    setPending(null)
    if (!res.ok) setError(res.error)
    else vibrate(40)
  }
  const mine = pending ?? v.myVote
  return (
    <div className="m-vote">
      <h2>{v.kind === 'runoff' ? 'Stichwahl!' : 'Wer war am dümmsten?'}</h2>
      <p className="m-hint">
        {state.settings.voteMode === 'offen' ? 'Offene Abstimmung – alle sehen, wen du wählst.' : 'Geheim.'} Du kannst bis zur Auflösung ändern.
      </p>
      <div className="m-vote-grid">
        {v.candidates.map((id) => (
          <button key={id} className={'vote-btn' + (mine === id ? ' chosen' : '')} onClick={() => choose(id)}>
            {playerName(state, id)}
            {id === me.id && <small>(du selbst)</small>}
          </button>
        ))}
      </div>
      {error && <div className="error">{error}</div>}
      <div className="m-vote-status">{v.myVote ? '✓ Stimme abgegeben' : 'Noch keine Stimme'} · {v.voted.length}/{v.eligible.length} haben abgestimmt</div>
    </div>
  )
}
