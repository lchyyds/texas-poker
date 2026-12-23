import { useEffect } from 'react'
import { Shell } from './components/Shell'
import { useAppStore } from './store/useAppStore'
import { LoginPage } from './pages/LoginPage'
import { LobbyPage } from './pages/LobbyPage'
import { PlayPage } from './pages/PlayPage'
import { FriendsPage } from './pages/FriendsPage'
import { TrainPage } from './pages/TrainPage'
import { ToolsPage } from './pages/ToolsPage'
import { GuidePage } from './pages/GuidePage'
import { AdminPage } from './pages/AdminPage'

export function App() {
  const user = useAppStore((s) => s.user)
  const authChecked = useAppStore((s) => s.authChecked)
  const checkAuth = useAppStore((s) => s.checkAuth)
  const space = useAppStore((s) => s.space)
  const playerPage = useAppStore((s) => s.playerPage)

  useEffect(() => {
    checkAuth()
  }, [checkAuth])

  if (!authChecked) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#0b0c0b] text-stone-400 text-xs tracking-widest">
        正在验证登录状态…
      </div>
    )
  }

  if (!user) {
    return <LoginPage />
  }

  if (space === 'admin' && user.role === 'admin') {
    return (
      <Shell>
        <AdminPage />
      </Shell>
    )
  }

  return (
    <Shell transparentHeader={playerPage === 'lobby'} hideMobileBottom={playerPage === 'play'}>
      {playerPage === 'lobby' && <LobbyPage />}
      {playerPage === 'play' && <PlayPage />}
      {playerPage === 'friends' && <FriendsPage />}
      {playerPage === 'train' && <TrainPage />}
      {playerPage === 'tools' && <ToolsPage />}
      {playerPage === 'guide' && <GuidePage />}
    </Shell>
  )
}

export default App
