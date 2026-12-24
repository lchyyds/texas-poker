import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, type UserInfo } from '../api/client'
import { db, exportAllData, importAllData, type DrillAttemptRow, type HandHistoryRow } from '../db/db'
import { clearAllCloudSynced, updateHandSynced } from '../db/cloudSync'
import { analyzeHands, handPotBB } from '../stats/analyzer'
import { useAppStore } from '../store/useAppStore'
import { STYLES, type Style, type StyleParams } from '../bots/bot'
import { cardLabel, classFromLabel, classIndexOf, classLabel } from '../engine/cards'
import { POSITION_CN } from '../engine/game'
import { PREFLOP_UNIQUE_MATCHUPS, VS_RANDOM_TRIALS } from '../data/preflopEquity'
import { CATEGORY_COUNTS } from '../data/rankTables'
import { POS6, rangeComboCount, RFI, RFI_TEXT } from '../data/ranges'
import { preflopClassVsClass, preflopVsRandom } from '../equity/equity'
import { RangeMatrix } from '../components/RangeMatrix'
import { CardView } from '../components/CardView'

export function AdminPage() {
  const adminPage = useAppStore((s) => s.adminPage)

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-14">
      {adminPage === 'overview' && <AdminOverview />}
      {adminPage === 'users' && <AdminUsers />}
      {adminPage === 'rooms' && <AdminRooms />}
      {adminPage === 'hands' && <AdminHands />}
      {adminPage === 'bots' && <AdminBots />}
      {adminPage === 'database' && <AdminDatabase />}
      {adminPage === 'settings' && <AdminSettings />}
    </div>
  )
}

/* ───────────── 1. 总览 ───────────── */
function AdminOverview() {
  const setAdminPage = useAppStore((s) => s.setAdminPage)
  const setJumpHandId = useAppStore((s) => s.setJumpHandId)
  const [hands, setHands] = useState<HandHistoryRow[]>([])
  const [drills, setDrills] = useState<DrillAttemptRow[]>([])
  const [wrongs, setWrongs] = useState(0)

  useEffect(() => {
    Promise.all([db.hands.toArray(), db.drills.toArray(), db.wrongs.count()]).then(([h, d, w]) => {
      setHands(h)
      setDrills(d)
      setWrongs(w)
    })
  }, [])

  const stats = useMemo(() => {
    const sorted = [...hands].sort((a, b) => a.ts - b.ts)
    const n = sorted.length
    let netBB = 0, vpip = 0, pfr = 0, agg = 0, calls = 0, flops = 0, sd = 0, sdWin = 0
    const curve = [0]
    const posMap = new Map<string, { n: number; net: number }>()
    for (const h of sorted) {
      netBB += h.heroNetBB
      curve.push(netBB)
      const pm = posMap.get(h.heroPos) ?? { n: 0, net: 0 }
      pm.n++; pm.net += h.heroNetBB
      posMap.set(h.heroPos, pm)

      const pre = h.actions.filter((a) => a.street === 'preflop' && a.seat === h.heroSeat)
      if (pre.some((a) => a.type === 'call' || a.type === 'raise' || a.type === 'bet')) vpip++
      if (pre.some((a) => a.type === 'raise' || a.type === 'bet')) pfr++
      const post = h.actions.filter((a) => a.street !== 'preflop' && a.seat === h.heroSeat)
      for (const a of post) {
        if (a.type === 'bet' || a.type === 'raise') agg++
        else if (a.type === 'call') calls++
      }
      const folded = h.actions.some((a) => a.seat === h.heroSeat && a.type === 'fold')
      const sawFlop = h.board.length >= 3 && !h.actions.some((a) => a.street === 'preflop' && a.seat === h.heroSeat && a.type === 'fold')
      if (sawFlop) {
        flops++
        if (h.result.showdown && !folded) {
          sd++
          if (h.result.won[h.heroSeat] > 0) sdWin++
        }
      }
    }
    return {
      n,
      netBB,
      bb100: n ? (netBB / n) * 100 : 0,
      vpip: n ? (vpip / n) * 100 : 0,
      pfr: n ? (pfr / n) * 100 : 0,
      af: calls ? agg / calls : agg,
      wtsd: flops ? (sd / flops) * 100 : 0,
      wssd: sd ? (sdWin / sd) * 100 : 0,
      curve,
      byPos: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((p) => ({ pos: p, ...(posMap.get(p) ?? { n: 0, net: 0 }) })),
    }
  }, [hands])

  const drillSummary = useMemo(
    () =>
      (['preflop', 'threebet', 'odds', 'outs', 'rank'] as const).map((k) => {
        const arr = drills.filter((d) => d.drill === k)
        const ok = arr.filter((d) => d.correct).length
        return {
          key: k,
          label: k === 'preflop' ? '翻前开池' : k === 'threebet' ? '3bet 防守' : k === 'odds' ? '底池赔率' : k === 'outs' ? 'Outs 计数' : '牌型比大小',
          total: arr.length,
          acc: arr.length ? (ok / arr.length) * 100 : 0,
        }
      }),
    [drills],
  )

  const report = useMemo(() => analyzeHands(hands), [hands])

  return (
    <div className="space-y-10">
      {/* 标题 */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b hairline pb-5">
        <div>
          <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Backend Console</p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal text-[#f7f3ea]">管理间 · 运行总览</h1>
        </div>
        <div className="text-xs text-stone-400 flex items-center gap-4">
          <span>错题本 {wrongs} 条</span>
          <span className="w-px h-3 bg-white/15" />
          <button
            type="button"
            onClick={() => setAdminPage('database')}
            className="text-[var(--gold-bright)] hover:underline cursor-pointer"
          >
            查验数据库 →
          </button>
        </div>
      </div>

      {/* 无边框 KPI 指标带（仅底部细线） */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-7 gap-x-8">
        {[
          { label: '累计实战手数', value: `${stats.n}`, sub: '已存 IndexedDB' },
          {
            label: '百手大盲盈亏 bb/100',
            value: `${stats.bb100 >= 0 ? '+' : ''}${stats.bb100.toFixed(1)}`,
            sub: `总计 ${stats.netBB >= 0 ? '+' : ''}${stats.netBB.toFixed(1)} BB`,
            tone: stats.bb100 > 0 ? 'text-emerald-300' : stats.bb100 < 0 ? 'text-rose-300' : '',
          },
          { label: '入池率 / 加注率', value: `${stats.vpip.toFixed(0)}% / ${stats.pfr.toFixed(0)}%`, sub: '参考 22~28% / 17~24%' },
          { label: '激进度 AF · 摊牌胜率', value: `${stats.af.toFixed(1)} · ${stats.wssd.toFixed(0)}%`, sub: `WTSD ${stats.wtsd.toFixed(0)}%` },
        ].map((k) => (
          <div key={k.label} className="pb-4 border-b hairline">
            <div className="text-xs text-stone-400">{k.label}</div>
            <div className={`mt-2 text-2xl sm:text-3xl font-medium tabular-nums ${k.tone || 'text-[#f5f1e8]'}`}>{k.value}</div>
            <div className="mt-1 text-[11px] text-stone-500">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* 盈亏曲线 + 分位置盈亏 */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-10 items-start">
        <div className="lg:col-span-3 space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-medium text-stone-200 tracking-wide">累计盈亏曲线</h2>
            <span className="text-[11px] text-stone-500">单位：大盲 (BB)</span>
          </div>
          {stats.curve.length < 2 ? (
            <div className="h-44 flex items-center justify-center text-xs text-stone-500 border-y hairline">
              至少完成 1 手牌后显示曲线
            </div>
          ) : (
            <ProfitChart data={stats.curve} />
          )}
        </div>

        <div className="lg:col-span-2 space-y-3">
          <h2 className="text-sm font-medium text-stone-200 tracking-wide">各位置盈亏拆分</h2>
          <div className="divide-y hairline border-y hairline text-xs">
            {stats.byPos.map((p) => (
              <div key={p.pos} className="py-2.5 flex items-center justify-between tabular-nums">
                <span className="text-stone-300">
                  {p.pos} <span className="text-stone-500">· {POSITION_CN[p.pos]}</span>
                </span>
                <span className="text-stone-500">{p.n} 手</span>
                <span className={`font-medium w-20 text-right ${p.net > 0 ? 'text-emerald-300' : p.net < 0 ? 'text-rose-300' : 'text-stone-400'}`}>
                  {p.net >= 0 ? '+' : ''}{p.net.toFixed(1)} BB
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 数据分析助手（基于真实手牌对比标准区间，解释为什么盈/亏） */}
      <div className="space-y-5 pt-2 border-t hairline">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] tracking-[0.2em] text-[var(--gold)] uppercase">Diagnostic Assistant</p>
            <h2 className="mt-1 text-base sm:text-lg font-medium text-[#f7f3ea]">{report.headline}</h2>
          </div>
          {report.preflopCompliancePct !== null && (
            <span className="text-xs text-stone-400 tabular-nums">
              翻前开池合规率 <span className="text-[var(--gold-bright)] font-semibold">{report.preflopCompliancePct.toFixed(0)}%</span>
            </span>
          )}
        </div>

        <p className="text-xs text-stone-400 leading-relaxed">{report.summary}</p>

        {report.findings.length > 0 && (
          <div className="divide-y hairline border-y hairline">
            {report.findings.map((f, i) => (
              <div key={i} className="py-3.5 space-y-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${f.severity === 'high' ? 'bg-rose-400' : f.severity === 'medium' ? 'bg-[var(--gold)]' : 'bg-emerald-400'}`} />
                  <span className="text-stone-100">{f.title}</span>
                </div>
                <p className="text-xs text-stone-400 pl-3.5">{f.detail}</p>
                <p className="text-xs text-emerald-300/90 pl-3.5">建议：{f.suggestion}</p>
              </div>
            ))}
          </div>
        )}

        {report.streetNet.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            {report.streetNet.map((sn) => (
              <div key={sn.street} className="py-2 border-b hairline">
                <div className="text-stone-400">{sn.cn}（{sn.hands}手）</div>
                <div className={`mt-1 font-semibold tabular-nums ${sn.netBB > 0 ? 'text-emerald-300' : sn.netBB < 0 ? 'text-rose-300' : 'text-stone-300'}`}>
                  {sn.netBB >= 0 ? '+' : ''}{sn.netBB.toFixed(1)} BB
                </div>
              </div>
            ))}
          </div>
        )}

        {report.preflopMistakes.length > 0 && (
          <div className="text-xs space-y-1.5">
            <div className="text-stone-300 font-medium">最常偏离标准范围的翻前入池（前 5）：</div>
            <div className="flex flex-wrap gap-2">
              {report.preflopMistakes.map((m) => (
                <span key={`${m.pos}-${m.label}`} className="px-2.5 py-1 rounded-full bg-white/[0.05] text-stone-300 tabular-nums">
                  {m.pos} <span className="text-[var(--gold-bright)] font-medium">{m.label}</span> ×{m.count}
                  <span className={m.netBB >= 0 ? ' text-emerald-300 ml-1' : ' text-rose-300 ml-1'}>
                    {m.netBB >= 0 ? '+' : ''}{m.netBB.toFixed(1)}BB
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {report.worstHands.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs text-stone-300 font-medium">最亏手牌 TOP {report.worstHands.length}（点击直达复盘）</div>
            <div className="divide-y hairline border-y hairline text-xs">
              {report.worstHands.map((w) => (
                <button
                  key={w.hand.id ?? w.hand.ts}
                  type="button"
                  onClick={() => {
                    if (w.hand.id) setJumpHandId(w.hand.id)
                    setAdminPage('hands')
                  }}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.03] cursor-pointer"
                >
                  <div className="min-w-0">
                    <span className="text-[var(--gold-bright)] font-semibold mr-2">{w.label}</span>
                    <span className="text-stone-400 mr-2">{w.hand.heroPos} · 底池 {w.potBB.toFixed(0)}BB</span>
                    <span className="text-stone-300">{w.reason}</span>
                  </div>
                  <span className="text-rose-300 font-semibold tabular-nums shrink-0">{w.hand.heroNetBB.toFixed(1)} BB →</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 特训进度 */}
      <div className="space-y-4">
        <h2 className="text-sm font-medium text-stone-200 tracking-wide">专项特训正确率</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-5">
          {drillSummary.map((d) => (
            <div key={d.key} className="space-y-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-stone-300">{d.label}</span>
                <span className="tabular-nums text-[var(--gold-bright)] font-medium">
                  {d.total > 0 ? `${d.acc.toFixed(0)}%` : '—'}
                </span>
              </div>
              <div className="h-1 bg-white/[0.08] rounded-full overflow-hidden">
                <div className="h-full bg-[var(--gold)] rounded-full transition-all" style={{ width: `${d.acc}%` }} />
              </div>
              <div className="text-[11px] text-stone-500 tabular-nums">已练 {d.total} 题</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function ProfitChart({ data }: { data: number[] }) {
  const w = 640, h = 190, pad = 20
  const min = Math.min(0, ...data)
  const max = Math.max(0, ...data)
  const range = Math.max(10, max - min)
  const x = (i: number) => pad + (i / (data.length - 1)) * (w - pad * 2)
  const y = (v: number) => h - pad - ((v - min) / range) * (h - pad * 2)
  const line = data.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const zeroY = y(0)
  const area = `${line} L${x(data.length - 1).toFixed(1)},${zeroY.toFixed(1)} L${pad},${zeroY.toFixed(1)} Z`
  const last = data[data.length - 1]
  const stroke = last >= 0 ? '#6ee7b7' : '#fda4af'

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 border-y hairline py-2">
      <line x1={pad} y1={zeroY} x2={w - pad} y2={zeroY} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 4" />
      <path d={area} fill={last >= 0 ? 'rgba(110,231,183,0.09)' : 'rgba(253,164,175,0.09)'} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
      <text x={pad} y={13} fill="rgba(255,248,232,0.45)" fontSize="10">{max.toFixed(0)} BB</text>
      <text x={pad} y={h - 4} fill="rgba(255,248,232,0.45)" fontSize="10">{min.toFixed(0)} BB</text>
    </svg>
  )
}

/* ───────────── 2. 牌局库（IndexedDB 索引检索 + 回放） ───────────── */
const STREET_CN: Record<string, string> = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌' }
const ACTION_CN: Record<string, string> = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' }
const QUICK_TAGS = ['被诈唬', '价值打小了', '跟注过松', '好弃牌', 'Bad Beat']

function AdminHands() {
  const jumpHandId = useAppStore((s) => s.jumpHandId)
  const setJumpHandId = useAppStore((s) => s.setJumpHandId)
  const [hands, setHands] = useState<HandHistoryRow[]>([])
  const [selected, setSelected] = useState<HandHistoryRow | null>(null)
  const [filterPos, setFilterPos] = useState('')
  const [filterTag, setFilterTag] = useState('')
  const [filterPot, setFilterPot] = useState<'all' | 'small' | 'mid' | 'big'>('all')
  const [sortBy, setSortBy] = useState<'time' | 'loss' | 'win' | 'pot'>('time')
  const [search, setSearch] = useState('')
  const [filterFlagged, setFilterFlagged] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [step, setStep] = useState(0)

  const load = useCallback(async () => {
    let list: HandHistoryRow[]
    if (filterTag) list = await db.hands.where('tags').equals(filterTag).reverse().sortBy('ts')
    else if (filterPos) list = await db.hands.where('heroPos').equals(filterPos).reverse().sortBy('ts')
    else list = await db.hands.orderBy('ts').reverse().limit(500).toArray()
    if (filterFlagged) list = list.filter((h) => h.flagged)
    if (filterPot !== 'all') {
      list = list.filter((h) => {
        const pb = handPotBB(h)
        if (filterPot === 'small') return pb < 20
        if (filterPot === 'mid') return pb >= 20 && pb <= 60
        return pb > 60
      })
    }
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((h) => {
        const lbl = classLabel(classIndexOf(h.heroHole[0], h.heroHole[1])).toLowerCase()
        return lbl.includes(q) || h.heroPos.toLowerCase().includes(q) || (h.note || '').toLowerCase().includes(q) || (h.tags || []).some((t) => t.toLowerCase().includes(q))
      })
    }
    if (sortBy === 'loss') list.sort((a, b) => a.heroNetBB - b.heroNetBB)
    else if (sortBy === 'win') list.sort((a, b) => b.heroNetBB - a.heroNetBB)
    else if (sortBy === 'pot') list.sort((a, b) => handPotBB(b) - handPotBB(a))
    setHands(list)
  }, [filterPos, filterTag, filterFlagged, filterPot, sortBy, search])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (jumpHandId && hands.length) {
      const target = hands.find((h) => h.id === jumpHandId)
      if (target) {
        setSelected(target)
        setNoteDraft(target.note ?? '')
        setStep(target.actions.length)
        setJumpHandId(null)
      }
    }
  }, [jumpHandId, hands, setJumpHandId])

  const openHand = (h: HandHistoryRow) => {
    setSelected(h)
    setNoteDraft(h.note ?? '')
    setStep(h.actions.length)
  }

  const saveNote = async () => {
    if (!selected?.id) return
    await updateHandSynced(selected.id, { note: noteDraft })
    setSelected({ ...selected, note: noteDraft })
    load()
  }

  const toggleTag = async (tag: string) => {
    if (!selected?.id) return
    const cur = selected.tags ?? []
    const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]
    await updateHandSynced(selected.id, { tags: next })
    setSelected({ ...selected, tags: next })
    load()
  }

  if (selected) {
    const visibleActions = selected.actions.slice(0, step)
    const lastStreet = visibleActions[visibleActions.length - 1]?.street ?? 'preflop'
    const visibleBoard =
      lastStreet === 'preflop' ? [] : lastStreet === 'flop' ? selected.board.slice(0, 3) : lastStreet === 'turn' ? selected.board.slice(0, 4) : selected.board

  return (
      <div className="space-y-7 max-w-4xl">
        <div className="flex items-center justify-between gap-2 text-xs border-b hairline pb-4">
          <button type="button" onClick={() => setSelected(null)} className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer">
            ← 返回牌局库
          </button>
          <span className="text-stone-400">
            {new Date(selected.ts).toLocaleString()} · {selected.playersCount}人桌 · {selected.sb}/{selected.bb}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="text-lg">
            本手盈亏：
            <span className={`font-semibold tabular-nums ${selected.heroNet >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {selected.heroNet >= 0 ? '+' : ''}{selected.heroNet}（{selected.heroNetBB.toFixed(1)} BB）
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button type="button" disabled={step <= 0} onClick={() => setStep((s) => Math.max(0, s - 1))} className="text-stone-300 hover:text-white disabled:opacity-30 cursor-pointer">上一步</button>
            <span className="tabular-nums text-stone-500">{step} / {selected.actions.length}</span>
            <button type="button" disabled={step >= selected.actions.length} onClick={() => setStep((s) => Math.min(selected.actions.length, s + 1))} className="text-stone-300 hover:text-white disabled:opacity-30 cursor-pointer">下一步</button>
            <button type="button" onClick={() => setStep(selected.actions.length)} className="text-[var(--gold-bright)] cursor-pointer">展开全部</button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs text-stone-400">公共牌 · {STREET_CN[lastStreet]}</div>
          <div className="flex gap-2 min-h-[68px] items-center">
            {visibleBoard.length === 0 ? <span className="text-xs text-stone-500">翻前阶段</span> : visibleBoard.map((c, i) => <CardView key={i} card={c} size="md" />)}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-8 gap-y-4 py-4 border-y hairline">
          {selected.players.map((p, seat) => {
            const net = selected.result.net[seat]

  return (
              <div key={seat} className="flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className={seat === selected.heroSeat ? 'text-[var(--gold-bright)] font-medium' : 'text-stone-200'}>{p.name}</div>
                  <div className={`tabular-nums mt-0.5 ${net > 0 ? 'text-emerald-300' : net < 0 ? 'text-rose-300' : 'text-stone-500'}`}>
                    {net >= 0 ? '+' : ''}{net}
                  </div>
                </div>
                <div className="flex gap-1">{p.hole.map((c, i) => <CardView key={i} card={c} size="xs" />)}</div>
              </div>
            )
          })}
        </div>

        <div className="space-y-1 text-xs divide-y hairline">
          <div className="pb-2 text-stone-400 font-medium">逐手动作与对手推导理由</div>
          {visibleActions.map((a, idx) => (
            <div key={idx} className={`py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 ${idx === step - 1 ? 'text-[#f6e3b9]' : 'text-stone-300'}`}>
              <span className="text-stone-500 w-9 shrink-0">{STREET_CN[a.street]}</span>
              <span className="font-medium shrink-0 w-28">{selected.players[a.seat].name}：{ACTION_CN[a.type]}{a.amount > 0 ? ` ${a.amount}` : ''}</span>
              <span className="text-stone-400">{selected.botReasons?.[idx] ?? ''}</span>
            </div>
          ))}
        </div>

        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap gap-2">
            {QUICK_TAGS.map((t) => {
              const on = selected.tags?.includes(t)

  return (
                <button key={t} type="button" onClick={() => toggleTag(t)} className={`px-3 py-1 rounded-full text-xs cursor-pointer transition ${on ? 'btn-gold font-medium' : 'bg-white/[0.06] text-stone-300 hover:bg-white/[0.12]'}`}>{t}</button>
              )
            })}
          </div>
          <textarea value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} rows={3} placeholder="写下复盘笔记…" className="w-full p-3 bg-white/[0.04] border-b border-white/15 text-sm text-stone-100 outline-none focus:border-[var(--gold)] rounded-t-lg" />
          <button type="button" onClick={saveNote} className="btn-gold px-5 py-2 rounded-full text-xs font-semibold cursor-pointer">保存笔记</button>
        </div>
      </div>
    )
  }


  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b hairline pb-5">
        <div>
          <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Hand Ledger</p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">牌局库</h1>
        </div>
        <div className="flex flex-wrap gap-3 text-xs items-center">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜手牌/位置/笔记…"
            className="w-36 bg-transparent border-b border-white/20 py-1 text-stone-200 placeholder:text-stone-500 outline-none focus:border-[var(--gold)]"
          />
          <select value={filterPot} onChange={(e) => setFilterPot(e.target.value as 'all' | 'small' | 'mid' | 'big')} className="bg-transparent border-b border-white/20 py-1 pr-2 text-stone-200 outline-none">
            <option value="all" className="bg-[#141210]">全部底池</option>
            <option value="small" className="bg-[#141210]">小底池 &lt;20BB</option>
            <option value="mid" className="bg-[#141210]">中底池 20~60BB</option>
            <option value="big" className="bg-[#141210]">大底池 &gt;60BB</option>
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as 'time' | 'loss' | 'win' | 'pot')} className="bg-transparent border-b border-white/20 py-1 pr-2 text-stone-200 outline-none">
            <option value="time" className="bg-[#141210]">按最新</option>
            <option value="pot" className="bg-[#141210]">底池最大</option>
            <option value="loss" className="bg-[#141210]">亏得最多</option>
            <option value="win" className="bg-[#141210]">赢得最多</option>
          </select>
          <select value={filterPos} onChange={(e) => { setFilterPos(e.target.value); setFilterTag('') }} className="bg-transparent border-b border-white/20 py-1 pr-2 text-stone-200 outline-none">
            <option value="" className="bg-[#141210]">全部位置</option>
            {['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((p) => <option key={p} value={p} className="bg-[#141210]">{p} · {POSITION_CN[p]}</option>)}
          </select>
          <select value={filterTag} onChange={(e) => { setFilterTag(e.target.value); setFilterPos('') }} className="bg-transparent border-b border-white/20 py-1 pr-2 text-stone-200 outline-none">
            <option value="" className="bg-[#141210]">全部标签</option>
            {QUICK_TAGS.map((t) => <option key={t} value={t} className="bg-[#141210]">{t}</option>)}
          </select>
          <button type="button" onClick={() => setFilterFlagged((v) => !v)} className={`px-3 py-1 rounded-full cursor-pointer transition ${filterFlagged ? 'bg-rose-400/20 text-rose-200' : 'text-stone-400 hover:text-stone-200'}`}>
            只看重点手牌
          </button>
        </div>
      </div>

      {hands.length === 0 ? (
        <div className="py-16 text-center text-sm text-stone-500">暂无符合条件的牌局记录。</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b hairline text-stone-500 font-normal">
                <th className="py-2.5 pr-4 font-normal">手牌</th>
                <th className="py-2.5 pr-4 font-normal">位置</th>
                <th className="py-2.5 pr-4 font-normal">公共牌</th>
                <th className="py-2.5 pr-4 font-normal hidden sm:table-cell">标签</th>
                <th className="py-2.5 pr-4 font-normal text-right">底池</th>
                <th className="py-2.5 pr-4 font-normal text-right">盈亏</th>
                <th className="py-2.5 font-normal text-right hidden sm:table-cell">日期</th>
              </tr>
            </thead>
            <tbody className="divide-y hairline">
              {hands.map((h) => (
                <tr key={h.id} onClick={() => openHand(h)} className="hover:bg-white/[0.03] cursor-pointer transition">
                  <td className="py-3 pr-4">
                    <span className="font-semibold text-[#f5dfb0]">{classLabel(classIndexOf(h.heroHole[0], h.heroHole[1]))}</span>
                    <span className="ml-2 text-stone-500">{h.heroHole.map(cardLabel).join(' ')}</span>
                  </td>
                  <td className="py-3 pr-4 text-stone-300">{h.heroPos}</td>
                  <td className="py-3 pr-4 text-stone-400">{h.board.length ? h.board.map(cardLabel).join(' ') : '翻前结束'}</td>
                  <td className="py-3 pr-4 hidden sm:table-cell">
                    {h.flagged && <span className="text-rose-300 mr-2">重点</span>}
                    {h.tags?.map((t) => <span key={t} className="text-[var(--gold-bright)] mr-2">{t}</span>)}
                  </td>
                  <td className="py-3 pr-4 text-right text-stone-400 tabular-nums">{handPotBB(h).toFixed(0)} BB</td>
                  <td className={`py-3 pr-4 text-right font-medium tabular-nums ${h.heroNet > 0 ? 'text-emerald-300' : h.heroNet < 0 ? 'text-rose-300' : 'text-stone-400'}`}>
                    {h.heroNetBB >= 0 ? '+' : ''}{h.heroNetBB.toFixed(1)} BB
                  </td>
                  <td className="py-3 text-right text-stone-500 tabular-nums hidden sm:table-cell">{h.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/* ───────────── 3. 对手参数后台实时调校 ───────────── */
const PARAM_META: { key: keyof StyleParams; label: string; min: number; max: number; step: number; hint: string }[] = [
  { key: 'width', label: '开池宽度倍数', min: 0.4, max: 2.0, step: 0.05, hint: '越大打得越松' },
  { key: 'callWidth', label: '跟注范围倍数', min: 0.4, max: 3.0, step: 0.05, hint: '越大越爱跟注看牌' },
  { key: 'aggr', label: '激进倍数', min: 0.2, max: 2.2, step: 0.05, hint: '影响 3bet 与加注频率' },
  { key: 'bluff', label: '诈唬频率', min: 0, max: 0.5, step: 0.02, hint: '翻后纯诈唬/半诈唬基准' },
  { key: 'valueT', label: '价值下注门槛', min: 0.4, max: 0.9, step: 0.02, hint: '牌力高于此值才主动价值下注' },
  { key: 'raiseT', label: '加注门槛', min: 0.6, max: 0.98, step: 0.02, hint: '面对下注时反加的牌力线' },
  { key: 'discount', label: '面对下注谨慎度', min: 0, max: 0.35, step: 0.02, hint: '越大被下注越容易弃牌' },
  { key: 'loose', label: '赔率放宽值', min: -0.1, max: 0.2, step: 0.01, hint: '正值允许负赔率也跟注' },
]

function AdminBots() {
  const botOverrides = useAppStore((s) => s.botOverrides)
  const updateBotOverride = useAppStore((s) => s.updateBotOverride)
  const resetBotOverride = useAppStore((s) => s.resetBotOverride)
  const [style, setStyle] = useState<Style>('TAG')

  const cur: StyleParams = { ...STYLES[style], ...(botOverrides[style] ?? {}) }


  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b hairline pb-5">
        <div>
          <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Deterministic Bot Engine</p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">对手参数调校</h1>
          <p className="mt-1 text-xs text-stone-400">修改立即保存并作用于下一手牌局，没有任何黑盒大模型。</p>
        </div>
        <button
          type="button"
          onClick={() => resetBotOverride(style)}
          className="text-xs text-stone-400 hover:text-[var(--gold-bright)] cursor-pointer self-start sm:self-auto"
        >
          恢复 {STYLES[style].name} 默认值
        </button>
      </div>

      {/* 风格选择（下划线切换） */}
      <div className="flex gap-6 border-b hairline">
        {(['TAG', 'LAG', 'STATION', 'NIT'] as Style[]).map((st) => {
          const active = style === st

  return (
            <button
              key={st}
              type="button"
              onClick={() => setStyle(st)}
              className={`relative pb-3 text-sm transition cursor-pointer ${active ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'}`}
            >
              {STYLES[st].name}
              {active && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
            </button>
          )
        })}
      </div>

      <p className="text-xs text-stone-400">{STYLES[style].desc}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-6">
        {PARAM_META.map((m) => {
          const val = Number(cur[m.key])

  return (
            <div key={m.key} className="space-y-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-stone-200">{m.label}</span>
                <span className="tabular-nums text-[var(--gold-bright)] font-medium">{val.toFixed(2)}</span>
              </div>
              <input
                type="range"
                className="poker-slider w-full"
                min={m.min}
                max={m.max}
                step={m.step}
                value={val}
                onChange={(e) => updateBotOverride(style, { [m.key]: Number(e.target.value) })}
              />
              <div className="text-[11px] text-stone-500">{m.hint}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ───────────── 4. 数据库直查（D1~D6） ───────────── */
function AdminDatabase() {
  const [a, setA] = useState(classFromLabel('AA'))
  const [b, setB] = useState(classFromLabel('KK'))
  const [pos, setPos] = useState('BTN')
  const [counts, setCounts] = useState({ hands: 0, drills: 0, wrongs: 0 })

  useEffect(() => {
    Promise.all([db.hands.count(), db.drills.count(), db.wrongs.count()]).then(([hands, drills, wrongs]) =>
      setCounts({ hands, drills, wrongs }),
    )
  }, [])

  const res = preflopClassVsClass(a, b)
  const vs1 = preflopVsRandom(a, 1)

  const dbs = [
    { id: 'D1', name: '牌型排名表', detail: `${CATEGORY_COUNTS.reduce((x, y) => x + y, 0).toLocaleString()} 个强度等级`, mode: '精确查表' },
    { id: 'D2', name: '翻前全量对决库', detail: `${PREFLOP_UNIQUE_MATCHUPS.toLocaleString()} 组标准对局（各穷举 1,712,304 公共牌）`, mode: '精确查表' },
    { id: 'D3', name: '多人随机胜率库', detail: `1 人精确 / 2~8 人各 ${VS_RANDOM_TRIALS.toLocaleString()} 次`, mode: '查表' },
    { id: 'D4', name: '6人桌参考范围表', detail: '5 位置 RFI + 防守 3bet 表', mode: '静态库' },
    { id: 'D5', name: '听牌 Outs 规则', detail: '翻/转牌精确逐张穷举', mode: '实时穷举' },
    { id: 'D6', name: '本地 IndexedDB', detail: `手牌 ${counts.hands} · 特训 ${counts.drills} · 错题 ${counts.wrongs}`, mode: '已建索引' },
  ]


  return (
    <div className="space-y-10">
      <div className="border-b hairline pb-5">
        <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Precomputed Tables & Index</p>
        <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">全量数据库直查</h1>
      </div>

      {/* D1~D6 清单（细线表） */}
      <div className="divide-y hairline border-y hairline text-xs sm:text-sm">
        {dbs.map((d) => (
          <div key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-4 min-w-0">
              <span className="text-[var(--gold-bright)] font-mono w-7">{d.id}</span>
              <span className="text-stone-100 font-medium">{d.name}</span>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="text-stone-400">{d.detail}</span>
              <span className="text-emerald-300/90 shrink-0">{d.mode}</span>
            </div>
          </div>
        ))}
      </div>

      {/* D2 即时查询 + D4 范围矩阵 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-start">
        <div className="space-y-5">
          <h2 className="text-sm font-medium text-stone-200">D2 翻前精确对决直查</h2>
          <div className="flex items-center gap-3 text-sm">
            <select value={a} onChange={(e) => setA(Number(e.target.value))} className="bg-transparent border-b border-white/25 py-1.5 px-2 outline-none">
              {Array.from({ length: 169 }, (_, i) => <option key={i} value={i} className="bg-[#141210]">{classLabel(i)}</option>)}
            </select>
            <span className="text-stone-500 text-xs">vs</span>
            <select value={b} onChange={(e) => setB(Number(e.target.value))} className="bg-transparent border-b border-white/25 py-1.5 px-2 outline-none">
              {Array.from({ length: 169 }, (_, i) => <option key={i} value={i} className="bg-[#141210]">{classLabel(i)}</option>)}
            </select>
          </div>
          <div className="space-y-3 pt-1">
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-display text-[#f7f3ea]">{classLabel(a)} 胜率</span>
              <span className="text-3xl font-medium tabular-nums text-[var(--gold-bright)]">{(res.equity * 100).toFixed(2)}%</span>
            </div>
            <div className="h-2 rounded-full overflow-hidden flex bg-rose-400/50">
              <div className="bg-emerald-400" style={{ width: `${res.win * 100}%` }} />
              <div className="bg-stone-200" style={{ width: `${res.tie * 100}%` }} />
            </div>
            <div className="flex justify-between text-xs text-stone-400 tabular-nums">
              <span>赢 {(res.win * 100).toFixed(2)}%</span>
              <span>平 {(res.tie * 100).toFixed(2)}%</span>
              <span>输 {(res.lose * 100).toFixed(2)}%</span>
            </div>
            <div className="text-xs text-stone-500 pt-2 border-t hairline">
              D3 参考：{classLabel(a)} 对 1 个随机对手精确胜率 {(vs1 * 100).toFixed(2)}%
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-medium text-stone-200">D4 开池范围表</h2>
            <div className="flex gap-3 text-xs">
              {POS6.filter((p) => p !== 'BB').map((p) => (
                <button key={p} type="button" onClick={() => setPos(p)} className={`cursor-pointer transition ${pos === p ? 'text-[var(--gold-bright)] font-semibold' : 'text-stone-400 hover:text-stone-100'}`}>{p}</button>
              ))}
            </div>
          </div>
          <RangeMatrix activeSet={RFI[pos]} compact />
          <div className="text-[11px] text-stone-500 leading-relaxed">
            {pos} 共 {rangeComboCount(RFI[pos])} / 1326 组合（{((rangeComboCount(RFI[pos]) / 1326) * 100).toFixed(1)}%）：{RFI_TEXT[pos as keyof typeof RFI_TEXT]}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ───────────── 5. 系统设置与备份 ───────────── */
function AdminSettings() {
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const resetSettings = useAppStore((s) => s.resetSettings)
  const [msg, setMsg] = useState('')

  const handleExport = async () => {
    const json = await exportAllData()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `texas-poker-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMsg('已导出 JSON 备份文件')
  }

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const res = await importAllData(await file.text())
      setMsg(`恢复成功：手牌 ${res.hands} · 特训 ${res.drills} · 错题 ${res.wrongs}`)
    } catch (err) {
      setMsg('导入失败：' + String(err))
    }
    e.target.value = ''
  }

  const syncNow = useAppStore((s) => s.syncNow)

  const clearAll = async () => {
    if (!window.confirm('确定清空当前账号在云端和本机的全部手牌、特训和错题记录吗？此操作不可撤销。')) return
    await clearAllCloudSynced()
    setMsg('已清空云端与本地练习记录')
  }


  return (
    <div className="space-y-8 max-w-2xl">
      <div className="border-b hairline pb-5">
        <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">System Preferences</p>
        <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">设置与数据备份</h1>
      </div>

      <div className="divide-y hairline border-y hairline text-sm">
        <label className="flex items-center justify-between py-4 cursor-pointer">
          <div>
            <div className="text-stone-100">四色扑克牌</div>
            <div className="text-xs text-stone-500 mt-0.5">默认关闭（标准红黑牌：红桃/方块红，黑桃/梅花黑）</div>
          </div>
          <input type="checkbox" checked={settings.fourColor} onChange={(e) => updateSettings({ fourColor: e.target.checked })} className="w-4 h-4 accent-[#d4b06a]" />
        </label>

        <label className="flex items-center justify-between py-4 cursor-pointer">
          <div>
            <div className="text-stone-100">每手结束亮出全部底牌</div>
            <div className="text-xs text-stone-500 mt-0.5">包含已弃牌玩家的底牌，方便赛后复盘</div>
          </div>
          <input type="checkbox" checked={settings.revealAllAtEnd} onChange={(e) => updateSettings({ revealAllAtEnd: e.target.checked })} className="w-4 h-4 accent-[#d4b06a]" />
        </label>

        <label className="flex items-center justify-between py-4 cursor-pointer">
          <div>
            <div className="text-stone-100">特训默认开启新手提示</div>
            <div className="text-xs text-stone-500 mt-0.5">先看思路口诀再作答</div>
          </div>
          <input type="checkbox" checked={settings.drillHints} onChange={(e) => updateSettings({ drillHints: e.target.checked })} className="w-4 h-4 accent-[#d4b06a]" />
        </label>

        <label className="flex items-center justify-between py-4 cursor-pointer">
          <div>
            <div className="text-stone-100">牌桌与特训音效</div>
            <div className="text-xs text-stone-500 mt-0.5">右上角随时静音，兼容 iOS Safari</div>
          </div>
          <input type="checkbox" checked={settings.sound} onChange={(e) => updateSettings({ sound: e.target.checked })} className="w-4 h-4 accent-[#d4b06a]" />
        </label>

        <label className="flex items-center justify-between py-4 cursor-pointer">
          <div>
            <div className="text-stone-100">实战实时计算辅助</div>
            <div className="text-xs text-stone-500 mt-0.5">显示胜率、底池赔率与可展开的 EV 推导过程</div>
          </div>
          <input type="checkbox" checked={settings.showAdvisor} onChange={(e) => updateSettings({ showAdvisor: e.target.checked })} className="w-4 h-4 accent-[#d4b06a]" />
        </label>

        <div className="flex items-center justify-between py-4">
          <div>
            <div className="text-stone-100">对手行动节奏</div>
            <div className="text-xs text-stone-500 mt-0.5">影响牌桌发牌与跟注间隔</div>
          </div>
          <div className="flex gap-4 text-xs">
            {([
              { id: 'fast', label: '快' },
              { id: 'normal', label: '正常' },
              { id: 'slow', label: '慢' },
            ] as const).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => updateSettings({ animSpeed: s.id })}
                className={`cursor-pointer transition ${settings.animSpeed === s.id ? 'text-[var(--gold-bright)] font-semibold border-b border-[var(--gold)] pb-0.5' : 'text-stone-400 hover:text-stone-100'}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="text-sm text-stone-200">云端同步与备份</div>
        <p className="text-xs text-stone-500">你的牌局复盘、笔记、特训、错题、偏好设置与对手参数均已自动保存在服务器云端（换手机/电脑登录同一账号即可同步）；导出 JSON 仅含个人练习数据。</p>
        <div className="flex flex-wrap gap-3 text-xs">
          <button type="button" onClick={async () => { await syncNow(); setMsg('已从云端重新同步') }} className="btn-gold px-5 py-2.5 rounded-full font-semibold cursor-pointer">立即同步云端</button>
          <button type="button" onClick={handleExport} className="px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-stone-200 cursor-pointer">导出 JSON 备份</button>
          <label className="px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-stone-200 cursor-pointer">
            导入备份
            <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
          </label>
          <button type="button" onClick={resetSettings} className="px-4 py-2.5 text-stone-400 hover:text-stone-100 cursor-pointer">恢复默认设置</button>
          <button type="button" onClick={clearAll} className="px-4 py-2.5 text-rose-300/80 hover:text-rose-200 cursor-pointer">清空本地记录</button>
        </div>
        {msg && <p className="text-xs text-emerald-300">{msg}</p>}
      </div>

      <ChangePasswordForm />
    </div>
  )
}

function ChangePasswordForm() {
  const [oldPassword, setOld] = useState('')
  const [newPassword, setNew] = useState('')
  const [msg, setMsg] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg('')
    try {
      await api('/auth/password', { method: 'POST', body: { oldPassword, newPassword } })
      setOld(''); setNew('')
      setMsg('密码已更新')
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '修改失败')
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 pt-4 border-t hairline max-w-sm">
      <div className="text-sm text-stone-200">修改当前账号密码</div>
      <input type="password" required value={oldPassword} onChange={(e) => setOld(e.target.value)} placeholder="原密码" className="w-full bg-transparent border-b border-white/20 py-2 text-xs outline-none focus:border-[var(--gold)]" />
      <input type="password" required minLength={1} value={newPassword} onChange={(e) => setNew(e.target.value)} placeholder="新密码（无长度限制）" className="w-full bg-transparent border-b border-white/20 py-2 text-xs outline-none focus:border-[var(--gold)]" />
      <button type="submit" className="btn-gold px-5 py-2 rounded-full text-xs font-semibold cursor-pointer">保存新密码</button>
      {msg && <p className="text-xs text-emerald-300">{msg}</p>}
    </form>
  )
}

/* ───────────── 用户与管理账号 ───────────── */
function AdminUsers() {
  const me = useAppStore((s) => s.user)
  const updateUserChips = useAppStore((s) => s.updateUserChips)
  const [users, setUsers] = useState<(UserInfo & { createdAt?: number; lastLoginAt?: number })[]>([])
  const [newU, setNewU] = useState('')
  const [newN, setNewN] = useState('')
  const [newP, setNewP] = useState('')
  const [newRole, setNewRole] = useState<'player' | 'admin'>('player')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await api<{ users: (UserInfo & { createdAt?: number; lastLoginAt?: number })[] }>('/admin/users')
      setUsers(res.users)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '加载失败')
    }
  }, [])
  useEffect(() => { load() }, [load])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg('')
    try {
      await api('/admin/users', { method: 'POST', body: { username: newU, displayName: newN || newU, password: newP, role: newRole } })
      setNewU(''); setNewN(''); setNewP('')
      setMsg('已创建账号')
      load()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '创建失败')
    }
  }

  const patch = async (id: number, body: Record<string, unknown>) => {
    const res = await api<{ ok: boolean; chips?: number }>(`/admin/users/${id}`, { method: 'PATCH', body })
    if (typeof res?.chips === 'number' && me?.id === id) updateUserChips(res.chips)
    setMsg('已更新账号信息')
    load()
  }

  const editChips = (u: UserInfo) => {
    const raw = window.prompt(
      `调整 ${u.displayName}（${u.username}）的筹码\n当前：${u.chips}\n\n输入数字直接修改（如 5000）；\n输入 +500 增加；输入 -500 减少：`,
      String(u.chips),
    )
    if (raw === null) return
    const s = raw.trim()
    if (!s) return
    if (s.startsWith('+') || s.startsWith('-')) {
      const delta = Number(s)
      if (Number.isFinite(delta)) patch(u.id, { chipsDelta: delta })
    } else {
      const val = Number(s)
      if (Number.isFinite(val)) patch(u.id, { chips: Math.max(0, Math.round(val)) })
    }
  }


  return (
    <div className="space-y-8">
      <div className="border-b hairline pb-5">
        <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Account Management</p>
        <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">用户与管理账号</h1>
      </div>

      <form onSubmit={create} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end text-xs">
        <input value={newU} onChange={(e) => setNewU(e.target.value)} required placeholder="新账号（任意）" className="bg-transparent border-b border-white/25 py-2 outline-none focus:border-[var(--gold)]" />
        <input value={newN} onChange={(e) => setNewN(e.target.value)} placeholder="昵称" className="bg-transparent border-b border-white/25 py-2 outline-none focus:border-[var(--gold)]" />
        <input value={newP} onChange={(e) => setNewP(e.target.value)} required minLength={1} type="password" placeholder="初始密码（任意）" className="bg-transparent border-b border-white/25 py-2 outline-none focus:border-[var(--gold)]" />
        <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'player' | 'admin')} className="bg-transparent border-b border-white/25 py-2 outline-none">
          <option value="player" className="bg-[#141210]">普通玩家</option>
          <option value="admin" className="bg-[#141210]">管理员</option>
        </select>
        <button type="submit" className="btn-gold py-2 rounded-full font-semibold cursor-pointer">创建账号</button>
      </form>
      {msg && <p className="text-xs text-emerald-300">{msg}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b hairline text-stone-500">
              <th className="py-2.5 pr-4 font-normal">账号 / 昵称</th>
              <th className="py-2.5 pr-4 font-normal">角色</th>
              <th className="py-2.5 pr-4 font-normal text-right">筹码</th>
              <th className="py-2.5 pr-4 font-normal text-right">手数 / 盈亏</th>
              <th className="py-2.5 font-normal text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y hairline">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="py-3 pr-4">
                  <div className="text-stone-100 font-medium">{u.displayName} {u.banned && <span className="text-rose-300 ml-1">[停用]</span>}</div>
                  <div className="text-stone-500 font-mono text-[11px]">{u.username}</div>
                </td>
                <td className="py-3 pr-4">
                  <span className={u.role === 'admin' ? 'text-[var(--gold-bright)]' : 'text-stone-400'}>
                    {u.role === 'admin' ? '管理员' : '玩家'}
                  </span>
                </td>
                <td className="py-3 pr-4 text-right tabular-nums text-stone-200">{u.chips}</td>
                <td className="py-3 pr-4 text-right tabular-nums text-stone-400">{u.handsPlayed} / {u.netChips >= 0 ? '+' : ''}{u.netChips}</td>
                <td className="py-3 text-right space-x-2.5 whitespace-nowrap">
                  <button type="button" onClick={() => patch(u.id, { chipsDelta: 1000 })} className="text-emerald-300 hover:underline cursor-pointer">+1000</button>
                  <button type="button" onClick={() => patch(u.id, { chipsDelta: -1000 })} className="text-rose-300/90 hover:underline cursor-pointer">-1000</button>
                  <button type="button" onClick={() => editChips(u)} className="text-[var(--gold-bright)] hover:underline cursor-pointer">改筹码</button>
                  <button type="button" onClick={() => {
                    const np = window.prompt(`为 ${u.username} 重置新密码：`)
                    if (np && np.length >= 1) patch(u.id, { newPassword: np, revokeSessions: true })
                  }} className="text-stone-300 hover:underline cursor-pointer">改密</button>
                  {u.role !== 'admin' && (
                    <button type="button" onClick={() => patch(u.id, { banned: !u.banned, revokeSessions: !u.banned })} className="text-rose-300 hover:underline cursor-pointer">
                      {u.banned ? '恢复' : '停用'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ───────────── 好友房间与聊天监控 ───────────── */
function AdminRooms() {
  const [rooms, setRooms] = useState<{ code: string; name: string; maxSeats: number; sb: number; bb: number; seated: string[]; online: number; playing: boolean; recentMessages: { id: number; name: string; text: string }[] }[]>([])
  const load = useCallback(async () => {
    try {
      const res = await api<{ rooms: typeof rooms }>('/admin/rooms')
      setRooms(res.rooms)
    } catch {}
  }, [])
  useEffect(() => { load() }, [load])

  const closeRoom = async (code: string) => {
    if (!window.confirm(`确定关闭并清理房间 ${code} 吗？`)) return
    await api(`/admin/rooms/${code}`, { method: 'DELETE' })
    load()
  }


  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between border-b hairline pb-5">
        <div>
          <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Live Rooms & Chat</p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">房间与聊天监控</h1>
        </div>
        <button type="button" onClick={load} className="text-xs text-[var(--gold-bright)] cursor-pointer">刷新</button>
      </div>
      {rooms.length === 0 ? (
        <div className="py-12 text-center text-xs text-stone-500">目前没有活跃好友房间。</div>
      ) : (
        <div className="divide-y hairline border-y hairline">
          {rooms.map((r) => (
            <div key={r.code} className="py-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-sm text-stone-100 font-medium">{r.name}</span>
                  <span className="ml-2 font-mono text-[var(--gold-bright)]">{r.code}</span>
                  <span className="ml-3 text-stone-500">{r.seated.length}/{r.maxSeats} 座 · {r.online} 在线 · {r.sb}/{r.bb} · {r.playing ? '进行中' : '等待'}</span>
                </div>
                <button type="button" onClick={() => closeRoom(r.code)} className="text-rose-300 hover:underline cursor-pointer">关闭房间</button>
              </div>
              {r.seated.length > 0 && <div className="text-stone-400">入座：{r.seated.join('、')}</div>}
              {r.recentMessages.length > 0 && (
                <div className="text-stone-500 space-y-0.5 pl-3 border-l hairline">
                  {r.recentMessages.map((m) => <div key={m.id}><span className="text-stone-300">{m.name}：</span>{m.text}</div>)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
