import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  applyAction,
  createHand,
  legalActions,
  positionOf,
  POSITION_CN,
  potCollected,
  potTotal,
  type ActionInput,
  type HandState,
} from '../engine/game'
import { cardLabel, classIndexOf, classLabel } from '../engine/cards'
import { describeHand } from '../engine/eval'
import { decide, DIFFICULTY, STYLES, type Difficulty, type Style } from '../bots/bot'
import { calc } from '../equity/client'
import { explainDecision, type DecisionBreakdown } from '../explain/explain'
import { db, todayStr } from '../db/db'
import { useAppStore } from '../store/useAppStore'
import { CardView } from '../components/CardView'
import { playSfx } from '../utils/audio'

const BOT_PROFILES: { name: string; style: Style }[] = [
  { name: '陈默', style: 'TAG' },
  { name: '林风', style: 'LAG' },
  { name: '老周', style: 'STATION' },
  { name: '阿宁', style: 'NIT' },
  { name: '苏研', style: 'TAG' },
]

// 6 人桌桌面端座位位置（百分比，0 号位永远是底部自己）
const SEAT_POS_6_DESKTOP: [number, number][] = [
  [50, 86],
  [12, 66],
  [12, 26],
  [50, 10],
  [88, 26],
  [88, 66],
]
// 6 人桌手机竖屏座位位置（避开顶部与操作栏）
const SEAT_POS_6_MOBILE: [number, number][] = [
  [50, 89],
  [16, 62],
  [16, 26],
  [50, 9],
  [84, 26],
  [84, 62],
]
const SEAT_POS_2: [number, number][] = [
  [50, 86],
  [50, 12],
]

const STREET_CN: Record<string, string> = {
  preflop: '翻前',
  flop: '翻牌',
  turn: '转牌',
  river: '河牌',
  showdown: '摊牌',
}

const ACTION_CN: Record<string, string> = {
  fold: '弃牌',
  check: '过牌',
  call: '跟注',
  bet: '下注',
  raise: '加注',
}

const ANIM_DELAY: Record<'fast' | 'normal' | 'slow', number> = {
  fast: 140,
  normal: 420,
  slow: 820,
}

export function PlayPage() {
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const sound = settings.sound

  const [started, setStarted] = useState(false)
  const [seatsCount, setSeatsCount] = useState<2 | 6>(settings.defaultSeats)
  const [difficulty, setDifficulty] = useState<Difficulty>(settings.defaultDifficulty)
  const [stackBB, setStackBB] = useState(settings.defaultStackBB)
  const [bb, setBb] = useState(settings.bbAmount)
  const [botStyles, setBotStyles] = useState<Style[]>(BOT_PROFILES.map((b) => b.style))

  const [handNo, setHandNo] = useState(0)
  const [hand, setHand] = useState<HandState | null>(null)
  const [botReasons, setBotReasons] = useState<Record<number, string>>({})
  const [raiseVal, setRaiseVal] = useState(0)
  const [showWhy, setShowWhy] = useState(false)
  const [advisor, setAdvisor] = useState<DecisionBreakdown | null>(null)
  const [advisorLoading, setAdvisorLoading] = useState(false)
  const [lastActionTag, setLastActionTag] = useState<Record<number, string>>({})
  const [showHandLog, setShowHandLog] = useState(false)
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640)

  const stacksRef = useRef<number[]>([])
  const buttonRef = useRef(0)
  const savedHandRef = useRef<number>(-1)
  const botTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const seatStyle = useCallback(
    (seat: number): Style => (seat === 0 ? 'TAG' : botStyles[seat - 1] ?? 'TAG'),
    [botStyles],
  )

  const startNewHand = useCallback(
    (resetStacks = false, overrideSeats?: 2 | 6, overrideBb?: number, overrideStackBB?: number) => {
      if (botTimerRef.current) { window.clearTimeout(botTimerRef.current); botTimerRef.current = null }
      const n = overrideSeats ?? seatsCount
      const curBb = overrideBb ?? bb
      const curSb = Math.max(1, Math.floor(curBb / 2))
      const defaultStack = (overrideStackBB ?? stackBB) * curBb

      if (resetStacks || stacksRef.current.length !== n) {
        stacksRef.current = Array(n).fill(defaultStack)
        buttonRef.current = 0
      } else {
        // 筹码归零的玩家自动补码，保证可以一直练习
        stacksRef.current = stacksRef.current.map((st) => (st < curBb * 2 ? defaultStack : st))
        buttonRef.current = (buttonRef.current + 1) % n
      }

      const players = Array.from({ length: n }, (_, i) => ({
        id: i,
        name: i === 0 ? '我' : BOT_PROFILES[i - 1].name,
        stack: stacksRef.current[i],
      }))
      const h = createHand({ players, button: buttonRef.current, sb: curSb, bb: curBb })
      setHand(h)
      setHandNo((x) => x + 1)
      setBotReasons({})
      setLastActionTag({})
      setAdvisor(null)
      setShowWhy(false)
      setStarted(true)
      playSfx('deal', sound)
    },
    [seatsCount, bb, stackBB, sound],
  )

  const legal = useMemo(() => (hand ? legalActions(hand) : null), [hand])
  const isHeroTurn = Boolean(hand && !hand.finished && hand.toAct === 0 && legal)

  // 更新加注滑块默认值
  useEffect(() => {
    if (legal && (legal.canBet || legal.canRaise)) {
      setRaiseVal(legal.minTo)
    }
  }, [hand?.toAct, hand?.street, hand?.actions.length, legal?.minTo, legal?.canBet, legal?.canRaise])

  // 保存完成的手牌到 IndexedDB
  useEffect(() => {
    if (!hand || !hand.finished || !hand.result || savedHandRef.current === handNo) return
    savedHandRef.current = handNo
    stacksRef.current = hand.players.map((p) => p.stack)
    const heroNet = hand.result.net[0]
    playSfx(heroNet > 0 ? 'win' : 'click', sound)

    // 标记可疑决策：大额跟注（>3bb）且不是最明显的好牌
    const heroCalls = hand.actions.filter((a) => a.seat === 0 && a.type === 'call' && a.toCall >= hand.bb * 4)
    const flagged = heroNet <= -hand.bb * 15 || heroCalls.length >= 2

    db.hands
      .add({
        ts: Date.now(),
        date: todayStr(),
        playersCount: hand.players.length,
        button: hand.button,
        sb: hand.sb,
        bb: hand.bb,
        heroSeat: 0,
        heroPos: positionOf(hand, 0),
        heroHole: hand.players[0].hole,
        heroNet,
        heroNetBB: heroNet / hand.bb,
        board: hand.board,
        streetReached: hand.street,
        players: hand.players.map((p, i) => ({
          id: p.id,
          name: p.name,
          style: i === 0 ? undefined : seatStyle(i),
          hole: p.hole,
          startStack: hand.startStacks[i],
        })),
        actions: hand.actions,
        botReasons,
        result: hand.result,
        tags: [],
        note: '',
        flagged,
      })
      .catch(() => {})
  }, [hand, handNo, botReasons, seatStyle, sound])

  // 轮到电脑行动
  useEffect(() => {
    if (!hand || hand.finished || hand.toAct <= 0) return
    const seat = hand.toAct
    const delay = ANIM_DELAY[settings.animSpeed]
    const id = window.setTimeout(() => {
      const d = decide(hand, seat, seatStyle(seat), difficulty)
      const actionIdx = hand.actions.length
      setBotReasons((prev) => ({ ...prev, [actionIdx]: d.reason }))
      setLastActionTag((prev) => ({
        ...prev,
        [seat]:
          d.action.type === 'bet' || d.action.type === 'raise'
            ? `${ACTION_CN[d.action.type]} ${d.action.to}`
            : ACTION_CN[d.action.type],
      }))
      if (d.action.type === 'fold') playSfx('fold', sound)
      else if (d.action.type === 'check') playSfx('check', sound)
      else playSfx('chip', sound)
      setHand(applyAction(hand, d.action))
    }, delay)
    botTimerRef.current = id
    return () => window.clearTimeout(id)
  }, [hand, difficulty, settings.animSpeed, seatStyle, sound])

  // 实时胜率与 EV 计算（轮到我时在后台线程运行）
  useEffect(() => {
    if (!hand || hand.finished || hand.toAct !== 0 || !settings.showAdvisor || !legal) return
    let cancelled = false
    setAdvisorLoading(true)
    const opps = hand.players.filter((p, i) => i !== 0 && !p.folded).length
    calc
      .smart(hand.players[0].hole, [], opps, hand.board)
      .then((res) => {
        if (cancelled) return
        const bd = explainDecision({
          hero: hand.players[0].hole,
          board: hand.board,
          potNow: potTotal(hand),
          toCall: legal.toCall,
          equity: res,
          heroPos: positionOf(hand, 0),
        })
        setAdvisor(bd)
        setAdvisorLoading(false)
      })
      .catch(() => {
        if (!cancelled) setAdvisorLoading(false)
      })
    return () => { cancelled = true }
  }, [hand, settings.showAdvisor, legal])

  const act = useCallback(
    (input: ActionInput) => {
      if (!hand || hand.finished || hand.toAct !== 0) return
      const tag =
        input.type === 'bet' || input.type === 'raise'
          ? `${ACTION_CN[input.type]} ${input.to}`
          : ACTION_CN[input.type]
      setLastActionTag((prev) => ({ ...prev, 0: tag }))
      if (input.type === 'fold') playSfx('fold', sound)
      else if (input.type === 'check') playSfx('check', sound)
      else playSfx('chip', sound)
      setHand(applyAction(hand, input))
    },
    [hand, sound],
  )

  // 快捷键：F 弃牌，C 跟注/过牌，R 加注/下注，1-4 快捷比例，Space 下一手
  useEffect(() => {
    if (!started) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const k = e.key.toLowerCase()
      if (hand?.finished && (k === ' ' || k === 'enter' || k === 'n')) {
        e.preventDefault()
        startNewHand(false)
        return
      }
      if (!isHeroTurn || !legal || !hand) return
      if (k === 'f' && legal.canFold) act({ type: 'fold' })
      else if (k === 'c') act({ type: legal.canCheck ? 'check' : 'call' })
      else if (k === 'r' && (legal.canBet || legal.canRaise)) act({ type: legal.canBet ? 'bet' : 'raise', to: raiseVal })
      else if (['1', '2', '3', '4'].includes(k) && (legal.canBet || legal.canRaise)) {
        const pot = potTotal(hand)
        const fracs = [0.33, 0.5, 0.67, 1]
        const f = fracs[Number(k) - 1]
        const raw = hand.currentBet + Math.round((pot + legal.toCall) * f)
        setRaiseVal(Math.max(legal.minTo, Math.min(legal.maxTo, raw)))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [started, hand, isHeroTurn, legal, raiseVal, act, startNewHand])

  // 开局设置界面
  if (!started || !hand) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-8 pb-10 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-stone-100">实战对局</h1>
          <p className="mt-1 text-sm text-stone-400">
            电脑对手不使用 AI 大模型，全部基于范围表、胜率与底池赔率规则决策，每手牌结束都能看到它们的理由。
          </p>
        </div>

        <div className="space-y-5 pt-2">
          <div>
            <div className="text-xs text-stone-400 mb-2">牌桌人数</div>
            <div className="grid grid-cols-2 gap-2">
              {([2, 6] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSeatsCount(n)}
                  className={`py-2.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                    seatsCount === n
                      ? 'bg-amber-400/90 text-[#101c16]'
                      : 'bg-white/[0.06] text-stone-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {n === 2 ? '单挑（2 人）' : '常规桌（6 人）'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs text-stone-400 mb-2">对手难度</div>
            <div className="grid grid-cols-3 gap-2">
              {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDifficulty(d)}
                  className={`py-2.5 rounded-lg text-sm font-medium transition cursor-pointer ${
                    difficulty === d
                      ? 'bg-amber-400/90 text-[#101c16]'
                      : 'bg-white/[0.06] text-stone-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {DIFFICULTY[d].name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-stone-400 mb-2">起始深度</div>
              <select
                value={stackBB}
                onChange={(e) => setStackBB(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-white/[0.07] text-stone-100 text-sm outline-none"
              >
                <option value={50} className="bg-[#12201b]">50 BB（短码）</option>
                <option value={100} className="bg-[#12201b]">100 BB（标准）</option>
                <option value={200} className="bg-[#12201b]">200 BB（深码）</option>
              </select>
            </div>
            <div>
              <div className="text-xs text-stone-400 mb-2">大盲筹码</div>
              <select
                value={bb}
                onChange={(e) => setBb(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-white/[0.07] text-stone-100 text-sm outline-none"
              >
                <option value={2} className="bg-[#12201b]">1 / 2</option>
                <option value={10} className="bg-[#12201b]">5 / 10</option>
                <option value={20} className="bg-[#12201b]">10 / 20</option>
              </select>
            </div>
          </div>

          <div>
            <div className="text-xs text-stone-400 mb-2">对手风格配置</div>
            <div className="space-y-2">
              {Array.from({ length: seatsCount - 1 }, (_, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-white/[0.06]">
                  <span className="text-stone-300">{BOT_PROFILES[i].name}</span>
                  <div className="flex gap-1">
                    {(['TAG', 'LAG', 'STATION', 'NIT'] as Style[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setBotStyles((arr) => arr.map((x, idx) => (idx === i ? st : x)))}
                        className={`px-2 py-1 rounded text-xs cursor-pointer transition ${
                          botStyles[i] === st
                            ? 'bg-emerald-400/80 text-[#0c1a14] font-semibold'
                            : 'bg-white/[0.05] text-stone-400 hover:bg-white/[0.09]'
                        }`}
                      >
                        {STYLES[st].name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            updateSettings({ defaultSeats: seatsCount, defaultDifficulty: difficulty, defaultStackBB: stackBB, bbAmount: bb })
            startNewHand(true)
          }}
          className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#0e1a14] font-semibold text-base transition cursor-pointer"
        >
          开始发牌
        </button>
      </div>
    )
  }

  const coords =
    hand.players.length === 2
      ? SEAT_POS_2
      : isMobile
        ? SEAT_POS_6_MOBILE
        : SEAT_POS_6_DESKTOP

  const pot = potTotal(hand)
  const collected = potCollected(hand)
  const heroDesc =
    hand.players[0].hole.length === 2 && hand.board.length >= 3
      ? describeHand([...hand.players[0].hole, ...hand.board])
      : null

  const potPreset = (frac: number) => {
    if (!legal) return
    const raw = hand.currentBet + Math.round((pot + legal.toCall) * frac)
    setRaiseVal(Math.max(legal.minTo, Math.min(legal.maxTo, raw)))
  }

  return (
    <div className="max-w-6xl mx-auto px-2 sm:px-4 pt-2 sm:pt-3 pb-4 flex flex-col gap-2 sm:gap-3">
      {/* 牌桌顶栏信息（极简一行，避免竖屏堆叠） */}
      <div className="flex items-center justify-between text-xs px-1 gap-2">
        <div className="flex items-center gap-2 text-stone-400 min-w-0 truncate">
          <button
            type="button"
            onClick={() => setStarted(false)}
            className="text-stone-300 hover:text-amber-200 cursor-pointer shrink-0"
          >
            ← 换桌
          </button>
          <span className="truncate">第 {handNo} 手 · {hand.sb}/{hand.bb} · {DIFFICULTY[difficulty].name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => updateSettings({ showAdvisor: !settings.showAdvisor })}
            className={`px-2 py-1 rounded text-[11px] cursor-pointer transition ${
              settings.showAdvisor ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/[0.06] text-stone-400'
            }`}
          >
            辅助{settings.showAdvisor ? '开' : '关'}
          </button>
          <button
            type="button"
            onClick={() => setShowHandLog((v) => !v)}
            className="px-2 py-1 rounded text-[11px] bg-white/[0.06] text-stone-300 hover:bg-white/[0.1] cursor-pointer"
          >
            本手记录
          </button>
        </div>
      </div>

      {/* 牌桌区域 */}
      <div
        className={`relative w-full mx-auto rounded-[48px] sm:rounded-[999px] ${
          isMobile ? 'felt-surface-mobile h-[410px]' : 'felt-surface h-[400px] sm:h-[420px]'
        } overflow-visible`}
      >
        {/* 中央公共牌与底池 */}
        <div className="absolute left-1/2 top-[44%] sm:top-[46%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-2 z-10 w-[86%] max-w-[360px]">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-emerald-200/75">{STREET_CN[hand.street]}</span>
            <span className="px-2.5 py-0.5 rounded-full bg-black/35 text-amber-200 font-semibold tabular-nums">
              底池 {pot}
            </span>
            {collected > 0 && collected !== pot && (
              <span className="hidden sm:inline text-[11px] text-stone-300/70 tabular-nums">
                主池 {collected}
              </span>
            )}
          </div>

          <div className="flex items-center justify-center gap-1.5 sm:gap-2 min-h-[54px] sm:min-h-[68px]">
            {[0, 1, 2, 3, 4].map((i) => {
              const c = hand.board[i]
              if (c !== undefined) {
                return <CardView key={i} card={c} size={isMobile ? 'sm' : 'md'} />
              }
              return (
                <div
                  key={i}
                  className={`${
                    isMobile ? 'w-9 h-[50px]' : 'w-12 h-[66px]'
                  } rounded-[5px] border border-white/[0.08] bg-black/10`}
                />
              )
            })}
          </div>

          {/* 结算简报（摊牌或全员弃牌后） */}
          {hand.finished && hand.result && (
            <div className="text-center px-3 py-1 rounded-full bg-black/55 text-xs font-medium">
              {hand.result.net[0] > 0 ? (
                <span className="text-emerald-300">你赢了 +{hand.result.net[0]}（{(hand.result.net[0] / hand.bb).toFixed(1)} BB）</span>
              ) : hand.result.net[0] < 0 ? (
                <span className="text-rose-300">本手 {hand.result.net[0]}（{(hand.result.net[0] / hand.bb).toFixed(1)} BB）</span>
              ) : (
                <span className="text-stone-200">本手平局 ±0</span>
              )}
            </div>
          )}
        </div>

        {/* 座位 */}
        {hand.players.map((p, seat) => {
          const [x, y] = coords[seat]
          const isHero = seat === 0
          const active = !hand.finished && hand.toAct === seat
          const pos = positionOf(hand, seat)
          const showCards = isHero || (hand.finished && hand.result?.showdown && !p.folded)
          const net = hand.finished && hand.result ? hand.result.net[seat] : 0
          const isWinner = hand.finished && hand.result ? hand.result.won[seat] > 0 : false
          const pDesc = showCards && hand.board.length >= 3 && !p.folded ? describeHand([...p.hole, ...hand.board]) : null

          return (
            <div
              key={seat}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20"
              style={{ left: `${x}%`, top: `${y}%` }}
            >
              {/* 英雄本街下注额置于手牌上方，避免压住底部金边 */}
              {isHero && p.bet > 0 && !hand.finished && (
                <div className="mb-1 px-2 py-[1px] rounded-full bg-black/65 text-amber-200 text-[10px] font-semibold tabular-nums">
                  已投 {p.bet}
                </div>
              )}

              {/* 牌 */}
              <div className={`flex ${isHero ? 'gap-1.5 mb-1' : '-space-x-2 mb-0.5'}`}>
                {p.hole.map((c, idx) => (
                  <CardView
                    key={idx}
                    card={c}
                    hidden={!showCards}
                    size={isHero ? (isMobile ? 'md' : 'md') : isMobile ? 'xs' : 'sm'}
                    dim={p.folded}
                    highlight={isWinner && showCards}
                  />
                ))}
              </div>

              {/* 玩家信息牌（简洁深色半透明） */}
              <div
                className={`relative px-2 py-1 rounded-lg min-w-[74px] sm:min-w-[96px] text-center backdrop-blur-sm transition ${
                  active
                    ? 'bg-[#1a332a]/95 ring-2 ring-amber-400 shadow-lg'
                    : isWinner
                      ? 'bg-[#1c3528]/95 ring-1 ring-emerald-400/80'
                      : 'bg-[#0b1511]/85 ring-1 ring-white/[0.1]'
                } ${p.folded ? 'opacity-50' : ''}`}
              >
                {hand.button === seat && (
                  <span
                    className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-amber-300 text-[#121c17] text-[10px] font-black flex items-center justify-center shadow"
                    title="庄家按钮"
                  >
                    D
                  </span>
                )}
                <div className="flex items-center justify-center gap-1 text-[10px] sm:text-xs leading-tight">
                  <span className="font-medium text-stone-100 truncate max-w-[46px] sm:max-w-[60px]">{p.name}</span>
                  <span className="text-[9px] sm:text-[10px] text-amber-300/85">{pos}</span>
                </div>
                <div className="text-[11px] sm:text-xs font-semibold tabular-nums text-stone-200 leading-tight">
                  {p.allIn ? '全下' : p.stack}
                </div>
                {!isHero && (
                  <div className="text-[9px] text-stone-400 leading-tight">
                    {lastActionTag[seat] ?? STYLES[seatStyle(seat)].name}
                  </div>
                )}
                {isHero && heroDesc && (
                  <div className="text-[9px] sm:text-[10px] text-emerald-300/90 leading-tight truncate max-w-[96px]">
                    {heroDesc.name}
                  </div>
                )}
              </div>

              {/* 本街下注额（对手显示在下方） */}
              {!isHero && p.bet > 0 && !hand.finished && (
                <div className="mt-0.5 px-1.5 py-[1px] rounded-full bg-black/60 text-amber-200 text-[10px] font-semibold tabular-nums">
                  {p.bet}
                </div>
              )}

              {/* 摊牌结果 */}
              {hand.finished && (net !== 0 || pDesc) && (
                <div className="mt-0.5 px-1.5 py-[1px] rounded bg-black/70 text-[9px] sm:text-[10px] whitespace-nowrap">
                  {pDesc && <span className="text-stone-200 mr-1">{pDesc.name}</span>}
                  {net > 0 && <span className="text-emerald-300 font-semibold">+{net}</span>}
                  {net < 0 && <span className="text-rose-300">{net}</span>}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* 实时精确计算辅助条（可展开看每一步计算过程） */}
      {settings.showAdvisor && isHeroTurn && (
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  advisorLoading
                    ? 'bg-stone-400 animate-pulse'
                    : advisor?.verdict === 'plus'
                      ? 'bg-emerald-400'
                      : advisor?.verdict === 'minus'
                        ? 'bg-rose-400'
                        : 'bg-amber-300'
                }`}
              />
              <span className="font-medium text-stone-100 truncate">
                {advisorLoading ? '正在精确计算胜率…' : advisor?.headline ?? '—'}
              </span>
              {advisor && !advisorLoading && (
                <span className="hidden sm:inline text-[11px] text-stone-400 shrink-0">
                  {advisor.exact ? '精确值' : '大样本估算'}
                </span>
              )}
            </div>
            {advisor && (
              <button
                type="button"
                onClick={() => setShowWhy((v) => !v)}
                className="text-amber-300 hover:text-amber-200 shrink-0 cursor-pointer"
              >
                {showWhy ? '收起过程' : '为什么？'}
              </button>
            )}
          </div>
          {showWhy && advisor && (
            <div className="mt-2.5 pt-2 border-t border-white/[0.08] space-y-1 text-stone-300 font-mono text-[11px] leading-relaxed">
              {advisor.lines.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 操作栏 */}
      <div className="rounded-xl bg-[#0a1310]/90 border border-white/[0.08] p-2.5 sm:p-3">
        {hand.finished ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="text-xs text-stone-400">
              已自动保存至复盘库 · 快捷键 <kbd className="px-1 rounded bg-white/10">Space</kbd> 下一手
            </div>
            <div className="flex gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setShowHandLog(true)}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-sm text-stone-200 cursor-pointer"
              >
                查看对手理由
              </button>
              <button
                type="button"
                onClick={() => startNewHand(false)}
                className="flex-1 sm:flex-none px-6 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#101c16] font-semibold text-sm cursor-pointer"
              >
                下一手
              </button>
            </div>
          </div>
        ) : isHeroTurn && legal ? (
          <div className="space-y-2.5">
            {(legal.canBet || legal.canRaise) && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { label: '1/3池', f: 0.33 },
                    { label: '1/2池', f: 0.5 },
                    { label: '2/3池', f: 0.67 },
                    { label: '满池', f: 1 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => potPreset(p.f)}
                      className="px-2.5 py-1 rounded bg-white/[0.07] hover:bg-white/[0.12] text-xs text-stone-200 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setRaiseVal(legal.maxTo)}
                    className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-xs text-rose-200 cursor-pointer"
                  >
                    全下
                  </button>
                </div>
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="range"
                    className="poker-slider flex-1"
                    min={legal.minTo}
                    max={legal.maxTo}
                    step={Math.max(1, Math.floor(hand.bb / 2))}
                    value={raiseVal}
                    onChange={(e) => setRaiseVal(Number(e.target.value))}
                  />
                  <span className="w-16 text-right text-sm font-semibold tabular-nums text-amber-200">
                    {raiseVal}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={!legal.canFold}
                onClick={() => act({ type: 'fold' })}
                className={`py-3 rounded-lg text-sm font-semibold transition ${
                  legal.canFold
                    ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 cursor-pointer'
                    : 'bg-white/[0.04] text-stone-600 cursor-not-allowed'
                }`}
              >
                弃牌 <span className="hidden sm:inline text-[10px] opacity-60">F</span>
              </button>

              <button
                type="button"
                onClick={() => act({ type: legal.canCheck ? 'check' : 'call' })}
                className="py-3 rounded-lg text-sm font-semibold bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-100 transition cursor-pointer"
              >
                {legal.canCheck ? '过牌' : `跟注 ${legal.callAmount}`}{' '}
                <span className="hidden sm:inline text-[10px] opacity-60">C</span>
              </button>

              <button
                type="button"
                disabled={!(legal.canBet || legal.canRaise)}
                onClick={() => act({ type: legal.canBet ? 'bet' : 'raise', to: raiseVal })}
                className={`py-3 rounded-lg text-sm font-semibold transition ${
                  legal.canBet || legal.canRaise
                    ? 'bg-amber-400 hover:bg-amber-300 text-[#101c16] cursor-pointer'
                    : 'bg-white/[0.04] text-stone-600 cursor-not-allowed'
                }`}
              >
                {legal.canBet ? `下注 ${raiseVal}` : legal.canRaise ? `加注 ${raiseVal}` : '不可加注'}{' '}
                <span className="hidden sm:inline text-[10px] opacity-60">R</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="py-2 text-center text-xs text-stone-400">
            等待 {hand.players[hand.toAct]?.name ?? '对手'} 行动…
          </div>
        )}
      </div>

      {/* 本手记录与电脑对手决策理由 */}
      {showHandLog && (
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3 text-xs space-y-2 max-h-64 overflow-y-auto">
          <div className="flex items-center justify-between">
            <span className="font-medium text-stone-200">
              本手动作与决策理由（你的手牌：{hand.players[0].hole.map(cardLabel).join(' ')} / {classLabel(classIndexOf(hand.players[0].hole[0], hand.players[0].hole[1]))}）
            </span>
            <button
              type="button"
              onClick={() => setShowHandLog(false)}
              className="text-stone-400 hover:text-stone-200 cursor-pointer"
            >
              关闭
            </button>
          </div>
          {hand.actions.length === 0 ? (
            <div className="text-stone-500">尚未产生动作</div>
          ) : (
            <div className="space-y-1.5">
              {hand.actions.map((a, idx) => {
                const p = hand.players[a.seat]
                const pos = positionOf(hand, a.seat)
                const reveal = a.seat === 0 || hand.finished
                return (
                  <div key={idx} className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 border-b border-white/[0.05] pb-1">
                    <span className="text-stone-500 shrink-0 w-9">{STREET_CN[a.street]}</span>
                    <span className="text-stone-200 font-medium shrink-0">
                      {p.name} ({POSITION_CN[pos] ?? pos})
                      {reveal ? ` [${p.hole.map(cardLabel).join('')}]` : ''}：
                      <span className="text-amber-200">
                        {ACTION_CN[a.type]}
                        {a.amount > 0 ? ` ${a.amount}` : ''}
                      </span>
                    </span>
                    {botReasons[idx] && hand.finished && (
                      <span className="text-stone-400">{botReasons[idx]}</span>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
