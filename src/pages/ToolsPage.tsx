import { useEffect, useMemo, useState } from 'react'
import { CardPicker, CardView } from '../components/CardView'
import { RangeMatrix } from '../components/RangeMatrix'
import { classFromLabel, classLabel, type Card } from '../engine/cards'
import { preflopClassVsClass, preflopVsRandom, type EquityResult } from '../equity/equity'
import { calc } from '../equity/client'
import { POS6, RFI, RFI_TEXT } from '../data/ranges'
import { useAppStore } from '../store/useAppStore'

type Slot = { kind: 'hand'; index: number } | { kind: 'board' }

export function ToolsPage() {
  const toolSub = useAppStore((s) => s.toolSub)
  const setToolSub = useAppStore((s) => s.setToolSub)

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-6 sm:pt-10 pb-12 space-y-7">
      <div className="flex items-end justify-between gap-4 border-b hairline pb-4 flex-wrap">
        <div>
          <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Exact Calculators</p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">计算工具</h1>
        </div>
        <div className="flex gap-6 text-sm">
          <button
            type="button"
            onClick={() => setToolSub('equity')}
            className={`relative pb-1.5 cursor-pointer transition ${
              toolSub === 'equity' ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            精确胜率计算器
            {toolSub === 'equity' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
          </button>
          <button
            type="button"
            onClick={() => setToolSub('matrix')}
            className={`relative pb-1.5 cursor-pointer transition ${
              toolSub === 'matrix' ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            起手牌强度表
            {toolSub === 'matrix' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
          </button>
        </div>
      </div>

      {toolSub === 'equity' ? <EquityCalculator /> : <StrengthMatrix />}
    </div>
  )
}

function EquityCalculator() {
  const [hands, setHands] = useState<Card[][]>([[], []])
  const [board, setBoard] = useState<Card[]>([])
  const [slot, setSlot] = useState<Slot>({ kind: 'hand', index: 0 })
  const [result, setResult] = useState<(EquityResult & { ms: number }) | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const used = useMemo(() => new Set([...hands.flat(), ...board]), [hands, board])

  const pickCard = (card: Card) => {
    setError('')
    if (slot.kind === 'board') {
      if (board.includes(card)) {
        setBoard(board.filter((c) => c !== card))
      } else if (board.length < 5) {
        setBoard([...board, card])
      }
      return
    }
    const cur = hands[slot.index]
    if (cur.includes(card)) {
      setHands(hands.map((h, i) => (i === slot.index ? h.filter((c) => c !== card) : h)))
    } else if (cur.length < 2) {
      const next = [...cur, card]
      setHands(hands.map((h, i) => (i === slot.index ? next : h)))
      if (next.length === 2) {
        // 自动跳到下一个没选满的玩家或公共牌
        const emptyIdx = hands.findIndex((h, i) => i !== slot.index && h.length < 2)
        if (emptyIdx >= 0) setSlot({ kind: 'hand', index: emptyIdx })
        else setSlot({ kind: 'board' })
      }
    }
  }

  const run = async () => {
    const filled = hands.filter((h) => h.length === 2)
    if (filled.length < 2) {
      setError('请至少为 2 位玩家各选满 2 张手牌')
      return
    }
    if (![0, 3, 4, 5].includes(board.length)) {
      setError('公共牌必须是 0、3、4 或 5 张')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await calc.known(filled, board)
      setResult(res)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  const filledHands = hands.filter((h) => h.length === 2)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3">
          {/* 玩家列表 */}
          <div className="space-y-2">
            {hands.map((h, idx) => {
              const active = slot.kind === 'hand' && slot.index === idx
              const eqIdx = filledHands.indexOf(h)
              const eq = result && eqIdx >= 0 ? result.equity[eqIdx] : null
              const win = result && eqIdx >= 0 ? result.win[eqIdx] : null
              const tie = result && eqIdx >= 0 ? result.tie[eqIdx] : null
              return (
                <div
                  key={idx}
                  onClick={() => setSlot({ kind: 'hand', index: idx })}
                  className={`p-3 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition ${
                    active
                      ? 'bg-amber-400/12 ring-1 ring-amber-400/70'
                      : 'bg-white/[0.04] hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-stone-300 w-12">玩家 {idx + 1}</span>
                    <div className="flex gap-1.5">
                      {[0, 1].map((ci) =>
                        h[ci] !== undefined ? (
                          <button
                            key={ci}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setHands(hands.map((x, i) => (i === idx ? x.filter((_, k) => k !== ci) : x)))
                            }}
                            className="cursor-pointer"
                            title="点击移除"
                          >
                            <CardView card={h[ci]} size="sm" />
                          </button>
                        ) : (
                          <div key={ci} className="w-9 h-[50px] rounded-[5px] border border-dashed border-white/20" />
                        ),
                      )}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    {eq !== null && (
                      <>
                        <div className="text-lg font-semibold text-amber-300">{(eq * 100).toFixed(2)}%</div>
                        <div className="text-[10px] text-stone-400">
                          赢 {((win ?? 0) * 100).toFixed(1)}% · 平 {((tie ?? 0) * 100).toFixed(1)}%
                        </div>
                      </>
                    )}
                    {hands.length > 2 && eq === null && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setHands(hands.filter((_, i) => i !== idx))
                          setSlot({ kind: 'hand', index: 0 })
                          setResult(null)
                        }}
                        className="text-xs text-stone-500 hover:text-rose-300 cursor-pointer"
                      >
                        删除
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="flex gap-2">
            {hands.length < 6 && (
              <button
                type="button"
                onClick={() => {
                  setHands([...hands, []])
                  setSlot({ kind: 'hand', index: hands.length })
                  setResult(null)
                }}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-stone-300 cursor-pointer"
              >
                + 添加玩家
              </button>
            )}
            <button
              type="button"
              onClick={() => { setHands([[], []]); setBoard([]); setResult(null); setSlot({ kind: 'hand', index: 0 }) }}
              className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-stone-400 cursor-pointer"
            >
              清空重选
            </button>
          </div>

          {/* 公共牌 */}
          <div
            onClick={() => setSlot({ kind: 'board' })}
            className={`p-3 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition ${
              slot.kind === 'board'
                ? 'bg-emerald-400/10 ring-1 ring-emerald-400/60'
                : 'bg-white/[0.04]'
            }`}
          >
            <span className="text-xs font-medium text-stone-300 w-12 shrink-0">公共牌</span>
            <div className="flex gap-1.5 flex-wrap justify-end">
              {[0, 1, 2, 3, 4].map((i) =>
                board[i] !== undefined ? (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setBoard(board.filter((_, k) => k !== i))
                    }}
                    className="cursor-pointer"
                  >
                    <CardView card={board[i]} size="sm" />
                  </button>
                ) : (
                  <div key={i} className="w-9 h-[50px] rounded-[5px] border border-dashed border-white/20" />
                ),
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={run}
            className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#101c16] font-semibold text-sm cursor-pointer"
          >
            {loading ? '后台线程计算中…' : '开始精确计算'}
          </button>

          {error && <p className="text-xs text-rose-400">{error}</p>}
          {result && (
            <div className="text-xs text-stone-400 bg-white/[0.03] rounded-lg px-3 py-2 space-y-0.5">
              <div>计算方式：{result.method}</div>
              <div>耗时：{result.ms.toFixed(0)} ms · {result.exact ? '100% 精确值' : '抽样估算'}</div>
            </div>
          )}
        </div>

        {/* 选牌面板 */}
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3 space-y-2">
          <div className="text-xs text-stone-400">
            当前正在选择：<span className="text-amber-300 font-medium">{slot.kind === 'board' ? '公共牌（0/3/4/5 张）' : `玩家 ${slot.index + 1} 手牌`}</span>
          </div>
          <CardPicker used={used} onPick={pickCard} />
        </div>
      </div>
    </div>
  )
}

function StrengthMatrix() {
  const [nOpp, setNOpp] = useState(1)
  const [selected, setSelected] = useState(0) // AA
  const [compareIdx, setCompareIdx] = useState(classFromLabel('KK'))
  const [rangePos, setRangePos] = useState<string>('')

  const heats = useMemo(
    () => Array.from({ length: 169 }, (_, i) => preflopVsRandom(i, nOpp)),
    [nOpp],
  )
  const [cmpRes, setCmpRes] = useState(() => preflopClassVsClass(0, classFromLabel('KK')))

  useEffect(() => {
    setCmpRes(preflopClassVsClass(selected, compareIdx))
  }, [selected, compareIdx])

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
      <div className="lg:col-span-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-stone-400">模式：</span>
            <button
              type="button"
              onClick={() => setRangePos('')}
              className={`px-2.5 py-1 rounded cursor-pointer ${!rangePos ? 'bg-amber-400 text-[#101c16] font-semibold' : 'bg-white/[0.06] text-stone-300'}`}
            >
              胜率热力
            </button>
            {POS6.filter((p) => p !== 'BB').map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setRangePos(p)}
                className={`px-2 py-1 rounded cursor-pointer ${rangePos === p ? 'bg-amber-400 text-[#101c16] font-semibold' : 'bg-white/[0.06] text-stone-300'}`}
              >
                {p}
              </button>
            ))}
          </div>
          {!rangePos && (
            <div className="flex items-center gap-1.5">
              <span className="text-stone-400">对手数</span>
              <select
                value={nOpp}
                onChange={(e) => setNOpp(Number(e.target.value))}
                className="px-2 py-1 rounded bg-white/[0.08] text-stone-100 outline-none"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n} className="bg-[#12201b]">{n} 个随机</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <RangeMatrix
          heatValues={rangePos ? undefined : heats}
          activeSet={rangePos ? RFI[rangePos] : undefined}
          highlightIdx={selected}
          onSelect={(idx) => setSelected(idx)}
        />
        {rangePos && (
          <p className="text-[11px] text-stone-400 leading-relaxed">
            {rangePos} 参考开池范围：{RFI_TEXT[rangePos as keyof typeof RFI_TEXT]}
          </p>
        )}
      </div>

      {/* 右侧精确查表详情（D2） */}
      <div className="lg:col-span-2 rounded-xl bg-white/[0.04] border border-white/[0.08] p-4 space-y-4">
        <div>
          <div className="text-xs text-stone-400">选中起手牌（点击矩阵切换）</div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-3xl font-semibold text-amber-300">{classLabel(selected)}</span>
            <span className="text-sm text-stone-300 tabular-nums">
              对 {nOpp} 个随机对手：{(heats[selected] * 100).toFixed(2)}%
            </span>
          </div>
          <div className="mt-1 text-[11px] text-stone-500">
            {nOpp === 1 ? '来源：D3 精确值（由 D2 全量对决加权推出）' : '来源：D3 200,000 次大样本模拟'}
          </div>
        </div>

        <div className="pt-3 border-t border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-stone-300">D2 翻前精确对决查询</span>
            <select
              value={compareIdx}
              onChange={(e) => setCompareIdx(Number(e.target.value))}
              className="px-2 py-1 rounded bg-white/[0.08] text-stone-100 outline-none"
            >
              {Array.from({ length: 169 }, (_, i) => (
                <option key={i} value={i} className="bg-[#12201b]">{classLabel(i)}</option>
              ))}
            </select>
          </div>
          <div className="text-sm flex items-center justify-between">
            <span className="font-semibold text-stone-100">
              {classLabel(selected)} vs {classLabel(compareIdx)}
            </span>
            <span className="text-amber-300 font-semibold tabular-nums">
              胜率 {(cmpRes.equity * 100).toFixed(2)}%
            </span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden flex bg-rose-500/50">
            <div className="bg-emerald-400" style={{ width: `${cmpRes.win * 100}%` }} />
            <div className="bg-stone-300" style={{ width: `${cmpRes.tie * 100}%` }} />
          </div>
          <div className="flex justify-between text-[11px] text-stone-400 tabular-nums">
            <span>赢 {(cmpRes.win * 100).toFixed(2)}%</span>
            <span>平 {(cmpRes.tie * 100).toFixed(2)}%</span>
            <span>输 {(cmpRes.lose * 100).toFixed(2)}%</span>
          </div>
          <div className="text-[11px] text-stone-500">
            精确查表：已对全部 1,712,304 种公共牌完成归并计算
          </div>
        </div>
      </div>
    </div>
  )
}
