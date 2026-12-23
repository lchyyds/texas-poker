import { useEffect, useState } from 'react'
import lobbyBg from '../assets/art/lobby-bg.jpg'
import { db, todayStr } from '../db/db'
import { useAppStore } from '../store/useAppStore'

export function LobbyPage() {
  const user = useAppStore((s) => s.user)
  const syncStatus = useAppStore((s) => s.syncStatus)
  const setPlayerPage = useAppStore((s) => s.setPlayerPage)
  const setAdminPage = useAppStore((s) => s.setAdminPage)
  const setTrainSub = useAppStore((s) => s.setTrainSub)
  const setToolSub = useAppStore((s) => s.setToolSub)

  const [todayHands, setTodayHands] = useState(0)
  const [netBB, setNetBB] = useState(0)
  const [todayDrills, setTodayDrills] = useState(0)
  const [wrongCount, setWrongCount] = useState(0)
  void setToolSub

  useEffect(() => {
    const today = todayStr()
    Promise.all([
      db.hands.where('date').equals(today).count(),
      db.hands.toArray(),
      db.drills.where('date').equals(today).count(),
      db.wrongs.count(),
    ]).then(([th, allHands, td, wc]) => {
      setTodayHands(th)
      setNetBB(allHands.reduce((a, h) => a + h.heroNetBB, 0))
      setTodayDrills(td)
      setWrongCount(wc)
    })
  }, [syncStatus])

  return (
    <div className="relative min-h-dvh w-full overflow-hidden flex flex-col justify-between">
      {/* 全屏俱乐部背景摄影 */}
      <img
        src={lobbyBg}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover object-[72%_center] scale-[1.01]"
      />
      {/* 渐层暗角：左侧留出干净的排版呼吸空间，右侧保留暖光牌桌层次 */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(95deg, rgba(10,11,10,0.92) 0%, rgba(10,11,10,0.72) 44%, rgba(10,11,10,0.28) 78%, rgba(10,11,10,0.55) 100%)',
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(10,11,10,0.45) 0%, transparent 25%, transparent 68%, rgba(10,11,10,0.92) 100%)',
        }}
      />

      {/* 中部主视觉排版 —— 零矩形框，纯字体层次与留白 */}
      <div className="relative z-10 max-w-6xl w-full mx-auto px-6 sm:px-10 pt-28 sm:pt-36 pb-10 flex-1 flex flex-col justify-center">
        <div className="max-w-xl space-y-6">
          <div className="flex items-center gap-3 text-[11px] tracking-[0.26em] text-[var(--gold)] uppercase">
            <span className="w-8 h-px bg-[var(--gold)]/70" />
            <span>私人德州练习室</span>
          </div>

          <h1 className="font-display text-4xl sm:text-6xl leading-[1.12] text-[#f7f3ea] font-normal">
            每一次下注，<br />
            都算得清清楚楚。
          </h1>

          <p className="text-sm sm:text-[15px] leading-relaxed text-stone-300/85 max-w-md">
            全量离线胜率数据库与精确穷举引擎，零大模型猜测。
            上桌即开局，每手牌的赔率推导与对手理由都能复盘核对。
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => setPlayerPage('play')}
              className="btn-gold px-8 py-3.5 rounded-full text-sm font-semibold tracking-[0.12em] transition cursor-pointer"
            >
              入座开局
            </button>
            <button
              type="button"
              onClick={() => setPlayerPage('friends')}
              className="text-sm text-stone-200 hover:text-[var(--gold-bright)] tracking-[0.08em] border-b border-white/25 hover:border-[var(--gold)] pb-1 transition cursor-pointer"
            >
              好友联机
            </button>
            <button
              type="button"
              onClick={() => { setTrainSub('preflop'); setPlayerPage('train') }}
              className="text-sm text-stone-300/85 hover:text-[var(--gold-bright)] tracking-[0.08em] pb-1 transition cursor-pointer"
            >
              专项特训
            </button>
            <button
              type="button"
              onClick={() => setPlayerPage('guide')}
              className="text-sm text-stone-300/85 hover:text-[var(--gold-bright)] tracking-[0.08em] pb-1 transition cursor-pointer"
            >
              规则打法
            </button>
          </div>
        </div>
      </div>

      {/* 底部极简数据带（只用细竖线分隔，不用方块） */}
      <div className="relative z-10 max-w-6xl w-full mx-auto px-6 sm:px-10 pb-20 md:pb-10">
        <div className="border-t hairline pt-5 flex flex-wrap items-center justify-between gap-y-4 gap-x-8">
          <div className="flex flex-wrap items-center gap-x-7 sm:gap-x-10 gap-y-3">
            <div>
              <div className="text-[11px] tracking-[0.14em] text-stone-400">今日实战</div>
              <div className="mt-0.5 text-xl font-medium tabular-nums text-[#f5f1e8]">
                {todayHands} <span className="text-xs text-stone-400 font-normal">手</span>
              </div>
            </div>
            <span className="hidden sm:block w-px h-7 bg-white/10" />
            <div>
              <div className="text-[11px] tracking-[0.14em] text-stone-400">累计盈亏</div>
              <div
                className={`mt-0.5 text-xl font-medium tabular-nums ${
                  netBB > 0 ? 'text-emerald-300' : netBB < 0 ? 'text-rose-300' : 'text-[#f5f1e8]'
                }`}
              >
                {netBB >= 0 ? '+' : ''}{netBB.toFixed(1)} <span className="text-xs text-stone-400 font-normal">BB</span>
              </div>
            </div>
            <span className="hidden sm:block w-px h-7 bg-white/10" />
            <div>
              <div className="text-[11px] tracking-[0.14em] text-stone-400">今日特训</div>
              <div className="mt-0.5 text-xl font-medium tabular-nums text-[#f5f1e8]">
                {todayDrills} <span className="text-xs text-stone-400 font-normal">题</span>
              </div>
            </div>
            {wrongCount > 0 && (
              <>
                <span className="hidden sm:block w-px h-7 bg-white/10" />
                <button
                  type="button"
                  onClick={() => { setTrainSub('menu'); setPlayerPage('train') }}
                  className="text-left cursor-pointer group"
                >
                  <div className="text-[11px] tracking-[0.14em] text-stone-400 group-hover:text-[var(--gold)]">待复盘错题</div>
                  <div className="mt-0.5 text-xl font-medium tabular-nums text-[var(--gold-bright)]">
                    {wrongCount} <span className="text-xs text-stone-400 font-normal">题</span>
                  </div>
                </button>
              </>
            )}
          </div>

          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={() => setAdminPage('overview')}
              className="text-xs tracking-[0.1em] text-stone-400 hover:text-[var(--gold-bright)] transition cursor-pointer"
            >
              进入管理间 · 查看后台数据 →
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
