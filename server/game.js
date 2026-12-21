// Spiellogik "Wer fliegt?" – eine Zustandsmaschine pro Raum.
// Kennt weder Socket.IO noch Express: Zeit und Timer werden injiziert (testbar).
import crypto from 'node:crypto'

export const LIMITS = { minPlayers: 3, maxPlayers: 10, minLives: 1, maxLives: 5, maxNameLength: 16 }
export const REVEAL_MS = 3800 // Trommelwirbel vor dem Ergebnis

export const DEFAULT_SETTINGS = {
  startLives: 3,
  roundSeconds: 180,
  answerSeconds: 0, // 0 = keine Antwortzeit
  voteMode: 'anonym', // 'anonym' | 'offen'
  ghostVoting: false, // Ausgeschiedene stimmen als "Geist" mit
  autoReveal: true, // auflösen, sobald alle abgestimmt haben
  showQuestionOnScreen: false,
  finalQuestions: 5,
  categories: null, // null = alle
  difficulties: [1, 2, 3],
}

const realTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (t) => clearTimeout(t),
}

const token = () => crypto.randomBytes(12).toString('hex')
const shortId = () => crypto.randomBytes(4).toString('hex')
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

function fail(error) {
  return { ok: false, error }
}
const OK = { ok: true }

export class Game {
  constructor({ code, questions, timers = realTimers, onChange = () => {}, random = Math.random }) {
    this.code = code
    this.hostToken = token()
    this.questions = questions // { pick(filter, usedIds) } siehe rooms.js
    this.timers = timers
    this.onChange = onChange
    this.random = random
    this.settings = { ...DEFAULT_SETTINGS }
    this.players = []
    this.fxSeq = 0
    this.fx = null
    this.lastActivity = timers.now()
    this.resetGame()
  }

  // ---------------- Hilfsfunktionen ----------------
  now() {
    return this.timers.now()
  }

  changed() {
    this.lastActivity = this.now()
    this.onChange()
  }

  emitFx(type, extra = {}) {
    this.fx = { id: ++this.fxSeq, type, at: this.now(), ...extra }
  }

  player(id) {
    return this.players.find((p) => p.id === id)
  }

  alive() {
    return this.players.filter((p) => !p.out)
  }

  // Nächster lebender Spieler nach `id` in Sitzreihenfolge (zyklisch).
  nextAliveAfter(id) {
    const n = this.players.length
    if (!n) return null
    let idx = this.players.findIndex((p) => p.id === id)
    for (let step = 1; step <= n; step++) {
      const p = this.players[(idx + step + n) % n]
      if (!p.out) return p
    }
    return null
  }

  clearTimer(name) {
    if (this[name]) {
      this.timers.clearTimeout(this[name])
      this[name] = null
    }
  }

  clearAllTimers() {
    for (const t of ['roundTimer', 'answerTimer', 'revealTimer']) this.clearTimer(t)
  }

  resetGame() {
    this.clearAllTimers?.()
    this.phase = 'lobby'
    this.roundNo = 0
    this.startPlayerId = null
    this.round = null
    this.history = [] // abgeschlossene Runden (Logs)
    this.vote = null
    this.voteHistory = []
    this.elimination = null
    this.final = null
    this.winnerId = null
    this.usedQuestionIds = new Set()
    this.poolExhausted = false
    this.roundTimer = this.answerTimer = this.revealTimer = null
  }

  // ---------------- Lobby ----------------
  updateSettings(patch = {}) {
    const s = { ...this.settings }
    const inLobby = this.phase === 'lobby'
    if (patch.startLives !== undefined && inLobby) s.startLives = clamp(parseInt(patch.startLives, 10) || 3, LIMITS.minLives, LIMITS.maxLives)
    if (patch.roundSeconds !== undefined) s.roundSeconds = clamp(parseInt(patch.roundSeconds, 10) || 180, 30, 900)
    if (patch.answerSeconds !== undefined) s.answerSeconds = clamp(parseInt(patch.answerSeconds, 10) || 0, 0, 60)
    if (patch.voteMode !== undefined) s.voteMode = patch.voteMode === 'offen' ? 'offen' : 'anonym'
    if (patch.ghostVoting !== undefined) s.ghostVoting = Boolean(patch.ghostVoting)
    if (patch.autoReveal !== undefined) s.autoReveal = Boolean(patch.autoReveal)
    if (patch.showQuestionOnScreen !== undefined) s.showQuestionOnScreen = Boolean(patch.showQuestionOnScreen)
    if (patch.finalQuestions !== undefined) s.finalQuestions = clamp(parseInt(patch.finalQuestions, 10) || 5, 1, 10)
    if (patch.categories !== undefined) s.categories = Array.isArray(patch.categories) ? patch.categories.map(String) : null
    if (patch.difficulties !== undefined && Array.isArray(patch.difficulties)) {
      const d = patch.difficulties.map(Number).filter((x) => [1, 2, 3].includes(x))
      s.difficulties = d.length ? d : [1, 2, 3]
    }
    this.settings = s
    this.changed()
    return OK
  }

  join(rawName) {
    const name = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxNameLength)
    if (!name) return fail('Bitte gib einen Namen ein.')
    if (this.phase !== 'lobby') return fail('Das Spiel läuft schon – Beitritt nur in der Lobby.')
    if (this.players.length >= LIMITS.maxPlayers) return fail(`Raum ist voll (max. ${LIMITS.maxPlayers} Spieler).`)
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return fail('Der Name ist schon vergeben.')
    const p = { id: shortId(), token: token(), name, lives: this.settings.startLives, out: false, connected: 0, outInRound: null }
    this.players.push(p)
    this.changed()
    return { ok: true, player: p }
  }

  playerByToken(t) {
    return this.players.find((p) => p.token === t)
  }

  kick(id) {
    if (this.phase !== 'lobby') return fail('Rauswerfen geht nur in der Lobby – setz sonst die Leben auf 0.')
    const before = this.players.length
    this.players = this.players.filter((p) => p.id !== id)
    if (before === this.players.length) return fail('Spieler nicht gefunden.')
    this.changed()
    return OK
  }

  shuffle() {
    if (this.phase !== 'lobby') return fail('Mischen geht nur in der Lobby.')
    for (let i = this.players.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1))
      ;[this.players[i], this.players[j]] = [this.players[j], this.players[i]]
    }
    this.changed()
    return OK
  }

  movePlayer(id, dir) {
    if (this.phase !== 'lobby') return fail('Reihenfolge nur in der Lobby änderbar.')
    const i = this.players.findIndex((p) => p.id === id)
    const j = i + (dir < 0 ? -1 : 1)
    if (i < 0 || j < 0 || j >= this.players.length) return fail('Geht nicht weiter.')
    ;[this.players[i], this.players[j]] = [this.players[j], this.players[i]]
    this.changed()
    return OK
  }

  start() {
    if (this.phase !== 'lobby') return fail('Spiel läuft bereits.')
    if (this.players.length < LIMITS.minPlayers) return fail(`Mindestens ${LIMITS.minPlayers} Spieler nötig.`)
    for (const p of this.players) {
      p.lives = this.settings.startLives
      p.out = false
      p.outInRound = null
    }
    this.roundNo = 1
    this.startPlayerId = this.players[0].id
    this.phase = 'round-ready'
    this.emitFx('start')
    this.changed()
    return OK
  }

  // ---------------- Fragen ----------------
  pickQuestion() {
    const filter = { categories: this.settings.categories, difficulties: this.settings.difficulties }
    let q = this.questions.pick(filter, this.usedQuestionIds)
    if (!q) {
      // Pool für diese Filter leer: Wiederholungen zulassen statt das Spiel abzubrechen.
      this.poolExhausted = true
      q = this.questions.pick(filter, new Set())
    }
    if (!q) q = { id: 'leer', q: 'Keine Fragen im Pool! (Kategorien prüfen)', a: '–', alt: [], cat: 'sonstiges', diff: 1 }
    this.usedQuestionIds.add(q.id)
    return { ...q, alt: [...q.alt] }
  }

  askNext(playerId) {
    const question = this.pickQuestion()
    const current = { playerId, question, result: null, given: '', askedAt: this.now(), answerEndsAt: null, answerRemaining: null }
    this.clearTimer('answerTimer')
    if (this.settings.answerSeconds > 0) {
      current.answerEndsAt = this.now() + this.settings.answerSeconds * 1000
      this.armAnswerTimer(this.settings.answerSeconds * 1000)
    }
    return current
  }

  armAnswerTimer(ms) {
    this.clearTimer('answerTimer')
    this.answerTimer = this.timers.setTimeout(() => {
      this.answerTimer = null
      const ctx = this.activeContext()
      if (ctx?.current && ctx.current.result === null) {
        ctx.current.result = 'keine'
        ctx.current.answerEndsAt = null
        this.emitFx('timeout')
        this.changed()
      }
    }, ms)
  }

  activeContext() {
    if (this.phase === 'round') return this.round
    if (this.phase === 'final') return this.final
    return null
  }

  // ---------------- Runde ----------------
  startRound() {
    if (this.phase !== 'round-ready') return fail('Keine Runde bereit.')
    let starter = this.player(this.startPlayerId)
    if (!starter || starter.out) starter = this.nextAliveAfter(this.startPlayerId)
    this.startPlayerId = starter.id
    const ms = this.settings.roundSeconds * 1000
    this.round = {
      no: this.roundNo,
      startPlayerId: starter.id,
      endsAt: this.now() + ms,
      durationMs: ms,
      remaining: null, // gesetzt, wenn pausiert
      paused: false,
      timeUp: false,
      log: [],
      current: null,
    }
    this.phase = 'round'
    this.round.current = this.askNext(starter.id)
    this.armRoundTimer(ms)
    this.emitFx('roundstart')
    this.changed()
    return OK
  }

  armRoundTimer(ms) {
    this.clearTimer('roundTimer')
    this.roundTimer = this.timers.setTimeout(() => {
      this.roundTimer = null
      if (this.phase === 'round' && !this.round.timeUp) {
        this.round.timeUp = true
        this.round.endsAt = this.now()
        this.emitFx('timeup')
        this.changed()
      }
    }, ms)
  }

  togglePause() {
    const ctx = this.activeContext()
    if (!ctx) return fail('Gerade läuft nichts.')
    const now = this.now()
    if (!ctx.paused) {
      ctx.paused = true
      if (this.phase === 'round' && !ctx.timeUp) {
        ctx.remaining = Math.max(0, ctx.endsAt - now)
        this.clearTimer('roundTimer')
      }
      if (ctx.current?.answerEndsAt) {
        ctx.current.answerRemaining = Math.max(0, ctx.current.answerEndsAt - now)
        this.clearTimer('answerTimer')
      }
    } else {
      ctx.paused = false
      if (this.phase === 'round' && !ctx.timeUp && ctx.remaining !== null) {
        ctx.endsAt = now + ctx.remaining
        this.armRoundTimer(ctx.remaining)
        ctx.remaining = null
      }
      if (ctx.current?.answerEndsAt && ctx.current.answerRemaining !== null) {
        ctx.current.answerEndsAt = now + ctx.current.answerRemaining
        this.armAnswerTimer(ctx.current.answerRemaining)
        ctx.current.answerRemaining = null
      }
    }
    this.changed()
    return OK
  }

  // Host bewertet die laufende Frage. Bis zur nächsten Frage überschreibbar.
  mark(result, given = '') {
    const ctx = this.activeContext()
    if (!ctx?.current) return fail('Keine offene Frage.')
    if (!['richtig', 'falsch', 'keine'].includes(result)) return fail('Unbekannte Bewertung.')
    ctx.current.result = result
    ctx.current.given = result === 'falsch' ? String(given || '').trim().slice(0, 120) : ''
    ctx.current.answerEndsAt = null
    ctx.current.answerRemaining = null
    this.clearTimer('answerTimer')
    if (result === 'richtig') this.emitFx('correct', { playerId: ctx.current.playerId })
    else if (result === 'falsch') this.emitFx('wrong', { playerId: ctx.current.playerId })
    this.changed()
    return OK
  }

  // Nur die eingetippte falsche Antwort nachtragen/korrigieren (ohne neuen Sound).
  setGiven(given) {
    const ctx = this.activeContext()
    if (!ctx?.current || ctx.current.result !== 'falsch') return fail('Keine falsche Antwort offen.')
    ctx.current.given = String(given || '').trim().slice(0, 120)
    this.changed()
    return OK
  }

  logEntry(current) {
    return {
      playerId: current.playerId,
      questionId: current.question.id,
      q: current.question.q,
      a: current.question.a,
      result: current.result ?? 'keine',
      given: current.given,
    }
  }

  next() {
    if (this.phase === 'final') return this.nextFinal()
    if (this.phase !== 'round') return fail('Keine laufende Runde.')
    const r = this.round
    if (r.paused) return fail('Runde ist pausiert.')
    r.log.push(this.logEntry(r.current))
    if (r.timeUp) return this.endRound()
    const nextPlayer = this.nextAliveAfter(r.current.playerId)
    if (!nextPlayer) return this.endRound()
    r.current = this.askNext(nextPlayer.id)
    this.changed()
    return OK
  }

  // Host bricht die Runde vorzeitig ab (laufende Frage zählt, falls bewertet).
  endRoundNow() {
    if (this.phase !== 'round') return fail('Keine laufende Runde.')
    if (this.round.current?.result) this.round.log.push(this.logEntry(this.round.current))
    return this.endRound()
  }

  endRound() {
    this.clearTimer('roundTimer')
    this.clearTimer('answerTimer')
    this.round.current = null
    this.round.timeUp = true
    this.round.paused = false
    this.history.push({ no: this.round.no, log: this.round.log })
    this.phase = 'review'
    this.emitFx('roundend')
    this.changed()
    return OK
  }

  roundStats(log) {
    return this.players.map((p) => {
      const mine = log.filter((e) => e.playerId === p.id)
      return {
        playerId: p.id,
        right: mine.filter((e) => e.result === 'richtig').length,
        wrong: mine.filter((e) => e.result !== 'richtig').length,
        shame: mine.filter((e) => e.result !== 'richtig').map((e) => ({ q: e.q, a: e.a, given: e.given, result: e.result })),
      }
    })
  }

  // ---------------- Abstimmung ----------------
  eligibleVoters() {
    return this.players.filter((p) => !p.out || this.settings.ghostVoting)
  }

  startVote() {
    if (this.phase !== 'review' && this.phase !== 'tie') return fail('Abstimmung gerade nicht möglich.')
    const runoff = this.phase === 'tie'
    const candidates = runoff ? this.vote.tied : this.alive().map((p) => p.id)
    if (runoff) this.voteHistory.push(this.vote)
    this.vote = { kind: runoff ? 'runoff' : 'main', candidates, votes: {}, tally: null, tied: null, loserId: null }
    this.phase = 'vote'
    this.emitFx(runoff ? 'runoff' : 'vote')
    this.changed()
    return OK
  }

  castVote(voterId, targetId) {
    if (this.phase !== 'vote') return fail('Gerade läuft keine Abstimmung.')
    const voter = this.player(voterId)
    if (!voter || !this.eligibleVoters().includes(voter)) return fail('Du darfst nicht mit abstimmen.')
    if (!this.vote.candidates.includes(targetId)) return fail('Ungültige Wahl.')
    this.vote.votes[voterId] = targetId
    const allIn = this.eligibleVoters().every((p) => this.vote.votes[p.id])
    if (allIn && this.settings.autoReveal) return this.reveal()
    this.changed()
    return OK
  }

  reveal() {
    if (this.phase !== 'vote') return fail('Gerade läuft keine Abstimmung.')
    const v = this.vote
    const tally = Object.fromEntries(v.candidates.map((id) => [id, 0]))
    const eligible = new Set(this.eligibleVoters().map((p) => p.id))
    for (const [voter, target] of Object.entries(v.votes)) {
      if (tally[target] !== undefined && eligible.has(voter)) tally[target]++
    }
    const total = Object.values(tally).reduce((a, b) => a + b, 0)
    if (!total) return fail('Noch keine Stimmen abgegeben.')
    const max = Math.max(...Object.values(tally))
    const top = v.candidates.filter((id) => tally[id] === max)
    v.tally = tally
    v.tied = top.length > 1 ? top : null
    v.loserId = top.length === 1 ? top[0] : null
    this.phase = 'reveal'
    this.revealEndsAt = this.now() + REVEAL_MS
    this.emitFx('drumroll')
    this.clearTimer('revealTimer')
    this.revealTimer = this.timers.setTimeout(() => {
      this.revealTimer = null
      this.finishReveal()
    }, REVEAL_MS)
    this.changed()
    return OK
  }

  finishReveal() {
    if (this.phase !== 'reveal') return
    const v = this.vote
    if (v.loserId) {
      this.applyVerdict(v.loserId)
      return
    }
    if (v.kind === 'main') {
      this.phase = 'tie'
      this.emitFx('tie')
    } else {
      this.phase = 'host-decide'
      this.emitFx('tie')
    }
    this.changed()
  }

  hostDecide(playerId) {
    if (this.phase !== 'host-decide') return fail('Gerade nichts zu entscheiden.')
    if (!this.vote.tied.includes(playerId)) return fail('Nur zwischen den Gleichstehenden wählen.')
    this.vote.loserId = playerId
    this.vote.decidedByHost = true
    this.applyVerdict(playerId)
    return OK
  }

  applyVerdict(playerId) {
    const p = this.player(playerId)
    const livesBefore = p.lives
    p.lives = Math.max(0, p.lives - 1)
    if (p.lives === 0) {
      p.out = true
      p.outInRound = this.roundNo
    }
    this.voteHistory.push(this.vote)
    this.elimination = {
      playerId,
      livesBefore,
      livesAfter: p.lives,
      out: p.out,
      tally: this.vote.tally,
      votes: this.settings.voteMode === 'offen' ? { ...this.vote.votes } : null,
      decidedByHost: Boolean(this.vote.decidedByHost),
      kind: this.vote.kind,
    }
    this.phase = 'elimination'
    this.emitFx(p.out ? 'eliminated' : 'lifelost', { playerId })
    this.changed()
  }

  // Nach dem Rauswurf-Moment: nächste Runde, Finale oder Sieg.
  continue() {
    if (this.phase !== 'elimination') return fail('Gerade nicht möglich.')
    return this.advanceAfterVerdict()
  }

  advanceAfterVerdict() {
    const alive = this.alive()
    this.vote = null
    if (alive.length <= 1) {
      this.declareWinner(alive[0]?.id ?? null)
      return OK
    }
    if (alive.length === 2) {
      this.phase = 'final-ready'
      this.prepareFinal()
      this.changed()
      return OK
    }
    this.roundNo++
    this.startPlayerId = this.nextAliveAfter(this.startPlayerId)?.id
    this.phase = 'round-ready'
    this.changed()
    return OK
  }

  // ---------------- Finale ----------------
  totalCorrect(playerId) {
    return this.history.flatMap((h) => h.log).filter((e) => e.playerId === playerId && e.result === 'richtig').length
  }

  prepareFinal() {
    const [a, b] = this.alive()
    // Wer im Spiel mehr richtig hatte, beginnt.
    const order = this.totalCorrect(b.id) > this.totalCorrect(a.id) ? [b.id, a.id] : [a.id, b.id]
    this.final = {
      players: order,
      perPlayer: this.settings.finalQuestions,
      log: [],
      current: null,
      suddenDeath: false,
      suddenDeathStart: null,
      paused: false,
    }
  }

  startFinal() {
    if (this.phase !== 'final-ready') return fail('Finale nicht bereit.')
    this.phase = 'final'
    this.final.current = this.askNext(this.final.players[0])
    this.emitFx('final')
    this.changed()
    return OK
  }

  finalScore(playerId) {
    return this.final.log.filter((e) => e.playerId === playerId && e.result === 'richtig').length
  }

  nextFinal() {
    const f = this.final
    if (f.paused) return fail('Finale ist pausiert.')
    f.log.push(this.logEntry(f.current))
    f.current = null
    const winner = this.finalWinner()
    if (winner) {
      this.declareWinner(winner)
      return OK
    }
    if (!f.suddenDeath && f.log.length >= f.perPlayer * 2) {
      f.suddenDeath = true
      f.suddenDeathStart = f.log.length
      this.emitFx('suddendeath')
    }
    const nextId = f.players[f.log.length % 2]
    f.current = this.askNext(nextId)
    this.changed()
    return OK
  }

  finalWinner() {
    const f = this.final
    const [a, b] = f.players
    if (!f.suddenDeath) {
      const asked = (id) => f.log.filter((e) => e.playerId === id).length
      const sa = this.finalScore(a)
      const sb = this.finalScore(b)
      const ra = f.perPlayer - asked(a)
      const rb = f.perPlayer - asked(b)
      if (sa > sb + rb) return a // b kann nicht mehr aufholen
      if (sb > sa + ra) return b
      return null
    }
    // Sudden Death: nach jedem vollständigen Paar prüfen.
    const sd = f.log.slice(f.suddenDeathStart)
    if (sd.length && sd.length % 2 === 0) {
      const [x, y] = sd.slice(-2)
      const xr = x.result === 'richtig'
      const yr = y.result === 'richtig'
      if (xr !== yr) return xr ? x.playerId : y.playerId
    }
    return null
  }

  declareWinner(playerId) {
    this.clearAllTimers()
    this.winnerId = playerId
    this.phase = 'winner'
    this.emitFx('winner', { playerId })
    this.changed()
  }

  // ---------------- Host-Werkzeuge ----------------
  adjustLives(playerId, delta) {
    const p = this.player(playerId)
    if (!p) return fail('Spieler nicht gefunden.')
    if (this.phase === 'lobby') return fail('Leben werden beim Start gesetzt (Startleben in den Einstellungen).')
    if (this.phase === 'final' || this.phase === 'final-ready' || this.phase === 'winner') {
      return fail('Im Finale zählen keine Leben mehr.')
    }
    const wasOut = p.out
    p.lives = clamp(p.lives + (delta > 0 ? 1 : -1), 0, 9)
    p.out = p.lives === 0
    if (p.out && !wasOut) p.outInRound = this.roundNo
    if (!p.out) p.outInRound = null
    // Wird jemand während einer Abstimmung raus/wieder rein, Kandidatenliste nachziehen.
    if (this.phase === 'vote' && this.vote.kind === 'main') {
      this.vote.candidates = this.alive().map((x) => x.id)
      for (const [voter, target] of Object.entries(this.vote.votes)) {
        if (!this.vote.candidates.includes(target)) delete this.vote.votes[voter]
      }
    }
    this.emitFx(delta > 0 ? 'bonus' : 'lifelost', { playerId, silent: true })
    this.changed()
    return OK
  }

  backToLobby() {
    this.resetGame()
    for (const p of this.players) {
      p.lives = this.settings.startLives
      p.out = false
      p.outInRound = null
    }
    this.changed()
    return OK
  }

  setConnected(playerId, delta) {
    const p = this.player(playerId)
    if (!p) return
    p.connected = Math.max(0, p.connected + delta)
    this.changed()
  }

  // ---------------- Sichten pro Rolle ----------------
  publicPlayers() {
    return this.players.map((p, seat) => ({
      id: p.id,
      name: p.name,
      lives: p.lives,
      out: p.out,
      outInRound: p.outInRound,
      connected: p.connected > 0,
      seat,
    }))
  }

  baseView() {
    return {
      code: this.code,
      now: this.now(),
      phase: this.phase,
      roundNo: this.roundNo,
      startPlayerId: this.startPlayerId,
      players: this.publicPlayers(),
      startLives: this.settings.startLives,
      fx: this.fx,
      winnerId: this.winnerId,
      revealEndsAt: this.phase === 'reveal' ? this.revealEndsAt : null,
      elimination: this.phase === 'elimination' ? this.elimination : null,
      settings: {
        voteMode: this.settings.voteMode,
        ghostVoting: this.settings.ghostVoting,
        answerSeconds: this.settings.answerSeconds,
        roundSeconds: this.settings.roundSeconds,
        showQuestionOnScreen: this.settings.showQuestionOnScreen,
        finalQuestions: this.settings.finalQuestions,
      },
    }
  }

  publicCurrent(current, withQuestion) {
    if (!current) return null
    return {
      playerId: current.playerId,
      result: current.result,
      answerEndsAt: current.answerEndsAt,
      answerRemaining: current.answerRemaining,
      question: withQuestion ? current.question.q : null,
      category: current.question.cat,
    }
  }

  publicRound() {
    const r = this.round
    if (!r) return null
    return {
      no: r.no,
      startPlayerId: r.startPlayerId,
      endsAt: r.endsAt,
      durationMs: r.durationMs,
      remaining: r.remaining,
      paused: r.paused,
      timeUp: r.timeUp,
      asked: r.log.length,
      current: this.publicCurrent(r.current, this.settings.showQuestionOnScreen),
    }
  }

  publicVote({ forHost = false } = {}) {
    const v = this.vote
    if (!v) return null
    const revealed = this.phase !== 'vote'
    const showVotes = revealed && this.phase !== 'reveal' && this.settings.voteMode === 'offen'
    return {
      kind: v.kind,
      candidates: v.candidates,
      voted: Object.keys(v.votes), // WER abgestimmt hat – nie wofür
      eligible: this.eligibleVoters().map((p) => p.id),
      tally: revealed && this.phase !== 'reveal' ? v.tally : null,
      tied: revealed && this.phase !== 'reveal' ? v.tied : null,
      votes: showVotes ? { ...v.votes } : null,
      forHost,
    }
  }

  publicFinal(withQuestion) {
    const f = this.final
    if (!f) return null
    return {
      players: f.players,
      perPlayer: f.perPlayer,
      suddenDeath: f.suddenDeath,
      suddenDeathStart: f.suddenDeathStart,
      paused: f.paused,
      log: f.log.map((e) => ({ playerId: e.playerId, result: e.result })),
      scores: Object.fromEntries(f.players.map((id) => [id, this.finalScore(id)])),
      current: this.publicCurrent(f.current, withQuestion),
    }
  }

  lastReview() {
    if (this.phase !== 'review' && this.phase !== 'vote' && this.phase !== 'reveal' && this.phase !== 'tie' && this.phase !== 'host-decide') return null
    const last = this.history[this.history.length - 1]
    if (!last) return null
    return { no: last.no, stats: this.roundStats(last.log) }
  }

  screenView() {
    return {
      ...this.baseView(),
      role: 'screen',
      round: this.publicRound(),
      review: this.lastReview(),
      vote: this.publicVote(),
      final: this.publicFinal(this.settings.showQuestionOnScreen),
      totals: this.phase === 'winner' ? this.players.map((p) => ({ playerId: p.id, right: this.totalCorrect(p.id) })) : null,
    }
  }

  hostView() {
    const ctx = this.activeContext()
    return {
      ...this.baseView(),
      role: 'host',
      settings: { ...this.settings },
      players: this.publicPlayers().map((p) => ({ ...p, totalRight: this.totalCorrect(p.id) })),
      round: this.round
        ? { ...this.publicRound(), log: this.round.log, current: this.round.current ? { ...this.round.current } : null }
        : null,
      review: this.lastReview(),
      vote: this.publicVote({ forHost: true }),
      final: this.final
        ? { ...this.publicFinal(true), current: this.final.current ? { ...this.final.current } : null, fullLog: this.final.log }
        : null,
      currentQuestion: ctx?.current?.question ?? null,
      poolExhausted: this.poolExhausted,
      usedCount: this.usedQuestionIds.size,
    }
  }

  playerView(playerId) {
    const me = this.player(playerId)
    if (!me) return { role: 'player', kicked: true, code: this.code }
    const v = this.vote
    const ctx = this.activeContext()
    return {
      ...this.baseView(),
      role: 'player',
      me: { id: me.id, name: me.name, lives: me.lives, out: me.out },
      currentPlayerId: ctx?.current?.playerId ?? null,
      vote: v
        ? {
            ...this.publicVote(),
            canVote: this.phase === 'vote' && this.eligibleVoters().includes(me),
            myVote: v.votes[me.id] ?? null,
          }
        : null,
      final: this.publicFinal(false),
    }
  }
}
