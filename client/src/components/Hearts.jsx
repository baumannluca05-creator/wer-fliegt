import React from 'react'

const HEART = 'M12 21s-7.5-4.6-10-9.3C.4 8.6 2 4.5 6 4c2.2-.3 4.3.8 6 3 1.7-2.2 3.8-3.3 6-3 4 .5 5.6 4.6 4 7.7C19.5 16.4 12 21 12 21z'

export function Heart({ filled = true, size = 28, breaking = false }) {
  if (breaking) {
    return (
      <span className="heart breaking" style={{ width: size, height: size }}>
        <svg viewBox="0 0 24 24" className="heart empty ghost"><path d={HEART} /></svg>
        <svg viewBox="0 0 24 24" className="half left"><path d={HEART} style={{ clipPath: 'polygon(0 0, 52% 0, 44% 35%, 56% 55%, 46% 100%, 0 100%)' }} /></svg>
        <svg viewBox="0 0 24 24" className="half right"><path d={HEART} style={{ clipPath: 'polygon(52% 0, 100% 0, 100% 100%, 46% 100%, 56% 55%, 44% 35%)' }} /></svg>
      </span>
    )
  }
  return (
    <svg viewBox="0 0 24 24" className={'heart ' + (filled ? 'full' : 'empty')} style={{ width: size, height: size }}>
      <path d={HEART} />
    </svg>
  )
}

// Zeigt aktuelle Leben; `max` leere Herzen auffüllen, `breakIndex` = das Herz, das gerade zerbricht.
export default function Hearts({ lives, max, size = 28, breakIndex = -1 }) {
  const total = Math.max(max ?? lives, lives, breakIndex + 1)
  return (
    <span className="hearts">
      {Array.from({ length: total }, (_, i) =>
        i === breakIndex ? <Heart key={i} size={size} breaking /> : <Heart key={i} size={size} filled={i < lives} />,
      )}
    </span>
  )
}
