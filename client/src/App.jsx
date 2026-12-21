import React from 'react'
import Host from './host/Host.jsx'
import Screen from './screen/Screen.jsx'
import Player from './player/Player.jsx'
import Editor from './host/Editor.jsx'

// Mini-Routing ohne Bibliothek: /host, /screen/1234, /editor, sonst Handy (/ oder /join/1234)
export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/host') return <Host />
  if (path === '/editor') return <Editor />
  const screen = path.match(/^\/screen(?:\/(\d{4}))?$/)
  if (screen) return <Screen code={screen[1] || ''} />
  const join = path.match(/^\/join\/(\d{4})$/)
  return <Player initialCode={join ? join[1] : ''} />
}
