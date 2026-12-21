import React, { useEffect, useRef, useState } from 'react'
import { useGameSocket, useServerNow, roundRemaining, answerRemaining, publicBase, qrUrl, playerName } from '../socket.js'
import { playFx, sfx, unlockAudio, audioReady, audioContext } from '../sound.js'
import Stage from '../components/Stage.jsx'
import Logo from '../components/Logo.jsx'
import Hearts from '../components/Hearts.jsx'
import CountdownRing from '../components/CountdownRing.jsx'
import Confetti from '../components/Confetti.jsx'

const params = new URLSearchParams(window.location.search)
const OBS = params.has('obs')

export default function Screen({ code: initialCode }) {
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState('')
  const codeRef = useRef(code)
  codeRef.current = code
  const { state, connected, emit, offsetRef } = useGameSocket((socket) => {
    if (!codeRef.current) return
    socket.emit('screen:watch', { code: codeRef.current }, (res) => setError(res?.ok ? '' : res?.error || 'Fehler'))
  })

  useEffect(() => {
    if (code && connected) emit('screen:watch', { code }).then((res) => setError(res?.ok ? '' : res.error))
  }, [code, connected]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!code || error) return <ScreenCodeForm error={error} onSubmit={(c) => { setError(''); setCode(c); window.history.replaceState(null, '', '/screen/' + c) }} />
  if (!state || state.role !== 'screen') return <Stage><div className="center-msg">Verbinde mit Raum {code} …</div></Stage>
  return <ScreenView state={state} offsetRef={offsetRef} connected={connected} />
}

function ScreenCodeForm({ onSubmit, error }) {
  const [v, setV] = useState('')
  return (
    <div className="page-center">
      <Logo size={56} />
      <form className="card form-card" onSubmit={(e) => { e.preventDefault(); if (/^\d{4}$/.test(v)) onSubmit(v) }}>
        <h2>Game Screen verbinden</h2>
        <input className="input big-code" inputMode="numeric" maxLength={4} placeholder="Raumcode" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} autoFocus />
        {error && <div className="error">{error}</div>}
        <button className="btn primary" disabled={v.length !== 4}>Verbinden</button>
      </form>
    </div>
  )
}

function useSounds(state, offsetRef) {
  const lastFx = useRef(undefined)
  // Effekte: nur neue abspielen (nicht den, der beim Verbinden schon da war)
  useEffect(() => {
    const fx = state.fx
    if (lastFx.current === undefined) {
      lastFx.current = fx?.id ?? 0
      return
    }
    if (fx && fx.id !== lastFx.current) {
      lastFx.current = fx.id
      if (!fx.silent) playFx(fx.type)
    }
  }, [state.fx])

  // Ticken in den letzten 10 Sekunden der Runde bzw. der Antwortzeit
  const active = state.phase === 'round' || state.phase === 'final'
  const now = useServerNow(offsetRef, active, 100)
  const lastSec = useRef(null)
  useEffect(() => {
    if (!active) return
    let rem = null
    if (state.phase === 'round' && state.round && !state.round.paused && !state.round.timeUp) rem = roundRemaining(state.round, now)
    const ctx = state.phase === 'round' ? state.round?.current : state.final?.current
    const ans = ctx && !ctx.result ? answerRemaining(ctx, now) : null
    if (ans !== null && ans > 0 && ans <= 3000 && !(state.round?.paused || state.final?.paused)) rem = ans
    if (rem === null || rem <= 0 || rem > 10_000) {
      lastSec.current = null
      return
    }
    const sec = Math.ceil(rem / 1000)
    if (sec !== lastSec.current) {
      lastSec.current = sec
      sfx.tick(sec <= 3)
    }
  }, [now, active, state])
  return now
}

function ScreenView({ state, offsetRef, connected }) {
  const now = useSounds(state, offsetRef)
  const [needsAudio, setNeedsAudio] = useState(false)
  useEffect(() => {
    audioContext()
    unlockAudio()
    const t = setTimeout(() => setNeedsAudio(!audioReady()), 800)
    return () => clearTimeout(t)
  }, [])

  const phase = state.phase
  let body
  if (phase === 'lobby') body = <LobbyScreen state={state} />
  else if (phase === 'round-ready') body = <RoundReady state={state} />
  else if (phase === 'round') body = <RoundScreen state={state} now={now} />
  else if (phase === 'review') body = <ReviewScreen state={state} />
  else if (phase === 'vote') body = state.vote?.kind === 'runoff' ? <RunoffScreen state={state} /> : <ReviewScreen state={state} voting />
  else if (phase === 'reveal') body = <RevealScreen state={state} now={now} />
  else if (phase === 'tie' || phase === 'host-decide') body = <TieScreen state={state} />
  else if (phase === 'elimination') body = <EliminationScreen state={state} />
  else if (phase === 'final-ready') body = <FinalReady state={state} />
  else if (phase === 'final') body = <FinalScreen state={state} now={now} />
  else if (phase === 'winner') body = <WinnerScreen state={state} />

  return (
    <Stage className={'phase-' + phase}>
      <div className="spotlight" />
      {body}
      {!connected && <div className="screen-offline">Verbindung weg – verbinde neu …</div>}
      {needsAudio && !OBS && (
        <button className="audio-unlock" onClick={() => unlockAudio().then(() => setNeedsAudio(!audioReady()))}>
          🔊 Klicken, um Sound zu aktivieren
        </button>
      )}
    </Stage>
  )
}

// ---------------- Lobby ----------------
function LobbyScreen({ state }) {
  const [base, setBase] = useState('')
  useEffect(() => { publicBase().then(setBase) }, [])
  const joinUrl = base ? `${base}/join/${state.code}` : ''
  return (
    <div className="s-lobby">
      <div className="s-lobby-left">
        <Logo size={150} />
        <p className="s-tagline">Das Quiz, bei dem nicht der Schlechteste fliegt –<br />sondern der mit der dümmsten Antwort.</p>
        <div className="s-join">
          {joinUrl && <img className="s-qr" src={qrUrl(joinUrl)} alt="QR-Code zum Beitreten" />}
          <div>
            <div className="s-join-label">Handy scannen oder öffnen:</div>
            <div className="s-join-url">{base.replace(/^https?:\/\//, '')}</div>
            <div className="s-join-label">Raumcode</div>
            <div className="s-code">{state.code}</div>
          </div>
        </div>
      </div>
      <div className="s-lobby-right">
        <div className="s-section-title">Dabei ({state.players.length}/10)</div>
        <div className="s-lobby-players">
          {state.players.map((p) => (
            <div key={p.id} className={'s-lobby-player pop-in' + (p.connected ? '' : ' offline')}>
              <span>{p.name}</span>
              <Hearts lives={state.startLives} size={26} />
            </div>
          ))}
          {state.players.length < 3 && <div className="s-lobby-wait">Mindestens 3 Spieler …</div>}
        </div>
      </div>
    </div>
  )
}

// ---------------- Spielerleiste ----------------
function PlayerStrip({ state, currentId, flash }) {
  return (
    <div className="strip">
      {state.players.map((p) => (
        <div key={p.id} className={'strip-card' + (p.out ? ' out' : '') + (p.id === currentId ? ' current' : '') + (p.id === currentId && flash ? ' flash-' + flash : '')}>
          <div className="strip-name">{p.name}</div>
          <Hearts lives={p.lives} max={state.startLives} size={30} />
          {!p.connected && !p.out && <div className="strip-offline">offline</div>}
        </div>
      ))}
    </div>
  )
}

function RoundReady({ state }) {
  const starter = playerName(state, nextStarter(state))
  return (
    <div className="s-center-stack">
      <div className="s-kicker">Gleich geht's los</div>
      <div className="s-mega">Runde {state.roundNo}</div>
      <div className="s-sub">Es beginnt: <b className="accent">{starter}</b></div>
      <div className="s-bottom"><PlayerStrip state={state} currentId={nextStarter(state)} /></div>
    </div>
  )
}

function nextStarter(state) {
  const p = state.players.find((x) => x.id === state.startPlayerId)
  if (p && !p.out) return p.id
  const n = state.players.length
  const idx = state.players.findIndex((x) => x.id === state.startPlayerId)
  for (let s = 1; s <= n; s++) {
    const q = state.players[(idx + s) % n]
    if (!q.out) return q.id
  }
  return null
}

// ---------------- Runde ----------------
function RoundScreen({ state, now }) {
  const r = state.round
  const cur = r.current
  const remaining = roundRemaining(r, now)
  const ans = cur && !cur.result ? answerRemaining(cur, now) : null
  const result = cur?.result
  return (
    <div className="s-round">
      <div className="s-topbar">
        <Logo size={48} />
        <div className="s-round-label">Runde {r.no}</div>
      </div>
      <div className="s-round-main">
        <div className="s-round-ring">
          <CountdownRing
            remaining={remaining}
            total={r.durationMs}
            size={500}
            paused={r.paused}
            label={r.timeUp ? '0:00' : undefined}
            sub={r.paused ? 'PAUSE' : r.timeUp ? 'Letzte Frage!' : `${r.asked} ${r.asked === 1 ? 'Frage' : 'Fragen'}`}
          />
        </div>
        <div className="s-turn">
          <div className="s-kicker">{r.timeUp ? 'Zeit ist um – letzte Frage an' : 'Dran ist'}</div>
          <div key={cur?.playerId} className="s-turn-name slide-in">{playerName(state, cur?.playerId)}</div>
          {state.settings.showQuestionOnScreen && cur?.question && <div className="s-question">{cur.question}</div>}
          <div className="s-turn-status">
            {result === 'richtig' && <div className="verdict good pop-in">✓ Richtig</div>}
            {result === 'falsch' && <div className="verdict bad pop-in">✗ Falsch</div>}
            {result === 'keine' && <div className="verdict meh pop-in">⌛ Keine Antwort</div>}
            {!result && ans !== null && (
              <div className="answer-bar">
                <div className="answer-bar-fill" style={{ width: `${(ans / (state.settings.answerSeconds * 1000)) * 100}%` }} />
                <span>{Math.ceil(ans / 1000)} s</span>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="s-bottom"><PlayerStrip state={state} currentId={cur?.playerId} flash={result === 'richtig' ? 'good' : result === 'falsch' ? 'bad' : null} /></div>
    </div>
  )
}

// ---------------- Rückblick / Hall of Shame ----------------
function ReviewScreen({ state, voting = false }) {
  const review = state.review
  const vote = state.vote
  if (!review) return null
  const shown = review.stats.filter((s) => {
    const p = state.players.find((x) => x.id === s.playerId)
    return p && (!p.out || s.right + s.wrong > 0)
  })
  const cols = shown.length <= 4 ? shown.length : shown.length <= 6 ? 3 : 5
  return (
    <div className="s-review">
      <div className="s-topbar">
        <Logo size={48} />
        {voting ? (
          <div className="s-vote-banner pulse">
            Wer war am dümmsten? <b>Jetzt auf dem Handy abstimmen!</b>
            <span className="s-vote-count">{vote.voted.length}/{vote.eligible.length}</span>
          </div>
        ) : (
          <div className="s-round-label">Rückblick Runde {review.no} · <span className="accent">Hall of Shame</span></div>
        )}
      </div>
      <div className={'s-review-grid' + (shown.length <= 5 ? ' one-row' : '')} style={{ gridTemplateColumns: `repeat(${Math.max(cols, 1)}, 1fr)` }}>
        {shown.map((s) => {
          const p = state.players.find((x) => x.id === s.playerId)
          const hasVoted = voting && vote.voted.includes(s.playerId)
          const max = shown.length > 6 ? 4 : 6
          return (
            <div key={s.playerId} className={'review-card' + (p.out ? ' out' : '')}>
              <div className="review-head">
                <div className="review-name">{p.name}</div>
                <Hearts lives={p.lives} max={state.startLives} size={24} />
              </div>
              <div className="review-score">
                <span className="good">✓ {s.right}</span>
                <span className="bad">✗ {s.wrong}</span>
              </div>
              <ul className="shame-list">
                {s.shame.slice(0, max).map((e, i) => (
                  <li key={i}>
                    <div className="shame-given">{e.result === 'keine' ? <i>– keine Antwort –</i> : e.given ? `„${e.given}“` : <i>(falsch)</i>}</div>
                    <div className="shame-q">{e.q} <span className="shame-a">→ {e.a}</span></div>
                  </li>
                ))}
                {s.shame.length > max && <li className="shame-more">+ {s.shame.length - max} weitere</li>}
                {!s.shame.length && <li className="shame-clean">Weiße Weste ✨</li>}
              </ul>
              {voting && <div className={'voted-chip' + (hasVoted ? ' yes' : '')}>{hasVoted ? '✓ hat abgestimmt' : 'stimmt ab …'}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function RunoffScreen({ state }) {
  const v = state.vote
  return (
    <div className="s-center-stack">
      <div className="s-kicker">Gleichstand!</div>
      <div className="s-mega">Stichwahl</div>
      <div className="s-runoff">
        {v.candidates.map((id, i) => (
          <React.Fragment key={id}>
            {i > 0 && <span className="s-vs">vs</span>}
            <span className="s-runoff-name">{playerName(state, id)}</span>
          </React.Fragment>
        ))}
      </div>
      <div className="s-sub">Jetzt auf dem Handy abstimmen · <b>{v.voted.length}/{v.eligible.length}</b></div>
    </div>
  )
}

function RevealScreen({ state, now }) {
  const left = Math.max(0, (state.revealEndsAt || now) - now)
  return (
    <div className="s-center-stack reveal">
      <div className="s-kicker">Die Stimmen werden ausgezählt</div>
      <div className="s-mega drum">Wer fliegt?</div>
      <div className="reveal-bar"><div style={{ width: `${100 - (left / 3800) * 100}%` }} /></div>
    </div>
  )
}

function TallyBars({ state, tally, votes, highlight = [] }) {
  if (!tally) return null
  const entries = Object.entries(tally).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...entries.map(([, n]) => n))
  return (
    <div className="tally">
      {entries.map(([id, n]) => (
        <div key={id} className={'tally-row' + (highlight.includes(id) ? ' hot' : '')}>
          <div className="tally-name">{playerName(state, id)}</div>
          <div className="tally-bar"><div style={{ width: `${(n / max) * 100}%` }} /><span>{n}</span></div>
          {votes && (
            <div className="tally-voters">
              {Object.entries(votes).filter(([, t]) => t === id).map(([v]) => playerName(state, v)).join(', ')}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function TieScreen({ state }) {
  const v = state.vote
  const decide = state.phase === 'host-decide'
  return (
    <div className="s-center-stack">
      <div className="s-kicker">{decide ? 'Schon wieder gleich!' : 'Patt!'}</div>
      <div className="s-mega">{decide ? 'Der Quizmaster entscheidet' : 'Gleichstand'}</div>
      <div className="s-sub">{v.tied?.map((id) => playerName(state, id)).join(' · ')}</div>
      <TallyBars state={state} tally={v.tally} votes={v.votes} highlight={v.tied || []} />
    </div>
  )
}

function EliminationScreen({ state }) {
  const e = state.elimination
  const p = state.players.find((x) => x.id === e.playerId)
  return (
    <div className={'s-elim' + (e.out ? ' is-out' : '')}>
      <div className="s-elim-main">
        <div className="s-kicker">{e.decidedByHost ? 'Entscheidung des Quizmasters' : e.kind === 'runoff' ? 'Stichwahl entschieden' : 'Die Gruppe hat entschieden'}</div>
        <div className="s-elim-name">{p?.name}</div>
        <div className="s-elim-hearts">
          <Hearts lives={e.livesAfter} max={state.startLives} size={110} breakIndex={e.livesAfter} />
        </div>
        <div className={'s-elim-verdict' + (e.out ? ' out' : '')}>{e.out ? 'FLIEGT RAUS!' : e.livesAfter === 1 ? 'Nur noch ein Leben!' : 'Verliert ein Leben'}</div>
      </div>
      {!e.decidedByHost && (
        <div className="s-elim-side">
          <div className="s-section-title">Stimmen</div>
          <TallyBars state={state} tally={e.tally} votes={e.votes} highlight={[e.playerId]} />
        </div>
      )}
    </div>
  )
}

// ---------------- Finale ----------------
function FinalReady({ state }) {
  const alive = state.players.filter((p) => !p.out)
  return (
    <div className="s-center-stack">
      <div className="s-kicker">Nur noch zwei</div>
      <div className="s-mega gold">Finale</div>
      <div className="s-runoff">
        <span className="s-runoff-name">{alive[0]?.name}</span>
        <span className="s-vs">vs</span>
        <span className="s-runoff-name">{alive[1]?.name}</span>
      </div>
      <div className="s-sub">Kopf an Kopf · je {state.settings.finalQuestions} Fragen · bei Gleichstand Sudden Death</div>
    </div>
  )
}

function FinalScreen({ state, now }) {
  const f = state.final
  const cur = f.current
  const ans = cur && !cur.result ? answerRemaining(cur, now) : null
  return (
    <div className="s-final">
      <div className="s-topbar">
        <Logo size={48} />
        <div className={'s-round-label' + (f.suddenDeath ? ' sudden' : '')}>{f.suddenDeath ? '☠ Sudden Death' : 'Finale'}</div>
      </div>
      <div className="s-final-cols">
        {f.players.map((id, idx) => {
          const mine = f.log.filter((e) => e.playerId === id)
          const isCur = cur?.playerId === id
          const slots = Math.max(f.perPlayer, mine.length + (isCur ? 1 : 0))
          return (
            <div key={id} className={'final-col' + (isCur ? ' current' : '')}>
              <div className="final-name">{playerName(state, id)}</div>
              <div className="final-score">{f.scores[id]}</div>
              <div className="final-dots">
                {Array.from({ length: slots }, (_, i) => {
                  const e = mine[i]
                  const live = !e && isCur && i === mine.length
                  const cls = e ? (e.result === 'richtig' ? 'good' : 'bad') : live ? (cur.result === 'richtig' ? 'good' : cur.result ? 'bad' : 'live') : ''
                  return <span key={i} className={'dot ' + cls + (i >= f.perPlayer ? ' sd' : '')} />
                })}
              </div>
              <div className="final-status">
              {isCur && (
                <>
                  {cur.result === 'richtig' && <div className="verdict good pop-in">✓ Richtig</div>}
                  {cur.result === 'falsch' && <div className="verdict bad pop-in">✗ Falsch</div>}
                  {cur.result === 'keine' && <div className="verdict meh pop-in">⌛ Keine Antwort</div>}
                  {!cur.result && <div className="final-turn">ist dran {ans !== null && <b>{Math.ceil(ans / 1000)} s</b>}</div>}
                </>
              )}
              </div>
              {idx === 0 && <div className="final-vs">VS</div>}
            </div>
          )
        })}
      </div>
      {state.settings.showQuestionOnScreen && cur?.question && <div className="s-question final-q">{cur.question}</div>}
    </div>
  )
}

function WinnerScreen({ state }) {
  const winner = state.players.find((p) => p.id === state.winnerId)
  const ranking = state.totals ? [...state.totals].sort((a, b) => b.right - a.right) : []
  return (
    <div className="s-center-stack winner">
      <Confetti />
      <div className="crown">👑</div>
      <div className="s-kicker">Und der klügste Kopf heute ist …</div>
      <div className="s-mega gold winner-name">{winner?.name ?? 'Niemand'}</div>
      <div className="s-sub">Hat alle anderen fliegen sehen.</div>
      {ranking.length > 0 && (
        <div className="winner-stats">
          {ranking.map((t) => (
            <span key={t.playerId}>{playerName(state, t.playerId)} <b>{t.right} ✓</b></span>
          ))}
        </div>
      )}
    </div>
  )
}
