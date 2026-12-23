// D4 翻前参考范围库（6 人桌、100 个大盲有效筹码）
// 来源：业内常见的 6-max GTO 开池/防守图表的简化版，供练习参考；可在后续"范围编辑器"中改成你自己的范围。
import { classFromLabel, RANK_CHARS } from '../engine/cards'

/** 解析范围写法："22+, A2s+, K9s+, AJo+, KQo, T9s, 98s-65s" */
export function parseRange(text: string): Set<number> {
  const out = new Set<number>()
  const R = (ch: string) => RANK_CHARS.indexOf(ch)
  for (let tok of text.split(',').map((t) => t.trim()).filter(Boolean)) {
    const plus = tok.endsWith('+')
    if (plus) tok = tok.slice(0, -1)
    if (tok.includes('-')) {
      const [a, b] = tok.split('-')
      if (a[0] === a[1]) {
        // 对子区间 99-66
        for (let r = R(b[0]); r <= R(a[0]); r++) out.add(classFromLabel(RANK_CHARS[r] + RANK_CHARS[r]))
      } else if (a[0] === b[0]) {
        // 同一高张：A5s-A2s
        for (let r = R(b[1]); r <= R(a[1]); r++) out.add(classFromLabel(a[0] + RANK_CHARS[r] + a[2]))
      } else {
        // 连张平移：98s-65s
        const gap = R(a[0]) - R(a[1])
        for (let hi = R(b[0]); hi <= R(a[0]); hi++) out.add(classFromLabel(RANK_CHARS[hi] + RANK_CHARS[hi - gap] + a[2]))
      }
      continue
    }
    if (tok.length === 2 && tok[0] === tok[1]) {
      if (plus) for (let r = R(tok[0]); r <= 12; r++) out.add(classFromLabel(RANK_CHARS[r] + RANK_CHARS[r]))
      else out.add(classFromLabel(tok))
      continue
    }
    const hi = tok[0], lo = tok[1], kind = tok[2] ?? ''
    const kinds = kind ? [kind] : ['s', 'o']
    for (const k of kinds) {
      if (plus) for (let r = R(lo); r < R(hi); r++) out.add(classFromLabel(hi + RANK_CHARS[r] + k))
      else out.add(classFromLabel(hi + lo + k))
    }
  }
  return out
}

export type Pos6 = 'UTG' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB'
export const POS6: Pos6[] = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']

/** 无人入池时的开池加注范围（RFI） */
export const RFI_TEXT: Record<Exclude<Pos6, 'BB'>, string> = {
  UTG: '22+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s, 76s, AJo+, KQo',
  HJ: '22+, A2s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 86s+, 76s, 65s, ATo+, KJo+, QJo',
  CO: '22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, A8o+, A5o, KTo+, QTo+, JTo',
  BTN: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o+, K8o+, Q9o+, J9o+, T8o+, 98o, 87o',
  SB: '22+, A2s+, K3s+, Q5s+, J7s+, T7s+, 96s+, 86s+, 75s+, 64s+, 54s, A2o+, K9o+, Q9o+, J9o+, T9o',
}

export const RFI: Record<string, Set<number>> = Object.fromEntries(Object.entries(RFI_TEXT).map(([k, v]) => [k, parseRange(v)]))

/** 开池的建议加注尺度（单位：大盲） */
export const OPEN_SIZE_BB: Record<string, number> = { UTG: 2.5, HJ: 2.5, CO: 2.5, BTN: 2.5, SB: 3 }

export type OpenerGroup = 'EP' | 'LP' | 'SB'
export const openerGroup = (pos: string): OpenerGroup => (pos === 'SB' ? 'SB' : pos === 'CO' || pos === 'BTN' ? 'LP' : 'EP')

/** 面对开池加注：3bet 范围与跟注范围 */
export const VS_OPEN_TEXT: Record<string, Partial<Record<OpenerGroup, { threeBet: string; call: string }>>> = {
  HJ: { EP: { threeBet: 'QQ+, AKs, AKo, A5s', call: 'JJ-99, AQs, AJs, KQs' } },
  CO: { EP: { threeBet: 'QQ+, AKs, AKo, A5s, A4s', call: 'JJ-77, AQs-ATs, KJs+, QJs, JTs, T9s, AQo' } },
  BTN: {
    EP: { threeBet: 'QQ+, AKs, AKo, A5s, A4s', call: 'JJ-22, AQs-ATs, KTs+, QTs+, JTs, T9s, 98s, 87s, AQo, AJo, KQo' },
    LP: { threeBet: 'TT+, AQs+, AKo, A5s-A3s, KJs, 76s', call: '99-22, AJs-A6s, KTs+, QTs+, J9s+, T9s, 98s, 87s, 65s, AQo-ATo, KQo, KJo' },
  },
  SB: {
    EP: { threeBet: 'QQ+, AKs, AKo, AQs, A5s', call: '' },
    LP: { threeBet: 'TT+, AJs+, KQs, KJs, QJs, JTs, AQo+, A5s-A4s', call: '' },
  },
  BB: {
    EP: { threeBet: 'QQ+, AKs, AKo, A5s', call: 'JJ-22, AQs-A2s, K9s+, Q9s+, J9s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, AQo-ATo, KJo+, QJo' },
    LP: { threeBet: 'TT+, AJs+, AQo+, A5s-A4s, K9s, 65s', call: '99-22, ATs-A2s, K2s+, Q5s+, J7s+, T7s+, 96s+, 85s+, 74s+, 63s+, 53s+, 43s, AJo-A2o, K8o+, Q9o+, J9o+, T8o+, 98o, 87o' },
    SB: { threeBet: '99+, ATs+, AJo+, KQs, A5s-A2s, K9s, 76s', call: '88-22, A9s-A6s, K2s+, Q4s+, J6s+, T6s+, 95s+, 85s+, 74s+, 63s+, 53s+, 43s, ATo-A2o, K7o+, Q8o+, J8o+, T8o+, 97o+, 87o, 76o' },
  },
}

export function vsOpenRange(hero: string, opener: string): { threeBet: Set<number>; call: Set<number> } | null {
  const e = VS_OPEN_TEXT[hero]?.[openerGroup(opener)]
  if (!e) return null
  return { threeBet: parseRange(e.threeBet), call: parseRange(e.call) }
}

/** 面对 3bet 后的继续范围（简化） */
export const VS_3BET = { fourBet: parseRange('QQ+, AKs, AKo, A5s'), call: parseRange('JJ-99, AQs, AJs, KQs, AQo, QJs, JTs') }

export function rangeComboCount(set: Set<number>): number {
  let n = 0
  for (const c of set) {
    const i = Math.floor(c / 13), j = c % 13
    n += i === j ? 6 : i < j ? 4 : 12
  }
  return n
}
