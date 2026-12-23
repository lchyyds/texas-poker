import { describe, expect, it } from 'vitest'
import { preflopClassVsClass, preflopVsRandom, exactKnownHands, smartEquity } from '../src/equity/equity'
import { cardsFromStr, classFromLabel } from '../src/engine/cards'
import { computeOuts } from '../src/data/draws'
import { decide } from '../src/bots/bot'
import { createHand, applyAction, legalActions } from '../src/engine/game'
import { xorshift } from '../src/engine/cards'

describe('翻前全量数据库（D2/D3）', () => {
  it('权威对决数据精确核对', () => {
    const aaKk = preflopClassVsClass(classFromLabel('AA'), classFromLabel('KK'))
    expect(aaKk.equity * 100).toBeCloseTo(81.95, 1)
    expect(aaKk.tie * 100).toBeCloseTo(0.46, 1)

    const aksQq = preflopClassVsClass(classFromLabel('AKs'), classFromLabel('QQ'))
    expect(aksQq.equity * 100).toBeCloseTo(46.05, 1)

    // 对称性检查：win(A,B) + win(B,A) + tie ≈ 1
    const kkAa = preflopClassVsClass(classFromLabel('KK'), classFromLabel('AA'))
    expect(aaKk.win + kkAa.win + aaKk.tie).toBeCloseTo(1, 3)

    // D3：AA vs 1 随机 = 85.20%, 72o vs 1 随机 = 34.58%
    expect(preflopVsRandom(classFromLabel('AA'), 1) * 100).toBeCloseTo(85.2, 1)
    expect(preflopVsRandom(classFromLabel('72o'), 1) * 100).toBeCloseTo(34.58, 1)
  })

  it('翻牌圈精确穷举与 Outs 计算', () => {
    // 同花听牌：A♥K♥ vs Q♣Q♦ on Q♥7♥2♣ → 只有 9 张红桃？等等，对手三条 Q，红桃 Q 不能算，7/2 也不算？等等，A♥K♥ 对 Q♣Q♦ on Q♥7♥2♣：
    // 实际上 7♥ 和 2♥ 会让对手成葫芦！所以精确 outs 只有 7 张（3♥4♥5♥6♥8♥9♥J♥），还有 T♥ 呢！10-J-Q-K-A 是顺子还是同花？算上 T♥ 就是 8 张？
    // 精确算：9张未见红桃中，7♥ 和 2♥ 给对手葫芦（不算 outs），其他 7 张(3,4,5,6,8,9,T,J?) -> 13-4(A,K,Q,7,2)=8张！
    const hero = cardsFromStr('Ah Kh')
    const villain = cardsFromStr('Qc Qd')
    const board = cardsFromStr('Qh 7h 2c')
    const o = computeOuts(hero, villain, board)
    // 7♥ 和 2♥ 成对手葫芦，剩下 3,4,5,6,8,9,T,J 共 8 张红桃反超
    expect(o.outs.length).toBe(8)
    const ex = exactKnownHands([hero, villain], board)
    expect(ex.exact).toBe(true)
    expect(ex.count).toBe(990)
    expect(ex.equity[0]).toBeGreaterThan(0.25)
    expect(ex.equity[0]).toBeLessThan(0.45)

    // smartEquity 对已知两手牌返回精确结果
    const sm = smartEquity(hero, [villain], 0, board)
    expect(sm.exact).toBe(true)
    expect(sm.equity[0]).toBeCloseTo(ex.equity[0], 6)
  })
})

describe('规则型电脑对手', () => {
  it('能完整打完 30 手 6 人桌且每一步都返回合法动作与中文理由', () => {
    const rnd = xorshift(99)
    const r = () => rnd(10000) / 10000
    for (let h = 0; h < 30; h++) {
      let s = createHand({
        players: [0, 1, 2, 3, 4, 5].map((i) => ({ id: i, name: 'B' + i, stack: 200 })),
        button: h % 6,
        sb: 1,
        bb: 2,
      })
      let steps = 0
      while (!s.finished) {
        const seat = s.toAct
        const d = decide(s, seat, (['TAG', 'LAG', 'STATION', 'NIT'] as const)[seat % 4], 'normal', r)
        expect(d.reason.length).toBeGreaterThan(0)
        expect(legalActions(s)).not.toBeNull()
        s = applyAction(s, d.action)
        if (++steps > 150) throw new Error('死循环')
      }
      expect(s.result!.net.reduce((a, b) => a + b, 0)).toBe(0)
    }
  })
})
