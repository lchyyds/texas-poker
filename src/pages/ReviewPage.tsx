import { useCallback, useEffect, useState } from 'react'
import { db, type HandHistoryRow } from '../db/db'
import { cardLabel, classIndexOf, classLabel } from '../engine/cards'
import { POSITION_CN } from '../engine/game'
import { CardView } from '../components/CardView'

const STREET_CN: Record<string, string> = {
  preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌',
}
const ACTION_CN: Record<string, string> = {
  fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注',
}
const QUICK_TAGS = ['被诈唬', '价值打小了', '跟注过松', '好弃牌', 'Bad Beat']

export function ReviewPage() {
  const [hands, setHands] = useState<HandHistoryRow[]>([])
  const [selected, setSelected] = useState<HandHistoryRow | null>(null)
  const [filterPos, setFilterPos] = useState('')
  const [filterFlagged, setFilterFlagged] = useState(false)
  const [filterTag, setFilterTag] = useState('')
  const [noteDraft, setNoteDraft] = useState('')
  const [step, setStep] = useState(0)

  const load = useCallback(async () => {
    let list: HandHistoryRow[]
    // 利用 IndexedDB 索引查询，避免全表盲目扫描
    if (filterTag) {
      list = await db.hands.where('tags').equals(filterTag).reverse().sortBy('ts')
    } else if (filterPos) {
      list = await db.hands.where('heroPos').equals(filterPos).reverse().sortBy('ts')
    } else {
      list = await db.hands.orderBy('ts').reverse().limit(300).toArray()
    }
    if (filterFlagged) list = list.filter((h) => h.flagged)
    setHands(list)
  }, [filterPos, filterFlagged, filterTag])

  useEffect(() => { load() }, [load])

  const openHand = (h: HandHistoryRow) => {
    setSelected(h)
    setNoteDraft(h.note ?? '')
    setStep(h.actions.length)
  }

  const saveNote = async () => {
    if (!selected?.id) return
    await db.hands.update(selected.id, { note: noteDraft })
    setSelected({ ...selected, note: noteDraft })
    load()
  }

  const toggleTag = async (tag: string) => {
    if (!selected?.id) return
    const cur = selected.tags ?? []
    const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]
    await db.hands.update(selected.id, { tags: next })
    setSelected({ ...selected, tags: next })
    load()
  }

  if (selected) {
    const visibleActions = selected.actions.slice(0, step)
    const lastStreet = visibleActions[visibleActions.length - 1]?.street ?? 'preflop'
    const visibleBoard =
      lastStreet === 'preflop'
        ? []
        : lastStreet === 'flop'
          ? selected.board.slice(0, 3)
          : lastStreet === 'turn'
            ? selected.board.slice(0, 4)
            : selected.board

    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="text-stone-300 hover:text-amber-200 cursor-pointer"
          >
            ← 返回手牌列表
          </button>
          <span className="text-stone-400">
            {new Date(selected.ts).toLocaleString()} · {selected.playersCount}人桌 · {selected.sb}/{selected.bb}
          </span>
        </div>

        {/* 亮牌与公共牌 */}
        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-sm font-semibold">
              你的盈亏：
              <span className={selected.heroNet >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {selected.heroNet >= 0 ? '+' : ''}{selected.heroNet}（{selected.heroNetBB.toFixed(1)} BB）
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={step <= 0}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="px-2.5 py-1 rounded bg-white/[0.08] disabled:opacity-40 cursor-pointer"
              >
                上一步
              </button>
              <span className="tabular-nums text-stone-400">{step}/{selected.actions.length}</span>
              <button
                type="button"
                disabled={step >= selected.actions.length}
                onClick={() => setStep((s) => Math.min(selected.actions.length, s + 1))}
                className="px-2.5 py-1 rounded bg-white/[0.08] disabled:opacity-40 cursor-pointer"
              >
                下一步
              </button>
              <button
                type="button"
                onClick={() => setStep(selected.actions.length)}
                className="px-2.5 py-1 rounded bg-amber-400/20 text-amber-200 cursor-pointer"
              >
                全部
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-stone-400">公共牌（当前步骤：{STREET_CN[lastStreet]}）</div>
            <div className="flex gap-1.5 min-h-[54px]">
              {visibleBoard.length === 0 ? (
                <span className="text-xs text-stone-500 self-center">翻前阶段，尚未发公共牌</span>
              ) : (
                visibleBoard.map((c, i) => <CardView key={i} card={c} size="sm" />)
              )}
            </div>
          </div>

          {/* 所有玩家底牌亮出 */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {selected.players.map((p, seat) => {
              const net = selected.result.net[seat]
              return (
                <div
                  key={seat}
                  className={`p-2 rounded-lg flex items-center justify-between gap-2 text-xs ${
                    seat === selected.heroSeat ? 'bg-amber-400/10 ring-1 ring-amber-400/40' : 'bg-white/[0.03]'
                  }`}
                >
                  <div>
                    <div className="font-medium text-stone-200">{p.name}</div>
                    <div className={net > 0 ? 'text-emerald-400 tabular-nums' : net < 0 ? 'text-rose-400 tabular-nums' : 'text-stone-400 tabular-nums'}>
                      {net >= 0 ? '+' : ''}{net}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {p.hole.map((c, i) => <CardView key={i} card={c} size="xs" />)}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* 动作回放与对手理由 */}
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 space-y-2 text-xs">
          <div className="font-medium text-stone-200 mb-1">动作回放 & 对手决策理由</div>
          {visibleActions.length === 0 ? (
            <div className="text-stone-500">点击“下一步”开始回放。</div>
          ) : (
            visibleActions.map((a, idx) => {
              const p = selected.players[a.seat]
              const reason = selected.botReasons?.[idx]
              return (
                <div
                  key={idx}
                  className={`flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 py-1.5 border-b border-white/[0.05] ${
                    idx === step - 1 ? 'text-amber-100' : 'text-stone-300'
                  }`}
                >
                  <span className="text-stone-500 w-8 shrink-0">{STREET_CN[a.street]}</span>
                  <span className="font-medium shrink-0">
                    {p.name}：{ACTION_CN[a.type]}{a.amount > 0 ? ` ${a.amount}` : ''}
                  </span>
                  {reason && <span className="text-stone-400">{reason}</span>}
                </div>
              )
            })
          )}
        </div>

        {/* 标签与笔记 */}
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TAGS.map((tag) => {
              const on = selected.tags?.includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={`px-2.5 py-1 rounded-full text-xs cursor-pointer transition ${
                    on ? 'bg-amber-400 text-[#101c16] font-semibold' : 'bg-white/[0.06] text-stone-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {tag}
                </button>
              )
            })}
          </div>
          <textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            rows={3}
            placeholder="记下复盘心得，例如：转牌赔率不够却跟注了…"
            className="w-full p-2.5 rounded-lg bg-black/25 border border-white/[0.1] text-sm text-stone-100 outline-none focus:border-amber-400"
          />
          <button
            type="button"
            onClick={saveNote}
            className="px-4 py-2 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 text-xs font-medium cursor-pointer"
          >
            保存笔记
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-4">
      <div className="flex items-end justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold">手牌复盘</h1>
          <p className="mt-1 text-xs text-stone-400">基于 IndexedDB 索引检索（按位置 / 标签 / 可疑手牌），秒出不卡顿。</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <select
            value={filterPos}
            onChange={(e) => { setFilterPos(e.target.value); setFilterTag('') }}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] text-stone-200 outline-none"
          >
            <option value="" className="bg-[#12201b]">全部位置</option>
            {['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((p) => (
              <option key={p} value={p} className="bg-[#12201b]">{p}（{POSITION_CN[p]}）</option>
            ))}
          </select>
          <select
            value={filterTag}
            onChange={(e) => { setFilterTag(e.target.value); setFilterPos('') }}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] text-stone-200 outline-none"
          >
            <option value="" className="bg-[#12201b]">全部标签</option>
            {QUICK_TAGS.map((t) => (
              <option key={t} value={t} className="bg-[#12201b]">{t}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setFilterFlagged((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg cursor-pointer ${
              filterFlagged ? 'bg-rose-500/25 text-rose-200' : 'bg-white/[0.07] text-stone-300'
            }`}
          >
            只看可疑/大输
          </button>
        </div>
      </div>

      {hands.length === 0 ? (
        <div className="py-12 text-center text-sm text-stone-500">
          还没有符合条件的手牌记录，先去实战打几手吧。
        </div>
      ) : (
        <div className="divide-y divide-white/[0.06] rounded-xl bg-white/[0.03] border border-white/[0.06] overflow-hidden">
          {hands.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => openHand(h)}
              className="w-full px-3 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] transition cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-16 shrink-0">
                  <div className="text-xs font-semibold text-amber-200">
                    {classLabel(classIndexOf(h.heroHole[0], h.heroHole[1]))}
                  </div>
                  <div className="text-[10px] text-stone-500">{h.heroHole.map(cardLabel).join(' ')}</div>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-stone-300 flex-wrap">
                    <span>{h.heroPos}</span>
                    <span className="text-stone-600">·</span>
                    <span>{STREET_CN[h.streetReached]}</span>
                    {h.flagged && <span className="text-[10px] text-rose-300 bg-rose-500/15 px-1.5 rounded">重点</span>}
                    {h.tags?.map((t) => (
                      <span key={t} className="text-[10px] text-amber-200 bg-amber-400/15 px-1.5 rounded">{t}</span>
                    ))}
                  </div>
                  <div className="text-[10px] text-stone-500 truncate mt-0.5">
                    {h.board.length ? `公共牌 ${h.board.map(cardLabel).join(' ')}` : '翻前结束'}
                    {h.note ? ` · ${h.note}` : ''}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className={`text-sm font-semibold ${h.heroNet > 0 ? 'text-emerald-400' : h.heroNet < 0 ? 'text-rose-400' : 'text-stone-300'}`}>
                  {h.heroNetBB >= 0 ? '+' : ''}{h.heroNetBB.toFixed(1)} BB
                </div>
                <div className="text-[10px] text-stone-500">{h.date}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
