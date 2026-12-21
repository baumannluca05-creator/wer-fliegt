// Wandelt fragen-quelle.txt in fragen-standard.json um.
// Aufruf: node server/data/build-fragen.js
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeQuestion, normalizeAnswer } from '../questions.js'

const dir = path.dirname(fileURLToPath(import.meta.url))
const src = fs.readFileSync(path.join(dir, 'fragen-quelle.txt'), 'utf8')

const PREFIX = { stream: 'str', geografie: 'geo', geschichte: 'ges', natur: 'nat', sport: 'spo', popkultur: 'pop', essen: 'ess', sprache: 'spr', mathe: 'mat' }
const out = []
const seen = new Set()
let cat = null
const counters = {}

src.split(/\r?\n/).forEach((line, i) => {
  const l = line.trim()
  if (!l || (l.startsWith('#') && !l.startsWith('##'))) return
  if (l.startsWith('##')) {
    cat = l.slice(2).trim()
    return
  }
  const [diff, q, a, alt = ''] = l.split('|')
  if (!cat || !q || !a) throw new Error(`Zeile ${i + 1} kaputt: ${l}`)
  const key = normalizeAnswer(q)
  if (seen.has(key)) throw new Error(`Doppelte Frage in Zeile ${i + 1}: ${q}`)
  seen.add(key)
  counters[cat] = (counters[cat] || 0) + 1
  const id = `${PREFIX[cat] || cat}-${String(counters[cat]).padStart(3, '0')}`
  out.push(normalizeQuestion({ id, q, a, alt: alt.split(';'), cat, diff: Number(diff) }))
})

fs.writeFileSync(path.join(dir, 'fragen-standard.json'), JSON.stringify(out, null, 1) + '\n')
const byDiff = [1, 2, 3].map((d) => out.filter((q) => q.diff === d).length)
console.log(`${out.length} Fragen geschrieben.`, counters, `leicht/mittel/schwer: ${byDiff.join('/')}`)
