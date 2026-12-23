import type { ReactNode } from 'react'
import { useAppStore, type Page } from '../store/useAppStore'
import { unlockAudio, playSfx } from '../utils/audio'

const NAV_ITEMS: { id: Page; label: string; short: string }[] = [
  { id: 'home', label: '首页', short: '首页' },
  { id: 'play', label: '实战对局', short: '实战' },
  { id: 'train', label: '专项训练', short: '训练' },
  { id: 'tools', label: '计算工具', short: '工具' },
  { id: 'review', label: '手牌复盘', short: '复盘' },
  { id: 'stats', label: '数据统计', short: '统计' },
]

export function Shell({ children, hideMobileBottom = false }: { children: ReactNode; hideMobileBottom?: boolean }) {
  const page = useAppStore((s) => s.page)
  const setPage = useAppStore((s) => s.setPage)
  const sound = useAppStore((s) => s.settings.sound)
  const toggleSound = useAppStore((s) => s.toggleSound)

  const go = (p: Page) => {
    unlockAudio()
    playSfx('click', sound)
    setPage(p)
  }

  return (
    <div
      className="min-h-dvh flex flex-col bg-[#0d1714] text-stone-100"
      onPointerDown={unlockAudio}
    >
      {/* 顶部栏：桌面端完整导航，手机端精简只留标题 + 静音 + 设置 */}
      <header
        className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0d1714]/92 backdrop-blur-md"
        style={{ paddingTop: 'var(--sat)' }}
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-5 h-12 sm:h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => go('home')}
            className="flex items-center gap-2 text-left shrink-0 cursor-pointer"
          >
            <span className="w-6 h-6 rounded-full bg-amber-400/90 text-[#0d1714] text-xs font-black flex items-center justify-center">
              ♠
            </span>
            <span className="text-sm sm:text-base font-semibold tracking-wide text-stone-100">
              德州扑克练习室
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.id)}
                className={`px-3 py-1.5 rounded-md text-sm transition cursor-pointer ${
                  page === item.id
                    ? 'bg-white/[0.11] text-amber-200 font-medium'
                    : 'text-stone-300/80 hover:text-stone-100 hover:bg-white/[0.05]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                unlockAudio()
                toggleSound()
              }}
              aria-label={sound ? '关闭音效' : '开启音效'}
              title={sound ? '点击静音' : '点击开启音效'}
              className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1 transition cursor-pointer ${
                sound
                  ? 'text-stone-200 hover:bg-white/[0.08]'
                  : 'text-stone-400 bg-white/[0.06]'
              }`}
            >
              <span>{sound ? '🔊' : '🔇'}</span>
              <span className="hidden sm:inline">{sound ? '音效开' : '已静音'}</span>
            </button>
            <button
              type="button"
              onClick={() => go('settings')}
              className={`h-8 px-2.5 rounded-md text-xs sm:text-sm transition cursor-pointer ${
                page === 'settings'
                  ? 'bg-white/[0.11] text-amber-200'
                  : 'text-stone-300 hover:bg-white/[0.08]'
              }`}
            >
              设置
            </button>
          </div>
        </div>
      </header>

      {/* 主体内容 */}
      <main
        className={`flex-1 w-full ${hideMobileBottom ? 'pb-2' : 'pb-20 md:pb-8'}`}
      >
        {children}
      </main>

      {/* 手机竖屏底部导航（避开顶部挤压） */}
      {!hideMobileBottom && (
        <nav
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-white/[0.09] bg-[#0b1310]/95 backdrop-blur-md"
          style={{ paddingBottom: 'var(--sab)' }}
        >
          <div className="grid grid-cols-6 h-14">
            {NAV_ITEMS.map((item) => {
              const active = page === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => go(item.id)}
                  className={`flex flex-col items-center justify-center text-[11px] transition ${
                    active ? 'text-amber-300 font-semibold' : 'text-stone-400'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full mb-1 ${active ? 'bg-amber-300' : 'bg-transparent'}`} />
                  {item.short}
                </button>
              )
            })}
          </div>
        </nav>
      )}
    </div>
  )
}
