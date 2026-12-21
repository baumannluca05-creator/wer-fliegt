import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game, REVEAL_MS } from '../server/game.js'
import { parseCsv, normalizeQuestion, matchesAnswer } from '../server/questions.js'

// Künstliche Uhr + Timer, damit Tests nicht warten müssen.
function fakeTimers() {
  let now = 1_000_000
  let seq = 0
  const pending = new Map()
  return {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = ++seq
      pending.set(id, { fn, at: now + ms })
      return id
    },
    clearTimeout: (id) => pending.delete(id),
    advance(ms) {
      const target = now + ms
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        pending.delete(due[0])
        now = due[1].at
        due[1].fn()
      }
      now = target
    },
  }
}

function makeQuestions(n = 50) {
  const list = Array.from({ length: n }, (_, i) => ({ id: 'q' + i, q: 'Frage ' + i, a: 'A' + i, alt: [], cat: i % 2 ? 'mathe' : 'sport', diff: 1 }))
  return {
    pick: (filter, used) => {
      const pool = list.filter((q) => !used.has(q.id) && (!filter.categories || filter.categories.includes(q.cat)))
      return pool[0] || null
    },
  }
}

function setup(names = ['Anna', 'Ben', 'Cem', 'Dana'], settings = {}) {
  const timers = fakeTimers()
  const g = new Game({ code: '1234', questions: makeQuestions(), timers })
  g.updateSettings(settings)
  const players = names.map((n) => g.join(n).player)
  return { g, timers, players }
}

function playRound(g, results) {
  assert.equal(g.startRound().ok, true)
  for (const r of results) {
    g.mark(r, r === 'falsch' ? 'Quatsch' : '')
    g.next()
  }
  g.endRoundNow()
}

test('Lobby: Namen, Limits, Start', () => {
  const { g } = setup(['Anna', 'Ben'])
  assert.equal(g.join('anna').ok, false, 'doppelter Name')
  assert.equal(g.join('   ').ok, false, 'leerer Name')
  assert.equal(g.start().ok, false, 'zu wenige Spieler')
  g.join('Cem')
  for (let i = 0; i < 7; i++) g.join('X' + i)
  assert.equal(g.players.length, 10)
  assert.equal(g.join('Elf').ok, false, 'max 10')
  assert.equal(g.start().ok, true)
  assert.equal(g.phase, 'round-ready')
  assert.equal(g.join('Spät').ok, false, 'kein Beitritt nach Start')
})

test('Runde: reihum, keine doppelten Fragen, Zeitablauf lässt aktuelle Frage zu Ende spielen', () => {
  const { g, timers, players } = setup(['Anna', 'Ben', 'Cem'], { roundSeconds: 60 })
  g.start()
  g.startRound()
  const order = []
  const ids = new Set()
  for (let i = 0; i < 5; i++) {
    order.push(g.round.current.playerId)
    ids.add(g.round.current.question.id)
    g.mark('richtig')
    g.next()
  }
  assert.deepEqual(order, [0, 1, 2, 0, 1].map((i) => players[i].id))
  assert.equal(ids.size, 5)
  timers.advance(61_000)
  assert.equal(g.round.timeUp, true)
  assert.equal(g.phase, 'round', 'aktuelle Frage darf noch beantwortet werden')
  g.mark('falsch', 'Berlin')
  g.next()
  assert.equal(g.phase, 'review')
  const stats = g.lastReview().stats
  const cem = stats.find((s) => s.playerId === g.history[0].log[5].playerId)
  assert.equal(cem.shame[0].given, 'Berlin')
})

test('Startspieler wechselt jede Runde', () => {
  const { g, players } = setup()
  g.start()
  g.startRound()
  assert.equal(g.round.current.playerId, players[0].id)
  g.endRoundNow()
  g.startVote()
  for (const p of players) g.castVote(p.id, players[3].id)
  const t = g.timers
  t.advance(REVEAL_MS + 10)
  assert.equal(g.phase, 'elimination')
  g.continue()
  g.startRound()
  assert.equal(g.round.current.playerId, players[1].id)
})

test('Antwortzeit: ohne Bewertung automatisch "keine"', () => {
  const { g, timers } = setup(['A', 'B', 'C'], { answerSeconds: 10 })
  g.start()
  g.startRound()
  timers.advance(10_500)
  assert.equal(g.round.current.result, 'keine')
  assert.equal(g.fx.type, 'timeout')
})

test('Pause hält Runden- und Antwortzeit an', () => {
  const { g, timers } = setup(['A', 'B', 'C'], { roundSeconds: 60, answerSeconds: 10 })
  g.start()
  g.startRound()
  timers.advance(5_000)
  g.togglePause()
  timers.advance(120_000)
  assert.equal(g.round.timeUp, false)
  assert.equal(g.round.current.result, null)
  g.togglePause()
  timers.advance(5_500)
  assert.equal(g.round.current.result, 'keine')
})

test('Abstimmung: Stimmen änderbar, Auto-Auflösung, Leben weg, Rauswurf bei 0', () => {
  const { g, timers, players } = setup(['A', 'B', 'C', 'D'], { startLives: 1 })
  const [a, b, c, d] = players
  g.start()
  playRound(g, ['richtig', 'falsch'])
  g.startVote()
  g.castVote(a.id, b.id)
  g.castVote(a.id, c.id) // geändert
  assert.equal(g.vote.votes[a.id], c.id)
  g.castVote(b.id, c.id)
  g.castVote(c.id, c.id) // sich selbst wählen erlaubt
  assert.equal(g.phase, 'vote')
  assert.deepEqual(g.hostView().vote.voted.sort(), [a.id, b.id, c.id].sort())
  assert.equal(g.hostView().vote.tally, null, 'Host sieht keine Stimmen vor Auflösung')
  g.castVote(d.id, a.id)
  assert.equal(g.phase, 'reveal', 'alle haben abgestimmt → automatisch')
  timers.advance(REVEAL_MS + 1)
  assert.equal(g.phase, 'elimination')
  assert.equal(g.player(c.id).out, true)
  assert.equal(g.elimination.tally[c.id], 3)
  assert.equal(g.screenView().elimination.votes, null, 'anonym: keine Zuordnung')
})

test('Gleichstand → Stichwahl → erneuter Gleichstand → Host entscheidet', () => {
  const { g, timers, players } = setup(['A', 'B', 'C', 'D'])
  const [a, b, c, d] = players
  g.start()
  playRound(g, ['falsch'])
  g.startVote()
  g.castVote(a.id, b.id)
  g.castVote(b.id, a.id)
  g.castVote(c.id, a.id)
  g.castVote(d.id, b.id)
  timers.advance(REVEAL_MS + 1)
  assert.equal(g.phase, 'tie')
  g.startVote()
  assert.deepEqual(g.vote.candidates.sort(), [a.id, b.id].sort())
  assert.equal(g.castVote(c.id, d.id).ok, false, 'nur Gleichstehende wählbar')
  g.castVote(a.id, b.id)
  g.castVote(b.id, a.id)
  g.castVote(c.id, a.id)
  g.castVote(d.id, b.id)
  timers.advance(REVEAL_MS + 1)
  assert.equal(g.phase, 'host-decide')
  assert.equal(g.hostDecide(c.id).ok, false)
  g.hostDecide(a.id)
  assert.equal(g.phase, 'elimination')
  assert.equal(g.player(a.id).lives, 2)
})

test('Ausgeschiedene stimmen nicht mit – außer als Geist', () => {
  const { g, players } = setup(['A', 'B', 'C', 'D'])
  g.start()
  g.adjustLives(players[3].id, -1)
  g.adjustLives(players[3].id, -1)
  g.adjustLives(players[3].id, -1)
  assert.equal(g.player(players[3].id).out, true)
  playRound(g, ['richtig'])
  g.startVote()
  assert.equal(g.castVote(players[3].id, players[0].id).ok, false)
  assert.equal(g.vote.candidates.includes(players[3].id), false)
  g.updateSettings({ ghostVoting: true })
  assert.equal(g.castVote(players[3].id, players[0].id).ok, true)
})

test('Wer raus ist, bekommt keine Fragen', () => {
  const { g, players } = setup(['A', 'B', 'C', 'D'])
  g.start()
  g.adjustLives(players[1].id, -1)
  g.adjustLives(players[1].id, -1)
  g.adjustLives(players[1].id, -1)
  g.startRound()
  const seen = []
  for (let i = 0; i < 6; i++) {
    seen.push(g.round.current.playerId)
    g.next()
  }
  assert.equal(seen.includes(players[1].id), false)
})

test('Bei zwei Übrigen Finale, früh entschieden wenn uneinholbar', () => {
  const { g, timers, players } = setup(['A', 'B', 'C'], { startLives: 1, finalQuestions: 5 })
  const [a, b, c] = players
  g.start()
  playRound(g, ['richtig', 'falsch', 'falsch'])
  g.startVote()
  g.castVote(a.id, c.id)
  g.castVote(b.id, c.id)
  g.castVote(c.id, c.id)
  timers.advance(REVEAL_MS + 1)
  g.continue()
  assert.equal(g.phase, 'final-ready')
  assert.equal(g.final.players[0], a.id, 'wer mehr richtig hatte, beginnt')
  g.startFinal()
  // A trifft alles, B nichts: nach A3 B3 steht es 3:0, B hat noch 2 → uneinholbar nach A4?
  const seq = []
  while (g.phase === 'final') {
    const pid = g.final.current.playerId
    seq.push(pid)
    g.mark(pid === a.id ? 'richtig' : 'falsch', 'nö')
    g.next()
  }
  assert.equal(g.phase, 'winner')
  assert.equal(g.winnerId, a.id)
  assert.ok(seq.length < 10, 'vorzeitig entschieden')
})

test('Finale: Gleichstand → Sudden Death', () => {
  const { g, timers, players } = setup(['A', 'B', 'C'], { startLives: 1, finalQuestions: 2 })
  const [a, b, c] = players
  g.start()
  playRound(g, [])
  g.startVote()
  for (const p of players) g.castVote(p.id, c.id)
  timers.advance(REVEAL_MS + 1)
  g.continue()
  g.startFinal()
  for (let i = 0; i < 4; i++) {
    g.mark('richtig')
    g.next()
  }
  assert.equal(g.final.suddenDeath, true)
  assert.equal(g.phase, 'final')
  // Paar 1: beide richtig → weiter
  g.mark('richtig'); g.next()
  g.mark('richtig'); g.next()
  assert.equal(g.phase, 'final')
  // Paar 2: erster falsch, zweiter richtig → zweiter gewinnt
  const first = g.final.current.playerId
  g.mark('falsch'); g.next()
  g.mark('richtig'); g.next()
  assert.equal(g.phase, 'winner')
  assert.notEqual(g.winnerId, first)
})

test('Sichten verraten keine Lösungen', () => {
  const { g } = setup(['A', 'B', 'C'])
  g.start()
  g.startRound()
  const screen = JSON.stringify(g.screenView())
  const player = JSON.stringify(g.playerView(g.players[0].id))
  const answer = g.round.current.question.a
  assert.equal(screen.includes(`"${answer}"`), false)
  assert.equal(player.includes(`"${answer}"`), false)
  assert.equal(g.screenView().round.current.question, null, 'Frage standardmäßig nicht auf dem TV')
  g.updateSettings({ showQuestionOnScreen: true })
  assert.equal(g.screenView().round.current.question, g.round.current.question.q)
  assert.equal(g.hostView().currentQuestion.a, answer)
})

test('Fragen: CSV-Import und Antwortvergleich', () => {
  const rows = parseCsv('frage;antwort;alternativen;kategorie;schwierigkeit\n"Was ist ""2+2""?";4;vier|Vier;Mathe;leicht\nHauptstadt Peru?;Lima;;Geografie;2\n')
  assert.equal(rows.length, 2)
  const q = normalizeQuestion(rows[0], { keepId: false })
  assert.equal(q.q, 'Was ist "2+2"?')
  assert.deepEqual(q.alt, ['vier', 'Vier'])
  assert.equal(q.cat, 'mathe')
  assert.equal(q.diff, 1)
  assert.equal(normalizeQuestion(rows[1]).cat, 'geografie')
  assert.equal(matchesAnswer({ a: 'Der Rhein', alt: [] }, 'rhein'), true)
  assert.equal(matchesAnswer({ a: 'Brasília', alt: [] }, 'brasilia'), true)
  assert.equal(matchesAnswer({ a: 'Paris', alt: [] }, 'Rom'), false)
})
