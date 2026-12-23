// 精确组合数学与公开参考数据（零随机模拟）
import { classComboCount, classIndexOf, classLabel, HAND_CLASS_COUNT, type Card } from '../engine/cards'
import { categoryOf, evaluate } from '../engine/eval'
import { CATEGORY_NAMES } from '../engine/evalSlow'
import { preflopVsRandom } from '../equity/equity'
import { OPEN_SIZE_BB, RFI } from './ranges'

/** 169 类起手牌按 D3 对 1 个随机对手的精确胜率排名（0 = AA 最强，168 = 最弱） */
const RANK_ORDER = (() => {
  const arr = Array.from({ length: HAND_CLASS_COUNT }, (_, i) => ({
    cls: i,
    eq: preflopVsRandom(i, 1),
    combos: classComboCount(i),
  }))
  arr.sort((a, b) => b.eq - a.eq)
  const rankMap = new Int32Array(HAND_CLASS_COUNT)
  const pctMap = new Float64Array(HAND_CLASS_COUNT)
  let acc = 0
  arr.forEach((x, idx) => {
    rankMap[x.cls] = idx + 1
    acc += x.combos
    pctMap[x.cls] = (acc / 1326) * 100
  })
  return { rankMap, pctMap }
})()

export interface PreflopDataCard {
  label: string
  rank: number // 1..169
  topPct: number // 前 X% 组合（按 1326 组合加权）
  combos: number // 具体花色组合数 4/6/12
  exactVs1: number // D3 精确胜率（穷举 1,712,304 种公共牌）
  vs2: number
  vs5: number
  recommended: string
  advice: string
}

export function getPreflopData(hole: Card[], pos: string): PreflopDataCard {
  const cls = classIndexOf(hole[0], hole[1])
  const label = classLabel(cls)
  const inRfi = RFI[pos]?.has(cls) ?? false
  const openBB = OPEN_SIZE_BB[pos] ?? 2.5
  let recommended = '看局势防守/过牌'
  let advice = '大盲位根据加注额与底池赔率防守'
  if (pos !== 'BB' && RFI[pos]) {
    recommended = inRfi ? `加注开池 ${openBB} BB` : '弃牌'
    advice = inRfi
      ? `${label} 属于 6 人桌 ${pos} 位标准开池范围（前 ${RANK_ORDER.pctMap[cls].toFixed(1)}%）。`
      : `${label} 不在 6 人桌 ${pos} 位标准开池范围内，长期弃牌收益更高。`
  }
  return {
    label,
    rank: RANK_ORDER.rankMap[cls],
    topPct: RANK_ORDER.pctMap[cls],
    combos: classComboCount(cls),
    exactVs1: preflopVsRandom(cls, 1),
    vs2: preflopVsRandom(cls, 2),
    vs5: preflopVsRandom(cls, 5),
    recommended,
    advice,
  }
}

export interface NextCardUpgrade {
  category: number
  name: string
  count: number
  pct: number // 精确百分比：张数 / 未知牌总数
}

/** 精确逐张穷举剩余未知牌，计算下一张牌能把你的牌提升到各类牌型的精确概率 */
export function exactNextCardDistribution(hole: Card[], board: Card[]): {
  unseen: number
  currentCat: number
  currentName: string
  upgrades: NextCardUpgrade[]
} {
  const used = new Set([...hole, ...board])
  const currentCat = categoryOf(evaluate([...hole, ...board]))
  const buckets = new Map<number, number>()
  let unseen = 0
  for (let c = 0; c < 52; c++) {
    if (used.has(c)) continue
    unseen++
    const k = categoryOf(evaluate([...hole, ...board, c]))
    if (k > currentCat) buckets.set(k, (buckets.get(k) ?? 0) + 1)
  }
  const upgrades = [...buckets.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([category, count]) => ({
      category,
      name: CATEGORY_NAMES[category],
      count,
      pct: (count / unseen) * 100,
    }))
  return { unseen, currentCat, currentName: CATEGORY_NAMES[currentCat], upgrades }
}

/** 公开权威的组合数学基准统计表（全部由组合数公式精确得出，非模拟） */
export const EXACT_REFERENCE_FACTS = [
  { spot: '口袋对在翻牌击中暗三条或更好', exact: '11.76%', formula: '1 − C(48,3)/C(50,3)' },
  { spot: '两张非对子高牌在翻牌击中至少一对', exact: '32.43%', formula: '1 − C(44,3)/C(50,3)' },
  { spot: '同花起手牌在翻牌直接成同花', exact: '0.84%', formula: 'C(11,3)/C(50,3)' },
  { spot: '同花起手牌在翻牌听到四张同花', exact: '10.94%', formula: 'C(11,2)×39/C(50,3)' },
  { spot: '同花听牌：翻牌 → 转牌成花', exact: '19.15%', formula: '9 / 47' },
  { spot: '同花听牌：翻牌 → 河牌成花', exact: '34.97%', formula: '1 − (38/47)×(37/46)' },
  { spot: '两头顺听牌：翻牌 → 转牌成顺', exact: '17.02%', formula: '8 / 47' },
  { spot: '两头顺听牌：翻牌 → 河牌成顺', exact: '31.45%', formula: '1 − (39/47)×(38/46)' },
  { spot: '卡顺听牌：翻牌 → 河牌成顺', exact: '16.47%', formula: '1 − (43/47)×(42/46)' },
  { spot: '任意手牌起手拿到 AA', exact: '0.45%', formula: '6 / 1326（平均每 221 手一次）' },
]

/** 7 选 5 最终牌型的精确理论出现概率（全部 133,784,560 种 7 张组合） */
export const HAND_RANK_PROBS = [
  '0.0032%', // 皇家同花顺
  '0.0279%', // 同花顺
  '0.168%', // 四条
  '2.60%', // 葫芦
  '3.03%', // 同花
  '4.62%', // 顺子
  '4.83%', // 三条
  '23.5%', // 两对
  '43.8%', // 一对
  '17.4%', // 高牌
]
