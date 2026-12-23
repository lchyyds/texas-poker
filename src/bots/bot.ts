// 规则型电脑对手：不使用 AI 模型，全部依据"范围表 + 胜率 + 底池赔率 + 风格参数"决策
// 每个决定都会附带一句理由，复盘时可以看到对手为什么这么打
import { legalActions, positionOf, potTotal, type ActionInput, type HandState } from '../engine/game'
import { classIndexOf, classLabel, HAND_CLASS_COUNT, classComboCount } from '../engine/cards'
import { monteCarlo, preflopVsRandom } from '../equity/equity'
import { RFI, OPEN_SIZE_BB, vsOpenRange, VS_3BET, rangeComboCount } from '../data/ranges'

export type Style = 'TAG' | 'LAG' | 'STATION' | 'NIT'
export type Difficulty = 'easy' | 'normal' | 'hard'

export interface StyleParams {
  name: string
  desc: string
  width: number // 开池范围宽度倍数
  callWidth: number // 跟注范围宽度倍数
  aggr: number // 激进倍数
  valueT: number // 价值下注线（单挑等效牌力）
  bluff: number // 诈唬频率
  raiseT: number // 加注线
  loose: number // 跟注时对赔率的放宽
  discount: number // 面对下注时对自身胜率的折扣（越大越谨慎）
  limp: number // 溜入范围（仅跟注站）
}

export const STYLES: Record<Style, StyleParams> = {
  TAG: { name: '紧凶', desc: '按标准范围入池，有牌就打，偶尔诈唬', width: 1, callWidth: 1, aggr: 1, valueT: 0.62, bluff: 0.12, raiseT: 0.8, loose: 0, discount: 0.12, limp: 0 },
  LAG: { name: '松凶', desc: '入池多、下注多、诈唬多', width: 1.5, callWidth: 1.3, aggr: 1.5, valueT: 0.56, bluff: 0.26, raiseT: 0.72, loose: 0.03, discount: 0.08, limp: 0 },
  STATION: { name: '跟注站', desc: '什么都想看，很少弃牌也很少加注', width: 0.9, callWidth: 2.6, aggr: 0.4, valueT: 0.72, bluff: 0.03, raiseT: 0.9, loose: 0.12, discount: 0, limp: 0.38 },
  NIT: { name: '紧弱', desc: '只玩好牌，被加注就容易弃', width: 0.6, callWidth: 0.7, aggr: 0.7, valueT: 0.68, bluff: 0.04, raiseT: 0.86, loose: -0.04, discount: 0.22, limp: 0 },
}

export const DIFFICULTY: Record<Difficulty, { name: string; noise: number; trials: number; mistake: number }> = {
  easy: { name: '入门', noise: 0.12, trials: 400, mistake: 0.12 },
  normal: { name: '中级', noise: 0.05, trials: 800, mistake: 0.04 },
  hard: { name: '高级', noise: 0.02, trials: 1600, mistake: 0 },
}

// 起手牌强弱排名（按 vs 2 个随机对手的胜率，取自 D3 数据库）→ 百分位
export const HAND_PERCENTILE: Float64Array = (() => {
  const idx = Array.from({ length: HAND_CLASS_COUNT }, (_, i) => i)
  idx.sort((a, b) => preflopVsRandom(b, 2) - preflopVsRandom(a, 2))
  const p = new Float64Array(HAND_CLASS_COUNT)
  let acc = 0
  for (const c of idx) { acc += classComboCount(c); p[c] = acc / 1326 }
  return p
})()

/** 把任意人数桌的位置映射为 6 人桌的位置（用于查范围表） */
function pos6(s: HandState, seat: number): string {
  const p = positionOf(s, seat)
  if (s.players.length === 2) return p === 'BTN' ? 'SB' : 'BB'
  if (p.startsWith('UTG') || p === 'LJ') return p === 'LJ' ? 'HJ' : 'UTG'
  return p
}

export interface BotDecision { action: ActionInput; reason: string }

export function decide(
  s: HandState,
  seat: number,
  style: Style,
  diff: Difficulty,
  rnd: () => number = Math.random,
  override?: Partial<StyleParams>,
): BotDecision {
  const L = legalActions(s)!
  const st: StyleParams = override ? { ...STYLES[style], ...override } : STYLES[style]
  const df = DIFFICULTY[diff]
  const me = s.players[seat]
  const bb = s.bb
  const label = classLabel(classIndexOf(me.hole[0], me.hole[1]))
  const raiseTo = (to: number) => {
    to = Math.round(to)
    if (to >= L.maxTo * 0.8) to = L.maxTo // 接近全下就直接全下
    return Math.max(L.minTo, Math.min(L.maxTo, to))
  }
  const passive = (why: string): BotDecision =>
    L.canCheck ? { action: { type: 'check' }, reason: why + ' → 过牌' } : { action: { type: 'fold' }, reason: why + ' → 弃牌' }
  const callOrCheck = (why: string): BotDecision =>
    L.canCheck ? { action: { type: 'check' }, reason: why + ' → 过牌' } : { action: { type: 'call' }, reason: why + ' → 跟注' }
  const aggressive = (to: number, why: string): BotDecision => {
    if (!(L.canBet || L.canRaise)) return callOrCheck(why)
    const t = raiseTo(to)
    return { action: { type: L.canBet ? 'bet' : 'raise', to: t }, reason: `${why} → ${L.canBet ? '下注' : '加注到'} ${t}` }
  }

  // 入门难度：偶尔犯错
  if (rnd() < df.mistake) {
    return rnd() < 0.5 ? callOrCheck('（随手一打）') : passive('（随手一打）')
  }

  if (s.street === 'preflop') {
    const cls = classIndexOf(me.hole[0], me.hole[1])
    const pct = Math.min(1, Math.max(0, HAND_PERCENTILE[cls] + (rnd() * 2 - 1) * df.noise))
    const pre = s.actions.filter((a) => a.street === 'preflop')
    const raises = pre.filter((a) => a.type === 'raise' || a.type === 'bet')
    const p = pos6(s, seat)
    const topPct = `${label}（前 ${(HAND_PERCENTILE[cls] * 100).toFixed(0)}% 的起手牌）`

    if (raises.length === 0) {
      const limpers = pre.filter((a) => a.type === 'call').length
      if (p === 'BB') {
        if (pct <= 0.12 * st.aggr) return aggressive(s.currentBet + bb * (3 + limpers), `大盲有选择权，${topPct} 够强`)
        return callOrCheck(`大盲有选择权，${topPct} 不够加注`)
      }
      const rfi = RFI[p]
      const width = (rangeComboCount(rfi) / 1326) * st.width * (s.players.length === 2 ? 1.6 : 1)
      const inRange = style === 'TAG' && s.players.length > 2 ? rfi.has(cls) : pct <= width
      if (inRange) {
        const size = (OPEN_SIZE_BB[p] ?? 2.5) * bb + limpers * bb
        return aggressive(size, style === 'TAG' ? `${label} 在 ${p} 开池范围内` : `${topPct} 在本风格 ${p} 开池宽度 ${(width * 100).toFixed(0)}% 内`)
      }
      if (pct <= st.limp) return callOrCheck(`${topPct}，跟注站喜欢便宜看牌`)
      return passive(`${label} 不在 ${p} 开池范围内`)
    }

    const toCallBB = L.toCall / bb
    if (raises.length === 1) {
      const opener = pos6(s, raises[0].seat)
      const vs = vsOpenRange(p, opener)
      const w3 = vs ? rangeComboCount(vs.threeBet) / 1326 : 0.035
      const wc = vs ? rangeComboCount(vs.call) / 1326 : 0.1
      const ip = p === 'BTN' || (p === 'CO' && opener !== 'BTN') || (p === 'HJ' && opener === 'UTG')
      const size3 = s.currentBet * (ip ? 3 : 4)
      const big = toCallBB > 15 // 面对超大加注/全下：收紧
      let do3 = false, doCall = false
      if (style === 'TAG' && vs && !big) { do3 = vs.threeBet.has(cls); doCall = vs.call.has(cls) }
      else {
        do3 = pct <= w3 * st.aggr * (big ? 0.6 : 1)
        doCall = pct <= (w3 + Math.max(wc, 0.06)) * st.callWidth * (big ? 0.35 : 1)
      }
      if (do3) return aggressive(big ? L.maxTo : size3, `面对 ${opener} 开池，${topPct} 在 3bet 范围`)
      if (doCall) return callOrCheck(`面对 ${opener} 开池，${topPct} 在跟注范围`)
      return passive(`面对 ${opener} 开池，${topPct} 不够继续`)
    }

    // 面对 3bet 及以上
    const do4 = style === 'TAG' ? VS_3BET.fourBet.has(cls) : pct <= 0.025 * st.aggr
    const doCall = style === 'TAG' ? VS_3BET.call.has(cls) && toCallBB < 40 : pct <= 0.06 * st.callWidth
    if (do4) return aggressive(s.currentBet * 2.3, `面对再加注，${topPct} 足够强`)
    if (doCall) return callOrCheck(`面对再加注，${topPct} 可以跟`)
    return passive(`面对再加注，${topPct} 不够强`)
  }

  // ───────── 翻后 ─────────
  const opps = s.players.filter((p, i) => i !== seat && !p.folded).length
  const r = monteCarlo([me.hole], opps, s.board, df.trials, (n) => Math.floor(rnd() * n))
  const eq = r.equity[0]
  const hs = Math.min(1, Math.max(0, Math.pow(eq, 1 / opps) + (rnd() * 2 - 1) * df.noise))
  const pot = potTotal(s)
  const eqTxt = `胜率 ${(eq * 100).toFixed(0)}%（对 ${opps} 个对手抽样估算）`

  if (L.toCall === 0) {
    if (hs >= st.valueT) {
      const frac = hs > 0.85 ? 0.75 : style === 'LAG' ? 0.66 : 0.5
      return aggressive(pot * frac, `${eqTxt}，牌力够价值下注`)
    }
    const drawy = s.street !== 'river' && eq > 0.28 && eq < 0.5
    if (drawy && rnd() < st.bluff * 1.5) return aggressive(pot * 0.5, `${eqTxt}，有听牌，半诈唬`)
    const cbet = s.lastAggressor === seat ? 1.8 : 1
    if (rnd() < st.bluff * cbet) return aggressive(pot * 0.4, `${eqTxt}，${cbet > 1 ? '翻前主动方持续下注' : '诈唬'}`)
    return passive(eqTxt)
  }

  const potOdds = L.toCall / (pot + L.toCall)
  const pressure = Math.min(1, (L.toCall / Math.max(1, pot - L.toCall)) * 1.2)
  const effEq = eq * (1 - st.discount * pressure)
  const why = `${eqTxt}，对手下注后按风格折算为 ${(effEq * 100).toFixed(0)}%，需要 ${(potOdds * 100).toFixed(0)}%`
  if (hs * (1 - st.discount * pressure) >= st.raiseT && L.canRaise) return aggressive(s.currentBet * 2.75, why + '，牌很强')
  if (effEq + st.loose >= potOdds) return { action: { type: 'call' }, reason: why + ' → 跟注' }
  if (style === 'LAG' && s.street !== 'river' && eq > 0.25 && rnd() < st.bluff * 0.3 && L.canRaise) return aggressive(s.currentBet * 2.75, why + '，诈唬加注')
  return { action: { type: 'fold' }, reason: why + ' → 弃牌' }
}
