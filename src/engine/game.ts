// 德州扑克牌局状态机（无限注）
// 纯逻辑、不依赖界面。所有筹码以"整数"表示（单位：筹码）。
import { newDeck, shuffle, type Card } from './cards'
import { evaluate } from './eval'

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown'
export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise'

export interface Player {
  id: number
  name: string
  stack: number
  hole: Card[]
  bet: number // 本街已下注
  totalIn: number // 本手总投入
  folded: boolean
  allIn: boolean
  hasActed: boolean
  canRaise: boolean
}

export interface ActionRecord {
  street: Street
  seat: number
  type: ActionType
  amount: number // 本次动作放入的筹码
  to: number // 动作后本街下注额
  toCall: number // 动作前需要跟注的额度
  potBefore: number // 动作前底池（含所有人本街下注）
  allIn: boolean
}

export interface PotResult {
  amount: number
  eligible: number[]
  winners: number[]
}

export interface HandResult {
  pots: PotResult[]
  won: number[] // 每个座位赢回的筹码
  net: number[] // 每个座位本手净盈亏
  showdown: boolean
  strengths: (number | null)[] // 摊牌时的牌力
  refunds: { seat: number; amount: number }[]
}

export interface HandState {
  players: Player[]
  button: number
  sbSeat: number
  bbSeat: number
  sb: number
  bb: number
  street: Street
  board: Card[]
  deck: Card[]
  toAct: number // -1 表示没人需要行动
  currentBet: number
  minRaise: number
  lastAggressor: number
  actions: ActionRecord[]
  startStacks: number[]
  finished: boolean
  result: HandResult | null
  refunds: { seat: number; amount: number }[]
}

export interface NewHandOptions {
  players: { id: number; name: string; stack: number }[]
  button: number
  sb: number
  bb: number
  deck?: Card[] // 测试用：指定牌序（从头依次发）
}

const nextSeat = (s: HandState, seat: number) => (seat + 1) % s.players.length

export function createHand(o: NewHandOptions): HandState {
  const n = o.players.length
  if (n < 2) throw new Error('至少需要 2 名玩家')
  const deck = o.deck ? o.deck.slice() : shuffle(newDeck())
  const players: Player[] = o.players.map((p) => ({
    id: p.id, name: p.name, stack: p.stack, hole: [], bet: 0, totalIn: 0,
    folded: false, allIn: false, hasActed: false, canRaise: true,
  }))
  const s: HandState = {
    players, button: o.button, sbSeat: 0, bbSeat: 0, sb: o.sb, bb: o.bb,
    street: 'preflop', board: [], deck, toAct: -1, currentBet: 0, minRaise: o.bb,
    lastAggressor: -1, actions: [], startStacks: o.players.map((p) => p.stack), finished: false, result: null, refunds: [],
  }
  s.sbSeat = n === 2 ? o.button : nextSeat(s, o.button)
  s.bbSeat = nextSeat(s, s.sbSeat)
  // 发底牌：从小盲开始，每人一张，发两轮
  for (let r = 0; r < 2; r++) {
    let seat = s.sbSeat
    for (let i = 0; i < n; i++) {
      players[seat].hole.push(s.deck.shift()!)
      seat = nextSeat(s, seat)
    }
  }
  post(s, s.sbSeat, o.sb)
  post(s, s.bbSeat, o.bb)
  s.currentBet = Math.max(players[s.sbSeat].bet, players[s.bbSeat].bet, o.bb)
  s.minRaise = o.bb
  s.toAct = findNextToAct(s, s.bbSeat)
  if (s.toAct === -1) endStreet(s)
  return s
}

function post(s: HandState, seat: number, amt: number) {
  const p = s.players[seat]
  const a = Math.min(amt, p.stack)
  p.stack -= a
  p.bet += a
  p.totalIn += a
  if (p.stack === 0) p.allIn = true
}

export const potTotal = (s: HandState) => s.players.reduce((a, p) => a + p.totalIn, 0)
/** 已收进中间的底池（不含本街下注） */
export const potCollected = (s: HandState) => s.players.reduce((a, p) => a + p.totalIn - p.bet, 0)

const needsAction = (s: HandState, p: Player) => !p.folded && !p.allIn && (!p.hasActed || p.bet < s.currentBet)

function findNextToAct(s: HandState, from: number): number {
  const notFolded = s.players.filter((p) => !p.folded)
  if (notFolded.length <= 1) return -1
  const canAct = notFolded.filter((p) => !p.allIn)
  // 只剩 1 人能行动且已经跟平 → 无需再行动
  if (canAct.length === 0) return -1
  if (canAct.length === 1 && canAct[0].bet >= s.currentBet) return -1
  let seat = from
  for (let i = 0; i < s.players.length; i++) {
    seat = nextSeat(s, seat)
    if (needsAction(s, s.players[seat])) return seat
  }
  return -1
}

export interface Legal {
  seat: number
  toCall: number
  canFold: boolean
  canCheck: boolean
  canCall: boolean
  callAmount: number
  canBet: boolean // 本街还没人下注
  canRaise: boolean
  minTo: number // 下注/加注到的最小额度
  maxTo: number // 全下额度
}

export function legalActions(s: HandState): Legal | null {
  if (s.finished || s.toAct < 0) return null
  const p = s.players[s.toAct]
  const toCall = Math.max(0, s.currentBet - p.bet)
  const maxTo = p.bet + p.stack
  const callAmount = Math.min(toCall, p.stack)
  const facingBet = s.currentBet > 0 && toCall > 0
  let canBet = false, canRaise = false, minTo = 0
  if (s.currentBet === 0) {
    canBet = p.stack > 0
    minTo = Math.min(s.bb, maxTo)
  } else if (maxTo > s.currentBet && p.canRaise) {
    canRaise = true
    minTo = Math.min(s.currentBet + s.minRaise, maxTo)
  }
  return {
    seat: s.toAct, toCall, canFold: facingBet, canCheck: toCall === 0, canCall: toCall > 0,
    callAmount, canBet, canRaise, minTo, maxTo,
  }
}

export interface ActionInput {
  type: ActionType
  to?: number // bet/raise 时：本街下注到多少
}

/** 执行一个动作，返回新的状态（不修改原状态） */
export function applyAction(prev: HandState, a: ActionInput): HandState {
  const s: HandState = structuredClone(prev)
  const L = legalActions(s)
  if (!L) throw new Error('当前无人需要行动')
  const seat = s.toAct
  const p = s.players[seat]
  const potBefore = potTotal(s)
  const rec = (type: ActionType, amount: number) =>
    s.actions.push({ street: s.street, seat, type, amount, to: p.bet, toCall: L.toCall, potBefore, allIn: p.allIn })

  switch (a.type) {
    case 'fold':
      p.folded = true
      p.hasActed = true
      rec('fold', 0)
      break
    case 'check':
      if (!L.canCheck) throw new Error('不能过牌')
      p.hasActed = true
      rec('check', 0)
      break
    case 'call': {
      if (!L.canCall) throw new Error('不能跟注')
      const amt = L.callAmount
      p.stack -= amt; p.bet += amt; p.totalIn += amt
      if (p.stack === 0) p.allIn = true
      p.hasActed = true
      rec('call', amt)
      break
    }
    case 'bet':
    case 'raise': {
      if (!(L.canBet || L.canRaise)) throw new Error('不能下注/加注')
      let to = Math.round(a.to ?? L.minTo)
      to = Math.max(L.minTo, Math.min(to, L.maxTo))
      const amt = to - p.bet
      p.stack -= amt; p.bet = to; p.totalIn += amt
      if (p.stack === 0) p.allIn = true
      const raiseSize = to - s.currentBet
      const full = raiseSize >= s.minRaise
      for (const o of s.players) {
        if (o === p || o.folded || o.allIn) continue
        if (full) { o.hasActed = false; o.canRaise = true }
        else if (o.bet < to) { if (o.hasActed) o.canRaise = false; o.hasActed = false }
      }
      if (full) s.minRaise = raiseSize
      s.currentBet = to
      s.lastAggressor = seat
      p.hasActed = true
      rec(L.canBet ? 'bet' : 'raise', amt)
      break
    }
  }
  s.toAct = findNextToAct(s, seat)
  if (s.toAct === -1) endStreet(s)
  return s
}

function refundUncalled(s: HandState, refunds: { seat: number; amount: number }[]) {
  let maxSeat = -1, max = 0, second = 0
  s.players.forEach((p, i) => {
    if (p.bet > max) { second = max; max = p.bet; maxSeat = i }
    else if (p.bet > second) second = p.bet
  })
  if (maxSeat >= 0 && max > second) {
    const d = max - second
    const p = s.players[maxSeat]
    p.bet -= d; p.totalIn -= d; p.stack += d
    if (p.stack > 0) p.allIn = false
    refunds.push({ seat: maxSeat, amount: d })
  }
}

function endStreet(s: HandState) {
  const refunds = s.refunds
  refundUncalled(s, refunds)
  const notFolded = s.players.filter((p) => !p.folded)
  for (const p of s.players) { p.bet = 0; p.hasActed = false; p.canRaise = true }
  s.currentBet = 0
  s.minRaise = s.bb
  if (notFolded.length === 1) return finish(s, false, refunds)
  const canAct = notFolded.filter((p) => !p.allIn).length
  // 发下一条街
  const order: Street[] = ['preflop', 'flop', 'turn', 'river', 'showdown']
  for (;;) {
    const next = order[order.indexOf(s.street) + 1]
    if (next === 'showdown') { s.street = 'showdown'; return finish(s, true, refunds) }
    s.deck.shift() // 烧牌
    if (next === 'flop') s.board.push(s.deck.shift()!, s.deck.shift()!, s.deck.shift()!)
    else s.board.push(s.deck.shift()!)
    s.street = next
    if (canAct >= 2) break // 还有至少两人能下注，进入新一轮下注
    // 否则（全下）直接继续发完
  }
  s.toAct = findNextToAct(s, s.button)
  if (s.toAct === -1) endStreet(s)
}

/** 根据每人总投入计算主池/边池 */
export function computePots(players: Player[]): { amount: number; eligible: number[] }[] {
  const levels = [...new Set(players.filter((p) => !p.folded && p.totalIn > 0).map((p) => p.totalIn))].sort((a, b) => a - b)
  const pots: { amount: number; eligible: number[] }[] = []
  let prev = 0
  for (const L of levels) {
    let amount = 0
    players.forEach((p) => { amount += Math.max(0, Math.min(p.totalIn, L) - prev) })
    const eligible = players.map((p, i) => (!p.folded && p.totalIn >= L ? i : -1)).filter((i) => i >= 0)
    const last = pots[pots.length - 1]
    if (last && last.eligible.join() === eligible.join()) last.amount += amount
    else pots.push({ amount, eligible })
    prev = L
  }
  const leftover = players.reduce((a, p) => a + Math.max(0, p.totalIn - prev), 0)
  if (leftover > 0 && pots.length) pots[pots.length - 1].amount += leftover
  return pots
}

function finish(s: HandState, showdown: boolean, refunds: { seat: number; amount: number }[]) {
  s.toAct = -1
  s.finished = true
  const n = s.players.length
  const won = new Array(n).fill(0)
  const strengths: (number | null)[] = new Array(n).fill(null)
  const pots = computePots(s.players)
  const results: PotResult[] = []
  if (showdown) {
    s.players.forEach((p, i) => { if (!p.folded) strengths[i] = evaluate([...p.hole, ...s.board]) })
  }
  for (const pot of pots) {
    let winners: number[]
    if (pot.eligible.length === 1) winners = pot.eligible
    else {
      const best = Math.max(...pot.eligible.map((i) => strengths[i] ?? 0))
      winners = pot.eligible.filter((i) => strengths[i] === best)
    }
    const share = Math.floor(pot.amount / winners.length)
    let odd = pot.amount - share * winners.length
    // 零头筹码按庄位左手顺序给
    const ordered = [...winners].sort((a, b) => ((a - s.button - 1 + n) % n) - ((b - s.button - 1 + n) % n))
    for (const w of ordered) { won[w] += share + (odd > 0 ? 1 : 0); if (odd > 0) odd-- }
    results.push({ amount: pot.amount, eligible: pot.eligible, winners })
  }
  s.players.forEach((p, i) => { p.stack += won[i] })
  const net = s.players.map((p, i) => p.stack - s.startStacks[i])
  s.result = { pots: results, won, net, showdown, strengths, refunds }
}

// ───────── 位置名称 ─────────
export function positionNames(n: number): string[] {
  // 从庄位开始顺时针
  if (n === 2) return ['BTN', 'BB']
  const tail: Record<number, string[]> = {
    3: [], 4: ['CO'], 5: ['HJ', 'CO'], 6: ['UTG', 'HJ', 'CO'],
    7: ['UTG', 'LJ', 'HJ', 'CO'], 8: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO'], 9: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'],
  }
  return ['BTN', 'SB', 'BB', ...tail[n]]
}

export function positionOf(s: { button: number; players: unknown[] }, seat: number): string {
  const n = s.players.length
  return positionNames(n)[(seat - s.button + n) % n]
}

export const POSITION_CN: Record<string, string> = {
  BTN: '庄位', SB: '小盲', BB: '大盲', UTG: '枪口', 'UTG+1': '枪口+1', 'UTG+2': '枪口+2', LJ: '低劫位', HJ: '劫位', CO: '关煞位',
}
