import { useEffect, useState } from 'react'
import { db, todayStr } from '../db/db'
import { useAppStore } from '../store/useAppStore'
import { PREFLOP_UNIQUE_MATCHUPS, VS_RANDOM_TRIALS } from '../data/preflopEquity'

export function HomePage() {
  const setPage = useAppStore((s) => s.setPage)
  const setTrainSub = useAppStore((s) => s.setTrainSub)
  const setToolSub = useAppStore((s) => s.setToolSub)

  const [todayHands, setTodayHands] = useState(0)
  const [totalHands, setTotalHands] = useState(0)
  const [todayDrills, setTodayDrills] = useState(0)
  const [wrongCount, setWrongCount] = useState(0)
  const [netBB, setNetBB] = useState(0)

  useEffect(() => {
    const today = todayStr()
    Promise.all([
      db.hands.where('date').equals(today).count(),
      db.hands.count(),
      db.hands.toArray(),
      db.drills.where('date').equals(today).count(),
      db.wrongs.count(),
    ]).then(([th, total, allHands, td, wc]) => {
      setTodayHands(th)
      setTotalHands(total)
      setNetBB(allHands.reduce((a, h) => a + h.heroNetBB, 0))
      setTodayDrills(td)
      setWrongCount(wc)
    })
  }, [])

  const quickTrain = (sub: 'preflop' | 'odds' | 'outs' | 'rank') => {
    setTrainSub(sub)
    setPage('train')
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 pb-8 space-y-8">
      {/* 顶部简洁标题区 —— 不用大框套字 */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
        <div>
          <p className="text-xs tracking-[0.18em] text-amber-300/80 uppercase">
            全量数据库 · 精确穷举 · 无 AI 猜测
          </p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-stone-100">
            今天练点什么？
          </h1>
          <p className="mt-1.5 text-sm text-stone-400">
            所有胜率与建议均来自提前算好的数据库查表与精确穷举，每一步计算过程都可展开核对。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPage('play')}
          className="self-start sm:self-auto px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 active:scale-[0.98] text-[#111c17] font-semibold text-sm transition cursor-pointer shrink-0"
        >
          直接开一局实战
        </button>
      </section>

      {/* 今日概览（简洁数字条，不用重边框） */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-y-4 gap-x-6 py-1">
        <div>
          <div className="text-xs text-stone-400">今日实战</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">
            {todayHands} <span className="text-xs font-normal text-stone-500">手</span>
          </div>
        </div>
        <div>
          <div className="text-xs text-stone-400">累计盈亏</div>
          <div
            className={`mt-1 text-2xl font-semibold tabular-nums ${
              netBB > 0 ? 'text-emerald-400' : netBB < 0 ? 'text-rose-400' : 'text-stone-200'
            }`}
          >
            {netBB >= 0 ? '+' : ''}
            {netBB.toFixed(1)} <span className="text-xs font-normal text-stone-500">BB</span>
          </div>
        </div>
        <div>
          <div className="text-xs text-stone-400">今日刷题</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">
            {todayDrills} <span className="text-xs font-normal text-stone-500">题</span>
          </div>
        </div>
        <div>
          <div className="text-xs text-stone-400">待重做错题</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">
            {wrongCount} <span className="text-xs font-normal text-stone-500">题</span>
          </div>
        </div>
      </section>

      {/* 专项训练入口 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-stone-300">专项训练</h2>
          <button
            type="button"
            onClick={() => { setTrainSub('menu'); setPage('train') }}
            className="text-xs text-amber-300/90 hover:text-amber-200 cursor-pointer"
          >
            全部训练 →
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { id: 'preflop' as const, title: '翻前起手牌', sub: '对照 6 人桌标准范围判对错' },
            { id: 'odds' as const, title: '底池赔率', sub: '限时心算跟注所需胜率' },
            { id: 'outs' as const, title: 'Outs 计数', sub: '穷举列出所有改牌与成牌概率' },
            { id: 'rank' as const, title: '牌型比大小', sub: '快速辨认最佳 5 张组合' },
          ].map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => quickTrain(x.id)}
              className="text-left p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] active:scale-[0.99] transition cursor-pointer"
            >
              <div className="text-[15px] font-medium text-stone-100">{x.title}</div>
              <div className="mt-1 text-xs text-stone-400 leading-relaxed">{x.sub}</div>
            </button>
          ))}
        </div>
      </section>

      {/* 工具与复盘 */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => { setToolSub('equity'); setPage('tools') }}
          className="text-left p-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition cursor-pointer"
        >
          <div className="text-sm font-medium text-amber-200">胜率计算器</div>
          <p className="mt-1 text-xs text-stone-400 leading-relaxed">
            查表 + 精确穷举，支持 2~6 人手牌与公共牌
          </p>
        </button>
        <button
          type="button"
          onClick={() => { setToolSub('matrix'); setPage('tools') }}
          className="text-left p-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition cursor-pointer"
        >
          <div className="text-sm font-medium text-emerald-300">起手牌强度表</div>
          <p className="mt-1 text-xs text-stone-400 leading-relaxed">
            13×13 矩阵直观对比 169 类起手牌胜率与开池范围
          </p>
        </button>
        <button
          type="button"
          onClick={() => setPage('review')}
          className="text-left p-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition cursor-pointer"
        >
          <div className="text-sm font-medium text-stone-200">手牌复盘与统计</div>
          <p className="mt-1 text-xs text-stone-400 leading-relaxed">
            已记录 {totalHands} 手牌，可逐手回放对手底牌与决策理由
          </p>
        </button>
      </section>

      {/* 数据库状态说明（底部低调一行） */}
      <footer className="pt-4 border-t border-white/[0.06] text-xs text-stone-500 flex flex-wrap gap-x-6 gap-y-1">
        <span>D1 牌型库：7,462 个强度等级</span>
        <span>D2 翻前精确库：{PREFLOP_UNIQUE_MATCHUPS.toLocaleString()} 组对局（等价穷举 1,712,304 种公共牌）</span>
        <span>D3 多人库：{VS_RANDOM_TRIALS.toLocaleString()} 次大样本</span>
        <span>D6 本地索引库：IndexedDB</span>
      </footer>
    </div>
  )
}
