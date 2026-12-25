import { useMemo, useState } from 'react'
import { Plus, RotateCcw, X } from 'lucide-react'
import './study.css'
import { CardPicker, CardView } from '../components/CardView'
import { RangeMatrix } from '../components/RangeMatrix'
import { cardLabel, classFromLabel, classLabel, type Card } from '../engine/cards'
import { preflopClassVsClass, preflopVsRandom, type EquityResult } from '../equity/equity'
import { calc } from '../equity/client'
import { POS6, RFI, RFI_TEXT } from '../data/ranges'
import { useAppStore } from '../store/useAppStore'

type Slot = { kind: 'hand'; index: number } | { kind: 'board' }

export function ToolsPage() {
  const toolSub = useAppStore((s) => s.toolSub)
  const setToolSub = useAppStore((s) => s.setToolSub)

  return (
    <div className="page-wrap tools-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Poker Tools</p>
          <h1 className="page-title">计算工具</h1>
        </div>
        <div className="study-tabs" role="group" aria-label="选择工具">
          <button type="button" aria-pressed={toolSub === 'equity'} onClick={() => setToolSub('equity')}>
            胜率计算器
          </button>
          <button type="button" aria-pressed={toolSub === 'matrix'} onClick={() => setToolSub('matrix')}>
            起手牌强度表
          </button>
        </div>
      </div>

      {toolSub === 'equity' ? <EquityCalculator /> : <StrengthMatrix />}
    </div>
  )
}

function CardSlots({ label, cards, count, active, onSelect, onRemove }: {
  label: string
  cards: Card[]
  count: number
  active: boolean
  onSelect: () => void
  onRemove: (card: Card) => void
}) {
  return (
    <>
      <button type="button" aria-label={`为${label}选牌`} aria-pressed={active} onClick={onSelect} />
      <span className="text-sm shrink-0 w-12">{label}</span>
      <div className="flex gap-1.5">
        {Array.from({ length: count }, (_, index) => {
          const card = cards[index]
          return card === undefined ? (
            <div key={index} className="equity-empty" />
          ) : (
            <button
              type="button"
              key={index}
              onClick={() => onRemove(card)}
              aria-label={`移除${label}的${cardLabel(card)}`}
              className="remove-card"
              title="移除这张牌"
            >
              <CardView card={card} size="sm" />
            </button>
          )
        })}
      </div>
    </>
  )
}

function EquityCalculator() {
  const [hands, setHands] = useState<Card[][]>([[], []])
  const [board, setBoard] = useState<Card[]>([])
  const [slot, setSlot] = useState<Slot>({ kind: 'hand', index: 0 })
  const [calculation, setCalculation] = useState<{
    result: EquityResult & { ms: number }
    hands: Card[][]
    board: Card[]
  } | null>(null)
  // 选牌发生变化时只展示与当前牌面一致的结果。
  const result = calculation?.hands === hands && calculation.board === board ? calculation.result : null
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
      setCalculation({ result: res, hands, board })
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  const filledHands = hands.filter((h) => h.length === 2)

  return (
    <div className="equity-layout">
      <div className="space-y-2 sm:space-y-2.5">
        <div className="flex items-center justify-between gap-2 mb-1 sm:mb-4">
          <h2 className="font-medium">对局手牌</h2>
          <div className="flex gap-4 text-[13px]">
            {hands.length < 6 && (
              <button
                type="button"
                onClick={() => {
                  setHands([...hands, []])
                  setSlot({ kind: 'hand', index: hands.length })
                  setError('')
                }}
                className="min-h-9 inline-flex items-center gap-1 text-[var(--gold-bright)] hover:text-white cursor-pointer"
              >
                <Plus size={15} /> 添加玩家
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setHands([[], []])
                setBoard([])
                setError('')
                setSlot({ kind: 'hand', index: 0 })
              }}
              className="min-h-9 inline-flex items-center gap-1 text-[var(--muted)] hover:text-white cursor-pointer"
            >
              <RotateCcw size={14} /> 清空重选
            </button>
          </div>
        </div>
        {hands.map((h, idx) => {
          const active = slot.kind === 'hand' && slot.index === idx
          const eqIdx = filledHands.indexOf(h)
          return (
            <div key={idx} className={`equity-row ${active ? 'is-active' : ''}`}>
              <CardSlots
                label={`玩家 ${idx + 1}`}
                cards={h}
                count={2}
                active={active}
                onSelect={() => setSlot({ kind: 'hand', index: idx })}
                onRemove={(card) => {
                  setHands(hands.map((x, i) => i === idx ? x.filter((c) => c !== card) : x))
                  setSlot({ kind: 'hand', index: idx })
                  setError('')
                }}
              />
              {result && eqIdx >= 0 ? (
                <div className="ml-auto text-right tabular-nums">
                  <div className="text-lg font-semibold text-[var(--gold-bright)]">{(result.equity[eqIdx] * 100).toFixed(2)}%</div>
                  <div className="text-[11px] text-[var(--muted)]">
                    赢 {(result.win[eqIdx] * 100).toFixed(1)}% · 平 {(result.tie[eqIdx] * 100).toFixed(1)}%
                  </div>
                </div>
              ) : hands.length > 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setHands(hands.filter((_, i) => i !== idx))
                    setSlot({ kind: 'hand', index: 0 })
                    setError('')
                  }}
                  className="relative ml-auto p-2 text-[var(--muted)] hover:text-rose-300 cursor-pointer"
                  aria-label={`删除玩家 ${idx + 1}`}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          )
        })}
        <div className={`equity-row ${slot.kind === 'board' ? 'is-active' : ''}`}>
          <CardSlots
            label="公共牌"
            cards={board}
            count={5}
            active={slot.kind === 'board'}
            onSelect={() => setSlot({ kind: 'board' })}
            onRemove={(card) => {
              setBoard(board.filter((c) => c !== card))
              setSlot({ kind: 'board' })
              setError('')
            }}
          />
        </div>
      </div>

      <div className="equity-pick">
        <div className="flex items-center justify-between gap-2 min-h-7 sm:min-h-9" aria-live="polite">
          <h2 className="font-medium">选择牌面</h2>
          <span className="text-[13px] text-[var(--gold-bright)]">
            {slot.kind === 'board' ? '公共牌 · 0、3、4 或 5 张' : `玩家 ${slot.index + 1} · 已选 ${hands[slot.index].length} / 2`}
          </span>
        </div>
        <CardPicker
          used={used}
          selected={new Set(slot.kind === 'board' ? board : hands[slot.index])}
          onPick={pickCard}
        />
        <p className="text-[13px] text-[var(--muted)]">手牌选满后自动切换，再点一次即可移除。</p>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          disabled={loading}
          onClick={run}
          className="btn-gold w-full py-3 disabled:opacity-50 font-semibold text-sm cursor-pointer"
        >
          {loading ? '计算中…' : '计算胜率'}
        </button>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        {result && (
          <div role="status" className="text-[13px] text-[var(--muted)] leading-relaxed">
            {result.method} · {result.ms.toFixed(0)} ms · {result.exact ? '精确值' : '抽样估算'}
          </div>
        )}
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
  const cmpRes = useMemo(() => preflopClassVsClass(selected, compareIdx), [selected, compareIdx])

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
      <div className="lg:col-span-3 space-y-4 w-full max-w-[560px] mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="matrix-modes" role="group" aria-label="胜率或位置开池范围">
            <button
              type="button"
              onClick={() => setRangePos('')}
              aria-pressed={!rangePos}
            >
              胜率热力
            </button>
            {POS6.filter((p) => p !== 'BB').map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setRangePos(p)}
                aria-pressed={rangePos === p}
              >
                {p}
              </button>
            ))}
          </div>
          {!rangePos && (
            <div className="flex items-center gap-1.5">
              <span className="text-stone-400">对手数</span>
              <select
                aria-label="随机对手人数"
                value={nOpp}
                onChange={(e) => setNOpp(Number(e.target.value))}
                className="px-2 min-h-9 rounded-lg bg-white/[0.08] text-stone-100 cursor-pointer"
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
      <div className="lg:col-span-2 rounded-2xl bg-[var(--surface)] border border-[var(--line)] p-5 sm:p-6 space-y-5 w-full max-w-[560px] mx-auto">
        <div>
          <div className="text-xs text-stone-400">当前起手牌</div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-3xl font-semibold text-[var(--gold-bright)]">{classLabel(selected)}</span>
            <span className="text-sm text-stone-300 tabular-nums">
              对 {nOpp} 个随机对手：{(heats[selected] * 100).toFixed(2)}%
            </span>
          </div>
          <div className="mt-1 text-xs text-[var(--muted)]">
            {nOpp === 1 ? '来源：D3 精确值（由 D2 全量对决加权推出）' : '来源：D3 200,000 次大样本模拟'}
          </div>
        </div>

        <div className="pt-3 border-t border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-stone-300">对手起手牌</span>
            <select
              aria-label="对手起手牌"
              value={compareIdx}
              onChange={(e) => setCompareIdx(Number(e.target.value))}
              className="px-2 min-h-9 rounded-lg bg-white/[0.08] text-stone-100 cursor-pointer"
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
            <span className="text-[var(--gold-bright)] font-semibold tabular-nums">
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
          <div className="text-xs text-[var(--muted)]">
            已计算全部 1,712,304 种公共牌组合。
          </div>
        </div>
      </div>
    </div>
  )
}
