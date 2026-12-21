import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

// Eine Verbindung pro Seite. onConnect läuft bei jedem (Wieder-)Verbinden –
// dort meldet sich die Rolle neu an (Host-Token, Spieler-Token, Screen-Code).
export function useGameSocket(onConnect) {
  const [state, setState] = useState(null)
  const [connected, setConnected] = useState(false)
  const socketRef = useRef(null)
  const onConnectRef = useRef(onConnect)
  onConnectRef.current = onConnect
  const offsetRef = useRef(0)

  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'], reconnectionDelay: 500, reconnectionDelayMax: 3000 })
    socketRef.current = socket
    socket.on('connect', () => {
      setConnected(true)
      onConnectRef.current?.(socket)
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('state', (s) => {
      if (s?.now) offsetRef.current = s.now - Date.now()
      setState(s)
    })
    // Handy aus dem Standby zurück: sofort neu verbinden statt auf den Backoff zu warten.
    const wake = () => {
      if (document.visibilityState === 'visible' && !socket.connected) socket.connect()
    }
    document.addEventListener('visibilitychange', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      socket.close()
    }
  }, [])

  const emit = (event, payload) =>
    new Promise((resolve) => {
      const s = socketRef.current
      if (!s?.connected) return resolve({ ok: false, error: 'Keine Verbindung zum Server.' })
      s.timeout(5000).emit(event, payload, (err, res) => resolve(err ? { ok: false, error: 'Server antwortet nicht.' } : res))
    })

  return { state, setState, connected, emit, offsetRef, socketRef }
}

// Aktuelle Serverzeit, ~10× pro Sekunde aktualisiert.
export function useServerNow(offsetRef, active = true, interval = 100) {
  const [now, setNow] = useState(() => Date.now() + (offsetRef?.current || 0))
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now() + (offsetRef?.current || 0)), interval)
    return () => clearInterval(id)
  }, [active, interval, offsetRef])
  return now
}

export function roundRemaining(round, now) {
  if (!round) return 0
  if (round.timeUp) return 0
  if (round.paused && round.remaining !== null) return round.remaining
  return Math.max(0, round.endsAt - now)
}

export function answerRemaining(current, now) {
  if (!current) return null
  if (current.answerRemaining !== null && current.answerRemaining !== undefined) return current.answerRemaining
  if (!current.answerEndsAt) return null
  return Math.max(0, current.answerEndsAt - now)
}

export function formatTime(ms) {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

let infoPromise
export function getServerInfo() {
  infoPromise ||= fetch('/api/info').then((r) => r.json()).catch(() => ({ lan: [] }))
  return infoPromise
}

// Basis-URL, die Handys erreichen können (nicht "localhost").
export async function publicBase() {
  const info = await getServerInfo()
  if (info.publicUrl) return info.publicUrl
  const { hostname, port, protocol, origin } = window.location
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (local && info.lan?.[0]) return `${protocol}//${info.lan[0]}${port ? ':' + port : ''}`
  return origin
}

export const qrUrl = (text) => `/api/qr?text=${encodeURIComponent(text)}`

export function playerName(state, id) {
  return state?.players?.find((p) => p.id === id)?.name ?? '?'
}

// Entspricht normalizeAnswer auf dem Server.
export function normalizeAnswer(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/^(der|die|das|ein|eine|the)\s+/, '')
    .replace(/[^a-z0-9]/g, '')
}
