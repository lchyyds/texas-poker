// "笨办法"牌型判定：逐条规则判断，速度慢但逻辑直观。
// 用途：①离线生成查表数据库 ②交叉验证快速查表判定器 ③生成牌型文字描述
import { rankOf, suitOf, type Card } from './cards'

export const CATEGORY_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']

/** 5 张牌（以点数数组 + 是否同花表示）→ 可比较的原始键值 */
export function rawKey5(ranks: number[], isFlush: boolean): number {
  const cnt = new Array(13).fill(0)
  for (const r of ranks) cnt[r]++
  // 分组：按 (数量降序, 点数降序)
  const groups: [number, number][] = []
  for (let r = 12; r >= 0; r--) if (cnt[r]) groups.push([cnt[r], r])
  groups.sort((a, b) => b[0] - a[0] || b[1] - a[1])

  let straightHigh = -1
  if (groups.length === 5) {
    const sorted = groups.map((g) => g[1]).sort((a, b) => b - a)
    if (sorted[0] - sorted[4] === 4) straightHigh = sorted[0]
    else if (sorted[0] === 12 && sorted[1] === 3) straightHigh = 3 // A-2-3-4-5
  }
  const pack = (cat: number, ks: number[]) => {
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

export const categoryOfRawKey = (k: number) => Math.floor(k / 16 ** 5)

export function rawKeyOfCards5(cs: Card[]): number {
  const flush = cs.every((c) => suitOf(c) === suitOf(cs[0]))
  return rawKey5(cs.map(rankOf), flush)
}

/** 从 5~7 张牌中找出最佳 5 张（慢速，供界面显示用） */
export function bestFiveSlow(cards: Card[]): { five: Card[]; key: number } {
  let best: Card[] = [], bestKey = -1
  const n = cards.length
  const pick: Card[] = []
  const rec = (start: number) => {
    if (pick.length === 5) {
      const k = rawKeyOfCards5(pick)
      if (k > bestKey) {
        bestKey = k
        best = pick.slice()
      }
      return
    }
    for (let i = start; i < n; i++) {
      pick.push(cards[i])
      rec(i + 1)
      pick.pop()
    }
  }
  rec(0)
  return { five: best, key: bestKey }
}
