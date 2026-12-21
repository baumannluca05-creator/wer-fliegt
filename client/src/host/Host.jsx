import React, { useEffect, useRef, useState } from 'react'
import { useGameSocket, useServerNow, roundRemaining, answerRemaining, publicBase, qrUrl, playerName, normalizeAnswer, formatTime } from '../socket.js'
import Logo from '../components/Logo.jsx'
import Hearts from '../components/Hearts.jsx'
import CountdownRing from '../components/CountdownRing.jsx'
import Settings from './Settings.jsx'

const STORE = 'wf-host'
const loadHost = () => {
  try { return JSON.parse(localStorage.getItem(STORE)) } catch { return null }
}

const PHASE_LABEL = {
  lobby: 'Lobby',
  'round-ready': 'Bereit',
  round: 'Runde läuft',
  review: 'Rückblick',
  vote: 'Abstimmung',
  reveal: 'Auszählung',
  tie: 'Gleichstand',
  'host-decide': 'Du entscheidest',
  elimination: 'Urteil',
  'final-ready': 'Finale bereit',
  final: 'Finale',
  winner: 'Sieger',
}

export default function Host() {
  const [session, setSession] = useState(loadHost)
  const sessionRef = useRef(session)
  sessionRef.current = session
  const [toast, setToast] = useState('')

  const { state, setState, connected, emit, offsetRef } = useGameSocket((socket) => {
    const s = sessionRef.current
    if (!s) return
    socket.emit('host:resume', s, (res) => {
      if (!res?.ok) {
        localStorage.removeItem(STORE)
        setSession(null)
        setState(null)
      }
    })
  })

  const create = async () => {
    const res = await emit('host:create')
    if (res.ok) {
      const s = { code: res.code, hostToken: res.hostToken }
      localStorage.setItem(STORE, JSON.stringify(s))
      setSession(s)
    } else setToast(res.error)
  }

  const act = async (action, args = {}) => {
    const res = await emit('host', { action, ...args })
    if (!res.ok && res.error) setToast(res.error)
    return res
  }

  const closeRoom = () => {
    if (!window.confirm('Raum wirklich schließen und ein komplett neues Spiel anlegen? Alle müssen neu beitreten.')) return
    localStorage.removeItem(STORE)
    setSession(null)
    setState(null)
  }

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(t)
  }, [toast])

  let content
  if (!session) content = <HostStart onCreate={create} connected={connected} />
  else if (!state || state.role !== 'host') content = <div className="page-center">Verbinde mit Raum {session.code} …</div>
  else content = <HostRoom state={state} act={act} offsetRef={offsetRef} onClose={closeRoom} setToast={setToast} />

  return (
    <div className="host">
      {!connected && <div className="host-offline">Keine Verbindung zum Server – versuche es weiter …</div>}
      {content}
      {toast && <div className="toast" onClick={() => setToast('')}>{toast}</div>}
    </div>
  )
}

function HostStart({ onCreate, connected }) {
  return (
    <div className="page-center host-start">
      <Logo size={110} />
      <p className="lead">Eliminierungs-Quiz für 3–10 Leute. Du bist der Quizmaster.</p>
      <button className="btn primary huge" onClick={onCreate} disabled={!connected}>Neues Spiel erstellen</button>
      <a className="btn ghost" href="/editor" target="_blank" rel="noreferrer">Fragen-Editor öffnen</a>
      <div className="how">
        <div><b>1.</b> Spiel erstellen, Game Screen auf TV/Beamer öffnen</div>
        <div><b>2.</b> Alle scannen den QR-Code mit dem Handy</div>
        <div><b>3.</b> Du liest vor und bewertest mit <kbd>R</kbd> / <kbd>F</kbd> / <kbd>Leertaste</kbd></div>
      </div>
    </div>
  )
}

function useJoinUrl(code) {
  const [base, setBase] = useState('')
  useEffect(() => { publicBase().then(setBase) }, [])
  return { base, joinUrl: base ? `${base}/join/${code}` : '', screenUrl: `${window.location.origin}/screen/${code}` }
}

function HostRoom({ state, act, offsetRef, onClose, setToast }) {
  const [showSettings, setShowSettings] = useState(false)
  const { joinUrl, screenUrl } = useJoinUrl(state.code)
  const copy = (text, label) => navigator.clipboard?.writeText(text).then(() => setToast(`${label} kopiert`), () => setToast(text))
  return (
    <div className="host-room">
      <header className="host-bar">
        <Logo size={30} />
        <div className="host-code">Raum <b>{state.code}</b></div>
        <div className="host-phase">{PHASE_LABEL[state.phase]}{state.roundNo > 0 && state.phase !== 'lobby' && !state.phase.startsWith('final') && state.phase !== 'winner' ? ` · Runde ${state.roundNo}` : ''}</div>
        <div className="host-bar-actions">
          <a className="btn small" href={screenUrl} target="wf-screen" rel="noreferrer">📺 Game Screen</a>
          <button className="btn small" onClick={() => copy(screenUrl + '?obs', 'OBS-Link')} title="Für OBS: Browserquelle 1920×1080">OBS-Link</button>
          <button className="btn small" onClick={() => copy(joinUrl, 'Beitritts-Link')}>Join-Link</button>
          <button className="btn small" onClick={() => setShowSettings(true)}>⚙ Einstellungen</button>
          {state.phase !== 'lobby' && (
            <button className="btn small ghost" onClick={() => window.confirm('Spiel abbrechen und zurück in die Lobby? (Spieler bleiben drin)') && act('lobby')}>
              ↺ Lobby
            </button>
          )}
          <button className="btn small ghost" onClick={onClose} title="Neuen Raum anlegen">✕</button>
        </div>
      </header>
      {state.phase === 'lobby' ? (
        <HostLobby state={state} act={act} joinUrl={joinUrl} />
      ) : (
        <HostGame state={state} act={act} offsetRef={offsetRef} />
      )}
      {showSettings && (
        <div className="modal-bg" onClick={() => setShowSettings(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Einstellungen</h2>
              <button className="btn small" onClick={() => setShowSettings(false)}>Fertig</button>
            </div>
            <Settings state={state} act={act} />
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------- Lobby ----------------
function HostLobby({ state, act, joinUrl }) {
  const enough = state.players.length >= 3
  return (
    <div className="host-lobby">
      <section className="card">
        <h2>Beitreten</h2>
        <div className="join-box">
          {joinUrl && <img src={qrUrl(joinUrl)} alt="QR" className="host-qr" />}
          <div>
            <div className="muted">Raumcode</div>
            <div className="host-bigcode">{state.code}</div>
            <div className="muted small-url">{joinUrl}</div>
          </div>
        </div>
        <p className="muted">Tipp: Öffne den Game Screen auf dem TV – dort steht der QR-Code groß.</p>
        <p className="muted"><b>Discord-Runde:</b> „Join-Link“ oben kopieren und in den Chat posten, das Game-Screen-Fenster per Bildschirmübertragung teilen. Du liest die Fragen im Sprachkanal vor.</p>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Spieler ({state.players.length}/10)</h2>
          <button className="btn small" onClick={() => act('shuffle')} disabled={state.players.length < 2}>🔀 Mischen</button>
        </div>
        <p className="muted">Reihenfolge = Fragereihenfolge. Der Startspieler wechselt jede Runde.</p>
        <ol className="lobby-list">
          {state.players.map((p, i) => (
            <li key={p.id} className={p.connected ? '' : 'offline'}>
              <span className="seat">{i + 1}</span>
              <span className="pname">{p.name}</span>
              {!p.connected && <span className="tag">offline</span>}
              <button className="icon-btn" onClick={() => act('move', { playerId: p.id, dir: -1 })} disabled={i === 0} title="nach oben">▲</button>
              <button className="icon-btn" onClick={() => act('move', { playerId: p.id, dir: 1 })} disabled={i === state.players.length - 1} title="nach unten">▼</button>
              <button className="icon-btn danger" onClick={() => act('kick', { playerId: p.id })} title="entfernen">✕</button>
            </li>
          ))}
          {!state.players.length && <li className="muted">Noch niemand da …</li>}
        </ol>
        <button className="btn primary huge" disabled={!enough} onClick={() => act('start')}>
          {enough ? 'Spiel starten' : `Noch ${3 - state.players.length} Spieler fehlen`}
        </button>
      </section>
      <section className="card">
        <h2>Einstellungen</h2>
        <Settings state={state} act={act} />
      </section>
    </div>
  )
}

// ---------------- Spiel ----------------
function useHotkeys(handler) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const tag = e.target.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      ref.current(e, typing)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

function HostGame({ state, act, offsetRef }) {
  const phase = state.phase
  const givenRef = useRef(null)

  const primary = {
    'round-ready': () => act('startRound'),
    review: () => act('startVote'),
    vote: () => act('reveal'),
    tie: () => act('startVote'),
    elimination: () => act('continue'),
    'final-ready': () => act('startFinal'),
  }[phase]

  useHotkeys((e, typing) => {
    if (typing) return
    const k = e.key.toLowerCase()
    const asking = phase === 'round' || phase === 'final'
    if (asking && k === 'r') { e.preventDefault(); act('mark', { result: 'richtig' }) }
    else if (asking && k === 'f') {
      e.preventDefault()
      act('mark', { result: 'falsch', given: '' })
    }
    else if (asking && k === 'n') { e.preventDefault(); act('mark', { result: 'keine' }) }
    else if (asking && (k === ' ' || e.code === 'Space')) { e.preventDefault(); act('next') }
    else if (asking && k === 'p') { e.preventDefault(); act('pause') }
    else if (k === 'enter' && primary) { e.preventDefault(); primary() }
  })

  let main
  if (phase === 'round-ready') main = <ReadyPanel state={state} onStart={primary} />
  else if (phase === 'round' || phase === 'final') main = <AskPanel state={state} act={act} offsetRef={offsetRef} givenRef={givenRef} />
  else if (phase === 'review') main = <ReviewPanel state={state} act={act} />
  else if (phase === 'vote') main = <VotePanel state={state} act={act} />
  else if (phase === 'reveal') main = <div className="panel center"><div className="huge-emoji">🥁</div><h1>Trommelwirbel …</h1><p className="muted">Der Game Screen zeigt gleich das Ergebnis.</p></div>
  else if (phase === 'tie') main = <TiePanel state={state} act={act} />
  else if (phase === 'host-decide') main = <DecidePanel state={state} act={act} />
  else if (phase === 'elimination') main = <ElimPanel state={state} act={act} />
  else if (phase === 'final-ready') main = <FinalReadyPanel state={state} act={act} />
  else if (phase === 'winner') main = <WinnerPanel state={state} act={act} />

  return (
    <div className="host-game">
      <main className="host-main">{main}</main>
      <aside className="host-side">
        <h3>Spieler</h3>
        {state.players.map((p) => {
          const current = (state.round?.current?.playerId === p.id && phase === 'round') || (state.final?.current?.playerId === p.id && phase === 'final')
          return (
            <div key={p.id} className={'side-player' + (p.out ? ' out' : '') + (current ? ' current' : '')}>
              <div className="side-top">
                <span className="pname">{p.name}</span>
                {!p.connected && <span className="tag">offline</span>}
                <span className="muted small">{p.totalRight} ✓</span>
              </div>
              <div className="side-bottom">
                <Hearts lives={p.lives} max={state.startLives} size={20} />
                <span className="lives-ctrl">
                  <button className="icon-btn" onClick={() => act('lives', { playerId: p.id, delta: -1 })} title="Leben abziehen">−</button>
                  <button className="icon-btn" onClick={() => act('lives', { playerId: p.id, delta: 1 })} title="Bonusleben">+</button>
                </span>
              </div>
            </div>
          )
        })}
        <div className="side-foot muted small">Fragen gestellt: {state.usedCount}{state.poolExhausted && <div className="warn">⚠ Pool für diese Filter leer – Fragen wiederholen sich!</div>}</div>
      </aside>
    </div>
  )
}

function ReadyPanel({ state, onStart }) {
  const starter = state.players.find((p) => p.id === state.startPlayerId && !p.out)?.name
  return (
    <div className="panel center">
      <div className="muted">Runde {state.roundNo}</div>
      <h1>Bereit?</h1>
      <p>Es beginnt <b>{starter || 'der Nächste in der Reihe'}</b> · {formatTime(state.settings.roundSeconds * 1000)} Minuten</p>
      <button className="btn primary huge" onClick={onStart}>Runde starten <kbd>Enter</kbd></button>
    </div>
  )
}

function AskPanel({ state, act, offsetRef, givenRef }) {
  const isFinal = state.phase === 'final'
  const ctx = isFinal ? state.final : state.round
  const cur = ctx.current
  const q = state.currentQuestion
  const now = useServerNow(offsetRef, true, 200)
  const [given, setGiven] = useState('')
  useEffect(() => { setGiven(cur?.given || '') }, [q?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Nach [F] direkt ins Antwortfeld springen
  const lastResult = useRef(cur?.result)
  useEffect(() => {
    if (cur?.result === 'falsch' && lastResult.current !== 'falsch') givenRef.current?.focus()
    lastResult.current = cur?.result
  }, [cur?.result, q?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!cur || !q) return <div className="panel">…</div>

  const remaining = isFinal ? null : roundRemaining(state.round, now)
  const ans = !cur.result ? answerRemaining(cur, now) : null
  const matches = given && [q.a, ...q.alt].some((x) => normalizeAnswer(x) === normalizeAnswer(given))
  const saveGiven = () => act('given', { given })

  return (
    <div className="panel ask">
      <div className="ask-top">
        <div>
          <div className="muted">{isFinal ? (state.final.suddenDeath ? '☠ Sudden Death' : 'Finale') : ctx.timeUp ? '⏰ Zeit um – letzte Frage' : 'Frage an'}</div>
          <div className="ask-player">{playerName(state, cur.playerId)}</div>
        </div>
        {!isFinal && (
          <CountdownRing remaining={remaining} total={state.round.durationMs} size={130} stroke={12} paused={ctx.paused} label={ctx.timeUp ? '0:00' : undefined} sub={ctx.paused ? 'PAUSE' : null} />
        )}
        {isFinal && <FinalScore state={state} />}
      </div>
      <div className="ask-question">{q.q}</div>
      <div className="ask-answer">
        <span className="muted">Lösung:</span> <b>{q.a}</b>
        {q.alt.length > 0 && <span className="muted"> · auch ok: {q.alt.join(', ')}</span>}
      </div>
      <div className="ask-meta muted">{q.cat} · {['', 'leicht', 'mittel', 'schwer'][q.diff]}{ans !== null && <span className={'ask-timer' + (ans < 3000 ? ' hot' : '')}> · Antwortzeit {Math.ceil(ans / 1000)} s</span>}</div>

      <div className="ask-buttons">
        <button className={'btn big good' + (cur.result === 'richtig' ? ' active' : '')} onClick={() => act('mark', { result: 'richtig' })}><kbd>R</kbd> Richtig</button>
        <button
          className={'btn big bad' + (cur.result === 'falsch' ? ' active' : '')}
          onClick={() => act('mark', { result: 'falsch', given })}
        >
          <kbd>F</kbd> Falsch
        </button>
        <button className={'btn big' + (cur.result === 'keine' ? ' active' : '')} onClick={() => act('mark', { result: 'keine' })}><kbd>N</kbd> Keine Antwort</button>
        <button className="btn big primary" onClick={() => act('next')}><kbd>Leertaste</kbd> {ctx.timeUp && !isFinal ? 'Runde beenden' : 'Nächste Frage'}</button>
      </div>

      {cur.result === 'falsch' && (
        <div className="given-box">
          <label>Was wurde geantwortet? (für die Hall of Shame)</label>
          <input
            ref={givenRef}
            className="input"
            value={given}
            placeholder="Antwort eintippen, Enter speichert"
            onChange={(e) => setGiven(e.target.value)}
            onBlur={saveGiven}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); saveGiven(); e.currentTarget.blur() }
              if (e.key === 'Escape') e.currentTarget.blur()
            }}
          />
          {matches && <div className="warn">⚠ Das steht als akzeptierte Antwort in der Liste – doch richtig? Dann <kbd>R</kbd>.</div>}
        </div>
      )}
      <div className="ask-foot">
        <button className="btn small" onClick={() => act('pause')}><kbd>P</kbd> {ctx.paused ? 'Weiter' : 'Pause'}</button>
        {!isFinal && <button className="btn small ghost" onClick={() => window.confirm('Runde jetzt beenden?') && act('endRound')}>Runde sofort beenden</button>}
        <span className="muted small">Bewertung lässt sich bis zur nächsten Frage ändern.</span>
      </div>
      {!isFinal && state.round.log.length > 0 && <RoundLog state={state} />}
    </div>
  )
}

function RoundLog({ state }) {
  const log = [...state.round.log].reverse().slice(0, 6)
  return (
    <div className="round-log">
      {log.map((e, i) => (
        <div key={i} className={'log-row ' + e.result}>
          <span className="log-icon">{e.result === 'richtig' ? '✓' : e.result === 'falsch' ? '✗' : '–'}</span>
          <b>{playerName(state, e.playerId)}</b>
          <span className="muted">{e.q}</span>
          {e.given && <span className="log-given">„{e.given}“</span>}
        </div>
      ))}
    </div>
  )
}

function FinalScore({ state }) {
  const f = state.final
  return (
    <div className="final-mini">
      {f.players.map((id) => (
        <div key={id}><span>{playerName(state, id)}</span> <b>{f.scores[id]}</b><span className="muted"> / {f.log.filter((e) => e.playerId === id).length}</span></div>
      ))}
      <div className="muted small">je {f.perPlayer} Fragen{f.suddenDeath ? ' · Sudden Death' : ''}</div>
    </div>
  )
}

function ReviewPanel({ state, act }) {
  const review = state.review
  return (
    <div className="panel">
      <h1>Rückblick Runde {review?.no}</h1>
      <p className="muted">Der Game Screen zeigt jetzt die Hall of Shame. Lass alle kurz lachen, dann abstimmen.</p>
      <table className="table">
        <thead><tr><th>Spieler</th><th>✓</th><th>✗</th><th>Falsche Antworten</th></tr></thead>
        <tbody>
          {review?.stats.filter((s) => s.right + s.wrong > 0).map((s) => (
            <tr key={s.playerId}>
              <td><b>{playerName(state, s.playerId)}</b></td>
              <td className="good">{s.right}</td>
              <td className="bad">{s.wrong}</td>
              <td className="small">{s.shame.map((e) => (e.result === 'keine' ? '(keine)' : `„${e.given || '?'}“`)).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn primary huge" onClick={() => act('startVote')}>Abstimmung starten <kbd>Enter</kbd></button>
    </div>
  )
}

function VotePanel({ state, act }) {
  const v = state.vote
  const voters = state.players.filter((p) => v.eligible.includes(p.id))
  return (
    <div className="panel">
      <h1>{v.kind === 'runoff' ? 'Stichwahl' : 'Abstimmung'} läuft</h1>
      <p className="muted">
        Du siehst nur, <b>wer</b> schon abgestimmt hat. {state.settings.autoReveal ? 'Sobald alle drin sind, wird automatisch aufgelöst.' : 'Auflösen, wenn alle drin sind.'}
        {v.kind === 'runoff' && <> Zur Wahl: <b>{v.candidates.map((id) => playerName(state, id)).join(' oder ')}</b>.</>}
      </p>
      <div className="voter-grid">
        {voters.map((p) => (
          <div key={p.id} className={'voter' + (v.voted.includes(p.id) ? ' done' : '') + (p.connected ? '' : ' offline')}>
            <span>{v.voted.includes(p.id) ? '✓' : '…'}</span> {p.name}{p.out && ' 👻'}
          </div>
        ))}
      </div>
      <div className="vote-progress">{v.voted.length} von {v.eligible.length} abgestimmt</div>
      <button className="btn primary huge" onClick={() => act('reveal')} disabled={!v.voted.length}>Jetzt auflösen <kbd>Enter</kbd></button>
    </div>
  )
}

function TallyList({ state, tally, highlight = [] }) {
  if (!tally) return null
  return (
    <div className="tally-list">
      {Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([id, n]) => (
        <div key={id} className={highlight.includes(id) ? 'hot' : ''}><b>{playerName(state, id)}</b> <span>{n} {n === 1 ? 'Stimme' : 'Stimmen'}</span></div>
      ))}
    </div>
  )
}

function TiePanel({ state, act }) {
  const v = state.vote
  return (
    <div className="panel center">
      <h1>Gleichstand!</h1>
      <TallyList state={state} tally={v.tally} highlight={v.tied} />
      <p>Stichwahl nur zwischen <b>{v.tied.map((id) => playerName(state, id)).join(' und ')}</b>.</p>
      <button className="btn primary huge" onClick={() => act('startVote')}>Stichwahl starten <kbd>Enter</kbd></button>
    </div>
  )
}

function DecidePanel({ state, act }) {
  const v = state.vote
  return (
    <div className="panel center">
      <h1>Wieder Gleichstand – du entscheidest</h1>
      <TallyList state={state} tally={v.tally} highlight={v.tied} />
      <p className="muted">Wer verliert ein Leben?</p>
      <div className="decide-row">
        {v.tied.map((id) => (
          <button key={id} className="btn bad huge" onClick={() => act('decide', { playerId: id })}>{playerName(state, id)}</button>
        ))}
      </div>
    </div>
  )
}

function ElimPanel({ state, act }) {
  const e = state.elimination
  const alive = state.players.filter((p) => !p.out).length
  return (
    <div className="panel center">
      <div className="huge-emoji">{e.out ? '💀' : '💔'}</div>
      <h1>{playerName(state, e.playerId)} {e.out ? 'fliegt raus!' : `verliert ein Leben (noch ${e.livesAfter})`}</h1>
      <TallyList state={state} tally={e.tally} highlight={[e.playerId]} />
      <button className="btn primary huge" onClick={() => act('continue')}>
        {alive <= 1 ? 'Zur Siegerehrung' : alive === 2 ? 'Weiter zum Finale' : 'Nächste Runde'} <kbd>Enter</kbd>
      </button>
      <p className="muted small">Leben falsch? Links in der Liste mit − / + korrigieren.</p>
    </div>
  )
}

function FinalReadyPanel({ state, act }) {
  const f = state.final
  return (
    <div className="panel center">
      <div className="huge-emoji">🔥</div>
      <h1>Finale: {playerName(state, f.players[0])} vs. {playerName(state, f.players[1])}</h1>
      <p>Abwechselnd je {f.perPlayer} Fragen, wer mehr richtig hat, gewinnt. Gleichstand → Sudden Death.<br /><b>{playerName(state, f.players[0])}</b> beginnt (mehr richtige Antworten im Spiel).</p>
      <button className="btn primary huge" onClick={() => act('startFinal')}>Finale starten <kbd>Enter</kbd></button>
    </div>
  )
}

function WinnerPanel({ state, act }) {
  return (
    <div className="panel center">
      <div className="huge-emoji">👑</div>
      <h1>{playerName(state, state.winnerId)} gewinnt!</h1>
      <p className="muted">Konfetti läuft auf dem Game Screen.</p>
      <button className="btn primary huge" onClick={() => act('lobby')}>Neue Partie mit denselben Spielern</button>
    </div>
  )
}
