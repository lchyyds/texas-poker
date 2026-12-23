import type { ReactNode } from 'react'
import { useAppStore, type AdminPage, type PlayerPage } from '../store/useAppStore'
import { unlockAudio, playSfx } from '../utils/audio'

const PLAYER_NAV: { id: PlayerPage; label: string }[] = [
  { id: 'lobby', label: '大厅' },
  { id: 'play', label: '上桌' },
  { id: 'train', label: '特训' },
  { id: 'tools', label: '计算' },
]

const ADMIN_NAV: { id: AdminPage; label: string }[] = [
  { id: 'overview', label: '总览' },
  { id: 'hands', label: '牌局库' },
  { id: 'bots', label: '对手参数' },
  { id: 'database', label: '数据库' },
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
  const space = useAppStore((s) => s.space)
  const playerPage = useAppStore((s) => s.playerPage)
  const adminPage = useAppStore((s) => s.adminPage)
  const setPlayerPage = useAppStore((s) => s.setPlayerPage)
  const setAdminPage = useAppStore((s) => s.setAdminPage)
  const sound = useAppStore((s) => s.settings.sound)
  const toggleSound = useAppStore((s) => s.toggleSound)

  const goPlayer = (p: PlayerPage) => {
    unlockAudio()
    playSfx('click', sound)
    setPlayerPage(p)
  }
  const goAdmin = (p: AdminPage) => {
    unlockAudio()
    playSfx('click', sound)
    setAdminPage(p)
  }

  return (
    <div
      className="min-h-dvh flex flex-col bg-[#0b0c0b] text-[#f4f1ea]"
      onPointerDown={unlockAudio}
    >
      {/* 极简顶部导航：无方框堆砌，靠底部细线指示当前页 */}
      <header
        className={`fixed top-0 left-0 right-0 z-40 transition-colors ${
          transparentHeader
            ? 'bg-gradient-to-b from-black/75 via-black/35 to-transparent'
            : 'bg-[#0b0c0b]/88 backdrop-blur-md border-b hairline'
        }`}
        style={{ paddingTop: 'var(--sat)' }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* 品牌标识 */}
          <button
            type="button"
            onClick={() => (space === 'player' ? goPlayer('lobby') : goAdmin('overview'))}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer group"
          >
            <span className="text-[var(--gold-bright)] text-lg leading-none select-none">♠</span>
            <span className="text-[14px] sm:text-[15px] font-medium tracking-[0.06em] text-[#f4f1ea]">
              {space === 'player' ? '黑桃练习室' : '黑桃 · 管理间'}
            </span>
          </button>

          {/* 桌面端居中导航（仅文字 + 下划线） */}
          <nav className="hidden md:flex items-center gap-7">
            {space === 'player'
              ? PLAYER_NAV.map((item) => {
                  const active = playerPage === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => goPlayer(item.id)}
                      className={`relative h-14 flex items-center text-[13px] tracking-[0.08em] transition cursor-pointer ${
                        active ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'
                      }`}
                    >
                      {item.label}
                      {active && (
                        <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />
                      )}
                    </button>
                  )
                })
              : ADMIN_NAV.map((item) => {
                  const active = adminPage === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => goAdmin(item.id)}
                      className={`relative h-14 flex items-center text-[13px] tracking-[0.06em] transition cursor-pointer ${
                        active ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'
                      }`}
                    >
                      {item.label}
                      {active && (
                        <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />
                      )}
                    </button>
                  )
                })}
          </nav>

          {/* 右侧：静音 + 玩家间/管理间切换 */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => { unlockAudio(); toggleSound() }}
              aria-label={sound ? '关闭音效' : '开启音效'}
              className="text-stone-300/85 hover:text-white text-xs tracking-wide transition cursor-pointer px-1.5 py-1"
            >
              {sound ? '声开' : '静音'}
            </button>

            <span className="w-px h-3.5 bg-white/15" />

            <button
              type="button"
              onClick={() => (space === 'player' ? goAdmin('overview') : goPlayer('lobby'))}
              className="text-xs tracking-[0.08em] text-[var(--gold-bright)] hover:text-white transition cursor-pointer px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12]"
            >
              {space === 'player' ? '管理间' : '返回玩家间'}
            </button>
          </div>
        </div>
      </header>

      {/* 内容区 */}
      <main
        className={`flex-1 w-full ${transparentHeader ? '' : 'pt-14'} ${
          hideMobileBottom ? 'pb-2' : 'pb-18 md:pb-8'
        }`}
      >
        {children}
      </main>

      {/* 手机竖屏底部导航（清爽无方框） */}
      {!hideMobileBottom && (
        <nav
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t hairline bg-[#0b0c0b]/94 backdrop-blur-md"
          style={{ paddingBottom: 'var(--sab)' }}
        >
          <div className={`grid h-14 ${space === 'player' ? 'grid-cols-4' : 'grid-cols-5'}`}>
            {space === 'player'
              ? PLAYER_NAV.map((item) => {
                  const active = playerPage === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => goPlayer(item.id)}
                      className={`relative flex flex-col items-center justify-center text-xs tracking-wider transition ${
                        active ? 'text-[#f0cf8c] font-medium' : 'text-stone-400'
                      }`}
                    >
                      {active && <span className="absolute top-0 w-7 h-[1.5px] bg-[var(--gold)]" />}
                      {item.label}
                    </button>
                  )
                })
              : ADMIN_NAV.map((item) => {
                  const active = adminPage === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => goAdmin(item.id)}
                      className={`relative flex flex-col items-center justify-center text-[11px] transition ${
                        active ? 'text-[#f0cf8c] font-medium' : 'text-stone-400'
                      }`}
                    >
                      {active && <span className="absolute top-0 w-6 h-[1.5px] bg-[var(--gold)]" />}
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
