import React, { useEffect, useMemo, useState } from 'react'
import Logo from '../components/Logo.jsx'

const DIFF = { 1: 'leicht', 2: 'mittel', 3: 'schwer' }
const EMPTY = { q: '', a: '', alt: '', cat: 'geografie', diff: 1 }

function headers() {
  const pw = sessionStorage.getItem('wf-editor-pw')
  return { 'Content-Type': 'application/json', ...(pw ? { 'x-editor-password': pw } : {}) }
}

async function api(path, options = {}) {
  let res = await fetch(path, { ...options, headers: headers() })
  if (res.status === 401) {
    const pw = window.prompt('Passwort für den Fragen-Editor:')
    if (pw === null) throw new Error('Abgebrochen')
    sessionStorage.setItem('wf-editor-pw', pw)
    res = await fetch(path, { ...options, headers: headers() })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Fehler')
  return data
}

export default function Editor() {
  const [data, setData] = useState(null)
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState('')
  const [diff, setDiff] = useState('')
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState('')
  const [showImport, setShowImport] = useState(false)
  const [limit, setLimit] = useState(100)

  const load = () => api('/api/questions').then(setData).catch((e) => setMsg(e.message))
  useEffect(() => { load() }, [])

  const filtered = useMemo(() => {
    if (!data) return []
    const s = search.trim().toLowerCase()
    return data.questions.filter(
      (q) =>
        (!cat || q.cat === cat) &&
        (!diff || q.diff === Number(diff)) &&
        (!s || q.q.toLowerCase().includes(s) || q.a.toLowerCase().includes(s) || q.alt.some((x) => x.toLowerCase().includes(s))),
    )
  }, [data, search, cat, diff])

  const save = async (e) => {
    e.preventDefault()
    try {
      await api('/api/questions', { method: 'POST', body: JSON.stringify({ ...form, alt: String(form.alt).split(/[|;]/) }) })
      setMsg(form.id ? 'Frage gespeichert.' : 'Frage hinzugefügt.')
      setForm(null)
      load()
    } catch (err) {
      setMsg(err.message)
    }
  }

  const remove = async (q) => {
    if (!window.confirm(`Frage löschen?\n\n${q.q}`)) return
    try {
      await api('/api/questions/' + q.id, { method: 'DELETE' })
      load()
    } catch (err) {
      setMsg(err.message)
    }
  }

  const reset = async () => {
    if (!window.confirm('Alle Änderungen verwerfen und den Standardpool wiederherstellen?')) return
    try {
      const r = await api('/api/questions/reset', { method: 'POST' })
      setMsg(`Standardpool wiederhergestellt (${r.total} Fragen).`)
      load()
    } catch (err) {
      setMsg(err.message)
    }
  }

  const catLabel = (key) => data?.categories.find((c) => c.key === key)?.label || key

  return (
    <div className="editor">
      <header className="host-bar">
        <Logo size={30} />
        <div className="host-phase">Fragen-Editor · {data ? data.questions.length : '…'} Fragen</div>
        <div className="host-bar-actions">
          <button className="btn small primary" onClick={() => setForm({ ...EMPTY })}>+ Neue Frage</button>
          <button className="btn small" onClick={() => setShowImport((v) => !v)}>Import</button>
          <a className="btn small" href="/api/questions/export?format=csv">Export CSV</a>
          <a className="btn small" href="/api/questions/export?format=json">Export JSON</a>
          <button className="btn small ghost" onClick={reset}>Standard wiederherstellen</button>
          <a className="btn small ghost" href="/host">← Zum Host</a>
        </div>
      </header>
      {msg && <div className="toast" onClick={() => setMsg('')}>{msg}</div>}
      {showImport && <ImportBox onDone={(text) => { setMsg(text); load() }} />}
      {form && (
        <form className="card editor-form" onSubmit={save}>
          <h2>{form.id ? 'Frage bearbeiten' : 'Neue Frage'}</h2>
          <label>Frage<textarea className="input" rows={2} value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} required autoFocus /></label>
          <div className="row">
            <label>Lösung<input className="input" value={form.a} onChange={(e) => setForm({ ...form, a: e.target.value })} required /></label>
            <label>Akzeptierte Alternativen <small>(mit ; trennen)</small><input className="input" value={form.alt} onChange={(e) => setForm({ ...form, alt: e.target.value })} /></label>
          </div>
          <div className="row">
            <label>Kategorie
              <input className="input" list="cats" value={form.cat} onChange={(e) => setForm({ ...form, cat: e.target.value })} required />
              <datalist id="cats">{data?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</datalist>
            </label>
            <label>Schwierigkeit
              <select className="input" value={form.diff} onChange={(e) => setForm({ ...form, diff: Number(e.target.value) })}>
                {[1, 2, 3].map((d) => <option key={d} value={d}>{DIFF[d]}</option>)}
              </select>
            </label>
          </div>
          <div className="row end">
            <button type="button" className="btn ghost" onClick={() => setForm(null)}>Abbrechen</button>
            <button className="btn primary">Speichern</button>
          </div>
        </form>
      )}
      <div className="editor-filters">
        <input className="input" placeholder="Suchen in Frage, Lösung, Alternativen …" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(100) }} />
        <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Alle Kategorien</option>
          {data?.categories.map((c) => <option key={c.key} value={c.key}>{c.label} ({c.count})</option>)}
        </select>
        <select className="input" value={diff} onChange={(e) => setDiff(e.target.value)}>
          <option value="">Alle Schwierigkeiten</option>
          {[1, 2, 3].map((d) => <option key={d} value={d}>{DIFF[d]}</option>)}
        </select>
        <span className="muted">{filtered.length} Treffer</span>
      </div>
      <table className="table editor-table">
        <thead><tr><th>Frage</th><th>Lösung</th><th>Alternativen</th><th>Kategorie</th><th>Stufe</th><th /></tr></thead>
        <tbody>
          {filtered.slice(0, limit).map((q) => (
            <tr key={q.id}>
              <td>{q.q}</td>
              <td><b>{q.a}</b></td>
              <td className="muted small">{q.alt.join(', ')}</td>
              <td>{catLabel(q.cat)}</td>
              <td>{DIFF[q.diff]}</td>
              <td className="nowrap">
                <button className="icon-btn" title="bearbeiten" onClick={() => { setForm({ ...q, alt: q.alt.join('; ') }); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>✎</button>
                <button className="icon-btn danger" title="löschen" onClick={() => remove(q)}>✕</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {filtered.length > limit && <button className="btn ghost" onClick={() => setLimit(limit + 200)}>Mehr anzeigen ({filtered.length - limit} weitere)</button>}
    </div>
  )
}

function ImportBox({ onDone }) {
  const [text, setText] = useState('')
  const [format, setFormat] = useState('csv')
  const [mode, setMode] = useState('add')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setText(await file.text())
    setFormat(file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv')
  }

  const run = async () => {
    if (mode === 'replace' && !window.confirm('Wirklich den kompletten Pool ersetzen?')) return
    setBusy(true)
    try {
      const r = await api('/api/questions/import', { method: 'POST', body: JSON.stringify({ text, format, mode }) })
      setResult(r)
      onDone(`${r.added} Fragen importiert${r.duplicates ? `, ${r.duplicates} doppelte übersprungen` : ''}${r.errorCount ? `, ${r.errorCount} fehlerhaft` : ''}.`)
    } catch (err) {
      setResult({ error: err.message })
    }
    setBusy(false)
  }

  return (
    <div className="card import-box">
      <h2>Fragen importieren</h2>
      <p className="muted">
        <b>CSV</b> (Trennzeichen ; oder ,): <code>frage;antwort;alternativen;kategorie;schwierigkeit</code> – Alternativen mit <code>|</code> trennen, Schwierigkeit 1–3 oder leicht/mittel/schwer.<br />
        <b>JSON</b>: Liste von Objekten <code>{'{ "q": "…", "a": "…", "alt": ["…"], "cat": "sport", "diff": 1 }'}</code> (auch frage/antwort/kategorie/schwierigkeit).
      </p>
      <div className="row">
        <input type="file" accept=".csv,.json,.txt" onChange={onFile} />
        <select className="input" value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="csv">CSV</option>
          <option value="json">JSON</option>
        </select>
        <select className="input" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="add">Zum Pool hinzufügen</option>
          <option value="replace">Pool komplett ersetzen</option>
        </select>
      </div>
      <textarea className="input mono" rows={6} placeholder="…oder hier einfügen" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn primary" onClick={run} disabled={!text.trim() || busy}>{busy ? 'Importiere …' : 'Importieren'}</button>
      {result?.error && <div className="error">{result.error}</div>}
      {result?.errors?.length > 0 && (
        <ul className="error small">{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
      )}
    </div>
  )
}
