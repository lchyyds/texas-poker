// 透明计算过程与具体行动建议生成器：把胜率、底池赔率、EV 与具体推荐动作写清楚
import { cardLabel, classIndexOf, classLabel, type Card } from '../engine/cards'
import { describeHand } from '../engine/eval'
import { preflopVsRandom, type EquityResult } from '../equity/equity'
import { OPEN_SIZE_BB, RFI } from '../data/ranges'

export interface PotOddsExplanation {
  potNow: number
  toCall: number
  potAfterCall: number
  requiredEquity: number
  ratioText: string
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
  recommendedAction: string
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

  let recommendedAction = ''
  if (board.length >= 3) {
    const d = describeHand([...hero, ...board])
    lines.push(`当前成牌：${d.name}（${d.detail}）`)
  } else {
    const cls = classIndexOf(hero[0], hero[1])
    const v1 = preflopVsRandom(cls, 1)
    lines.push(`起手牌类型：${classLabel(cls)}（D3 精确：对 1 个随机对手胜率 ${(v1 * 100).toFixed(1)}%）`)
    if (heroPos && RFI[heroPos]) {
      const inRfi = RFI[heroPos].has(cls)
      lines.push(`6 人桌 100bb 参考：${heroPos} 位${inRfi ? `建议开池加注 ${OPEN_SIZE_BB[heroPos] ?? 2.5}bb` : '通常建议弃牌'}`)
    }
  }

  lines.push(`计算方式：${equity.method}`)
  if (equity.tie[0] > 0.001) {
    lines.push(`结果拆解：赢 ${(equity.win[0] * 100).toFixed(1)}% · 平 ${(equity.tie[0] * 100).toFixed(1)}% · 输 ${((1 - equity.win[0] - equity.tie[0]) * 100).toFixed(1)}% → 综合胜率 ${(eq * 100).toFixed(1)}%`)
  } else {
    lines.push(`当前综合胜率：${(eq * 100).toFixed(1)}%`)
  }

  if (toCall <= 0) {
    const half = Math.max(1, Math.round(potNow * 0.5))
    const twoThird = Math.max(1, Math.round(potNow * 0.67))
    if (eq >= 0.72) {
      recommendedAction = `推荐：价值下注 2/3 池（约 ${twoThird}）`
      lines.push(`具体建议：牌力明显领先（${(eq * 100).toFixed(1)}%），主动下注约 2/3 底池（${twoThird}）把价值打出来。`)
    } else if (eq >= 0.55) {
      recommendedAction = `推荐：价值下注 1/2 池（约 ${half}）或过牌`
      lines.push(`具体建议：有一定胜率优势，可试探下注约 1/2 底池（${half}）获取价值/保护手牌。`)
    } else if (eq >= 0.32 && board.length >= 3 && board.length < 5) {
      recommendedAction = `推荐：过牌看牌（或小额 1/3 池半诈唬）`
      lines.push(`具体建议：还有待发牌改进空间，优先过牌免费看下一张；若想打得激进可少量半诈唬。`)
    } else {
      recommendedAction = `推荐：过牌控池`
      lines.push(`具体建议：当前牌力偏弱且无人下注，免费过牌最划算，避免把底池做大。`)
    }
    return {
      headline: `${recommendedAction} · 胜率 ${(eq * 100).toFixed(1)}%`,
      recommendedAction,
      verdict: eq >= 0.55 ? 'plus' : 'neutral',
      evChips: null,
      lines: [...lines, ...po.steps],
      method: equity.method,
      exact: equity.exact,
    }
  }

  const ev = eq * po.potAfterCall - toCall
  const diffPct = (eq - po.requiredEquity) * 100
  const verdict = ev > 0.5 ? 'plus' : ev < -0.5 ? 'minus' : 'neutral'
  lines.push(...po.steps)
  lines.push(`跟注期望值 EV = ${(eq * 100).toFixed(1)}% × ${po.potAfterCall} − ${toCall} = ${ev >= 0 ? '+' : ''}${ev.toFixed(1)}（胜率差 ${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%）`)

  if (eq >= 0.72) {
    recommendedAction = `推荐：加注拿价值（胜率高出 ${diffPct.toFixed(0)}%）`
    lines.push('结论：你的胜率大幅领先，单纯跟注浪费价值，建议考虑加注。')
  } else if (verdict === 'plus') {
    recommendedAction = `推荐：跟注（+EV，高出所需胜率 ${diffPct.toFixed(1)}%）`
    lines.push(`结论：${(eq * 100).toFixed(1)}% > ${(po.requiredEquity * 100).toFixed(1)}%，按直接赔率跟注长期赚钱。`)
  } else if (verdict === 'minus') {
    recommendedAction = `推荐：弃牌（-EV，差 ${Math.abs(diffPct).toFixed(1)}% 胜率）`
    lines.push(`结论：${(eq * 100).toFixed(1)}% < ${(po.requiredEquity * 100).toFixed(1)}%，直接赔率不够；除非后续赢了能拿更多隐含赔率，否则果断弃牌。`)
  } else {
    recommendedAction = '推荐：边缘跟注或弃牌（接近盈亏平衡）'
    lines.push('结论：当前胜率与所需胜率几乎相等，结合对手激进程度与位置做决定。')
  }

  return {
    headline: recommendedAction,
    recommendedAction,
    verdict,
    evChips: ev,
    lines,
    method: equity.method,
    exact: equity.exact,
  }
}
