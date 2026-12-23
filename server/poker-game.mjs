// 服务端权威德州扑克引擎（纯 ESM JS，无外部依赖，兼容 Node 24）
import crypto from 'node:crypto'

export const RANK_CHARS = '23456789TJQKA'
export const rankOf = (c) => c >> 2
export const suitOf = (c) => c & 3

export function newShuffledDeck() {
  const d = Array.from({ length: 52 }, (_, i) => i)
  for (let i = 51; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1)
    const t = d[i]; d[i] = d[j]; d[j] = t
  }
  return d
}

function rawKey5(cards) {
  const cnt = new Array(13).fill(0)
  const su0 = cards[0] & 3
  let isFlush = true
  for (let i = 0; i < 5; i++) {
    cnt[cards[i] >> 2]++
    if ((cards[i] & 3) !== su0) isFlush = false
  }
  const groups = []
  for (let r = 12; r >= 0; r--) if (cnt[r]) groups.push([cnt[r], r])
  groups.sort((a, b) => b[0] - a[0] || b[1] - a[1])

  let straightHigh = -1
  if (groups.length === 5) {
    const rs = groups.map((g) => g[1]).sort((a, b) => b - a)
    if (rs[0] - rs[4] === 4) straightHigh = rs[0]
    else if (rs[0] === 12 && rs[1] === 3) straightHigh = 3 // A-2-3-4-5
  }
  const pack = (cat, ks) => {
    let v = cat
    for (let i = 0; i < 5; i++) v = v * 16 + (ks[i] ?? 0)
    return v
  }
  const order = groups.map((g) => g[1])
  if (isFlush && straightHigh >= 0) return pack(8, [straightHigh])
  if (groups[0][0] === 4) return pack(7, order)
  if (groups[0][0] === 3 && groups[1][0] === 2) return pack(6, order)
  if (isFlush) return pack(5, order)
  if (straightHigh >= 0) return pack(4, [straightHigh])
  if (groups[0][0] === 3) return pack(3, order)
  if (groups[0][0] === 2 && groups[1][0] === 2) return pack(2, order)
  if (groups[0][0] === 2) return pack(1, order)
  return pack(0, order)
}

export const CATEGORY_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']
export const categoryOfKey = (k) => Math.floor(k / 16 ** 5)

export function evaluateBest(cards) {
  const n = cards.length
  if (n < 5) return 0
  if (n === 5) return rawKey5(cards)
  let best = -1
  const pick = [0, 0, 0, 0, 0]
  for (let a = 0; a < n - 4; a++) {
    pick[0] = cards[a]
    for (let b = a + 1; b < n - 3; b++) {
      pick[1] = cards[b]
      for (let c = b + 1; c < n - 2; c++) {
        pick[2] = cards[c]
        for (let d = c + 1; d < n - 1; d++) {
          pick[3] = cards[d]
          for (let e = d + 1; e < n; e++) {
            pick[4] = cards[e]
            const v = rawKey5(pick)
            if (v > best) best = v
          }
        }
      }
    }
  }
  return best
}

export function positionNames(n) {
  if (n === 2) return ['BTN', 'BB']
  const tail = {
    3: [], 4: ['CO'], 5: ['HJ', 'CO'], 6: ['UTG', 'HJ', 'CO'],
    7: ['UTG', 'LJ', 'HJ', 'CO'], 8: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO'], 9: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'],
  }
  return ['BTN', 'SB', 'BB', ...(tail[n] || [])]
}

export function createHand(playersInput, button, sb, bb) {
  const n = playersInput.length
  const deck = newShuffledDeck()
  const players = playersInput.map((p) => ({
    seat: p.seat,
    userId: p.userId ?? null,
    isBot: Boolean(p.isBot),
    name: p.name,
    stack: p.stack,
    startStack: p.stack,
    hole: [],
    bet: 0,
    totalIn: 0,
    folded: false,
    allIn: false,
    hasActed: false,
    canRaise: true,
  }))
  const s = {
    players,
    button,
    sbSeat: n === 2 ? button : (button + 1) % n,
    bbSeat: n === 2 ? (button + 1) % n : (button + 2) % n,
    sb,
    bb,
    street: 'preflop',
    board: [],
    deck,
    toAct: -1,
    currentBet: 0,
    minRaise: bb,
    lastAggressor: -1,
    actions: [],
    finished: false,
    result: null,
    refunds: [],
  }
  for (let r = 0; r < 2; r++) {
    let idx = s.sbSeat
    for (let i = 0; i < n; i++) {
      players[idx].hole.push(deck.shift())
      idx = (idx + 1) % n
    }
  }
  const post = (idx, amt) => {
    const p = players[idx]
    const a = Math.min(amt, p.stack)
    p.stack -= a; p.bet += a; p.totalIn += a
    if (p.stack === 0) p.allIn = true
  }
  post(s.sbSeat, sb)
  post(s.bbSeat, bb)
  s.currentBet = Math.max(players[s.sbSeat].bet, players[s.bbSeat].bet, bb)
  s.toAct = findNextToAct(s, s.bbSeat)
  if (s.toAct === -1) endStreet(s)
  return s
}

export const potTotal = (s) => s.players.reduce((a, p) => a + p.totalIn, 0)

function needsAction(s, p) {
  return !p.folded && !p.allIn && (!p.hasActed || p.bet < s.currentBet)
}

function findNextToAct(s, from) {
  const notFolded = s.players.filter((p) => !p.folded)
  if (notFolded.length <= 1) return -1
  const canAct = notFolded.filter((p) => !p.allIn)
  if (canAct.length === 0) return -1
  if (canAct.length === 1 && canAct[0].bet >= s.currentBet) return -1
  let idx = from
  for (let i = 0; i < s.players.length; i++) {
    idx = (idx + 1) % s.players.length
    if (needsAction(s, s.players[idx])) return idx
  }
  return -1
}

export function legalActions(s) {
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
    seatIdx: s.toAct, seat: p.seat, toCall,
    canFold: facingBet, canCheck: toCall === 0, canCall: toCall > 0,
    callAmount, canBet, canRaise, minTo, maxTo,
  }
}

export function applyAction(s, a) {
  const L = legalActions(s)
  if (!L) throw new Error('当前无人需要行动')
  const idx = s.toAct
  const p = s.players[idx]
  const potBefore = potTotal(s)
  const rec = (type, amount) => s.actions.push({
    street: s.street, seat: p.seat, name: p.name, type, amount, to: p.bet, toCall: L.toCall, potBefore, allIn: p.allIn,
  })
  if (a.type === 'fold') {
    p.folded = true; p.hasActed = true; rec('fold', 0)
  } else if (a.type === 'check') {
    if (!L.canCheck) throw new Error('不能过牌')
    p.hasActed = true; rec('check', 0)
  } else if (a.type === 'call') {
    if (!L.canCall) throw new Error('不能跟注')
    const amt = L.callAmount
    p.stack -= amt; p.bet += amt; p.totalIn += amt
    if (p.stack === 0) p.allIn = true
    p.hasActed = true; rec('call', amt)
  } else if (a.type === 'bet' || a.type === 'raise') {
    if (!(L.canBet || L.canRaise)) throw new Error('不能下注/加注')
    let to = Math.round(Number(a.to ?? L.minTo))
    if (!Number.isFinite(to)) to = L.minTo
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
    s.lastAggressor = idx
    p.hasActed = true
    rec(L.canBet ? 'bet' : 'raise', amt)
  } else {
    throw new Error('无效动作')
  }
  s.toAct = findNextToAct(s, idx)
  if (s.toAct === -1) endStreet(s)
  return s
}

function refundUncalled(s) {
  let maxIdx = -1, max = 0, second = 0
  s.players.forEach((p, i) => {
    if (p.bet > max) { second = max; max = p.bet; maxIdx = i }
    else if (p.bet > second) second = p.bet
  })
  if (maxIdx >= 0 && max > second) {
    const d = max - second
    const p = s.players[maxIdx]
    p.bet -= d; p.totalIn -= d; p.stack += d
    if (p.stack > 0) p.allIn = false
    s.refunds.push({ seat: p.seat, amount: d })
  }
}

function endStreet(s) {
  refundUncalled(s)
  const notFolded = s.players.filter((p) => !p.folded)
  for (const p of s.players) { p.bet = 0; p.hasActed = false; p.canRaise = true }
  s.currentBet = 0
  s.minRaise = s.bb
  if (notFolded.length === 1) return finish(s, false)
  const canAct = notFolded.filter((p) => !p.allIn).length
  const order = ['preflop', 'flop', 'turn', 'river', 'showdown']
  for (;;) {
    const next = order[order.indexOf(s.street) + 1]
    if (next === 'showdown') { s.street = 'showdown'; return finish(s, true) }
    s.deck.shift()
    if (next === 'flop') s.board.push(s.deck.shift(), s.deck.shift(), s.deck.shift())
    else s.board.push(s.deck.shift())
    s.street = next
    if (canAct >= 2) break
  }
  s.toAct = findNextToAct(s, s.button)
  if (s.toAct === -1) endStreet(s)
}

function computePots(players) {
  const levels = [...new Set(players.filter((p) => !p.folded && p.totalIn > 0).map((p) => p.totalIn))].sort((a, b) => a - b)
  const pots = []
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

function finish(s, showdown) {
  s.toAct = -1
  s.finished = true
  const n = s.players.length
  const won = new Array(n).fill(0)
  const keys = new Array(n).fill(null)
  const names = new Array(n).fill('')
  const pots = computePots(s.players)
  const results = []
  if (showdown) {
    s.players.forEach((p, i) => {
      if (!p.folded) {
        keys[i] = evaluateBest([...p.hole, ...s.board])
        names[i] = CATEGORY_NAMES[categoryOfKey(keys[i])]
      }
    })
  }
  for (const pot of pots) {
    let winners
    if (pot.eligible.length === 1) winners = pot.eligible
    else {
      const best = Math.max(...pot.eligible.map((i) => keys[i] ?? 0))
      winners = pot.eligible.filter((i) => keys[i] === best)
    }
    const share = Math.floor(pot.amount / winners.length)
    let odd = pot.amount - share * winners.length
    const ordered = [...winners].sort((a, b) => ((a - s.button - 1 + n) % n) - ((b - s.button - 1 + n) % n))
    for (const w of ordered) { won[w] += share + (odd > 0 ? 1 : 0); if (odd > 0) odd-- }
    results.push({ amount: pot.amount, winners: winners.map((i) => s.players[i].seat) })
  }
  s.players.forEach((p, i) => { p.stack += won[i] })
  s.result = {
    pots: results,
    wonBySeat: Object.fromEntries(s.players.map((p, i) => [p.seat, won[i]])),
    netBySeat: Object.fromEntries(s.players.map((p, i) => [p.seat, p.stack - p.startStack])),
    handNameBySeat: Object.fromEntries(s.players.map((p, i) => [p.seat, names[i]])),
    showdown,
  }
}

/** 轻量规则补位机器人（用于好友房人数不够时可选补位） */
export function chooseBotAction(s) {
  const L = legalActions(s)
  if (!L) return null
  const p = s.players[s.toAct]
  const r = Math.random()
  if (s.street === 'preflop') {
    const r1 = rankOf(p.hole[0]), r2 = rankOf(p.hole[1])
    const pair = r1 === r2
    const suited = suitOf(p.hole[0]) === suitOf(p.hole[1])
    const hi = Math.max(r1, r2), lo = Math.min(r1, r2)
    const strong = pair && hi >= 8 || (hi === 12 && lo >= 9)
    const playable = pair || (suited && hi >= 8) || (hi >= 10 && lo >= 8) || (hi === 12 && lo >= 6)
    if (strong && (L.canRaise || L.canBet)) return { type: L.canBet ? 'bet' : 'raise', to: Math.min(L.maxTo, Math.max(L.minTo, s.currentBet * 2.5 + s.bb)) }
    if (L.canCheck) return { type: 'check' }
    if (playable && L.toCall <= s.bb * 6) return { type: 'call' }
    if (L.toCall <= s.bb * 2 && r < 0.35) return { type: 'call' }
    return { type: 'fold' }
  }
  const cat = categoryOfKey(evaluateBest([...p.hole, ...s.board]))
  const pot = potTotal(s)
  if (L.canCheck) {
    if (cat >= 2 && r < 0.7 && L.canBet) return { type: 'bet', to: Math.min(L.maxTo, Math.max(L.minTo, Math.round(pot * 0.55))) }
    if (cat >= 1 && r < 0.35 && L.canBet) return { type: 'bet', to: Math.min(L.maxTo, Math.max(L.minTo, Math.round(pot * 0.4))) }
    return { type: 'check' }
  }
  if (cat >= 3 && L.canRaise && r < 0.5) return { type: 'raise', to: Math.min(L.maxTo, Math.max(L.minTo, s.currentBet * 2.5)) }
  if (cat >= 1 || L.toCall <= pot * 0.25) return { type: 'call' }
  return { type: 'fold' }
}
