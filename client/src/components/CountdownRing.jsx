import React from 'react'
import { formatTime } from '../socket.js'

// Countdown-Ring: fraction 1 → voll, 0 → leer. Unter 10 s rot und pulsierend.
export default function CountdownRing({ remaining, total, size = 420, stroke = 26, label, sub, paused }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const fraction = total ? Math.max(0, Math.min(1, remaining / total)) : 0
  const urgent = remaining > 0 && remaining <= 10_000
  return (
    <div className={'ring' + (urgent ? ' urgent' : '') + (paused ? ' paused' : '')} style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="ring-bar"
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - fraction)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-center">
        <div className="ring-time" style={{ fontSize: size * 0.27 }}>{label ?? formatTime(remaining)}</div>
        {sub && <div className="ring-sub" style={{ fontSize: Math.max(14, size * 0.06) }}>{sub}</div>}
      </div>
    </div>
  )
}
