// 真实手牌数据分析助手（纯规则与统计对比，零大模型乱猜）
// 直接分析你云端保存的所有手牌，找出为什么亏钱、哪一街/哪个位置/哪几手牌最漏钱、以及与标准打法的差距
import type { HandHistoryRow } from '../db/db'
import { classIndexOf, classLabel } from '../engine/cards'
import { POSITION_CN } from '../engine/game'
import { RFI } from '../data/ranges'

export interface LeakFinding {
  severity: 'high' | 'medium' | 'good'
  title: string
  detail: string
  suggestion: string
}

export interface WorstHandItem {
  hand: HandHistoryRow
  handIndex: number // 1-based 时间顺序手号
  label: string
  reason: string
  potBB: number
}

export interface PreflopMistake {
  label: string
  pos: string
  count: number
  netBB: number
}

export interface AnalysisReport {
  totalHands: number
  headline: string
  summary: string
  maxDrawdownBB: number
  drawdownRange: [number, number] | null // 第 X 手 -> 第 Y 手
  findings: LeakFinding[]
  worstHands: WorstHandItem[]
  preflopCompliancePct: number | null
  preflopMistakes: PreflopMistake[]
  streetNet: { street: string; cn: string; hands: number; netBB: number }[]
}

const STREET_CN: Record<string, string> = {
  preflop: '翻前结束',
  flop: '翻牌结束',
  turn: '转牌结束',
  river: '河牌结束',
  showdown: '摊牌结算',
}

export function handPotBB(h: HandHistoryRow): number {
  const sum = h.result?.pots?.reduce((a, p) => a + p.amount, 0) ?? 0
  return h.bb > 0 ? sum / h.bb : 0
}

export function analyzeHands(hands: HandHistoryRow[]): AnalysisReport {
  const sorted = [...hands].sort((a, b) => a.ts - b.ts)
  const n = sorted.length
  if (n === 0) {
    return {
      totalHands: 0,
      headline: '暂无实战数据',
      summary: '先上桌打几手牌，分析助手会自动根据你的真实记录诊断盈亏原因。',
      maxDrawdownBB: 0,
      drawdownRange: null,
      findings: [],
      worstHands: [],
      preflopCompliancePct: null,
      preflopMistakes: [],
      streetNet: [],
    }
  }

  let netBB = 0, peak = 0, peakIdx = 0, maxDD = 0
  let ddRange: [number, number] | null = null
  let vpipN = 0, pfrN = 0, limpN = 0, agg = 0, calls = 0, flops = 0, sd = 0, sdWin = 0
  let preCheckN = 0, preOkN = 0
  const mistakeMap = new Map<string, PreflopMistake>()
  const posNet = new Map<string, { n: number; net: number }>()
  const streetMap = new Map<string, { n: number; net: number }>()
  const lossReasons = new Map<string, number>()

  const worstCandidates: WorstHandItem[] = []

  sorted.forEach((h, idx) => {
    netBB += h.heroNetBB
    if (netBB >= peak) { peak = netBB; peakIdx = idx + 1 }
    const dd = peak - netBB
    if (dd > maxDD) { maxDD = dd; ddRange = [peakIdx, idx + 1] }

    const pm = posNet.get(h.heroPos) ?? { n: 0, net: 0 }
    pm.n++; pm.net += h.heroNetBB
    posNet.set(h.heroPos, pm)

    const sm = streetMap.get(h.streetReached) ?? { n: 0, net: 0 }
    sm.n++; sm.net += h.heroNetBB
    streetMap.set(h.streetReached, sm)

    const pre = h.actions.filter((a) => a.street === 'preflop' && a.seat === h.heroSeat)
    const didCallPre = pre.some((a) => a.type === 'call')
    const didRaisePre = pre.some((a) => a.type === 'raise' || a.type === 'bet')
    if (didCallPre || didRaisePre) vpipN++
    if (didRaisePre) pfrN++
    const firstHeroPre = pre[0]
    const earlierRaises = h.actions.slice(0, h.actions.indexOf(firstHeroPre)).some((a) => a.street === 'preflop' && (a.type === 'raise' || a.type === 'bet'))
    if (firstHeroPre && firstHeroPre.type === 'call' && !earlierRaises && h.heroPos !== 'BB') limpN++

    // 与 D4 标准开池范围对照（无人加注且不在大盲位）
    if (firstHeroPre && !earlierRaises && h.heroPos !== 'BB' && RFI[h.heroPos]) {
      const cls = classIndexOf(h.heroHole[0], h.heroHole[1])
      const lbl = classLabel(cls)
      const inRange = RFI[h.heroPos].has(cls)
      const didPlay = firstHeroPre.type !== 'fold'
      preCheckN++
      if (inRange === didPlay) preOkN++
      else if (didPlay && !inRange) {
        const key = `${h.heroPos}-${lbl}`
        const cur = mistakeMap.get(key) ?? { label: lbl, pos: h.heroPos, count: 0, netBB: 0 }
        cur.count++; cur.netBB += h.heroNetBB
        mistakeMap.set(key, cur)
      }
    }

    const post = h.actions.filter((a) => a.street !== 'preflop' && a.seat === h.heroSeat)
    let bigCalls = 0
    for (const a of post) {
      if (a.type === 'bet' || a.type === 'raise') agg++
      else if (a.type === 'call') {
        calls++
        if (a.toCall >= h.bb * 5) bigCalls++
      }
    }
    const folded = h.actions.some((a) => a.seat === h.heroSeat && a.type === 'fold')
    const sawFlop = h.board.length >= 3 && !pre.some((a) => a.type === 'fold')
    if (sawFlop) {
      flops++
      if (h.result.showdown && !folded) {
        sd++
        if (h.result.won[h.heroSeat] > 0) sdWin++
      }
    }

    // 归因每手大输牌
    if (h.heroNetBB < 0) {
      let reason = '正常波动/底牌偏弱'
      if (bigCalls >= 1 && h.heroNetBB <= -8) {
        reason = '翻后跟注大额下注后失利'
      } else if (didCallPre && !earlierRaises && h.heroPos !== 'BB') {
        reason = '翻前平跟溜入（Limp）导致被动失控'
      } else if (h.heroNetBB <= -20 && h.result.showdown) {
        reason = '摊牌输掉大底池（可重点复盘价值/弃牌点）'
      } else if (h.heroNetBB <= -10 && folded) {
        reason = '前期投入过多后中途弃牌'
      } else if (RFI[h.heroPos] && !RFI[h.heroPos].has(classIndexOf(h.heroHole[0], h.heroHole[1])) && (didCallPre || didRaisePre)) {
        reason = `弱牌在 ${h.heroPos} 位强行入池`
      }
      lossReasons.set(reason, (lossReasons.get(reason) ?? 0) + Math.abs(h.heroNetBB))

      worstCandidates.push({
        hand: h,
        handIndex: idx + 1,
        label: classLabel(classIndexOf(h.heroHole[0], h.heroHole[1])),
        reason,
        potBB: handPotBB(h),
      })
    }
  })

  worstCandidates.sort((a, b) => a.hand.heroNetBB - b.hand.heroNetBB)
  const vpip = (vpipN / n) * 100
  const pfr = (pfrN / n) * 100
  const gap = vpip - pfr
  const af = calls > 0 ? agg / calls : agg
  const wtsd = flops > 0 ? (sd / flops) * 100 : 0
  const wssd = sd > 0 ? (sdWin / sd) * 100 : 0

  const findings: LeakFinding[] = []

  // 1) 最大回撤区间诊断
  if (maxDD >= 15 && ddRange) {
    const segHands = sorted.slice(ddRange[0], ddRange[1]).sort((a, b) => a.heroNetBB - b.heroNetBB).slice(0, 2)
    const culprits = segHands.map((h) => `${classLabel(classIndexOf(h.heroHole[0], h.heroHole[1]))}(${h.heroPos} ${h.heroNetBB.toFixed(1)}BB)`).join('、')
    findings.push({
      severity: 'high',
      title: `最大回撤 -${maxDD.toFixed(1)} BB（第 ${ddRange[0]} → ${ddRange[1]} 手）`,
      detail: `这段下跌主要由 ${culprits || '连续小底池亏损'} 拉低。`,
      suggestion: '建议点击下方最亏手牌逐手回放：看看有没有赔率不够却跟注、或没中牌不愿弃牌的节点。',
    })
  }

  // 2) 入池率 & 松紧度
  if (n >= 10 && vpip > 36) {
    findings.push({
      severity: 'high',
      title: `入池率偏高：${vpip.toFixed(0)}%（建议 22%~28%）`,
      detail: `你每 10 手牌就玩了 ${(vpip / 10).toFixed(1)} 手，拿了太多踢脚弱、不同花的边缘牌进入底池。`,
      suggestion: '收紧前位（UTG/HJ）范围，像 K6o、Q7o、J5o 这类牌直接弃牌就能省下大量盲注与翻后亏损。',
    })
  } else if (n >= 15 && vpip < 16) {
    findings.push({
      severity: 'medium',
      title: `入池率偏紧：${vpip.toFixed(0)}%（建议 22%~28%）`,
      detail: '过度保守会在后位（CO/BTN）错过不少偷盲和赢小底池的机会。',
      suggestion: '在前位保持谨慎，在 CO/BTN 位置可适当放宽到同花连张与任意 Ax。',
    })
  }

  // 3) VPIP - PFR 差值 / 平跟溜入
  if (n >= 10 && (gap > 14 || limpN >= 3)) {
    findings.push({
      severity: 'high',
      title: `太爱“平跟”而非加注（差值 ${gap.toFixed(0)}%，溜入 ${limpN} 次）`,
      detail: `你的 VPIP 是 ${vpip.toFixed(0)}% 但 PFR 只有 ${pfr.toFixed(0)}%，说明大量手牌选择被动跟注进池，容易陷入多人混战且丢掉主动权。`,
      suggestion: '想玩的牌优先加注到 2.5~3 BB 开池；不值得加注的弱牌直接弃掉。',
    })
  }

  // 4) 激进度与摊牌率
  if (flops >= 6 && wtsd > 38 && wssd < 48) {
    findings.push({
      severity: 'high',
      title: `摊牌太多但赢面低（WTSD ${wtsd.toFixed(0)}% · W$SD ${wssd.toFixed(0)}%）`,
      detail: '你经常跟到最后亮牌，但大多数时候是输的——这是典型的“跟注偏松（抓诈唬过多）”信号。',
      suggestion: '河牌遇到大额下注（如超过 2/3 池）时，若自己只有弱一对或无听牌，直接对照底池赔率果断弃牌。',
    })
  } else if (calls >= 5 && af < 1.2) {
    findings.push({
      severity: 'medium',
      title: `翻后打法偏被动（激进度 AF ${af.toFixed(2)}，参考 2.0~3.5）`,
      detail: '击中强牌时过牌/跟注偏多，没有充分向下注拿价值。',
      suggestion: '翻牌击中顶对强踢脚、两对、三条以上时，主动下注 1/2~2/3 底池建立底池。',
    })
  }

  // 5) 最亏位置
  const worstPos = [...posNet.entries()].sort((a, b) => a[1].net - b[1].net)[0]
  if (worstPos && worstPos[1].net < -10) {
    findings.push({
      severity: 'medium',
      title: `最亏位置：${worstPos[0]}（${POSITION_CN[worstPos[0]] ?? worstPos[0]}，${worstPos[1].net.toFixed(1)} BB）`,
      detail: `共在此位置打了 ${worstPos[1].n} 手，平均每手亏 ${(worstPos[1].net / worstPos[1].n).toFixed(2)} BB。`,
      suggestion: worstPos[0] === 'SB' || worstPos[0] === 'BB'
        ? '盲注位位置劣势最大，防守时少用杂色弱牌硬跟大额加注。'
        : `在 ${worstPos[0]} 位适当收紧开池门槛，避免被动跟注面对再加注。`,
    })
  }

  // 6) 正面肯定
  if (netBB > 0 && findings.length === 0) {
    findings.push({
      severity: 'good',
      title: `整体表现稳健：盈利 +${netBB.toFixed(1)} BB`,
      detail: `目前入池率 ${vpip.toFixed(0)}%、加注率 ${pfr.toFixed(0)}%，节奏比较健康。`,
      suggestion: '继续保持纪律，可以去「3bet 防守」特训巩固进阶节点。',
    })
  }

  const topReason = [...lossReasons.entries()].sort((a, b) => b[1] - a[1])[0]
  const headline =
    netBB < -5
      ? `累计亏损 ${netBB.toFixed(1)} BB · 最大失血原因：${topReason ? topReason[0] : '方差波动'}`
      : netBB > 5
        ? `累计盈利 +${netBB.toFixed(1)} BB · 保持当前节奏`
        : `累计盈亏 ${netBB >= 0 ? '+' : ''}${netBB.toFixed(1)} BB · 样本还在积累中`

  const summary =
    n < 20
      ? `当前仅有 ${n} 手样本（德州扑克短期运气波动大，建议打满 50~100 手后再下定论）。下面先给出基于已有手牌的客观排查：`
      : `基于 ${n} 手真实记录，与 6 人桌常规盈利区间（VPIP 22~28%、PFR 17~24%、AF 2.0~3.5、WTSD 24~30%、W$SD 50~55%）逐项对比：`

  const streetNet = ['preflop', 'flop', 'turn', 'river', 'showdown']
    .filter((k) => streetMap.has(k))
    .map((k) => ({ street: k, cn: STREET_CN[k], hands: streetMap.get(k)!.n, netBB: streetMap.get(k)!.net }))

  return {
    totalHands: n,
    headline,
    summary,
    maxDrawdownBB: maxDD,
    drawdownRange: ddRange,
    findings,
    worstHands: worstCandidates.slice(0, 5),
    preflopCompliancePct: preCheckN > 0 ? (preOkN / preCheckN) * 100 : null,
    preflopMistakes: [...mistakeMap.values()].sort((a, b) => b.count - a.count || a.netBB - b.netBB).slice(0, 5),
    streetNet,
  }
}
