import { useLayoutEffect, type ReactNode } from 'react'
import {
  BookOpen, Calculator, ChartNoAxesCombined, ChartPie, ChevronLeft, Database, House, Layers,
  LogOut, Settings, SlidersHorizontal, Spade, Target, Users, Volume2, VolumeX,
  type LucideIcon,
} from 'lucide-react'
import { useAppStore, type AdminPage, type PlayerPage } from '../store/useAppStore'
import { unlockAudio, playSfx } from '../utils/audio'
import { Brand } from './Brand'
import './shell.css'

type NavItem<T> = { id: T; label: string; icon: LucideIcon }

const PLAYER_NAV: NavItem<PlayerPage>[] = [
  { id: 'lobby', label: '大厅', icon: House },
  { id: 'play', label: '上桌', icon: Spade },
  { id: 'friends', label: '好友', icon: Users },
  { id: 'train', label: '特训', icon: Target },
  { id: 'tools', label: '计算', icon: Calculator },
  { id: 'guide', label: '指南', icon: BookOpen },
]

const ADMIN_NAV: NavItem<AdminPage>[] = [
  { id: 'overview', label: '总览', icon: ChartPie },
  { id: 'users', label: '用户', icon: Users },
  { id: 'rooms', label: '房间', icon: Layers },
  { id: 'hands', label: '牌局', icon: ChartNoAxesCombined },
  { id: 'bots', label: '参数', icon: SlidersHorizontal },
  { id: 'database', label: '数据', icon: Database },
  { id: 'settings', label: '设置', icon: Settings },
]

function Navigation<T extends string>({ items, active, onNavigate, mobile = false }: {
  items: NavItem<T>[]
  active: T
  onNavigate: (page: T) => void
  mobile?: boolean
}) {
  return (
    <nav className={mobile ? 'bottom-nav' : 'desktop-nav'} aria-label="主导航">
      {items.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" onClick={() => onNavigate(id)} aria-current={id === active ? 'page' : undefined}>
          {mobile && <span className="nav-icon"><Icon size={19} /></span>}
          <span className="nav-label">{label}</span>
        </button>
      ))}
    </nav>
  )
}

export function Shell({ children, transparentHeader = false, hideMobileBottom = false }: {
  children: ReactNode
  transparentHeader?: boolean
  hideMobileBottom?: boolean
}) {
  const user = useAppStore((s) => s.user)
  const syncStatus = useAppStore((s) => s.syncStatus)
  const logout = useAppStore((s) => s.logout)
  const space = useAppStore((s) => s.space)
  const playerPage = useAppStore((s) => s.playerPage)
  const adminPage = useAppStore((s) => s.adminPage)
  const setPlayerPage = useAppStore((s) => s.setPlayerPage)
  const setAdminPage = useAppStore((s) => s.setAdminPage)
  const sound = useAppStore((s) => s.settings.sound)
  const toggleSound = useAppStore((s) => s.toggleSound)
  const isPlayer = space === 'player'
  const page = isPlayer ? playerPage : adminPage

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [page])

  const goPlayer = (p: PlayerPage) => { unlockAudio(); playSfx('click', sound); setPlayerPage(p) }
  const goAdmin = (p: AdminPage) => { unlockAudio(); playSfx('click', sound); setAdminPage(p) }
  const nav = (mobile = false) => isPlayer
    ? <Navigation items={PLAYER_NAV} active={playerPage} onNavigate={goPlayer} mobile={mobile} />
    : <Navigation items={ADMIN_NAV} active={adminPage} onNavigate={goAdmin} mobile={mobile} />
  const syncLabel = syncStatus === 'ok' ? '已同步' : syncStatus === 'syncing' ? '同步中' : '尚未同步'
  const soundLabel = sound ? '关闭音效' : '开启音效'

  return (
    <div className={`app-shell${transparentHeader ? ' at-lobby' : ''}${hideMobileBottom ? ' no-dock' : ''}`} onPointerDown={unlockAudio}>
      <header className="top-bar">
        <div className="top-row">
          <button type="button" className="items-center" aria-label={isPlayer ? '返回大厅' : '返回管理总览'} onClick={() => isPlayer ? goPlayer('lobby') : goAdmin('overview')}>
            {hideMobileBottom && <ChevronLeft className="md:hidden text-[var(--muted)] -ml-2 mr-1" size={18} />}
            <Brand admin={!isPlayer} />
          </button>
          {nav()}
          <div className="account-bar">
            {user?.role === 'admin' && (
              <button type="button" className="space-switch" onClick={() => isPlayer ? goAdmin('overview') : goPlayer('lobby')}>
                {isPlayer ? '管理间' : '玩家间'}
              </button>
            )}
            <button type="button" className="bar-action" onClick={() => { unlockAudio(); toggleSound() }} title={soundLabel} aria-label={soundLabel}>
              {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}
            </button>
            <span className="account-identity" title={`${user?.displayName} · ${syncLabel}`}>
              <span className="account-avatar" data-status={syncStatus} aria-hidden="true">{Array.from(user?.displayName || '我')[0]}</span>
              <span className="account-name">{user?.displayName}</span>
              <span className="sr-only">{syncLabel}</span>
            </span>
            <button type="button" className="bar-action" aria-label="退出登录" title="退出登录" onClick={logout}>
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>
      <main className="app-main">{children}</main>
      {!hideMobileBottom && nav(true)}
    </div>
  )
}
