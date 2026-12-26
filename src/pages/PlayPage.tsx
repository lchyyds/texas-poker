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
import { tablePositions, useCompactTable } from './tablePositions'
import './table.css'
import { playSfx } from '../utils/audio'
import tableFelt from '../assets/art/table-felt.jpg'
import { ArrowRight, ChevronDown, Coins, SlidersHorizontal, Users } from 'lucide-react'
import './rooms.css'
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
  const [stackModalOpen, setStackModalOpen] = useState(false)
  const [stackDraft, setStackDraft] = useState('')
  const [stackNotice, setStackNotice] = useState('')
  const [pendingHeroStack, setPendingHeroStack] = useState<number | null>(null)
  const isMobile = useCompactTable()

  const stacksRef = useRef<number[]>([])
  const pendingHeroStackRef = useRef<number | null>(null)
  const buttonRef = useRef(0)
  const savedHandRef = useRef<number>(-1)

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
      pendingHeroStackRef.current = null
      setPendingHeroStack(null)
      setStarted(true)
      playSfx('deal', sound)
    },
    [seatsCount, bb, stackBB, sound, settings.soloHeroStack],
  )

  const legal = useMemo(() => (hand ? legalActions(hand) : null), [hand])
  const isHeroTurn = Boolean(hand && !hand.finished && hand.toAct === 0 && legal)

  const legalMinTo = legal?.minTo
  const canActRaise = Boolean(legal?.canBet || legal?.canRaise)
  useEffect(() => {
    if (canActRaise && legalMinTo !== undefined) setRaiseVal(legalMinTo)
  }, [hand?.toAct, hand?.street, hand?.actions.length, canActRaise, legalMinTo])

  // 自动保存到云端并缓存至 IndexedDB（管理间 → 牌局库可直接检索）
  useEffect(() => {
    if (!hand || !hand.finished || !hand.result || savedHandRef.current === handNo) return
    savedHandRef.current = handNo
    const queued = pendingHeroStackRef.current
    const nextHeroStack = queued !== null ? queued : hand.players[0].stack
    stacksRef.current = hand.players.map((p, i) => (i === 0 ? nextHeroStack : p.stack))
    updateSettings({ soloHeroStack: nextHeroStack })
    if (queued !== null) {
      pendingHeroStackRef.current = null
      setPendingHeroStack(null)
      setHand((prev) => {
        if (!prev || !prev.finished) return prev
        const copy = structuredClone(prev)
        copy.players[0].stack = queued
        return copy
      })
    }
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

  if (!started || !hand) {
    return (
      <div className="page-wrap table-setup">
        <div className="page-heading">
          <div>
            <h1 className="page-title">选桌入座</h1>
          </div>
          <div className="stack-info tabular-nums">
            <div>
              <span>账户总筹码</span>
              <strong>{user?.chips.toLocaleString() ?? '—'}</strong>
            </div>
            <div>
              <span>桌上筹码</span>
              <strong><Coins size={18} />{(settings.soloHeroStack ?? stackBB * bb).toLocaleString()}</strong>
            </div>
          </div>
        </div>

        <div className="room-layout solo-layout">
          <div className="room-options">
            <h2 className="room-title"><SlidersHorizontal /> 牌桌设置</h2>
            <fieldset>
              <legend>牌桌人数</legend>
              <div className="table-choices">
                {([2, 3, 4, 5, 6, 9] as const).map((n) => (
                  <button key={n} type="button" aria-pressed={seatsCount === n} onClick={() => setSeatsCount(n)}>
                    {n}人
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>对手强度</legend>
              <div className="table-choices">
                {(['easy', 'normal', 'hard'] as const).map((d) => (
                  <button key={d} type="button" aria-pressed={difficulty === d} onClick={() => setDifficulty(d)}>
                    {DIFFICULTY[d].name}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="room-selects">
              <label>
                起始深度
                <select value={stackBB} onChange={(e) => setStackBB(Number(e.target.value))}>
                  <option value={50}>50 BB · 短码</option>
                  <option value={100}>100 BB · 标准</option>
                  <option value={200}>200 BB · 深码</option>
                </select>
                <ChevronDown size={16} />
              </label>
              <label>
                盲注级别
                <select value={bb} onChange={(e) => setBb(Number(e.target.value))}>
                  <option value={2}>1 / 2</option>
                  <option value={10}>5 / 10</option>
                  <option value={20}>10 / 20</option>
                </select>
                <ChevronDown size={16} />
              </label>
            </div>
          </div>

          <section className="room-roster">
            <h2 className="room-title">
              <Users /> 同桌对手 <span>{seatsCount - 1} 名</span>
            </h2>
            <p className="roster-note">选择每位对手的打法，模拟不同的牌桌风格。</p>
            {BOT_PROFILES.slice(0, seatsCount - 1).map((prof, i) => (
              <div className="opponent" key={prof.name}>
                <div className="opponent-name">
                  {prof.avatar ? (
                    <img src={prof.avatar} alt="" />
                  ) : (
                    <span className={`bg-gradient-to-br ${prof.tone}`}>{prof.monogram}</span>
                  )}
                  {prof.name}
                </div>
                <div className="opponent-choices" role="group" aria-label={prof.name + '的打法'}>
                  {(['TAG', 'LAG', 'STATION', 'NIT'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      title={STYLES[st].desc}
                      aria-pressed={botStyles[i] === st}
                      onClick={() => setBotStyles((arr) => arr.map((x, idx) => (idx === i ? st : x)))}
                    >
                      {STYLES[st].name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>

          <div className="deal-zone">
            <button
              type="button"
              onClick={() => {
                updateSettings({ defaultSeats: seatsCount, defaultDifficulty: difficulty, defaultStackBB: stackBB, bbAmount: bb })
                startNewHand(true)
                window.scrollTo(0, 0)
              }}
              className="btn-gold room-start"
            >
              发牌开局 <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>
    )
  }

  /* ──────────── 实战牌桌界面 ──────────── */
  const nPl = hand.players.length
  const { seats: coords, bets: betCoords } = tablePositions(nPl, isMobile)
  const compact9 = nPl >= 9 && isMobile
  const pot = potTotal(hand)
  const collected = potCollected(hand)
  const heroDesc = hand.players[0].hole.length === 2 && hand.board.length >= 3 ? describeHand([...hand.players[0].hole, ...hand.board]) : null
  const heroPosNow = positionOf(hand, 0)
  const preData = hand.players[0].hole.length === 2 && hand.board.length === 0 ? getPreflopData(hand.players[0].hole, heroPosNow) : null
  const nextDist = hand.players[0].hole.length === 2 && hand.board.length >= 3 && hand.board.length < 5
    ? exactNextCardDistribution(hand.players[0].hole, hand.board)
    : null

  const openHandLog = () => {
    setShowHandLog(true)
    requestAnimationFrame(() => document.getElementById('hand-log')?.scrollIntoView({ block: 'nearest' }))
  }

  const openStackModal = () => {
    const base = pendingHeroStackRef.current ?? hand.players[0].stack
    setStackDraft(String(base))
    setStackNotice('')
    setStackModalOpen(true)
  }

  const applyHeroStack = (rawTarget: number) => {
    if (!Number.isFinite(rawTarget)) return
    const target = Math.max(hand.bb * 2, Math.round(rawTarget))
    const hero = hand.players[0]

    // 结算状态：直接更新桌上筹码并持久化
    if (hand.finished) {
      pendingHeroStackRef.current = null
      setPendingHeroStack(null)
      stacksRef.current[0] = target
      updateSettings({ soloHeroStack: target })
      setHand((prev) => {
        if (!prev) return prev
        const copy = structuredClone(prev)
        copy.players[0].stack = target
        return copy
      })
      setStackDraft(String(target))
      setStackNotice(`已调整为 ${target}`)
      playSfx('chip', sound)
      return
    }

    // 局中且仍可行动：同时平移 players[0].stack 与 startStacks[0]，即时生效且不影响本手盈亏统计
    const canApplyNow = !hero.allIn && !hero.folded && target >= Math.max(1, hand.bb)
    if (canApplyNow) {
      const delta = target - hero.stack
      pendingHeroStackRef.current = null
      setPendingHeroStack(null)
      stacksRef.current[0] = target
      updateSettings({ soloHeroStack: target + hero.totalIn })
      setHand((prev) => {
        if (!prev || prev.finished || prev.players[0].allIn || prev.players[0].folded) return prev
        const copy = structuredClone(prev)
        const d = target - copy.players[0].stack
        copy.players[0].stack = target
        copy.startStacks[0] += d
        return copy
      })
      setStackDraft(String(target))
      setStackNotice(`已即时${delta >= 0 ? `增加 ${delta}` : `减少 ${Math.abs(delta)}`}，当前 ${target}`)
      playSfx('chip', sound)
      return
    }

    // 全下或已弃牌：排队至本手结算后自动生效，保证不被 hand.finished 覆盖
    pendingHeroStackRef.current = target
    setPendingHeroStack(target)
    stacksRef.current[0] = target
    updateSettings({ soloHeroStack: target })
    setStackDraft(String(target))
    setStackNotice(`本手结束后自动生效为 ${target}`)
    playSfx('chip', sound)
  }

  const nudgeHeroStack = (delta: number) => {
    const base = pendingHeroStackRef.current ?? hand.players[0].stack
    applyHeroStack(base + delta)
  }

  return (
    <div className="table-room table-solo">
      <div className="table-layout max-w-[1080px] w-full mx-auto">
        <div className="table-toolbar px-1">
          <div className="flex items-center gap-2 sm:gap-4 truncate">
            <button type="button" onClick={() => setStarted(false)} className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer shrink-0">
              ← 换桌
            </button>
            <span className="w-px h-3 bg-white/15 shrink-0" />
            <span className="truncate">第 {handNo} 手 · {hand.sb}/{hand.bb}<span className="hidden sm:inline"> · {DIFFICULTY[difficulty].name}</span></span>
          </div>
          <div className="flex items-center gap-3 sm:gap-6 shrink-0">
            <button
              type="button"
              onClick={openStackModal}
              className="text-[var(--gold-bright)] hover:text-white cursor-pointer"
              title="局中或局后随时增减桌上筹码"
            >
              调码{pendingHeroStack !== null ? '·' : ''}
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ revealAllAtEnd: !settings.revealAllAtEnd })}
              aria-pressed={settings.revealAllAtEnd}
              title="结束后展示全部手牌"
              className="cursor-pointer hover:text-white transition"
            >
              全亮<span className="sr-only">{settings.revealAllAtEnd ? '开' : '关'}</span>
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ showAdvisor: !settings.showAdvisor })}
              aria-pressed={settings.showAdvisor}
              title="显示胜率和决策建议"
              className="cursor-pointer hover:text-white transition"
            >
              辅助<span className="sr-only">{settings.showAdvisor ? '开' : '关'}</span>
            </button>
            <button
              type="button"
              aria-expanded={showHandLog}
              onClick={() => showHandLog ? setShowHandLog(false) : openHandLog()}
              className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer"
            >
              记录
            </button>
          </div>
        </div>

        <div className={`table-rail ${isMobile ? 'poker-table-shell-mobile' : 'poker-table-shell'}`}>
          <div
            className="poker-table-felt overflow-visible"
            style={{ backgroundImage: `url(${tableFelt})` }}
          >
            {/* 细金缝线投注轨道 */}
            <div className={isMobile ? 'poker-table-betline-mobile' : 'poker-table-betline'} />

            {/* 中心底池与公共牌 */}
            <div className="absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 sm:gap-2 z-10 w-[86%] max-w-[380px]">
              <div className="table-pot">
                <span>{STREET_CN[hand.street]}</span>
                <strong><span className="chip-dot" />{pot}</strong>
                {collected > 0 && collected !== pot && (
                  <span className="hidden sm:inline text-[10px] text-[#e8dfca]/60 tabular-nums">主池 {collected}</span>
                )}
              </div>

              <div className="flex items-center justify-center gap-1 sm:gap-2">
                {[0, 1, 2, 3, 4].map((i) => {
                  const c = hand.board[i]
                  if (c !== undefined) {
                    return (
                      <div key={`${handNo}-b-${i}`} className="card-deal-in">
                        <CardView card={c} size={compact9 ? 'xs' : isMobile ? 'sm' : 'md'} />
                      </div>
                    )
                  }
                  return (
                    <div
                      key={i}
                      className={`${compact9 ? 'w-7 h-10' : isMobile ? 'w-9 h-[50px]' : 'w-12 h-[66px]'} rounded-[6px] border border-[#e8c987]/25 bg-black/15`}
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
                  className="chip-pop absolute flex items-center gap-1 px-1 sm:px-2 py-[2px] rounded-full bg-black/60 text-[10px] sm:text-xs font-semibold tabular-nums text-[#f7e4bc] z-15"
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
                    <div className="seat-cards flex items-end -space-x-2 mb-1">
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

                    {/* 紧凑底部铭牌（点击可直接调码） */}
                    <button
                      type="button"
                      onClick={openStackModal}
                      title="点击调整桌上筹码"
                      className={`relative px-3.5 py-1 rounded-full backdrop-blur-md flex items-center gap-2 text-xs transition cursor-pointer ${
                        active
                          ? 'bg-[#1a1814]/95 seat-active-ring'
                          : isWinner
                            ? 'bg-[#13261d]/95'
                            : 'bg-[#111110]/88 hover:bg-[#1e1d1a]/95'
                      } ${p.folded ? 'opacity-50' : ''}`}
                    >
                      {hand.button === seat && (
                        <span className="w-4 h-4 rounded-full bg-gradient-to-b from-[#f5dfb0] to-[#c49948] text-[#14100a] text-[10px] font-black flex items-center justify-center shadow">D</span>
                      )}
                      <span className="text-[11px] text-[var(--gold-bright)] font-medium">{pos}</span>
                      <span className="text-stone-100 font-semibold tabular-nums">
                        {p.allIn ? '全下' : p.stack}
                        {pendingHeroStack !== null && <span className="ml-1 text-[10px] text-[#e3c898] font-normal">→{pendingHeroStack}</span>}
                      </span>
                      {heroDesc && <span className="text-[10px] text-emerald-300">{heroDesc.name}</span>}
                    </button>
                  </div>
                )
              }

              return (
                <div
                  key={seat}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20 ${compact9 ? 'seat-compact' : ''}`}
                  style={{ left: `${x}%`, top: `${y}%` }}
                >
                  {/* 头像 + 旁侧暗牌 */}
                  <div className="seat-cards relative flex items-center">
                    <div
                      hidden={compact9 && showCards}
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
                      <div className={`flex ${compact9 ? 'gap-0.5' : '-space-x-3.5 sm:-space-x-3 -ml-4 sm:-ml-2.5'} z-10`}>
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
                      <span className={`absolute -top-1 ${compact9 && showCards ? '-left-3' : '-left-1'} w-4 h-4 rounded-full bg-gradient-to-b from-[#f5dfb0] to-[#c49948] text-[#14100a] text-[9px] font-black flex items-center justify-center shadow z-20`}>
                        D
                      </span>
                    )}
                  </div>

                  {/* 简洁铭牌 */}
                  <div className={`table-name mt-1 ${compact9 ? 'px-1.5 min-w-[50px]' : 'px-2 min-w-[66px] sm:min-w-[92px]'} py-0.5 text-center`}>
                    <div className={`flex items-center justify-center gap-1 ${compact9 ? 'text-[9px]' : 'text-[10px] sm:text-xs'} leading-tight`}>
                      <span className="text-stone-100 font-medium">{compact9 ? p.name[0] : p.name}</span>
                      <span className="text-[var(--gold)]/85">{pos}</span>
                    </div>
                    <div className={`${compact9 ? 'text-[10px]' : 'text-[11px] sm:text-xs'} font-semibold tabular-nums text-stone-200 leading-tight whitespace-nowrap`}>
                      {p.allIn ? '全下' : p.stack}
                      {compact9 && hand.finished && net !== 0 && (
                        <span className={`ml-1 ${net > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{net > 0 ? '+' : ''}{net}</span>
                      )}
                      {!compact9 && lastActionTag[seat] && !hand.finished && (
                        <span className="ml-1 text-[9px] sm:text-[11px] font-normal text-stone-300">· {lastActionTag[seat]}</span>
                      )}
                    </div>
                    {compact9 && pDesc && <div className="text-[9px] text-stone-200">{pDesc.name}</div>}
                  </div>

                  {!compact9 && hand.finished && (net !== 0 || pDesc) && (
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

        {/* 行动时显示一行决策摘要，详细计算浮层展开，不挤走底部操作栏。 */}
        {settings.showAdvisor && isHeroTurn && (
          <div className="table-advisor">
            {(showWhy || showRefFacts) && (
              <div className="advisor-drawer space-y-2 text-stone-200 text-xs leading-relaxed" role="dialog" aria-label={showRefFacts ? '常用概率表' : '决策详情'}>
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b hairline">
                  <span className="font-medium text-[var(--gold-bright)]">{showRefFacts ? '常用组合概率表' : '精确计算与建议'}</span>
                  <button
                    type="button"
                    onClick={() => { setShowWhy(false); setShowRefFacts(false) }}
                    className="text-stone-300 hover:text-white cursor-pointer"
                  >
                    收起
                  </button>
                </div>

                {showWhy && (
                  <div className="space-y-1.5">
                    {preData && (
                      <div className="text-emerald-200/95">
                        <span className="lg:hidden">排名 {preData.rank}/169（前 {preData.topPct.toFixed(0)}%）　</span>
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
                      <div className="font-mono text-stone-300 space-y-0.5">
                        {advisor.lines.map((line, i) => <div key={i}>{line}</div>)}
                      </div>
                    )}
                  </div>
                )}

                {showRefFacts && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-stone-200">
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

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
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
                    <span className="hidden lg:inline text-stone-300">　排名 {preData.rank}/169（前 {preData.topPct.toFixed(0)}%）</span>
                    <span className="text-stone-300"> · 单挑胜率 {(preData.exactVs1 * 100).toFixed(1)}%</span>
                    <span className="block sm:inline sm:ml-4 text-emerald-300 font-medium">参考动作　{preData.recommended}</span>
                  </span>
                ) : (
                  <span className="text-stone-100">
                    {advisorLoading ? '正在精确计算…' : advisor?.headline ?? '—'}
                    {advisor && !advisorLoading && (
                      <span className="text-xs text-stone-400 ml-1.5">
                        {advisor.exact ? '精确值' : '多人估算'}
                      </span>
                    )}
                    {heroDesc && <span className="hidden sm:inline text-stone-400 ml-2">当前牌型　{heroDesc.name}</span>}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-expanded={showRefFacts}
                  onClick={() => { setShowRefFacts((v) => !v); setShowWhy(false) }}
                  className={`${showRefFacts ? 'bg-white/[0.14] text-[#f2f0e8]' : 'text-[#a8a69e] hover:text-[#f2f0e8]'} cursor-pointer`}
                >
                  概率表
                </button>
                <button
                  type="button"
                  aria-expanded={showWhy}
                  onClick={() => { setShowWhy((v) => !v); setShowRefFacts(false) }}
                  className={`${showWhy ? 'bg-white/[0.16] text-[#f2f0e8]' : 'text-[#f2f0e8]'} cursor-pointer font-medium`}
                >
                  详情
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="table-controls">
          {hand.finished ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 py-2">
              <span className="text-sm text-stone-300">本手结束<span className="hidden sm:inline"> · 按空格键开始下一手</span></span>
              <div className="table-actions flex gap-3 w-full sm:w-auto">
                <button type="button" onClick={openHandLog} className="flex-1 sm:flex-none px-5 bg-white/[0.08] hover:bg-white/[0.14] text-sm text-stone-200 cursor-pointer">
                  看对手理由
                </button>
                <button type="button" onClick={() => startNewHand(false)} className="btn-gold flex-1 sm:flex-none px-8 font-semibold text-sm tracking-wider cursor-pointer">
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

              <div className="table-actions grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={!legal.canFold}
                  onClick={() => act({ type: 'fold' })}
                  className={`font-medium ${
                    legal.canFold
                      ? 'bg-[#2f1f21] hover:bg-[#3d282b] text-[#f0c4c7] cursor-pointer'
                      : 'bg-white/[0.04] text-[#66645e] cursor-not-allowed'
                  }`}
                >
                  弃牌 <span className="hidden sm:inline text-[10px] opacity-55">F</span>
                </button>
                <button
                  type="button"
                  onClick={() => act({ type: legal.canCheck ? 'check' : 'call' })}
                  className="font-medium bg-[#1e2d26] hover:bg-[#263a31] text-[#c7e5d5] cursor-pointer"
                >
                  {legal.canCheck ? '过牌' : `跟注 ${legal.callAmount}`} <span className="hidden sm:inline text-[10px] opacity-55">C</span>
                </button>
                <button
                  type="button"
                  disabled={!(legal.canBet || legal.canRaise)}
                  onClick={() => act({ type: legal.canBet ? 'bet' : 'raise', to: raiseVal })}
                  className={`font-semibold ${
                    legal.canBet || legal.canRaise ? 'btn-gold cursor-pointer' : 'bg-white/[0.04] text-[#66645e] cursor-not-allowed'
                  }`}
                >
                  {legal.canBet ? `下注 ${raiseVal}` : legal.canRaise ? `加注 ${raiseVal}` : '—'} <span className="hidden sm:inline text-[10px] opacity-55">R</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="py-3.5 text-center text-sm text-stone-300 tracking-wider" role="status">
              等待 {hand.players[hand.toAct]?.name ?? '对手'} 行动…
            </div>
          )}
        </div>

        {/* 本手动作与理由展开区 */}
        {showHandLog && (
          <div id="hand-log" className="mt-3 pt-3 border-t hairline text-xs space-y-1.5 max-h-56 overflow-y-auto">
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

      {/* 局中/局后随时调码浮层 */}
      {stackModalOpen && (
        <div
          className="stack-sheet-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) setStackModalOpen(false) }}
        >
          <div className="stack-sheet" role="dialog" aria-modal="true" aria-label="调整桌上筹码">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-[#f2f0e8]">调整桌上筹码</h2>
                <p className="mt-1 text-xs text-[#98968f]">
                  {hand.finished
                    ? '调整立即生效并同步云端'
                    : hand.players[0].allIn || hand.players[0].folded
                      ? '本手已全下或弃牌，修改将于结算后自动生效'
                      : '局中即时生效，不计入本手输赢统计'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStackModalOpen(false)}
                className="text-sm text-[#98968f] hover:text-[#f2f0e8] px-2 py-1 cursor-pointer"
              >
                完成
              </button>
            </div>

            <div className="flex items-baseline justify-between mt-5 pb-4 border-b hairline tabular-nums">
              <div>
                <div className="text-xs text-[#98968f]">当前可用</div>
                <div className="text-2xl font-semibold text-[#f2f0e8] mt-0.5">
                  {pendingHeroStack !== null ? pendingHeroStack : hand.players[0].stack}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-[#98968f]">账户总筹码</div>
                <div className="text-sm text-[#c7c5bc] mt-1">{user?.chips.toLocaleString() ?? '—'}</div>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-2 mt-4">
              {[-500, -200, 200, 500, 1000].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => nudgeHeroStack(d)}
                  className={`h-10 rounded-[10px] text-xs font-medium tabular-nums transition active:scale-95 cursor-pointer ${
                    d < 0
                      ? 'bg-[#2f1f21] hover:bg-[#3d282b] text-[#f0c4c7]'
                      : 'bg-white/[0.08] hover:bg-white/[0.14] text-[#f2f0e8]'
                  }`}
                >
                  {d > 0 ? `+${d}` : d}
                </button>
              ))}
            </div>

            <form
              className="flex items-center gap-2.5 mt-4"
              onSubmit={(e) => {
                e.preventDefault()
                applyHeroStack(Number(stackDraft))
              }}
            >
              <input
                type="number"
                inputMode="numeric"
                min={hand.bb * 2}
                value={stackDraft}
                onChange={(e) => setStackDraft(e.target.value)}
                aria-label="目标筹码"
                className="flex-1 min-w-0 h-11 px-3.5 rounded-[10px] bg-white/[0.07] focus:bg-white/[0.11] text-base font-semibold tabular-nums text-[#f2f0e8] outline-none"
                placeholder={`至少 ${hand.bb * 2}`}
              />
              <button type="submit" className="btn-gold h-11 px-6 text-sm font-semibold rounded-[10px] shrink-0">
                设为此值
              </button>
            </form>

            {stackNotice && (
              <p className="mt-3 text-xs text-[#c6e0d1]" role="status">{stackNotice}</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
