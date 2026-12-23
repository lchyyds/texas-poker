// D5 听牌 outs 参考表 + 精确 outs 计算
import { evaluate, describeHand, categoryOf } from '../engine/eval'
import { CATEGORY_NAMES } from '../engine/evalSlow'
import type { Card } from '../engine/cards'

export const DRAW_TABLE = [
  { name: '同花听牌 + 两头顺听牌', outs: 15, example: 'J♥T♥ 在 9♥8♥2♠' },
  { name: '同花听牌 + 卡顺听牌', outs: 12, example: 'J♥9♥ 在 T♥7♥2♠' },
  { name: '同花听牌 + 一张高牌', outs: 12, example: 'A♥5♥ 在 K♥8♥2♠（对手一对 K 以下）' },
  { name: '同花听牌', outs: 9, example: 'A♥K♥ 在 Q♥7♥2♣' },
  { name: '两头顺听牌', outs: 8, example: 'J♠T♦ 在 9♣8♥2♠' },
  { name: '两张高牌（成对即领先）', outs: 6, example: 'A♠K♦ 在 Q♣7♥2♠' },
  { name: '一对 → 两对或三条', outs: 5, example: 'A♠J♦ 在 J♣7♥2♠' },
  { name: '卡顺听牌', outs: 4, example: 'J♠9♦ 在 T♣7♥2♠' },
  { name: '两对 → 葫芦', outs: 4, example: 'K♠7♦ 在 K♣7♥2♠' },
  { name: '口袋对子 → 三条', outs: 2, example: '5♠5♦ 在 K♣9♥2♠' },
]

export interface OutsResult {
  outs: Card[] // 下一张牌就能让我领先的牌
  ties: Card[] // 下一张牌能打平的牌
  byCategory: { category: number; name: string; cards: Card[] }[]
  unseen: number
  nextCardPct: number // 下一张牌就中的概率（精确）
  byRiverPct: number | null // 翻牌圈：到河牌为止领先的概率（精确穷举两张）
  rulePct: number // 2/4 法则估算
}

/** 我 vs 已知对手手牌，在翻牌或转牌圈计算精确 outs */
export function computeOuts(hero: Card[], villain: Card[], board: Card[]): OutsResult {
  const known = new Set([...hero, ...villain, ...board])
  const unseenCards: Card[] = []
  for (let c = 0; c < 52; c++) if (!known.has(c)) unseenCards.push(c)
  const outs: Card[] = [], ties: Card[] = []
  const cat = new Map<number, Card[]>()
  for (const c of unseenCards) {
    const b = [...board, c]
    const hv = evaluate([...hero, ...b]), vv = evaluate([...villain, ...b])
    if (hv > vv) {
      outs.push(c)
      const k = categoryOf(hv)
      if (!cat.has(k)) cat.set(k, [])
      cat.get(k)!.push(c)
    } else if (hv === vv) ties.push(c)
  }
  let byRiverPct: number | null = null
  if (board.length === 3) {
    let w = 0, t = 0, total = 0
    for (let i = 0; i < unseenCards.length; i++) for (let j = i + 1; j < unseenCards.length; j++) {
      const b = [...board, unseenCards[i], unseenCards[j]]
      const hv = evaluate([...hero, ...b]), vv = evaluate([...villain, ...b])
      if (hv > vv) w++; else if (hv === vv) t++
      total++
    }
    byRiverPct = (w + t / 2) / total
  }
  const n = outs.length
  return {
    outs, ties,
    byCategory: [...cat.entries()].sort((a, b) => b[0] - a[0]).map(([k, cards]) => ({ category: k, name: CATEGORY_NAMES[k], cards })),
    unseen: unseenCards.length,
    nextCardPct: n / unseenCards.length,
    byRiverPct,
    rulePct: board.length === 3 ? Math.min(1, n * 0.04) : n * 0.02,
  }
}

export { describeHand }
