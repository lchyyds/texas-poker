import { useEffect, useState } from 'react'
import { db, type DrillAttemptRow, type HandHistoryRow } from '../db/db'

interface StatSummary {
  totalHands: number
  netBB: number
  bbPer100: number
  vpip: number
  pfr: number
  af: number
  wtsd: number
  wssd: number
  byPos: { pos: string; hands: number; netBB: number }[]
  curve: number[]
}

function calcStats(hands: HandHistoryRow[]): StatSummary {
  const sorted = [...hands].sort((a, b) => a.ts - b.ts)
  const totalHands = sorted.length
  let netBB = 0, vpipN = 0, pfrN = 0, agg = 0, calls = 0, flops = 0, sd = 0, sdWin = 0
  const posMap = new Map<string, { hands: number; netBB: number }>()
  const curve: number[] = [0]

  for (const h of sorted) {
    netBB += h.heroNetBB
    curve.push(netBB)
    const pm = posMap.get(h.heroPos) ?? { hands: 0, netBB: 0 }
    pm.hands++; pm.netBB += h.heroNetBB
    posMap.set(h.heroPos, pm)

    const pre = h.actions.filter((a) => a.street === 'preflop' && a.seat === h.heroSeat)
    if (pre.some((a) => a.type === 'call' || a.type === 'raise' || a.type === 'bet')) vpipN++
    if (pre.some((a) => a.type === 'raise' || a.type === 'bet')) pfrN++

    const post = h.actions.filter((a) => a.street !== 'preflop' && a.seat === h.heroSeat)
    for (const a of post) {
      if (a.type === 'bet' || a.type === 'raise') agg++
      else if (a.type === 'call') calls++
    }
    const heroFolded = h.actions.some((a) => a.seat === h.heroSeat && a.type === 'fold')
    const sawFlop = h.board.length >= 3 && !h.actions.some((a) => a.street === 'preflop' && a.seat === h.heroSeat && a.type === 'fold')
    if (sawFlop) {
      flops++
      if (h.result.showdown && !heroFolded) {
        sd++
        if (h.result.won[h.heroSeat] > 0) sdWin++
      }
    }
  }

  return {
    totalHands,
    netBB,
    bbPer100: totalHands ? (netBB / totalHands) * 100 : 0,
    vpip: totalHands ? (vpipN / totalHands) * 100 : 0,
    pfr: totalHands ? (pfrN / totalHands) * 100 : 0,
    af: calls > 0 ? agg / calls : agg,
    wtsd: flops ? (sd / flops) * 100 : 0,
    wssd: sd ? (sdWin / sd) * 100 : 0,
    byPos: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']
      .filter((p) => posMap.has(p))
      .map((p) => ({ pos: p, ...posMap.get(p)! })),
    curve,
  }
}

export function StatsPage() {
  const [st, setSt] = useState<StatSummary | null>(null)
  const [drills, setDrills] = useState<DrillAttemptRow[]>([])

  useEffect(() => {
    Promise.all([db.hands.toArray(), db.drills.toArray()]).then(([h, d]) => {
      setSt(calcStats(h))
      setDrills(d)
    })
  }, [])

  const drillStats = (['preflop', 'odds', 'outs', 'rank'] as const).map((k) => {
    const arr = drills.filter((d) => d.drill === k)
    const ok = arr.filter((d) => d.correct).length
    const avg = arr.length ? arr.reduce((a, b) => a + b.elapsedMs, 0) / arr.length / 1000 : 0
    return {
      key: k,
      label: k === 'preflop' ? '翻前起手牌' : k === 'odds' ? '底池赔率' : k === 'outs' ? 'Outs 计数' : '牌型比大小',
      total: arr.length,
      acc: arr.length ? (ok / arr.length) * 100 : 0,
      avg,
    }
  })

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-6">
      <h1 className="text-xl sm:text-2xl font-semibold">数据统计</h1>

      {st && (
        <>
          {/* 核心实战指标 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: '总手数', value: `${st.totalHands}`, hint: '已自动存档' },
              { label: 'bb/100', value: `${st.bbPer100 >= 0 ? '+' : ''}${st.bbPer100.toFixed(1)}`, hint: '每百手大盲盈亏' },
              { label: 'VPIP 入池率', value: `${st.vpip.toFixed(1)}%`, hint: st.vpip > 34 ? '偏松（建议 22~28%）' : st.vpip < 16 && st.totalHands >= 20 ? '偏紧' : '参考 22~28%' },
              { label: 'PFR 加注率', value: `${st.pfr.toFixed(1)}%`, hint: '参考 17~24%' },
              { label: 'AF 激进度', value: st.af.toFixed(2), hint: '参考 2.0~3.5' },
              { label: 'WTSD 摊牌率', value: `${st.wtsd.toFixed(1)}%`, hint: '参考 24~30%' },
              { label: 'W$SD 摊牌胜率', value: `${st.wssd.toFixed(1)}%`, hint: '参考 50~55%' },
              { label: '累计盈亏', value: `${st.netBB >= 0 ? '+' : ''}${st.netBB.toFixed(1)} BB`, hint: '单位：大盲' },
            ].map((m) => (
              <div key={m.label} className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.06]">
                <div className="text-[11px] text-stone-400">{m.label}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums text-stone-100">{m.value}</div>
                <div className="mt-0.5 text-[10px] text-stone-500">{m.hint}</div>
              </div>
            ))}
          </div>

          {/* 盈亏曲线 */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-2">
            <div className="text-sm font-medium text-stone-200">累计盈亏曲线（BB）</div>
            {st.curve.length < 2 ? (
              <div className="py-8 text-center text-xs text-stone-500">至少完成 1 手牌后显示曲线</div>
            ) : (
              <ProfitChart data={st.curve} />
            )}
          </div>

          {/* 分位置盈亏 */}
          {st.byPos.length > 0 && (
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-3">
              <div className="text-sm font-medium text-stone-200">各位置盈亏拆分</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                {st.byPos.map((p) => (
                  <div key={p.pos} className="p-2.5 rounded-lg bg-white/[0.04]">
                    <div className="text-stone-400">{p.pos}（{p.hands} 手）</div>
                    <div className={`mt-1 text-sm font-semibold tabular-nums ${p.netBB >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {p.netBB >= 0 ? '+' : ''}{p.netBB.toFixed(1)} BB
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* 专项训练汇总 */}
      <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-3">
        <div className="text-sm font-medium text-stone-200">专项训练正确率</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {drillStats.map((d) => (
            <div key={d.key} className="p-3 rounded-lg bg-white/[0.04] space-y-1">
              <div className="text-stone-300 font-medium">{d.label}</div>
              <div className="text-lg font-semibold tabular-nums text-amber-300">
                {d.total > 0 ? `${d.acc.toFixed(0)}%` : '—'}
              </div>
              <div className="text-[10px] text-stone-500">
                已练 {d.total} 题{d.total > 0 ? ` · 平均 ${d.avg.toFixed(1)} 秒/题` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function ProfitChart({ data }: { data: number[] }) {
  const w = 640, h = 180, pad = 20
  const min = Math.min(0, ...data)
  const max = Math.max(0, ...data)
  const range = Math.max(10, max - min)
  const x = (i: number) => pad + (i / (data.length - 1)) * (w - pad * 2)
  const y = (v: number) => h - pad - ((v - min) / range) * (h - pad * 2)
  const d = data.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const zeroY = y(0)
  const last = data[data.length - 1]
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44">
      <line x1={pad} y1={zeroY} x2={w - pad} y2={zeroY} stroke="rgba(255,255,255,0.18)" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke={last >= 0 ? '#34d399' : '#fb7185'} strokeWidth="2.5" strokeLinejoin="round" />
      <text x={pad} y={14} fill="rgba(255,255,255,0.45)" fontSize="11">{max.toFixed(0)} BB</text>
      <text x={pad} y={h - 4} fill="rgba(255,255,255,0.45)" fontSize="11">{min.toFixed(0)} BB</text>
    </svg>
  )
}
