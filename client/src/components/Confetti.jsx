import React, { useEffect, useRef } from 'react'

const COLORS = ['#ffd400', '#ff3b5c', '#2ee59d', '#4cc9ff', '#ffffff', '#b06bff']

export default function Confetti({ width = 1920, height = 1080, count = 260 }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const g = canvas.getContext('2d')
    const parts = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: -Math.random() * height,
      w: 10 + Math.random() * 14,
      h: 6 + Math.random() * 10,
      vy: 2.5 + Math.random() * 4.5,
      vx: -2 + Math.random() * 4,
      rot: Math.random() * Math.PI,
      vr: -0.15 + Math.random() * 0.3,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      wobble: Math.random() * 10,
    }))
    let raf
    const step = () => {
      g.clearRect(0, 0, width, height)
      for (const p of parts) {
        p.y += p.vy
        p.wobble += 0.05
        p.x += p.vx + Math.sin(p.wobble) * 1.2
        p.rot += p.vr
        if (p.y > height + 20) {
          p.y = -20
          p.x = Math.random() * width
        }
        g.save()
        g.translate(p.x, p.y)
        g.rotate(p.rot)
        g.fillStyle = p.color
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.wobble)))
        g.restore()
      }
      raf = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(raf)
  }, [width, height, count])
  return <canvas ref={ref} width={width} height={height} className="confetti" />
}
