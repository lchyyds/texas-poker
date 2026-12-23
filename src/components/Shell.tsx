import type { ReactNode } from 'react'
import { useAppStore, type AdminPage, type PlayerPage } from '../store/useAppStore'
import { unlockAudio, playSfx } from '../utils/audio'

const PLAYER_NAV: { id: PlayerPage; label: string }[] = [
  { id: 'lobby', label: '大厅' },
  { id: 'play', label: '上桌' },
  { id: 'friends', label: '好友' },
  { id: 'train', label: '特训' },
  { id: 'tools', label: '计算' },
  { id: 'guide', label: '指南' },
]

const ADMIN_NAV: { id: AdminPage; label: string }[] = [
  { id: 'overview', label: '总览' },
  { id: 'users', label: '用户' },
  { id: 'rooms', label: '房间' },
  { id: 'hands', label: '牌局' },
  { id: 'bots', label: '参数' },
  { id: 'database', label: '数据' },
  { id: 'settings', label: '设置' },
]

export function Shell({
  children,
  transparentHeader = false,
  hideMobileBottom = false,
}: {
  children: ReactNode
  transparentHeader?: boolean
  hideMobileBottom?: boolean
}) {
  const user = useAppStore((s) => s.user)
  const logout = useAppStore((s) => s.logout)
  const space = useAppStore((s) => s.space)
  const playerPage = useAppStore((s) => s.playerPage)
  const adminPage = useAppStore((s) => s.adminPage)
  const setPlayerPage = useAppStore((s) => s.setPlayerPage)
  const setAdminPage = useAppStore((s) => s.setAdminPage)
  const sound = useAppStore((s) => s.settings.sound)
  const toggleSound = useAppStore((s) => s.toggleSound)
  const isAdmin = user?.role === 'admin'

  const goPlayer = (p: PlayerPage) => { unlockAudio(); playSfx('click', sound); setPlayerPage(p) }
  const goAdmin = (p: AdminPage) => { unlockAudio(); playSfx('click', sound); setAdminPage(p) }

  return (
    <div className="min-h-dvh flex flex-col bg-[#0b0c0b] text-[#f4f1ea]" onPointerDown={unlockAudio}>
      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-colors ${
          transparentHeader
            ? 'bg-gradient-to-b from-black/75 via-black/35 to-transparent'
            : 'bg-[#0b0c0b]/90 backdrop-blur-md border-b hairline'
        }`}
        style={{ paddingTop: 'var(--sat)' }}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => (space === 'player' ? goPlayer('lobby') : goAdmin('overview'))}
            className="flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <span className="text-[var(--gold-bright)] text-lg leading-none select-none">♠</span>
            <span className="text-[13px] sm:text-[15px] font-medium tracking-[0.06em] text-[#f4f1ea]">
              {space === 'player' ? '黑桃练习室' : '管理间'}
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6">
            {space === 'player'
              ? PLAYER_NAV.map((item) => {
                  const active = playerPage === item.id
                  return (
                    <button key={item.id} type="button" onClick={() => goPlayer(item.id)} className={`relative h-14 flex items-center text-[13px] tracking-[0.06em] transition cursor-pointer ${active ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'}`}>
                      {item.label}
                      {active && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
                    </button>
                  )
                })
              : ADMIN_NAV.map((item) => {
                  const active = adminPage === item.id
                  return (
                    <button key={item.id} type="button" onClick={() => goAdmin(item.id)} className={`relative h-14 flex items-center text-[13px] tracking-[0.05em] transition cursor-pointer ${active ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'}`}>
                      {item.label}
                      {active && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
                    </button>
                  )
                })}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0 text-xs">
            <span className="hidden sm:inline text-stone-400 max-w-[90px] truncate">{user?.displayName}</span>
            <button type="button" onClick={() => { unlockAudio(); toggleSound() }} className="text-stone-300/85 hover:text-white cursor-pointer px-1">
              {sound ? '声开' : '静音'}
            </button>
            {isAdmin && (
              <>
                <span className="w-px h-3 bg-white/15" />
                <button
                  type="button"
                  onClick={() => (space === 'player' ? goAdmin('overview') : goPlayer('lobby'))}
                  className="text-[var(--gold-bright)] hover:text-white cursor-pointer px-2 py-1 rounded-full bg-white/[0.06]"
                >
                  {space === 'player' ? '管理间' : '玩家间'}
                </button>
              </>
            )}
            <button type="button" onClick={logout} className="text-stone-500 hover:text-stone-200 cursor-pointer px-1">
              退出
            </button>
          </div>
        </div>
      </header>

      <main className={`flex-1 w-full ${transparentHeader ? '' : 'pt-14'} ${hideMobileBottom ? 'pb-2' : 'pb-18 md:pb-8'}`}>
        {children}
      </main>

      {!hideMobileBottom && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t hairline bg-[#0b0c0b]/95 backdrop-blur-md" style={{ paddingBottom: 'var(--sab)' }}>
          <div className={`grid h-14 ${space === 'player' ? 'grid-cols-6' : 'grid-cols-7'}`}>
            {space === 'player'
              ? PLAYER_NAV.map((item) => {
                  const active = playerPage === item.id
                  return (
                    <button key={item.id} type="button" onClick={() => goPlayer(item.id)} className={`relative flex flex-col items-center justify-center text-[11px] transition ${active ? 'text-[#f0cf8c] font-medium' : 'text-stone-400'}`}>
                      {active && <span className="absolute top-0 w-6 h-[1.5px] bg-[var(--gold)]" />}
                      {item.label}
                    </button>
                  )
                })
              : ADMIN_NAV.map((item) => {
                  const active = adminPage === item.id
                  return (
                    <button key={item.id} type="button" onClick={() => goAdmin(item.id)} className={`relative flex flex-col items-center justify-center text-[10px] transition ${active ? 'text-[#f0cf8c] font-medium' : 'text-stone-400'}`}>
                      {active && <span className="absolute top-0 w-5 h-[1.5px] bg-[var(--gold)]" />}
                      {item.label}
                    </button>
                  )
                })}
          </div>
        </nav>
      )}
    </div>
  )
}
