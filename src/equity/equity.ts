// 运行时胜率计算：能查表就查表（D2/D3），否则精确穷举；只有组合量过大的多人场景才抽样
import { evaluate } from '../engine/eval'
import { classIndexOf, type Card } from '../engine/cards'
import { PREFLOP_SCALE, TIE_B64, VS_RANDOM_B64, WIN_B64, VS_RANDOM_TRIALS } from '../data/preflopEquity'

function decode(b64: string): Uint16Array {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Uint16Array(bytes.buffer)
}
const WIN = decode(WIN_B64)
const TIE = decode(TIE_B64)
const VSR = decode(VS_RANDOM_B64)

/** D2：起手牌类 A vs 类 B（平均到所有具体组合） */
export function preflopClassVsClass(a: number, b: number) {
  const win = WIN[a * 169 + b] / PREFLOP_SCALE, tie = TIE[a * 169 + b] / PREFLOP_SCALE
  return { win, tie, lose: Math.max(0, 1 - win - tie), equity: win + tie / 2 }
}
/** D3：起手牌类 vs n 个随机对手的胜率 */
export function preflopVsRandom(cls: number, nOpp: number): number {
  return VSR[cls * 8 + Math.min(8, Math.max(1, nOpp)) - 1] / PREFLOP_SCALE
}
export { VS_RANDOM_TRIALS }

export interface EquityResult {
  equity: number[] // 每位已知手牌玩家的胜率（平局按人数均分）
  win: number[]
  tie: number[]
  count: number // 计算的情况总数
  exact: boolean
  method: string // 计算方式说明
}

function remaining(dead: Card[]): Card[] {
  const used = new Set(dead)
  const r: Card[] = []
  for (let c = 0; c < 52; c++) if (!used.has(c)) r.push(c)
  return r
}

/** 从 arr 中取 k 张的所有组合，回调传入下标数组（复用同一数组） */
function forEachCombo(n: number, k: number, cb: (idx: Int32Array) => void) {
  const idx = new Int32Array(k)
  if (k === 0) { cb(idx); return }
  for (let i = 0; i < k; i++) idx[i] = i
  for (;;) {
    cb(idx)
    let i = k - 1
    while (i >= 0 && idx[i] === n - k + i) i--
    if (i < 0) return
    idx[i]++
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1
  }
}

export function comboCount(n: number, k: number): number {
  let r = 1
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1)
  return Math.round(r)
}

/** 所有玩家手牌已知：穷举所有剩余公共牌 */
export function exactKnownHands(hands: Card[][], board: Card[]): EquityResult {
  const n = hands.length
  const rest = remaining([...hands.flat(), ...board])
  const k = 5 - board.length
  const win = new Float64Array(n), tie = new Float64Array(n), eq = new Float64Array(n)
  const buf = new Int32Array(7)
  const vals = new Int32Array(n)
  let count = 0
  for (let i = 0; i < board.length; i++) buf[2 + i] = board[i]
  forEachCombo(rest.length, k, (idx) => {
    for (let i = 0; i < k; i++) buf[2 + board.length + i] = rest[idx[i]]
    let best = 0, nb = 0
    for (let p = 0; p < n; p++) {
      buf[0] = hands[p][0]; buf[1] = hands[p][1]
      const v = evaluate(buf)
      vals[p] = v
      if (v > best) { best = v; nb = 1 } else if (v === best) nb++
    }
    for (let p = 0; p < n; p++) if (vals[p] === best) {
      if (nb === 1) win[p]++
      else tie[p]++
      eq[p] += 1 / nb
    }
    count++
  })
  return {
    equity: [...eq].map((x) => x / count), win: [...win].map((x) => x / count), tie: [...tie].map((x) => x / count),
    count, exact: true,
    method: k === 0 ? '公共牌已发完，直接比牌' : `精确穷举全部 ${count.toLocaleString()} 种剩余公共牌`,
  }
}

/** 单挑：我的手牌 vs 对手"任意两张牌"（随机范围） */
export function exactVsRandom(hero: Card[], board: Card[]): EquityResult {
  if (board.length === 0) {
    const e = preflopVsRandom(classIndexOf(hero[0], hero[1]), 1)
    return { equity: [e], win: [e], tie: [0], count: 1712304, exact: true, method: '查询翻前全量胜率库（D3，精确值）' }
  }
  return exactVsCombos(hero, board, null)
}

/** 单挑：我的手牌 vs 指定的对手组合列表（null = 全部随机组合） */
export function exactVsCombos(hero: Card[], board: Card[], villain: [Card, Card][] | null): EquityResult {
  const rest = remaining([...hero, ...board])
  const k = 5 - board.length
  const b = new Int32Array(7)
  for (let i = 0; i < board.length; i++) b[2 + i] = board[i]
  let w = 0, t = 0, total = 0
  const used = new Uint8Array(52)
  forEachCombo(rest.length, k, (idx) => {
    for (let i = 0; i < k; i++) { const c = rest[idx[i]]; b[2 + board.length + i] = c; used[c] = 1 }
    b[0] = hero[0]; b[1] = hero[1]
    const hv = evaluate(b)
    if (villain) {
      for (const [x, y] of villain) {
        if (used[x] || used[y] || x === hero[0] || x === hero[1] || y === hero[0] || y === hero[1]) continue
        if (board.includes(x) || board.includes(y)) continue
        b[0] = x; b[1] = y
        const vv = evaluate(b)
        if (hv > vv) w++; else if (hv === vv) t++
        total++
      }
    } else {
      for (let i = 0; i < rest.length; i++) {
        const x = rest[i]
        if (used[x]) continue
        for (let j = i + 1; j < rest.length; j++) {
          const y = rest[j]
          if (used[y]) continue
          b[0] = x; b[1] = y
          const vv = evaluate(b)
          if (hv > vv) w++; else if (hv === vv) t++
          total++
        }
      }
    }
    for (let i = 0; i < k; i++) used[rest[idx[i]]] = 0
  })
  if (total === 0) return { equity: [0], win: [0], tie: [0], count: 0, exact: true, method: '对手范围与已知牌冲突，无可用组合' }
  const desc = villain ? `对手范围内的组合` : `对手所有可能的两张牌`
  return {
    equity: [(w + t / 2) / total], win: [w / total], tie: [t / total], count: total, exact: true,
    method: `精确穷举：${k > 0 ? `剩余 ${k} 张公共牌 × ` : ''}${desc}，共 ${total.toLocaleString()} 种情况`,
  }
}

/** 多人/大组合：抽样（标注误差） */
export function monteCarlo(hands: Card[][], nRandom: number, board: Card[], trials: number, rnd: (n: number) => number = (n) => Math.floor(Math.random() * n)): EquityResult {
  const n = hands.length
  const rest = remaining([...hands.flat(), ...board])
  const need = 5 - board.length + nRandom * 2
  const eq = new Float64Array(n), win = new Float64Array(n), tie = new Float64Array(n)
  const b = new Int32Array(7)
  const vals = new Int32Array(n)
  const deck = rest.slice()
  for (let i = 0; i < board.length; i++) b[2 + i] = board[i]
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < need; i++) { const j = i + rnd(deck.length - i); const x = deck[i]; deck[i] = deck[j]; deck[j] = x }
    let p = 0
    for (let i = board.length; i < 5; i++) b[2 + i] = deck[p++]
    let best = 0, nb = 0
    for (let o = 0; o < nRandom; o++) {
      b[0] = deck[p++]; b[1] = deck[p++]
      const v = evaluate(b)
      if (v > best) { best = v; nb = 1 } else if (v === best) nb++
    }
    for (let h = 0; h < n; h++) {
      b[0] = hands[h][0]; b[1] = hands[h][1]
      const v = evaluate(b)
      vals[h] = v
      if (v > best) { best = v; nb = 1 } else if (v === best) nb++
    }
    for (let h = 0; h < n; h++) if (vals[h] === best) { eq[h] += 1 / nb; if (nb === 1) win[h]++; else tie[h]++ }
  }
  const e = [...eq].map((x) => x / trials)
  const se = Math.max(...e.map((x) => Math.sqrt((x * (1 - x)) / trials)))
  return {
    equity: e, win: [...win].map((x) => x / trials), tie: [...tie].map((x) => x / trials), count: trials, exact: false,
    method: `组合数过大，随机抽样 ${trials.toLocaleString()} 次估算（误差约 ±${(se * 196).toFixed(1)}%）`,
  }
}

/**
 * 自动选择最佳方法计算"我 vs 若干对手"的胜率。
 * knownOpp：已知的对手手牌；randomOpp：未知手牌的对手数
 */
export function smartEquity(hero: Card[], knownOpp: Card[][], randomOpp: number, board: Card[]): EquityResult {
  const hands = [hero, ...knownOpp]
  if (randomOpp === 0) {
    const k = 5 - board.length
    const rest = 52 - hands.length * 2 - board.length
    if (comboCount(rest, k) * hands.length <= 6_000_000) return exactKnownHands(hands, board)
    return monteCarlo(hands, 0, board, 200000)
  }
  if (knownOpp.length === 0 && randomOpp === 1) return exactVsRandom(hero, board)
  if (knownOpp.length === 0 && board.length === 0) {
    const e = preflopVsRandom(classIndexOf(hero[0], hero[1]), randomOpp)
    return { equity: [e], win: [e], tie: [0], count: VS_RANDOM_TRIALS, exact: false, method: `查询翻前胜率库（D3，${randomOpp} 个随机对手，${VS_RANDOM_TRIALS.toLocaleString()} 次大样本模拟）` }
  }
  return monteCarlo(hands, randomOpp, board, 60000)
}
