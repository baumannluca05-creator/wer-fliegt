import React, { useEffect, useState } from 'react'

const ROUND_OPTIONS = [60, 90, 120, 150, 180, 240, 300]
const ANSWER_OPTIONS = [0, 5, 8, 10, 15, 20]
const DIFF = { 1: 'leicht', 2: 'mittel', 3: 'schwer' }

function Segmented({ value, options, onChange, disabled, format = (x) => x }) {
  return (
    <div className={'seg' + (disabled ? ' disabled' : '')}>
      {options.map((o) => (
        <button key={o} type="button" className={o === value ? 'on' : ''} onClick={() => !disabled && onChange(o)} disabled={disabled}>
          {format(o)}
        </button>
      ))}
    </div>
  )
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-ui" />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  )
}

export default function Settings({ state, act }) {
  const s = state.settings
  const lobby = state.phase === 'lobby'
  const set = (patch) => act('settings', { patch })
  const [cats, setCats] = useState([])
  useEffect(() => {
    fetch('/api/questions').then((r) => r.json()).then((d) => setCats(d.categories)).catch(() => {})
  }, [])
  const enabled = s.categories ?? cats.map((c) => c.key)
  const toggleCat = (key) => {
    const next = enabled.includes(key) ? enabled.filter((k) => k !== key) : [...enabled, key]
    if (!next.length) return
    set({ categories: next.length === cats.length ? null : next })
  }
  const toggleDiff = (d) => {
    const next = s.difficulties.includes(d) ? s.difficulties.filter((x) => x !== d) : [...s.difficulties, d]
    if (next.length) set({ difficulties: next })
  }

  return (
    <div className="settings">
      <div className="setting">
        <div className="setting-label">Startleben {!lobby && <small>(nur in der Lobby)</small>}</div>
        <Segmented value={s.startLives} options={[1, 2, 3, 4, 5]} onChange={(v) => set({ startLives: v })} disabled={!lobby} format={(v) => '♥'.repeat(v)} />
        {s.startLives === 1 && <small className="muted">Bei 1 Leben fliegt raus, wer gewählt wird.</small>}
      </div>
      <div className="setting">
        <div className="setting-label">Rundendauer</div>
        <Segmented value={s.roundSeconds} options={ROUND_OPTIONS} onChange={(v) => set({ roundSeconds: v })} format={(v) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`} />
      </div>
      <div className="setting">
        <div className="setting-label">Antwortzeit pro Frage</div>
        <Segmented value={s.answerSeconds} options={ANSWER_OPTIONS} onChange={(v) => set({ answerSeconds: v })} format={(v) => (v ? `${v} s` : 'aus')} />
      </div>
      <div className="setting">
        <div className="setting-label">Abstimmung</div>
        <Segmented value={s.voteMode} options={['anonym', 'offen']} onChange={(v) => set({ voteMode: v })} />
      </div>
      <div className="setting">
        <div className="setting-label">Finale: Fragen pro Person</div>
        <Segmented value={s.finalQuestions} options={[3, 5, 7, 10]} onChange={(v) => set({ finalQuestions: v })} disabled={state.phase === 'final'} />
      </div>
      <div className="setting toggles">
        <Toggle checked={s.autoReveal} onChange={(v) => set({ autoReveal: v })} label="Automatisch auflösen" hint="sobald alle abgestimmt haben" />
        <Toggle checked={s.ghostVoting} onChange={(v) => set({ ghostVoting: v })} label="Geister stimmen mit" hint="Ausgeschiedene dürfen weiter abstimmen" />
        <Toggle checked={s.showQuestionOnScreen} onChange={(v) => set({ showQuestionOnScreen: v })} label="Frage auf dem Game Screen zeigen" hint="ohne Lösung – gut für Stream-Zuschauer" />
      </div>
      <div className="setting">
        <div className="setting-label">Kategorien</div>
        <div className="chips">
          {cats.map((c) => (
            <button key={c.key} type="button" className={'chip toggle-chip' + (enabled.includes(c.key) ? ' on' : '')} onClick={() => toggleCat(c.key)}>
              {c.label} <small>{c.count}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="setting">
        <div className="setting-label">Schwierigkeit</div>
        <div className="chips">
          {[1, 2, 3].map((d) => (
            <button key={d} type="button" className={'chip toggle-chip' + (s.difficulties.includes(d) ? ' on' : '')} onClick={() => toggleDiff(d)}>
              {DIFF[d]}
            </button>
          ))}
        </div>
      </div>
      <a className="btn small ghost" href="/editor" target="_blank" rel="noreferrer">Fragen bearbeiten / importieren ↗</a>
    </div>
  )
}
