// Alle Sounds werden live mit der Web Audio API erzeugt – keine Audiodateien, keine Lizenzfragen.
let ctx = null
let master = null
let muted = false

export function audioContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = 0.8
    master.connect(ctx.destination)
  }
  return ctx
}

export function unlockAudio() {
  const c = audioContext()
  if (c && c.state === 'suspended') return c.resume()
  return Promise.resolve()
}

export function audioReady() {
  return Boolean(ctx && ctx.state === 'running')
}

export function setMuted(v) {
  muted = v
  if (master) master.gain.value = v ? 0 : 0.8
}
export const isMuted = () => muted

function tone({ freq = 440, type = 'sine', start = 0, dur = 0.2, vol = 0.3, slideTo = null, attack = 0.005 }) {
  const c = audioContext()
  if (!c || muted) return
  const t0 = c.currentTime + start
  const osc = c.createOscillator()
  const g = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g).connect(master)
  osc.start(t0)
  osc.stop(t0 + dur + 0.05)
}

let noiseBuffer = null
function noise({ start = 0, dur = 0.1, vol = 0.3, filter = 1200, type = 'bandpass', q = 1 }) {
  const c = audioContext()
  if (!c || muted) return
  if (!noiseBuffer) {
    noiseBuffer = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = noiseBuffer.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const t0 = c.currentTime + start
  const src = c.createBufferSource()
  src.buffer = noiseBuffer
  const f = c.createBiquadFilter()
  f.type = type
  f.frequency.value = filter
  f.Q.value = q
  const g = c.createGain()
  g.gain.setValueAtTime(vol, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(f).connect(g).connect(master)
  src.start(t0, Math.random())
  src.stop(t0 + dur + 0.05)
}

export const sfx = {
  tick(last = false) {
    tone({ freq: last ? 1400 : 1000, type: 'square', dur: 0.05, vol: 0.12 })
    noise({ dur: 0.03, vol: 0.15, filter: 4000, type: 'highpass' })
  },
  correct() {
    tone({ freq: 880, type: 'triangle', dur: 0.18, vol: 0.35 })
    tone({ freq: 1318.5, type: 'triangle', start: 0.09, dur: 0.35, vol: 0.35 })
  },
  wrong() {
    tone({ freq: 160, type: 'sawtooth', dur: 0.45, vol: 0.25 })
    tone({ freq: 166, type: 'square', dur: 0.45, vol: 0.12 })
  },
  timeout() {
    tone({ freq: 400, type: 'square', dur: 0.12, vol: 0.15 })
    tone({ freq: 300, type: 'square', start: 0.14, dur: 0.2, vol: 0.15 })
  },
  timeup() {
    // Gong
    ;[110, 220, 331, 442].forEach((f, i) => tone({ freq: f, type: 'sine', dur: 2.2, vol: 0.25 / (i + 1), attack: 0.01 }))
    noise({ dur: 0.4, vol: 0.2, filter: 600 })
  },
  roundstart() {
    ;[523, 659, 784].forEach((f, i) => tone({ freq: f, type: 'triangle', start: i * 0.1, dur: 0.25, vol: 0.25 }))
  },
  vote() {
    tone({ freq: 220, type: 'sawtooth', dur: 0.6, vol: 0.12, slideTo: 440 })
    tone({ freq: 330, type: 'triangle', start: 0.3, dur: 0.6, vol: 0.2 })
  },
  drumroll(seconds = 3.6) {
    // Wirbel: dichte Snare-Schläge, lauter werdend, dann Becken
    const hits = Math.floor(seconds * 22)
    for (let i = 0; i < hits; i++) {
      const p = i / hits
      noise({ start: i / 22, dur: 0.06, vol: 0.08 + 0.25 * p, filter: 1800, q: 0.8 })
    }
    noise({ start: seconds, dur: 1.4, vol: 0.4, filter: 6000, type: 'highpass' })
    tone({ freq: 98, type: 'sine', start: seconds, dur: 0.5, vol: 0.5, slideTo: 50 })
  },
  eliminated() {
    // Absturz: fallender Ton + Knall
    tone({ freq: 880, type: 'sawtooth', dur: 1.1, vol: 0.22, slideTo: 60 })
    tone({ freq: 440, type: 'square', start: 0.05, dur: 1.1, vol: 0.1, slideTo: 40 })
    noise({ start: 1.0, dur: 0.9, vol: 0.5, filter: 300, type: 'lowpass' })
    tone({ freq: 60, type: 'sine', start: 1.0, dur: 0.8, vol: 0.6, slideTo: 30 })
  },
  lifelost() {
    noise({ dur: 0.25, vol: 0.35, filter: 2500 }) // Knacks
    tone({ freq: 523, type: 'triangle', start: 0.1, dur: 0.3, vol: 0.25 })
    tone({ freq: 392, type: 'triangle', start: 0.35, dur: 0.3, vol: 0.25 })
    tone({ freq: 311, type: 'triangle', start: 0.6, dur: 0.6, vol: 0.25 })
  },
  tie() {
    tone({ freq: 440, type: 'square', dur: 0.15, vol: 0.12 })
    tone({ freq: 440, type: 'square', start: 0.25, dur: 0.15, vol: 0.12 })
    tone({ freq: 466, type: 'square', start: 0.5, dur: 0.4, vol: 0.12 })
  },
  final() {
    ;[392, 523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, type: 'sawtooth', start: i * 0.12, dur: 0.3, vol: 0.12 }))
  },
  suddendeath() {
    tone({ freq: 70, type: 'sawtooth', dur: 1.5, vol: 0.3 })
    tone({ freq: 74, type: 'sawtooth', dur: 1.5, vol: 0.2 })
  },
  winner() {
    const notes = [523, 523, 523, 659, 784, 659, 784, 1046]
    const times = [0, 0.15, 0.3, 0.45, 0.75, 1.0, 1.15, 1.4]
    notes.forEach((f, i) => tone({ freq: f, type: 'triangle', start: times[i], dur: i === notes.length - 1 ? 1.2 : 0.2, vol: 0.3 }))
    for (let i = 0; i < 6; i++) noise({ start: 1.4 + i * 0.08, dur: 0.3, vol: 0.12, filter: 5000, type: 'highpass' })
  },
  start() {
    this.roundstart()
  },
  bonus() {
    tone({ freq: 660, type: 'triangle', dur: 0.15, vol: 0.25, slideTo: 990 })
  },
}

export function playFx(type) {
  const fn = sfx[type]
  if (fn) fn.call(sfx)
}
