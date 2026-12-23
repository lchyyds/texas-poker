// 透明计算过程生成器：把胜率、底池赔率、EV 判定一步步写清楚
import { cardLabel, classIndexOf, classLabel, type Card } from '../engine/cards'
import { describeHand } from '../engine/eval'
import { preflopVsRandom } from '../equity/equity'
import type { EquityResult } from '../equity/equity'
import { OPEN_SIZE_BB, RFI } from '../data/ranges'

export interface PotOddsExplanation {
  potNow: number // 行动前底池（含对手本街下注）
  toCall: number
  potAfterCall: number
  requiredEquity: number // 0..1
  ratioText: string // 例如 "3 : 1"
  steps: string[]
}

export function explainPotOdds(potNow: number, toCall: number): PotOddsExplanation {
  if (toCall <= 0) {
    return {
      potNow, toCall: 0, potAfterCall: potNow, requiredEquity: 0, ratioText: '免费看牌',
      steps: ['无人下注，你可以免费过牌（所需胜率 = 0%）。'],
    }
  }
  const potAfterCall = potNow + toCall
  const req = toCall / potAfterCall
  const ratio = potNow / toCall
  return {
    potNow, toCall, potAfterCall, requiredEquity: req,
    ratioText: `${ratio.toFixed(ratio >= 10 ? 0 : 1)} : 1`,
    steps: [
      `当前底池 ${potNow}，需要跟注 ${toCall}`,
      `跟注后总底池 = ${potNow} + ${toCall} = ${potAfterCall}`,
      `底池赔率 = ${potNow} : ${toCall}（${ratio.toFixed(1)} : 1）`,
      `盈亏平衡所需胜率 = ${toCall} ÷ ${potAfterCall} = ${(req * 100).toFixed(1)}%`,
    ],
  }
}

export interface DecisionBreakdown {
  headline: string
  verdict: 'plus' | 'minus' | 'neutral'
  evChips: number | null
  lines: string[]
  method: string
  exact: boolean
}

export function explainDecision(opts: {
  hero: Card[]
  board: Card[]
  potNow: number
  toCall: number
  equity: EquityResult
  heroPos?: string
}): DecisionBreakdown {
  const { hero, board, potNow, toCall, equity, heroPos } = opts
  const eq = equity.equity[0]
  const po = explainPotOdds(potNow, toCall)
  const lines: string[] = []
  lines.push(`你的手牌：${hero.map(cardLabel).join(' ')}${board.length ? `  |  公共牌：${board.map(cardLabel).join(' ')}` : ''}`)

  if (board.length >= 3) {
    const d = describeHand([...hero, ...board])
    lines.push(`当前成牌：${d.name}（${d.detail}）`)
  } else {
    const cls = classIndexOf(hero[0], hero[1])
    const v1 = preflopVsRandom(cls, 1)
    lines.push(`起手牌类型：${classLabel(cls)}（D3 查表：对 1 个随机对手精确胜率 ${(v1 * 100).toFixed(1)}%）`)
    if (heroPos && RFI[heroPos]) {
      const inRfi = RFI[heroPos].has(cls)
      lines.push(`参考开池表（6人桌 100bb）：${heroPos} 位${inRfi ? `建议开池加注 ${OPEN_SIZE_BB[heroPos] ?? 2.5}bb` : '通常建议弃牌'}`)
    }
  }

  lines.push(`计算方式：${equity.method}`)
  if (equity.tie[0] > 0.001) {
    lines.push(`结果拆解：赢 ${(equity.win[0] * 100).toFixed(1)}% · 平 ${(equity.tie[0] * 100).toFixed(1)}% · 输 ${((1 - equity.win[0] - equity.tie[0]) * 100).toFixed(1)}% → 综合胜率 ${(eq * 100).toFixed(1)}%`)
  } else {
    lines.push(`当前综合胜率：${(eq * 100).toFixed(1)}%`)
  }

  if (toCall <= 0) {
    return {
      headline: `免费看牌 · 当前胜率 ${(eq * 100).toFixed(1)}%`,
      verdict: eq >= 0.55 ? 'plus' : 'neutral',
      evChips: null,
      lines: [...lines, ...po.steps, eq >= 0.6 ? '胜率领先较多，可考虑价值下注。' : '可过牌控池，或视牌面决定是否下注。'],
      method: equity.method,
      exact: equity.exact,
    }
  }

  const ev = eq * po.potAfterCall - toCall
  const verdict = ev > 0.5 ? 'plus' : ev < -0.5 ? 'minus' : 'neutral'
  lines.push(...po.steps)
  lines.push(`跟注期望值 EV = 胜率 × 跟注后总底池 − 跟注额 = ${(eq * 100).toFixed(1)}% × ${po.potAfterCall} − ${toCall} = ${ev >= 0 ? '+' : ''}${ev.toFixed(1)}`)
  lines.push(
    verdict === 'plus'
      ? `结论：${(eq * 100).toFixed(1)}% > ${(po.requiredEquity * 100).toFixed(1)}%，按直接赔率跟注为正收益（+EV）`
      : verdict === 'minus'
        ? `结论：${(eq * 100).toFixed(1)}% < ${(po.requiredEquity * 100).toFixed(1)}%，按直接赔率跟注为负收益（-EV），除非有隐含赔率`
        : '结论：胜率与所需胜率基本持平（接近零收益）',
  )
  return {
    headline: verdict === 'plus' ? `跟注 +EV（+${ev.toFixed(1)}）` : verdict === 'minus' ? `跟注 -EV（${ev.toFixed(1)}）` : '接近盈亏平衡',
    verdict,
    evChips: ev,
    lines,
    method: equity.method,
    exact: equity.exact,
  }
}
