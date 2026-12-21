// Fragen-Speicher: Standardpool + eigene Änderungen aus dem Editor.
// Beim ersten Start wird data/fragen-standard.json nach data/fragen.json kopiert,
// alle Änderungen aus dem Editor landen in fragen.json ("Zurücksetzen" kopiert neu).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const CATEGORY_LABELS = {
  geografie: 'Geografie',
  geschichte: 'Geschichte',
  natur: 'Naturwissenschaft',
  sport: 'Sport',
  popkultur: 'Popkultur',
  essen: 'Essen & Trinken',
  sprache: 'Sprache',
  mathe: 'Mathe',
  stream: 'Stream-Klassiker',
}

export const DIFFICULTY_LABELS = { 1: 'leicht', 2: 'mittel', 3: 'schwer' }

const DIFF_WORDS = { leicht: 1, einfach: 1, mittel: 2, normal: 2, schwer: 3, schwierig: 3 }

function slug(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

// Kategorie aus Freitext ("Naturwissenschaft", "Essen & Trinken" …) auf einen Schlüssel bringen.
export function normalizeCategory(cat) {
  const s = slug(cat)
  if (!s) return 'sonstiges'
  for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
    if (s === key || s === slug(label)) return key
  }
  if (s.startsWith('natur') || s === 'wissenschaft') return 'natur'
  if (s.startsWith('essen') || s === 'trinken' || s === 'food') return 'essen'
  if (s.startsWith('pop') || s === 'film' || s === 'musik') return 'popkultur'
  if (s.startsWith('geo')) return 'geografie'
  return s
}

export function categoryLabel(key) {
  return CATEGORY_LABELS[key] || key.charAt(0).toUpperCase() + key.slice(1).replace(/-/g, ' ')
}

// Prüft und vereinheitlicht eine Frage. Wirft einen Fehler mit deutscher Meldung.
export function normalizeQuestion(raw, { keepId = true } = {}) {
  if (!raw || typeof raw !== 'object') throw new Error('Leerer Eintrag')
  const q = String(raw.q ?? raw.frage ?? raw.question ?? '').trim()
  const a = String(raw.a ?? raw.antwort ?? raw.loesung ?? raw.lösung ?? raw.answer ?? '').trim()
  if (!q) throw new Error('Frage fehlt')
  if (!a) throw new Error(`Lösung fehlt bei „${q.slice(0, 40)}“`)
  let alt = raw.alt ?? raw.alternativen ?? raw.alternatives ?? []
  if (typeof alt === 'string') alt = alt.split(/[|;]/)
  alt = [...new Set(alt.map((x) => String(x).trim()).filter(Boolean))].filter((x) => x !== a)
  const cat = normalizeCategory(raw.cat ?? raw.kategorie ?? raw.category)
  let diff = raw.diff ?? raw.schwierigkeit ?? raw.difficulty ?? 1
  if (typeof diff === 'string') diff = DIFF_WORDS[diff.trim().toLowerCase()] ?? parseInt(diff, 10)
  diff = Math.min(3, Math.max(1, Number.isFinite(diff) ? Math.round(diff) : 1))
  const id = keepId && raw.id ? String(raw.id) : 'q-' + crypto.randomBytes(4).toString('hex')
  return { id, q: q.slice(0, 300), a: a.slice(0, 120), alt: alt.slice(0, 10), cat, diff }
}

// ---------- CSV ----------
function parseCsvRows(text) {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || ''
  const delim = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ','
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else inQuotes = false
      } else field += c
    } else if (c === '"') inQuotes = true
    else if (c === delim) { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((x) => x.trim())) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((x) => x.trim())) rows.push(row)
  return rows
}

const HEADER_ALIASES = {
  q: ['frage', 'question', 'q'],
  a: ['antwort', 'loesung', 'lösung', 'answer', 'a'],
  alt: ['alternativen', 'alternative', 'alt', 'alternatives', 'akzeptiert'],
  cat: ['kategorie', 'category', 'cat'],
  diff: ['schwierigkeit', 'difficulty', 'diff', 'level'],
}

export function parseCsv(text) {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ''))
  if (!rows.length) return []
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const map = {}
  for (const [key, names] of Object.entries(HEADER_ALIASES)) {
    const idx = header.findIndex((h) => names.includes(h))
    if (idx >= 0) map[key] = idx
  }
  const hasHeader = map.q !== undefined && map.a !== undefined
  const order = hasHeader ? map : { q: 0, a: 1, alt: 2, cat: 3, diff: 4 }
  return rows.slice(hasHeader ? 1 : 0).map((r) => ({
    q: r[order.q], a: r[order.a],
    alt: order.alt !== undefined ? r[order.alt] : '',
    cat: order.cat !== undefined ? r[order.cat] : '',
    diff: order.diff !== undefined ? r[order.diff] : '',
  }))
}

export function toCsv(list) {
  const esc = (v) => {
    const s = String(v ?? '')
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const lines = ['frage;antwort;alternativen;kategorie;schwierigkeit']
  for (const q of list) lines.push([q.q, q.a, q.alt.join('|'), q.cat, q.diff].map(esc).join(';'))
  return lines.join('\n') + '\n'
}

// Antwortvergleich für den Hinweis beim Host ("zählt laut Liste als richtig").
export function normalizeAnswer(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/^(der|die|das|ein|eine|the)\s+/, '')
    .replace(/[^a-z0-9]/g, '')
}

export function matchesAnswer(question, given) {
  const g = normalizeAnswer(given)
  if (!g) return false
  return [question.a, ...question.alt].some((x) => normalizeAnswer(x) === g)
}

// ---------- Store ----------
export class QuestionStore {
  constructor(dir) {
    this.dir = dir
    this.standardFile = path.join(dir, 'fragen-standard.json')
    this.file = path.join(dir, 'fragen.json')
    this.load()
  }

  load() {
    if (!fs.existsSync(this.file)) fs.copyFileSync(this.standardFile, this.file)
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      this.list = (Array.isArray(data) ? data : data.fragen || []).map((q) => normalizeQuestion(q))
    } catch (err) {
      console.error('fragen.json ist kaputt, lade Standardpool:', err.message)
      fs.copyFileSync(this.standardFile, this.file)
      this.list = JSON.parse(fs.readFileSync(this.file, 'utf8')).map((q) => normalizeQuestion(q))
    }
    this.reindex()
  }

  reindex() {
    this.byId = new Map(this.list.map((q) => [q.id, q]))
  }

  save() {
    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(this.list, null, 1))
    fs.renameSync(tmp, this.file)
    this.reindex()
  }

  all() { return this.list }
  get(id) { return this.byId.get(id) }

  categories() {
    const counts = {}
    for (const q of this.list) counts[q.cat] = (counts[q.cat] || 0) + 1
    return Object.entries(counts)
      .map(([key, count]) => ({ key, label: categoryLabel(key), count }))
      .sort((x, y) => {
        const ix = Object.keys(CATEGORY_LABELS).indexOf(x.key)
        const iy = Object.keys(CATEGORY_LABELS).indexOf(y.key)
        return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) || x.label.localeCompare(y.label)
      })
  }

  upsert(raw) {
    const q = normalizeQuestion(raw, { keepId: Boolean(raw.id && this.byId.has(raw.id)) })
    const idx = this.list.findIndex((x) => x.id === q.id)
    if (idx >= 0) this.list[idx] = q
    else this.list.unshift(q)
    this.save()
    return q
  }

  remove(id) {
    const before = this.list.length
    this.list = this.list.filter((q) => q.id !== id)
    if (this.list.length !== before) this.save()
    return before !== this.list.length
  }

  // format: 'json' | 'csv', mode: 'add' | 'replace'
  import(text, format, mode = 'add') {
    let rawList
    if (format === 'json') {
      const data = JSON.parse(text)
      rawList = Array.isArray(data) ? data : data.fragen || data.questions || []
    } else {
      rawList = parseCsv(text)
    }
    const added = []
    const errors = []
    const known = new Set(mode === 'replace' ? [] : this.list.map((q) => normalizeAnswer(q.q)))
    let duplicates = 0
    rawList.forEach((raw, i) => {
      try {
        const q = normalizeQuestion(raw, { keepId: false })
        const key = normalizeAnswer(q.q)
        if (known.has(key)) { duplicates++; return }
        known.add(key)
        added.push(q)
      } catch (err) {
        errors.push(`Zeile ${i + 1}: ${err.message}`)
      }
    })
    if (mode === 'replace') {
      if (!added.length) throw new Error('Keine gültigen Fragen gefunden – Pool bleibt unverändert.')
      this.list = added
    } else {
      this.list = [...added, ...this.list]
    }
    this.save()
    return { added: added.length, duplicates, errors: errors.slice(0, 20), errorCount: errors.length, total: this.list.length }
  }

  reset() {
    fs.copyFileSync(this.standardFile, this.file)
    this.load()
  }
}
