import React from 'react'

export default function Logo({ size = 64 }) {
  return (
    <div className="logo" style={{ fontSize: size }}>
      <span className="logo-wer">WER</span>
      <span className="logo-fliegt">FLIEGT</span>
      <span className="logo-q">?</span>
    </div>
  )
}
