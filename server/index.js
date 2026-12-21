// Server: Express (Web-App + Fragen-API) und Socket.IO (Echtzeit-Spiel).
import express from 'express'
import http from 'node:http'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import QRCode from 'qrcode'
import { QuestionStore, toCsv, CATEGORY_LABELS } from './questions.js'
import { RoomRegistry } from './rooms.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3000
// Auf Render setzt die Plattform RENDER_EXTERNAL_URL automatisch.
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '')
const EDITOR_PASSWORD = process.env.EDITOR_PASSWORD || ''
const DIST = path.join(__dirname, '..', 'dist')

const store = new QuestionStore(path.join(__dirname, 'data'))
const app = express()
const server = http.createServer(app)
const io = new Server(server, {
  cors: { origin: true },
  pingInterval: 10000,
  pingTimeout: 8000,
})

// ---------------- Broadcast ----------------
const pending = new Set()
function broadcast(game) {
  if (pending.has(game)) return
  pending.add(game)
  setImmediate(() => {
    pending.delete(game)
    if (!rooms.get(game.code)) return
    io.to(`h:${game.code}`).emit('state', game.hostView())
    io.to(`s:${game.code}`).emit('state', game.screenView())
    for (const p of game.players) io.to(`p:${game.code}:${p.id}`).emit('state', game.playerView(p.id))
  })
}

const rooms = new RoomRegistry({ store, onRoomChange: broadcast })

function lanAddresses() {
  const out = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address)
    }
  }
  // Typische Heim-WLAN-Adressen zuerst
  return out.sort((x, y) => Number(!x.startsWith('192.168.')) - Number(!y.startsWith('192.168.')))
}

// ---------------- HTTP-API ----------------
app.set('trust proxy', true)
app.use(express.json({ limit: '5mb' }))
app.get('/healthz', (req, res) => res.send('ok'))

app.get('/api/info', (req, res) => {
  res.json({ publicUrl: PUBLIC_URL || null, lan: lanAddresses(), port: PORT, editorLocked: Boolean(EDITOR_PASSWORD) })
})

app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 500)
  if (!text) return res.status(400).end()
  const svg = await QRCode.toString(text, { type: 'svg', margin: 1, color: { dark: '#0b0b12', light: '#ffffff' } })
  res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg)
})

function requireEditor(req, res, next) {
  if (!EDITOR_PASSWORD || req.get('x-editor-password') === EDITOR_PASSWORD) return next()
  res.status(401).json({ error: 'Passwort für den Fragen-Editor falsch.' })
}

app.get('/api/questions', (req, res) => {
  res.json({ questions: store.all(), categories: store.categories(), labels: CATEGORY_LABELS })
})

app.get('/api/questions/export', (req, res) => {
  if (req.query.format === 'csv') {
    res.type('text/csv; charset=utf-8').attachment('wer-fliegt-fragen.csv').send('\uFEFF' + toCsv(store.all()))
  } else {
    res.type('application/json').attachment('wer-fliegt-fragen.json').send(JSON.stringify(store.all(), null, 2))
  }
})

app.post('/api/questions', requireEditor, (req, res) => {
  try {
    res.json({ question: store.upsert(req.body || {}) })
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

app.delete('/api/questions/:id', requireEditor, (req, res) => {
  res.json({ ok: store.remove(req.params.id) })
})

app.post('/api/questions/import', requireEditor, (req, res) => {
  const { text = '', format = 'csv', mode = 'add' } = req.body || {}
  try {
    res.json(store.import(String(text), format === 'json' ? 'json' : 'csv', mode === 'replace' ? 'replace' : 'add'))
  } catch (err) {
    res.status(400).json({ error: err instanceof SyntaxError ? 'JSON ist ungültig: ' + err.message : err.message })
  }
})

app.post('/api/questions/reset', requireEditor, (req, res) => {
  store.reset()
  res.json({ total: store.all().length })
})

// Gebaute Web-App ausliefern (nach `npm run build`)
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: '1h' }))
  app.get(/^\/(?!api\/|socket\.io\/).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')))
} else {
  app.get('/', (req, res) =>
    res.type('text/plain').send('Web-App noch nicht gebaut. Starte mit "npm start" oder im Dev-Modus mit "npm run dev" (Port 5173).'),
  )
}

// ---------------- Socket.IO ----------------
const HOST_ACTIONS = {
  settings: (g, a) => g.updateSettings(a.patch),
  kick: (g, a) => g.kick(a.playerId),
  shuffle: (g) => g.shuffle(),
  move: (g, a) => g.movePlayer(a.playerId, a.dir),
  start: (g) => g.start(),
  startRound: (g) => g.startRound(),
  mark: (g, a) => g.mark(a.result, a.given),
  given: (g, a) => g.setGiven(a.given),
  next: (g) => g.next(),
  pause: (g) => g.togglePause(),
  endRound: (g) => g.endRoundNow(),
  startVote: (g) => g.startVote(),
  reveal: (g) => g.reveal(),
  decide: (g, a) => g.hostDecide(a.playerId),
  continue: (g) => g.continue(),
  lives: (g, a) => g.adjustLives(a.playerId, a.delta),
  startFinal: (g) => g.startFinal(),
  lobby: (g) => g.backToLobby(),
}

const reply = (ack, payload) => typeof ack === 'function' && ack(payload)

io.on('connection', (socket) => {
  const leaveCurrent = () => {
    const d = socket.data
    if (!d.code) return
    const g = rooms.get(d.code)
    if (d.role === 'player' && g) g.setConnected(d.playerId, -1)
    for (const r of socket.rooms) if (r !== socket.id) socket.leave(r)
    socket.data = {}
  }

  const attachHost = (game) => {
    leaveCurrent()
    socket.data = { code: game.code, role: 'host' }
    socket.join(`h:${game.code}`)
    socket.emit('state', game.hostView())
  }

  socket.on('host:create', (_, ack) => {
    const game = rooms.create()
    attachHost(game)
    reply(ack, { ok: true, code: game.code, hostToken: game.hostToken })
  })

  socket.on('host:resume', ({ code, hostToken } = {}, ack) => {
    const game = rooms.get(code)
    if (!game || game.hostToken !== hostToken) return reply(ack, { ok: false, error: 'Raum nicht mehr vorhanden.' })
    attachHost(game)
    reply(ack, { ok: true, code: game.code })
  })

  socket.on('host', (args = {}, ack) => {
    const { code, role } = socket.data
    const game = rooms.get(code)
    if (role !== 'host' || !game) return reply(ack, { ok: false, error: 'Keine Host-Rechte.' })
    const fn = HOST_ACTIONS[args.action]
    if (!fn) return reply(ack, { ok: false, error: 'Unbekannte Aktion.' })
    const kickedId = args.action === 'kick' ? args.playerId : null
    const result = fn(game, args) || { ok: true }
    if (kickedId && result.ok) {
      io.to(`p:${code}:${kickedId}`).emit('state', { role: 'player', kicked: true, code })
      io.in(`p:${code}:${kickedId}`).socketsLeave(`p:${code}:${kickedId}`)
    }
    reply(ack, { ok: result.ok, error: result.error })
  })

  socket.on('screen:watch', ({ code } = {}, ack) => {
    const game = rooms.get(code)
    if (!game) return reply(ack, { ok: false, error: 'Raum nicht gefunden.' })
    leaveCurrent()
    socket.data = { code: game.code, role: 'screen' }
    socket.join(`s:${game.code}`)
    socket.emit('state', game.screenView())
    reply(ack, { ok: true })
  })

  const attachPlayer = (game, player) => {
    leaveCurrent()
    socket.data = { code: game.code, role: 'player', playerId: player.id }
    socket.join(`p:${game.code}:${player.id}`)
    game.setConnected(player.id, +1)
    socket.emit('state', game.playerView(player.id))
  }

  socket.on('player:join', ({ code, name } = {}, ack) => {
    const game = rooms.get(code)
    if (!game) return reply(ack, { ok: false, error: 'Diesen Raumcode gibt es nicht.' })
    const res = game.join(name)
    if (!res.ok) return reply(ack, res)
    attachPlayer(game, res.player)
    reply(ack, { ok: true, code: game.code, token: res.player.token, playerId: res.player.id })
  })

  socket.on('player:resume', ({ code, token } = {}, ack) => {
    const game = rooms.get(code)
    const player = game?.playerByToken(token)
    if (!player) return reply(ack, { ok: false, error: 'Sitzung abgelaufen – bitte neu beitreten.' })
    attachPlayer(game, player)
    reply(ack, { ok: true, code: game.code, playerId: player.id })
  })

  socket.on('player:vote', ({ targetId } = {}, ack) => {
    const { code, role, playerId } = socket.data
    const game = rooms.get(code)
    if (role !== 'player' || !game) return reply(ack, { ok: false, error: 'Nicht verbunden.' })
    reply(ack, game.castVote(playerId, targetId))
  })

  socket.on('player:leave', (_, ack) => {
    leaveCurrent()
    reply(ack, { ok: true })
  })

  socket.on('disconnect', leaveCurrent)
})

server.listen(PORT, '0.0.0.0', () => {
  const lan = lanAddresses()
  console.log('\n  Wer fliegt? läuft!\n')
  console.log(`  Host (Laptop):     http://localhost:${PORT}/host`)
  if (lan[0]) console.log(`  Handys im WLAN:    http://${lan[0]}:${PORT}`)
  if (PUBLIC_URL) console.log(`  Öffentlich:        ${PUBLIC_URL}`)
  console.log(`  Fragen im Pool:    ${store.all().length}\n`)
})
