import { Shell } from './components/Shell'
import { useAppStore } from './store/useAppStore'
import { LobbyPage } from './pages/LobbyPage'
import { PlayPage } from './pages/PlayPage'
import { TrainPage } from './pages/TrainPage'
import { ToolsPage } from './pages/ToolsPage'
import { AdminPage } from './pages/AdminPage'

export function App() {
  const space = useAppStore((s) => s.space)
  const playerPage = useAppStore((s) => s.playerPage)

  if (space === 'admin') {
    return (
      <Shell>
        <AdminPage />
      </Shell>
    )
  }

  return (
    <Shell
      transparentHeader={playerPage === 'lobby'}
      hideMobileBottom={playerPage === 'play'}
    >
      {playerPage === 'lobby' && <LobbyPage />}
      {playerPage === 'play' && <PlayPage />}
      {playerPage === 'train' && <TrainPage />}
      {playerPage === 'tools' && <ToolsPage />}
    </Shell>
  )
}

export default App
