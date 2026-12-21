import React, { useEffect, useState } from 'react'

// Feste 1920×1080-Bühne, auf jede Fenstergröße skaliert (TV, Beamer, OBS-Browserquelle).
export default function Stage({ children, className = '' }) {
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  return (
    <div className="stage-wrap">
      <div className={'stage ' + className} style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  )
}
