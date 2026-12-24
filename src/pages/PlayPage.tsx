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
import { exactNextCardDistribution, EXACT_REFERENCE_FACTS, getPreflopData } from '../data/exactStats'
import { api } from '../api/client'
import { todayStr } from '../db/db'
import { saveHandSynced } from '../db/cloudSync'
import { useAppStore } from '../store/useAppStore'
import { CardView } from '../components/CardView'
import { BetSizer } from '../components/BetSizer'
import { playSfx } from '../utils/audio'
import tableFelt from '../assets/art/table-felt.jpg'
import lobbyBg from '../assets/art/lobby-bg.jpg'
import avatarChenmo from '../assets/art/avatar-chenmo.jpg'
import avatarLinfeng from '../assets/art/avatar-linfeng.jpg'
import avatarSuyan from '../assets/art/avatar-suyan.jpg'

// 动态导入老周/阿宁头像（若生成完成则自动使用，否则退回雅致首字徽章）
const OPTIONAL_AVATARS = import.meta.glob<{ default: string }>(
  '../assets/art/avatar-*.jpg',
  { eager: true },
)

const BOT_PROFILES: { name: string; style: Style; avatar?: string; monogram: string; tone: string }[] = [
  { name: '陈默', style: 'TAG', avatar: avatarChenmo, monogram: '默', tone: 'from-slate-600 to-slate-800' },
  { name: '林风', style: 'LAG', avatar: avatarLinfeng, monogram: '风', tone: 'from-amber-700 to-stone-900' },
  {
    name: '老周',
    style: 'STATION',
    avatar: OPTIONAL_AVATARS['../assets/art/avatar-laozhou.jpg']?.default,
    monogram: '周',
    tone: 'from-emerald-800 to-stone-900',
  },
  {
    name: '阿宁',
    style: 'NIT',
    avatar: OPTIONAL_AVATARS['../assets/art/avatar-aning.jpg']?.default,
    monogram: '宁',
    tone: 'from-indigo-800 to-slate-900',
  },
  { name: '苏研', style: 'TAG', avatar: avatarSuyan, monogram: '研', tone: 'from-rose-900 to-stone-900' },
  { name: '阿杰', style: 'LAG', monogram: '杰', tone: 'from-cyan-800 to-slate-900' },
  { name: '小满', style: 'STATION', monogram: '满', tone: 'from-teal-800 to-stone-900' },
  { name: '阿澈', style: 'NIT', monogram: '澈', tone: 'from-zinc-700 to-stone-900' },
]

// 2/3/4/5/6/9 人桌座位坐标（百分比，0 号位固定底部）
const SEAT_DESKTOP: Record<number, [number, number][]> = {
  2: [[50, 86], [50, 12]],
  3: [[50, 86], [14, 28], [86, 28]],
  4: [[50, 86], [10, 48], [50, 12], [90, 48]],
  5: [[50, 86], [10, 62], [22, 16], [78, 16], [90, 62]],
  6: [[50, 86], [10, 65], [12, 26], [50, 12], [88, 26], [90, 65]],
  9: [[50, 87], [22, 80], [8, 56], [12, 25], [34, 11], [66, 11], [88, 25], [92, 56], [78, 80]],
}
const SEAT_MOBILE: Record<number, [number, number][]> = {
  2: [[50, 88], [50, 10]],
  3: [[50, 89], [16, 24], [84, 24]],
  4: [[50, 89], [14, 46], [50, 9], [86, 46]],
  5: [[50, 89], [14, 65], [22, 18], [78, 18], [86, 65]],
  6: [[50, 89], [14, 66], [15, 22], [50, 8], [85, 22], [86, 66]],
  9: [[50, 90], [18, 76], [11, 56], [12, 32], [28, 11], [72, 11], [88, 32], [89, 56], [82, 76]],
}
const BET_DESKTOP: Record<number, [number, number][]> = {
  2: [[50, 67], [50, 27]],
  3: [[50, 67], [26, 36], [74, 36]],
  4: [[50, 67], [22, 48], [50, 26], [78, 48]],
  5: [[50, 67], [23, 56], [30, 28], [70, 28], [77, 56]],
  6: [[50, 67], [23, 57], [24, 34], [50, 26], [76, 34], [77, 57]],
  9: [[50, 69], [30, 64], [22, 52], [24, 34], [39, 25], [61, 25], [76, 34], [78, 52], [70, 64]],
}
const BET_MOBILE: Record<number, [number, number][]> = {
  2: [[50, 70], [50, 24]],
  3: [[50, 71], [30, 32], [70, 32]],
  4: [[50, 71], [28, 46], [50, 23], [72, 46]],
  5: [[50, 71], [32, 60], [34, 28], [66, 28], [68, 60]],
  6: [[50, 71], [33, 62], [33, 30], [50, 22], [67, 30], [67, 62]],
  9: [[50, 72], [30, 64], [24, 54], [25, 36], [38, 22], [62, 22], [75, 36], [76, 54], [70, 64]],
}

const STREET_CN: Record<string, string> = {
  preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌',
}
const ACTION_CN: Record<string, string> = {
  fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注',
}
const ANIM_DELAY: Record<'fast' | 'normal' | 'slow', number> = {
  fast: 140, normal: 420, slow: 820,
}

export function PlayPage() {
  const user = useAppStore((s) => s.user)
  const updateUserChips = useAppStore((s) => s.updateUserChips)
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const botOverrides = useAppStore((s) => s.botOverrides)
  const sound = settings.sound

  const [started, setStarted] = useState(false)
  const [seatsCount, setSeatsCount] = useState<2 | 3 | 4 | 5 | 6 | 9>(settings.defaultSeats)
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
  const [showRefFacts, setShowRefFacts] = useState(false)
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640)

  const stacksRef = useRef<number[]>([])
  const buttonRef = useRef(0)
  const savedHandRef = useRef<number>(-1)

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
    (resetStacks = false) => {
      const n = seatsCount
      const curBb = bb
      const curSb = Math.max(1, Math.floor(curBb / 2))
      const defaultStack = stackBB * curBb
      // 优先恢复已保存的云端个人桌上筹码（退出再进不会莫名重置！）
      const savedHero = settings.soloHeroStack && settings.soloHeroStack >= curBb * 2 ? settings.soloHeroStack : null
      if (resetStacks || stacksRef.current.length !== n) {
        stacksRef.current = Array.from({ length: n }, (_, i) => (i === 0 ? savedHero ?? defaultStack : defaultStack))
        buttonRef.current = 0
      } else {
        stacksRef.current = stacksRef.current.map((st) => (st < curBb * 2 ? defaultStack : st))
        buttonRef.current = (buttonRef.current + 1) % n
      }
      const players = Array.from({ length: n }, (_, i) => ({
        id: i,
        name: i === 0 ? '我' : BOT_PROFILES[i - 1].name,
        stack: stacksRef.current[i],
      }))
      setHand(createHand({ players, button: buttonRef.current, sb: curSb, bb: curBb }))
      setHandNo((x) => x + 1)
      setBotReasons({})
      setLastActionTag({})
      setAdvisor(null)
      setShowWhy(false)
      setStarted(true)
      playSfx('deal', sound)
    },
    [seatsCount, bb, stackBB, sound, settings.soloHeroStack],
  )

  const legal = useMemo(() => (hand ? legalActions(hand) : null), [hand])
  const isHeroTurn = Boolean(hand && !hand.finished && hand.toAct === 0 && legal)

  useEffect(() => {
    if (legal && (legal.canBet || legal.canRaise)) setRaiseVal(legal.minTo)
  }, [hand?.toAct, hand?.street, hand?.actions.length, legal?.minTo, legal?.canBet, legal?.canRaise])

  // 自动保存到 IndexedDB（管理间 → 牌局库可直接检索）
  useEffect(() => {
    if (!hand || !hand.finished || !hand.result || savedHandRef.current === handNo) return
    savedHandRef.current = handNo
    stacksRef.current = hand.players.map((p) => p.stack)
    updateSettings({ soloHeroStack: hand.players[0].stack })
    const heroNet = hand.result.net[0]
    playSfx(heroNet > 0 ? 'win' : 'click', sound)
    const heroCalls = hand.actions.filter((a) => a.seat === 0 && a.type === 'call' && a.toCall >= hand.bb * 4)
    const flagged = heroNet <= -hand.bb * 15 || heroCalls.length >= 2

    void saveHandSynced({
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
        id: p.id, name: p.name, style: i === 0 ? undefined : seatStyle(i), hole: p.hole, startStack: hand.startStacks[i],
      })),
      actions: hand.actions,
      botReasons,
      result: hand.result,
      tags: [],
      note: '',
      flagged,
    })
    api<{ ok: boolean; chips?: number; handsPlayed?: number; netChips?: number }>('/solo/record', {
      method: 'POST',
      body: {
        net: heroNet,
        pot: potTotal(hand),
        board: hand.board,
        players: hand.players.map((p) => ({ name: p.name, net: hand.result!.net[p.id] })),
        summary: `人机 ${hand.players.length}人桌 · 盈亏 ${heroNet >= 0 ? '+' : ''}${heroNet}`,
      },
    }).then((res) => {
      if (typeof res?.chips === 'number') updateUserChips(res.chips, { handsPlayed: res.handsPlayed, netChips: res.netChips })
    }).catch(() => {})
  }, [hand, handNo, botReasons, seatStyle, sound, updateSettings, updateUserChips])

  // 电脑行动（实时读取管理间的参数覆写）
  useEffect(() => {
    if (!hand || hand.finished || hand.toAct <= 0) return
    const seat = hand.toAct
    const delay = ANIM_DELAY[settings.animSpeed]
    const id = window.setTimeout(() => {
      const style = seatStyle(seat)
      const d = decide(hand, seat, style, difficulty, Math.random, botOverrides[style])
      const actionIdx = hand.actions.length
      setBotReasons((prev) => ({ ...prev, [actionIdx]: d.reason }))
      setLastActionTag((prev) => ({
        ...prev,
        [seat]: d.action.type === 'bet' || d.action.type === 'raise' ? `${ACTION_CN[d.action.type]} ${d.action.to}` : ACTION_CN[d.action.type],
      }))
      if (d.action.type === 'fold') playSfx('fold', sound)
      else if (d.action.type === 'check') playSfx('check', sound)
      else playSfx('chip', sound)
      setHand(applyAction(hand, d.action))
    }, delay)
    return () => window.clearTimeout(id)
  }, [hand, difficulty, settings.animSpeed, seatStyle, sound, botOverrides])

  // 实时胜率与 EV 计算
  useEffect(() => {
    if (!hand || hand.finished || hand.toAct !== 0 || !settings.showAdvisor || !legal) return
    let cancelled = false
    setAdvisorLoading(true)
    const opps = hand.players.filter((p, i) => i !== 0 && !p.folded).length
    calc.smart(hand.players[0].hole, [], opps, hand.board)
      .then((res) => {
        if (cancelled) return
        setAdvisor(explainDecision({
          hero: hand.players[0].hole, board: hand.board, potNow: potTotal(hand), toCall: legal.toCall, equity: res, heroPos: positionOf(hand, 0),
        }))
        setAdvisorLoading(false)
      })
      .catch(() => { if (!cancelled) setAdvisorLoading(false) })
    return () => { cancelled = true }
  }, [hand, settings.showAdvisor, legal])

  const act = useCallback((input: ActionInput) => {
    if (!hand || hand.finished || hand.toAct !== 0) return
    setLastActionTag((prev) => ({
      ...prev,
      0: input.type === 'bet' || input.type === 'raise' ? `${ACTION_CN[input.type]} ${input.to}` : ACTION_CN[input.type],
    }))
    if (input.type === 'fold') playSfx('fold', sound)
    else if (input.type === 'check') playSfx('check', sound)
    else playSfx('chip', sound)
    setHand(applyAction(hand, input))
  }, [hand, sound])

  useEffect(() => {
    if (!started) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const k = e.key.toLowerCase()
      if (hand?.finished && (k === ' ' || k === 'enter' || k === 'n')) {
        e.preventDefault(); startNewHand(false); return
      }
      if (!isHeroTurn || !legal || !hand) return
      if (k === 'f' && legal.canFold) act({ type: 'fold' })
      else if (k === 'c') act({ type: legal.canCheck ? 'check' : 'call' })
      else if (k === 'r' && (legal.canBet || legal.canRaise)) act({ type: legal.canBet ? 'bet' : 'raise', to: raiseVal })
      else if (['1', '2', '3', '4'].includes(k) && (legal.canBet || legal.canRaise)) {
        const f = [0.33, 0.5, 0.67, 1][Number(k) - 1]
        const raw = hand.currentBet + Math.round((potTotal(hand) + legal.toCall) * f)
        setRaiseVal(Math.max(legal.minTo, Math.min(legal.maxTo, raw)))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [started, hand, isHeroTurn, legal, raiseVal, act, startNewHand])

  /* ──────────── 入座设置页（暗胡桃木背景 + 极简无框排版） ──────────── */
  if (!started || !hand) {
    return (
      <div className="relative min-h-[calc(100dvh-3.5rem)] flex items-center justify-center overflow-hidden">
        <img src={lobbyBg} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover opacity-30 blur-[2px] scale-105" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b0c0b]/85 via-[#0b0c0b]/78 to-[#0b0c0b]" />

        <div className="relative z-10 max-w-xl w-full mx-auto px-5 sm:px-8 py-10 space-y-8">
          <div className="border-b hairline pb-5 flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Select Your Table</p>
              <h1 className="mt-1.5 font-display text-3xl font-normal text-[#f7f3ea]">选桌入座</h1>
            </div>
            <div className="text-right text-xs">
              <div className="text-stone-400">当前保留桌上筹码</div>
              <div className="text-lg font-semibold tabular-nums text-[var(--gold-bright)]">
                {settings.soloHeroStack ?? stackBB * bb}
              </div>
              <div className="text-[10px] text-stone-500">账户总筹码 {user?.chips ?? '—'}</div>
            </div>
          </div>

          <div className="space-y-6">
            {/* 人数与难度（简洁下划线选择，不用满屏方块） */}
            <div className="grid grid-cols-2 gap-8">
              <div>
                <div className="text-[11px] tracking-[0.14em] text-stone-400 mb-2.5">牌桌人数（可选不同对手数）</div>
                <div className="flex flex-wrap gap-3.5 text-sm">
                  {([2, 3, 4, 5, 6, 9] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSeatsCount(n)}
                      className={`pb-1.5 cursor-pointer transition border-b-2 ${
                        seatsCount === n ? 'border-[var(--gold)] text-[#f6e3b9] font-medium' : 'border-transparent text-stone-400 hover:text-stone-100'
                      }`}
                    >
                      {n}人
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] tracking-[0.14em] text-stone-400 mb-2.5">对手强度</div>
                <div className="flex gap-4 text-sm">
                  {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDifficulty(d)}
                      className={`pb-1.5 cursor-pointer transition border-b-2 ${
                        difficulty === d ? 'border-[var(--gold)] text-[#f6e3b9] font-medium' : 'border-transparent text-stone-400 hover:text-stone-100'
                      }`}
                    >
                      {DIFFICULTY[d].name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 筹码与盲注 */}
            <div className="grid grid-cols-2 gap-8 border-t hairline pt-5">
              <div>
                <div className="text-[11px] tracking-[0.14em] text-stone-400 mb-2">起始深度</div>
                <select value={stackBB} onChange={(e) => setStackBB(Number(e.target.value))} className="w-full bg-transparent border-b border-white/20 py-1.5 text-sm text-[#f4f1ea] outline-none">
                  <option value={50} className="bg-[#141210]">50 BB（短码）</option>
                  <option value={100} className="bg-[#141210]">100 BB（标准）</option>
                  <option value={200} className="bg-[#141210]">200 BB（深码）</option>
                </select>
              </div>
              <div>
                <div className="text-[11px] tracking-[0.14em] text-stone-400 mb-2">盲注级别</div>
                <select value={bb} onChange={(e) => setBb(Number(e.target.value))} className="w-full bg-transparent border-b border-white/20 py-1.5 text-sm text-[#f4f1ea] outline-none">
                  <option value={2} className="bg-[#141210]">1 / 2</option>
                  <option value={10} className="bg-[#141210]">5 / 10</option>
                  <option value={20} className="bg-[#141210]">10 / 20</option>
                </select>
              </div>
            </div>

            {/* 同桌对手头像与风格 */}
            <div className="border-t hairline pt-5 space-y-3">
              <div className="text-[11px] tracking-[0.14em] text-stone-400">同桌对手（{seatsCount - 1} 名，可在管理间微调参数）</div>
              <div className="divide-y hairline max-h-60 overflow-y-auto pr-1">
                {Array.from({ length: seatsCount - 1 }, (_, i) => {
                  const prof = BOT_PROFILES[i]
                  return (
                    <div key={i} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        {prof.avatar ? (
                          <img src={prof.avatar} alt={prof.name} className="w-9 h-9 rounded-full object-cover ring-1 ring-white/20" />
                        ) : (
                          <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${prof.tone} ring-1 ring-white/20 flex items-center justify-center text-xs font-medium text-[#f5dfb0]`}>
                            {prof.monogram}
                          </div>
                        )}
                        <span className="text-sm text-stone-100">{prof.name}</span>
                      </div>
                      <div className="flex gap-2.5 text-xs">
                        {(['TAG', 'LAG', 'STATION', 'NIT'] as Style[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setBotStyles((arr) => arr.map((x, idx) => (idx === i ? st : x)))}
                            className={`cursor-pointer transition ${
                              botStyles[i] === st ? 'text-[var(--gold-bright)] font-semibold' : 'text-stone-500 hover:text-stone-200'
                            }`}
                          >
                            {STYLES[st].name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              updateSettings({ defaultSeats: seatsCount, defaultDifficulty: difficulty, defaultStackBB: stackBB, bbAmount: bb })
              startNewHand(true)
            }}
            className="btn-gold w-full py-3.5 rounded-full text-sm font-semibold tracking-[0.14em] cursor-pointer"
          >
            发牌开局
          </button>
        </div>
      </div>
    )
  }

  /* ──────────── 实战牌桌界面 ──────────── */
  const nPl = hand.players.length
  const coords = (isMobile ? SEAT_MOBILE[nPl] : SEAT_DESKTOP[nPl]) ?? (isMobile ? SEAT_MOBILE[6] : SEAT_DESKTOP[6])
  const betCoords = (isMobile ? BET_MOBILE[nPl] : BET_DESKTOP[nPl]) ?? (isMobile ? BET_MOBILE[6] : BET_DESKTOP[6])
  const pot = potTotal(hand)
  const collected = potCollected(hand)
  const heroDesc = hand.players[0].hole.length === 2 && hand.board.length >= 3 ? describeHand([...hand.players[0].hole, ...hand.board]) : null
  const heroPosNow = positionOf(hand, 0)
  const preData = hand.players[0].hole.length === 2 && hand.board.length === 0 ? getPreflopData(hand.players[0].hole, heroPosNow) : null
  const nextDist = hand.players[0].hole.length === 2 && hand.board.length >= 3 && hand.board.length < 5
    ? exactNextCardDistribution(hand.players[0].hole, hand.board)
    : null

  const potPreset = (frac: number) => {
    if (!legal) return
    const raw = hand.currentBet + Math.round((pot + legal.toCall) * frac)
    setRaiseVal(Math.max(legal.minTo, Math.min(legal.maxTo, raw)))
  }

  void potPreset
  const adjustHeroStack = () => {
    const cur = hand.players[0].stack
    const raw = window.prompt(
      `当前手头筹码：${cur}（账户总筹码：${user?.chips ?? '—'}）\n输入数字直接修改；或输入 +500 加码、-500 减码（下一手生效）：`,
      String(cur),
    )
    if (raw === null) return
    const s = raw.trim()
    let next = cur
    if (s.startsWith('+')) next = cur + Number(s.slice(1))
    else if (s.startsWith('-')) next = cur - Number(s.slice(1))
    else next = Number(s)
    if (!Number.isFinite(next)) return
    next = Math.max(hand.bb * 2, Math.round(next))
    stacksRef.current[0] = next
    updateSettings({ soloHeroStack: next })
    setHand((prev) => {
      if (!prev) return prev
      const copy = structuredClone(prev)
      if (copy.finished) copy.players[0].stack = next
      return copy
    })
  }

  return (
    <div
      className="min-h-[calc(100dvh-3.5rem)] flex flex-col justify-between px-2 sm:px-6 pt-2 pb-3"
      style={{
        background:
          'radial-gradient(ellipse 70% 55% at 50% 42%, #181c18 0%, #0d0e0d 62%, #080908 100%)',
      }}
    >
      <div className="max-w-5xl w-full mx-auto flex-1 flex flex-col justify-between gap-2.5 sm:gap-3">
        {/* 顶栏信息条（无边框纯文字） */}
        <div className="flex items-center justify-between text-xs px-1 text-stone-400">
          <div className="flex items-center gap-3 truncate">
            <button type="button" onClick={() => setStarted(false)} className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer shrink-0">
              ← 换桌
            </button>
            <span className="w-px h-3 bg-white/15 shrink-0" />
            <span className="truncate">第 {handNo} 手 · {hand.sb}/{hand.bb} · {DIFFICULTY[difficulty].name}</span>
          </div>
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={adjustHeroStack}
              className="text-[var(--gold-bright)] hover:text-white cursor-pointer"
              title="加减或直接修改自己下一手的筹码"
            >
              调码
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ revealAllAtEnd: !settings.revealAllAtEnd })}
              className={`cursor-pointer transition ${settings.revealAllAtEnd ? 'text-[var(--gold-bright)]' : 'text-stone-500'}`}
            >
              全亮{settings.revealAllAtEnd ? '开' : '关'}
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ showAdvisor: !settings.showAdvisor })}
              className={`cursor-pointer transition ${settings.showAdvisor ? 'text-emerald-300' : 'text-stone-500'}`}
            >
              辅助{settings.showAdvisor ? '开' : '关'}
            </button>
            <button
              type="button"
              onClick={() => setShowHandLog((v) => !v)}
              className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer"
            >
              记录
            </button>
          </div>
        </div>

            {/* 写实绒面牌桌 */}
        <div className={`w-full mx-auto ${isMobile ? 'poker-table-shell-mobile h-[455px]' : 'poker-table-shell h-[440px] sm:h-[465px]'}`}>
          <div
            className="poker-table-felt overflow-visible"
            style={{ backgroundImage: `url(${tableFelt})` }}
          >
            {/* 细金缝线投注轨道 */}
            <div className={isMobile ? 'poker-table-betline-mobile' : 'poker-table-betline'} />

            {/* 中心底池与公共牌 */}
            <div className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-2 z-10 w-[86%] max-w-[380px]">
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] tracking-[0.16em] text-[#e8dfca]/75">{STREET_CN[hand.street]}</span>
                <div className="flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-black/45 backdrop-blur-sm">
                  <span className="chip-dot" />
                  <span className="text-xs sm:text-sm font-semibold tabular-nums text-[#f7e4bc]">{pot}</span>
                </div>
                {collected > 0 && collected !== pot && (
                  <span className="hidden sm:inline text-[10px] text-[#e8dfca]/60 tabular-nums">主池 {collected}</span>
                )}
              </div>

              <div className="flex items-center justify-center gap-1 sm:gap-2 min-h-[54px] sm:min-h-[70px]">
                {[0, 1, 2, 3, 4].map((i) => {
                  const c = hand.board[i]
                  if (c !== undefined) {
                    return (
                      <div key={`${handNo}-b-${i}`} className="card-deal-in">
                        <CardView card={c} size={isMobile ? 'sm' : 'md'} />
                      </div>
                    )
                  }
                  return (
                    <div
                      key={i}
                      className={`${isMobile ? 'w-9 h-[50px]' : 'w-12 h-[66px]'} rounded-[6px] border border-[#e8c987]/18 bg-black/15`}
                    />
                  )
                })}
              </div>

              {hand.finished && hand.result && (
                <div className="px-4 py-1 rounded-full bg-black/60 backdrop-blur-sm text-xs font-medium">
                  {hand.result.net[0] > 0 ? (
                    <span className="text-emerald-300">赢得 +{hand.result.net[0]}（{(hand.result.net[0] / hand.bb).toFixed(1)} BB）</span>
                  ) : hand.result.net[0] < 0 ? (
                    <span className="text-rose-300">本手 {hand.result.net[0]}（{(hand.result.net[0] / hand.bb).toFixed(1)} BB）</span>
                  ) : (
                    <span className="text-stone-200">平局分池 ±0</span>
                  )}
                </div>
              )}
            </div>

            {/* 各座位本街下注筹码（独立摆在绿呢轨道上） */}
            {!hand.finished && hand.players.map((p, seat) => {
              if (p.bet <= 0) return null
              const [bx, by] = betCoords[seat]
              return (
                <div
                  key={`bet-${seat}`}
                  className="chip-pop absolute flex items-center gap-1 px-2 py-[2px] rounded-full bg-black/55 backdrop-blur-xs text-[10px] sm:text-[11px] font-semibold tabular-nums text-[#f7e4bc] z-15"
                  style={{ left: `${bx}%`, top: `${by}%` }}
                >
                  <span className="chip-dot scale-90" />
                  {p.bet}
                </div>
              )
            })}

            {/* 玩家座位 */}
            {hand.players.map((p, seat) => {
              const [x, y] = coords[seat]
              const isHero = seat === 0
              const active = !hand.finished && hand.toAct === seat
              const pos = positionOf(hand, seat)
              const showCards = isHero || (hand.finished && (settings.revealAllAtEnd || (hand.result?.showdown && !p.folded)))
              const net = hand.finished && hand.result ? hand.result.net[seat] : 0
              const isWinner = hand.finished && hand.result ? hand.result.won[seat] > 0 : false
              const pDesc = showCards && hand.board.length >= 3 && !p.folded ? describeHand([...p.hole, ...hand.board]) : null
              const prof = seat > 0 ? BOT_PROFILES[seat - 1] : null

              if (isHero) {
                return (
                  <div
                    key={seat}
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20"
                    style={{ left: `${x}%`, top: `${y}%` }}
                  >
                    {/* 英雄大底牌（微微扇形） */}
                    <div className="flex items-end -space-x-2 mb-1">
                      {p.hole.map((c, idx) => (
                        <div key={idx} className={idx === 0 ? '-rotate-4 translate-y-0.5' : 'rotate-4 translate-y-0.5'}>
                          <CardView
                            card={c}
                            size={isMobile ? 'md' : 'lg'}
                            dim={p.folded}
                            highlight={isWinner}
                          />
                        </div>
                      ))}
                    </div>

                    {/* 紧凑底部铭牌 */}
                    <div
                      className={`relative px-3.5 py-1 rounded-full backdrop-blur-md flex items-center gap-2 text-xs transition ${
                        active
                          ? 'bg-[#17130d]/95 seat-active-ring'
                          : isWinner
                            ? 'bg-[#10261b]/95 ring-1 ring-emerald-400'
                            : 'bg-[#0c0d0c]/88 ring-1 ring-white/15'
                      } ${p.folded ? 'opacity-50' : ''}`}
                    >
                      {hand.button === seat && (
                        <span className="w-4 h-4 rounded-full bg-gradient-to-b from-[#f5dfb0] to-[#c49948] text-[#14100a] text-[10px] font-black flex items-center justify-center shadow">D</span>
                      )}
                      <span className="text-[11px] text-[var(--gold-bright)] font-medium">{pos}</span>
                      <span className="text-stone-100 font-semibold tabular-nums">{p.allIn ? '全下' : p.stack}</span>
                      {heroDesc && <span className="text-[10px] text-emerald-300">{heroDesc.name}</span>}
                    </div>
                  </div>
                )
              }

              const compact9 = nPl >= 9 && isMobile
              return (
                <div
                  key={seat}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20"
                  style={{ left: `${x}%`, top: `${y}%` }}
                >
                  {/* 头像 + 旁侧暗牌 */}
                  <div className="relative flex items-center">
                    <div
                      className={`relative ${compact9 ? 'w-8 h-8 text-[10px]' : 'w-11 h-11 sm:w-14 sm:h-14 text-sm'} rounded-full overflow-hidden ring-2 transition ${
                        active
                          ? 'ring-[var(--gold-bright)] seat-active-ring'
                          : isWinner
                            ? 'ring-emerald-400 winner-glow'
                            : 'ring-white/25'
                      } ${p.folded ? 'opacity-40 grayscale' : ''}`}
                    >
                      {prof?.avatar ? (
                        <img src={prof.avatar} alt={p.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className={`w-full h-full bg-gradient-to-br ${prof?.tone ?? 'from-stone-700 to-stone-900'} flex items-center justify-center font-medium text-[#f5dfb0]`}>
                          {prof?.monogram ?? p.name[0]}
                        </div>
                      )}
                    </div>

                    {/* 手牌：9人手机端更紧凑避免互相碰撞 */}
                    {(!compact9 || showCards) && (
                      <div className={`flex ${compact9 ? '-space-x-4 -ml-2' : '-space-x-3.5 sm:-space-x-3 -ml-4 sm:-ml-2.5'} z-10`}>
                        {p.hole.map((c, idx) => (
                          <CardView
                            key={idx}
                            card={c}
                            hidden={!showCards}
                            size="xs"
                            dim={p.folded}
                            highlight={isWinner && showCards}
                          />
                        ))}
                      </div>
                    )}

                    {hand.button === seat && (
                      <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-gradient-to-b from-[#f5dfb0] to-[#c49948] text-[#14100a] text-[9px] font-black flex items-center justify-center shadow z-20">
                        D
                      </span>
                    )}
                  </div>

                  {/* 简洁铭牌 */}
                  <div className={`mt-1 ${compact9 ? 'px-1.5 min-w-[50px]' : 'px-2 min-w-[66px] sm:min-w-[78px]'} py-0.5 rounded-full bg-[#0a0b0a]/88 backdrop-blur-sm text-center ring-1 ring-white/10`}>
                    <div className={`flex items-center justify-center gap-0.5 ${compact9 ? 'text-[9px]' : 'text-[10px]'} leading-tight`}>
                      <span className="text-stone-100 font-medium">{compact9 ? p.name[0] : p.name}</span>
                      <span className="text-[var(--gold)]/85">{pos}</span>
                    </div>
                    <div className={`${compact9 ? 'text-[9px]' : 'text-[10px]'} font-semibold tabular-nums text-stone-300 leading-tight whitespace-nowrap`}>
                      {p.allIn ? '全下' : p.stack}
                      {!compact9 && lastActionTag[seat] && !hand.finished && (
                        <span className="ml-1 text-[9px] font-normal text-stone-400">· {lastActionTag[seat]}</span>
                      )}
                    </div>
                  </div>

                  {hand.finished && (net !== 0 || pDesc) && (
                    <div className="mt-0.5 px-2 py-[1px] rounded-full bg-black/75 text-[9px] whitespace-nowrap">
                      {pDesc && <span className="text-stone-200 mr-1">{pDesc.name}</span>}
                      {net > 0 && <span className="text-emerald-300 font-semibold">+{net}</span>}
                      {net < 0 && <span className="text-rose-300">{net}</span>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* 桌面精确大数据辅助面板（来自 D1~D5 组合数学精确计算，非模拟） */}
        {settings.showAdvisor && isHeroTurn && (
          <div className="px-2 py-2 border-y hairline text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    advisorLoading
                      ? 'bg-stone-400 animate-pulse'
                      : advisor?.verdict === 'plus'
                        ? 'bg-emerald-400'
                        : advisor?.verdict === 'minus'
                          ? 'bg-rose-400'
                          : 'bg-[var(--gold)]'
                  }`}
                />
                {preData ? (
                  <span className="text-stone-100">
                    起手 <span className="text-[var(--gold-bright)] font-semibold">{preData.label}</span>
                    <span className="text-stone-400"> · 第 {preData.rank}/169 名（前 {preData.topPct.toFixed(0)}%）· 精确胜率 {(preData.exactVs1 * 100).toFixed(1)}% · 参考：</span>
                    <span className="text-emerald-300 font-medium">{preData.recommended}</span>
                  </span>
                ) : (
                  <span className="text-stone-100 truncate">
                    {advisorLoading ? '正在精确计算…' : advisor?.headline ?? '—'}
                    {advisor && !advisorLoading && (
                      <span className="text-[10px] text-stone-500 ml-1.5">
                        [{advisor.exact ? '精确数学值' : '多人近似参考'}]
                      </span>
                    )}
                    {heroDesc && <span className="text-stone-400 ml-2">当前：{heroDesc.name}</span>}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button type="button" onClick={() => setShowRefFacts((v) => !v)} className="text-stone-400 hover:text-stone-200 cursor-pointer">
                  概率表
                </button>
                <button type="button" onClick={() => setShowWhy((v) => !v)} className="text-[var(--gold-bright)] hover:underline cursor-pointer">
                  {showWhy ? '收起数据' : '详细数据'}
                </button>
              </div>
            </div>

            {showWhy && (
              <div className="pt-2 border-t hairline space-y-1.5 text-stone-300 text-[11px] leading-relaxed">
                {preData && (
                  <div className="text-emerald-200/90">
                    {preData.advice}（共 {preData.combos} 种花色组合；对 2 人 {(preData.vs2 * 100).toFixed(1)}%、对 5 人 {(preData.vs5 * 100).toFixed(1)}%）
                  </div>
                )}
                {nextDist && nextDist.upgrades.length > 0 && (
                  <div className="text-[#f5dfb0]">
                    下一张精确改进概率（剩余 {nextDist.unseen} 张牌逐张穷举）：
                    {nextDist.upgrades.map((u) => ` ${u.name} ${u.count}张(${u.pct.toFixed(1)}%)`).join(' · ')}
                  </div>
                )}
                {advisor && (
                  <div className="font-mono text-stone-400 space-y-0.5">
                    {advisor.lines.map((line, i) => <div key={i}>{line}</div>)}
                  </div>
                )}
              </div>
            )}

            {showRefFacts && (
              <div className="pt-2 border-t hairline grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[11px] text-stone-400">
                {EXACT_REFERENCE_FACTS.map((f) => (
                  <div key={f.spot} className="flex justify-between gap-2">
                    <span className="truncate">{f.spot}</span>
                    <span className="text-[var(--gold-bright)] font-mono shrink-0">{f.exact}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 底部操作条（浮层质感，简洁有力） */}
        <div className="pt-1">
          {hand.finished ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5">
              <span className="text-xs text-stone-500">已存入管理间牌局库 · 按 Space 快捷下一手</span>
              <div className="flex gap-3 w-full sm:w-auto">
                <button type="button" onClick={() => setShowHandLog(true)} className="flex-1 sm:flex-none px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-sm text-stone-200 cursor-pointer">
                  看对手理由
                </button>
                <button type="button" onClick={() => startNewHand(false)} className="btn-gold flex-1 sm:flex-none px-8 py-2.5 rounded-full font-semibold text-sm tracking-wider cursor-pointer">
                  下一手
                </button>
              </div>
            </div>
          ) : isHeroTurn && legal ? (
            <div className="space-y-2.5">
              {(legal.canBet || legal.canRaise) && (
                <BetSizer
                  value={raiseVal}
                  onChange={setRaiseVal}
                  minTo={legal.minTo}
                  maxTo={legal.maxTo}
                  currentBet={hand.currentBet}
                  pot={pot}
                  toCall={legal.toCall}
                  step={Math.max(1, Math.floor(hand.bb / 2))}
                />
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={!legal.canFold}
                  onClick={() => act({ type: 'fold' })}
                  className={`py-3 rounded-full text-sm font-medium tracking-wider transition ${
                    legal.canFold
                      ? 'bg-[#3d1c20] hover:bg-[#4f2429] text-rose-100 ring-1 ring-rose-300/25 cursor-pointer'
                      : 'bg-white/[0.04] text-stone-600 cursor-not-allowed'
                  }`}
                >
                  弃牌 <span className="hidden sm:inline text-[10px] opacity-55">F</span>
                </button>
                <button
                  type="button"
                  onClick={() => act({ type: legal.canCheck ? 'check' : 'call' })}
                  className="py-3 rounded-full text-sm font-medium tracking-wider bg-[#153629] hover:bg-[#1c4636] text-emerald-50 ring-1 ring-emerald-300/25 transition cursor-pointer"
                >
                  {legal.canCheck ? '过牌' : `跟注 ${legal.callAmount}`} <span className="hidden sm:inline text-[10px] opacity-55">C</span>
                </button>
                <button
                  type="button"
                  disabled={!(legal.canBet || legal.canRaise)}
                  onClick={() => act({ type: legal.canBet ? 'bet' : 'raise', to: raiseVal })}
                  className={`py-3 rounded-full text-sm font-semibold tracking-wider transition ${
                    legal.canBet || legal.canRaise ? 'btn-gold cursor-pointer' : 'bg-white/[0.04] text-stone-600 cursor-not-allowed'
                  }`}
                >
                  {legal.canBet ? `下注 ${raiseVal}` : legal.canRaise ? `加注 ${raiseVal}` : '—'} <span className="hidden sm:inline text-[10px] opacity-55">R</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="py-2.5 text-center text-xs text-stone-400 tracking-wider">
              等待 {hand.players[hand.toAct]?.name ?? '对手'} 行动…
            </div>
          )}
        </div>

        {/* 本手动作与理由展开区 */}
        {showHandLog && (
          <div className="pt-3 border-t hairline text-xs space-y-1.5 max-h-56 overflow-y-auto">
            <div className="flex items-center justify-between pb-1">
              <span className="text-stone-300 font-medium">
                本手记录（{hand.players[0].hole.map(cardLabel).join(' ')} · {classLabel(classIndexOf(hand.players[0].hole[0], hand.players[0].hole[1]))}）
              </span>
              <button type="button" onClick={() => setShowHandLog(false)} className="text-stone-400 hover:text-white cursor-pointer">收起</button>
            </div>
            {hand.actions.map((a, idx) => {
              const p = hand.players[a.seat]
              const pos = positionOf(hand, a.seat)
              const reveal = a.seat === 0 || hand.finished
              return (
                <div key={idx} className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-3 py-1 border-b hairline">
                  <span className="text-stone-500 w-9 shrink-0">{STREET_CN[a.street]}</span>
                  <span className="text-stone-200 shrink-0">
                    {p.name}（{POSITION_CN[pos] ?? pos}）{reveal ? ` [${p.hole.map(cardLabel).join('')}]` : ''}：
                    <span className="text-[var(--gold-bright)]">{ACTION_CN[a.type]}{a.amount > 0 ? ` ${a.amount}` : ''}</span>
                  </span>
                  {botReasons[idx] && hand.finished && <span className="text-stone-400">{botReasons[idx]}</span>}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
