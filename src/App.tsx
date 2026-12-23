import { Shell } from './components/Shell'
import { useAppStore } from './store/useAppStore'
import { HomePage } from './pages/HomePage'
import { PlayPage } from './pages/PlayPage'
import { TrainPage } from './pages/TrainPage'
import { ToolsPage } from './pages/ToolsPage'
import { ReviewPage } from './pages/ReviewPage'
import { StatsPage } from './pages/StatsPage'
import { SettingsPage } from './pages/SettingsPage'

export function App() {
  const page = useAppStore((s) => s.page)

  return (
    <Shell hideMobileBottom={page === 'play'}>
      {page === 'home' && <HomePage />}
      {page === 'play' && <PlayPage />}
      {page === 'train' && <TrainPage />}
      {page === 'tools' && <ToolsPage />}
      {page === 'review' && <ReviewPage />}
      {page === 'stats' && <StatsPage />}
      {page === 'settings' && <SettingsPage />}
    </Shell>
  )
}

export default App
