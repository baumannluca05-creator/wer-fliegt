// Raumverwaltung: 4-stellige Codes, Fragen-Auswahl, Aufräumen alter Räume.
import { Game } from './game.js'

const ROOM_TTL_MS = 12 * 60 * 60 * 1000 // 12 h ohne Aktivität → weg

export class RoomRegistry {
  constructor({ store, onRoomChange }) {
    this.store = store
    this.onRoomChange = onRoomChange
    this.rooms = new Map()
    this.questionSource = {
      pick: (filter, usedIds) => {
        const pool = store.all().filter(
          (q) =>
            !usedIds.has(q.id) &&
            (!filter.categories || filter.categories.includes(q.cat)) &&
            (!filter.difficulties || filter.difficulties.includes(q.diff)),
        )
        if (!pool.length) return null
        return pool[Math.floor(Math.random() * pool.length)]
      },
      count: (filter) =>
        store.all().filter(
          (q) =>
            (!filter.categories || filter.categories.includes(q.cat)) &&
            (!filter.difficulties || filter.difficulties.includes(q.diff)),
        ).length,
    }
    this.cleanup = setInterval(() => this.sweep(), 10 * 60 * 1000)
    this.cleanup.unref?.()
  }

  newCode() {
    for (let i = 0; i < 1000; i++) {
      const code = String(Math.floor(1000 + Math.random() * 9000))
      if (!this.rooms.has(code)) return code
    }
    throw new Error('Keine freien Raumcodes')
  }

  create() {
    const code = this.newCode()
    const game = new Game({
      code,
      questions: this.questionSource,
      onChange: () => this.onRoomChange(game),
    })
    this.rooms.set(code, game)
    return game
  }

  get(code) {
    return this.rooms.get(String(code || '').trim())
  }

  sweep() {
    const now = Date.now()
    for (const [code, game] of this.rooms) {
      if (now - game.lastActivity > ROOM_TTL_MS) {
        game.clearAllTimers()
        this.rooms.delete(code)
      }
    }
  }
}
