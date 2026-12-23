// 快速牌型判定：全部靠查表（D1 牌型排名数据库）
import { CATEGORY_COUNTS, FLUSH_B64, T5_B64, T6_B64, T7_B64 } from '../data/rankTables'
import { OFF } from './quinary'
import { bestFiveSlow, CATEGORY_NAMES } from './evalSlow'
import { RANK_NAMES, rankOf, type Card } from './cards'

function decode(b64: string): Uint16Array {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Uint16Array(bytes.buffer)
}

const FLUSH = decode(FLUSH_B64)
const TABLES: Record<number, Uint16Array> = { 5: decode(T5_B64), 6: decode(T6_B64), 7: decode(T7_B64) }
const T7 = TABLES[7]

/** 各牌型的强度起点（含），用于由强度反推牌型 */
export const CATEGORY_START: number[] = (() => {
  const s: number[] = []
  let acc = 1
  for (const c of CATEGORY_COUNTS) { s.push(acc); acc += c }
  return s
})()

export function categoryOf(strength: number): number {
  for (let c = 8; c >= 0; c--) if (strength >= CATEGORY_START[c]) return c
  return 0
}

const q = new Uint8Array(13)

/** 任意 5~7 张牌 → 强度 1..7462（越大越强）。 */
export function evaluate(cards: ArrayLike<Card>): number {
  const n = cards.length
  q.fill(0)
  let m0 = 0, m1 = 0, m2 = 0, m3 = 0, s0 = 0, s1 = 0, s2 = 0, s3 = 0
  for (let i = 0; i < n; i++) {
    const c = cards[i]
    const r = c >> 2
    q[r]++
    switch (c & 3) {
      case 0: m0 |= 1 << r; s0++; break
      case 1: m1 |= 1 << r; s1++; break
      case 2: m2 |= 1 << r; s2++; break
      default: m3 |= 1 << r; s3++
    }
  }
  // 5~7 张牌中，同花不可能与葫芦/四条同时出现，有同花直接查同花表
  if (s0 >= 5) return FLUSH[m0]
  if (s1 >= 5) return FLUSH[m1]
  if (s2 >= 5) return FLUSH[m2]
  if (s3 >= 5) return FLUSH[m3]
  let idx = 0, k = n
  for (let i = 0; i < 13 && k > 0; i++) {
    const v = q[i]
    if (v) { idx += OFF[(i * 5 + v) * 8 + k]; k -= v }
  }
  return TABLES[n][idx]
}

/** 7 张牌专用的快速版本（用于大规模穷举），参数为 7 个牌值 */
export function eval7(a: number, b: number, c: number, d: number, e: number, f: number, g: number): number {
  q.fill(0)
  const sc = [0, 0, 0, 0]
  const sm = [0, 0, 0, 0]
  const arr = [a, b, c, d, e, f, g]
  for (let i = 0; i < 7; i++) {
    const x = arr[i], r = x >> 2, s = x & 3
    q[r]++; sc[s]++; sm[s] |= 1 << r
  }
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) return FLUSH[sm[s]]
  let idx = 0, k = 7
  for (let i = 0; i < 13 && k > 0; i++) {
    const v = q[i]
    if (v) { idx += OFF[(i * 5 + v) * 8 + k]; k -= v }
  }
  return T7[idx]
}

export { FLUSH, T7 }

/** 文字描述：例如 "两对（K 和 7，踢脚 A）" */
export function describeHand(cards: Card[]): { category: number; name: string; detail: string; five: Card[] } {
  const strength = evaluate(cards)
  const category = categoryOf(strength)
  const { five } = bestFiveSlow(cards)
  const cnt = new Map<number, number>()
  for (const c of five) cnt.set(rankOf(c), (cnt.get(rankOf(c)) ?? 0) + 1)
  const groups = [...cnt.entries()].sort((x, y) => y[1] - x[1] || y[0] - x[0])
  const R = (r: number) => RANK_NAMES[r]
  let detail = ''
  switch (category) {
    case 8: {
      const hi = groups.some(([r]) => r === 12) && groups.some(([r]) => r === 11) ? 12 : Math.max(...groups.map(([r]) => (r === 12 ? -1 : r)))
      detail = hi === 12 ? '皇家同花顺' : `${R(hi)} 高同花顺`
      break
    }
    case 7: detail = `四条 ${R(groups[0][0])}`; break
    case 6: detail = `${R(groups[0][0])} 带 ${R(groups[1][0])}`; break
    case 5: detail = `${R(groups[0][0])} 高同花`; break
    case 4: {
      const rs = groups.map(([r]) => r)
      const hi = rs.includes(12) && rs.includes(3) && !rs.includes(11) ? 3 : Math.max(...rs)
      detail = `${R(hi)} 高顺子`
      break
    }
    case 3: detail = `三条 ${R(groups[0][0])}`; break
    case 2: detail = `${R(groups[0][0])} 和 ${R(groups[1][0])}，踢脚 ${R(groups[2][0])}`; break
    case 1: detail = `一对 ${R(groups[0][0])}，踢脚 ${R(groups[1][0])}`; break
    default: detail = `${R(groups[0][0])} 高`
  }
  return { category, name: CATEGORY_NAMES[category], detail, five }
}
