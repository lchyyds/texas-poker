import { describe, expect, it } from 'vitest'
import { applyAction, createHand, legalActions, positionOf, type HandState, type ActionInput } from '../src/engine/game'
import { cardsFromStr, newDeck, xorshift, type Card } from '../src/engine/cards'

/** 构造指定牌序：holes[seat] 两张，board 五张（发牌从小盲开始，每人一张发两轮，翻/转/河前各烧一张） */
function rig(n: number, button: number, holes: string[], board: string): Card[] {
  const hs = holes.map(cardsFromStr)
  const bd = cardsFromStr(board)
  const used = new Set([...hs.flat(), ...bd])
  const rest = newDeck().filter((c) => !used.has(c))
  const sbSeat = n === 2 ? button : (button + 1) % n
  const deck: Card[] = []
  for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) deck.push(hs[(sbSeat + i) % n][r])
  deck.push(rest.pop()!, bd[0], bd[1], bd[2], rest.pop()!, bd[3], rest.pop()!, bd[4])
  return [...deck, ...rest]
}
const mk = (stacks: number[], button = 0, deck?: Card[], sb = 1, bb = 2) =>
  createHand({ players: stacks.map((st, i) => ({ id: i, name: 'P' + i, stack: st })), button, sb, bb, deck })
const act = (s: HandState, ...as: ActionInput[]) => as.reduce((st, a) => applyAction(st, a), s)
const F: ActionInput = { type: 'fold' }, C: ActionInput = { type: 'call' }, X: ActionInput = { type: 'check' }
const R = (to: number): ActionInput => ({ type: 'raise', to })
const B = (to: number): ActionInput => ({ type: 'bet', to })
const chips = (s: HandState) => s.players.reduce((a, p) => a + p.stack + p.totalIn * (s.finished ? 0 : 1), 0)

describe('下注流程', () => {
  it('单挑：庄位是小盲、翻前先行动；翻后大盲先行动', () => {
    let s = mk([100, 100], 0)
    expect(s.sbSeat).toBe(0)
    expect(s.bbSeat).toBe(1)
    expect(s.toAct).toBe(0)
    s = act(s, C)
    expect(s.toAct).toBe(1) // 大盲有"选择权"
    expect(legalActions(s)!.canCheck).toBe(true)
    s = act(s, X)
    expect(s.street).toBe('flop')
    expect(s.board.length).toBe(3)
    expect(s.toAct).toBe(1)
  })
  it('小盲弃牌，大盲赢 1', () => {
    const s = act(mk([100, 100], 0), F)
    expect(s.finished).toBe(true)
    expect(s.result!.net).toEqual([-1, 1])
    expect(s.result!.showdown).toBe(false)
  })
  it('6 人桌：枪口先行动，位置名称正确', () => {
    const s = mk([100, 100, 100, 100, 100, 100], 2)
    expect(s.sbSeat).toBe(3)
    expect(s.bbSeat).toBe(4)
    expect(s.toAct).toBe(5)
    expect(positionOf(s, 5)).toBe('UTG')
    expect(positionOf(s, 2)).toBe('BTN')
    expect(positionOf(s, 1)).toBe('CO')
  })
  it('最小加注：加注额至少等于上一次加注的幅度', () => {
    let s = mk([200, 200, 200], 0)
    // 枪口=庄位(3人时 BTN 先行动)
    expect(legalActions(s)!.minTo).toBe(4)
    s = act(s, R(6)) // 加了 4
    expect(legalActions(s)!.minTo).toBe(10)
    s = act(s, R(20)) // 加了 14
    expect(legalActions(s)!.minTo).toBe(34)
  })
  it('不足额的全下加注，不重新开放已行动玩家的加注权', () => {
    // P0 庄位 200，P1 小盲 200，P2 大盲 25
    let s = mk([200, 200, 25], 0)
    s = act(s, R(20), C) // P0 加到 20，P1 跟
    expect(s.toAct).toBe(2)
    s = act(s, R(25)) // P2 全下 25（只多 5，不足最小加注）
    expect(s.toAct).toBe(0)
    const L = legalActions(s)!
    expect(L.canCall).toBe(true)
    expect(L.canRaise).toBe(false)
  })
  it('无人下注时全员过牌到摊牌', () => {
    const deck = rig(3, 0, ['As Ad', 'Kc Kd', '7h 2c'], 'Qs 9h 5d 3c 8s')
    let s = mk([100, 100, 100], 0, deck)
    s = act(s, C, C, X) // 翻前
    s = act(s, X, X, X, X, X, X, X, X, X)
    expect(s.finished).toBe(true)
    expect(s.result!.net).toEqual([4, -2, -2])
  })
})

describe('边池与结算', () => {
  it('三人不同筹码全下：主池/边池分别结算，多余筹码退回', () => {
    // P0(庄) 50 最好牌，P1(小盲) 100 第二，P2(大盲) 200 最差
    const deck = rig(3, 0, ['As Ad', 'Ks Kd', 'Qs Qd'], '2c 7h 9d Jc 3s')
    let s = mk([50, 100, 200], 0, deck)
    s = act(s, R(50), R(100), C)
    expect(s.finished).toBe(true)
    const r = s.result!
    expect(r.pots.map((p) => p.amount)).toEqual([150, 100])
    expect(r.pots[0].winners).toEqual([0])
    expect(r.pots[1].winners).toEqual([1])
    expect(s.players.map((p) => p.stack)).toEqual([150, 100, 100])
  })
  it('平分底池，零头给庄位左手第一位', () => {
    const deck = rig(3, 0, ['2s 3d', 'Ac Kd', 'Ah Kc'], 'Qs Jh Td 4c 5s')
    let s = mk([100, 100, 100], 0, deck, 1, 2)
    s = act(s, R(5), C, C) // 底池 15
    s = act(s, X, X, X, X, X, X, X, X, X)
    const net = s.result!.net
    // P1、P2 平分 15 → 8 和 7（P1 是庄位左手第一位）
    expect(net).toEqual([-5, 3, 2])
  })
  it('有人弃牌后，其投入的筹码仍在底池中', () => {
    const deck = rig(3, 0, ['As Ad', 'Ks Kd', '7c 2d'], '2c 7h 9d Jc 3s')
    let s = mk([100, 100, 100], 0, deck)
    s = act(s, R(10), C, C) // 底池 30
    s = act(s, B(20), C, F) // 大盲先行动？翻后小盲先：P1 下注 20，P2 跟，P0 弃
    expect(s.street).toBe('turn')
    s = act(s, X, X, X, X)
    expect(s.finished).toBe(true)
    // 底池 30 + 40 = 70。P2 两对(7和2) > P1 一对 K
    expect(s.result!.net).toEqual([-10, -30, 40])
  })
  it('随机打 3 万手：筹码总数始终守恒、不会卡死', () => {
    const rnd = xorshift(2026)
    for (let h = 0; h < 30000; h++) {
      const n = 2 + rnd(8)
      const stacks = Array.from({ length: n }, () => 1 + rnd(300))
      const total = stacks.reduce((a, b) => a + b, 0)
      let s = mk(stacks, rnd(n), undefined, 1, 2)
      let steps = 0
      while (!s.finished) {
        const L = legalActions(s)!
        const opts: ActionInput[] = []
        if (L.canFold) opts.push(F)
        if (L.canCheck) opts.push(X)
        if (L.canCall) opts.push(C, C)
        if (L.canBet) opts.push(B(L.minTo + rnd(L.maxTo - L.minTo + 1)))
        if (L.canRaise) opts.push(R(L.minTo + rnd(L.maxTo - L.minTo + 1)), R(L.maxTo))
        s = applyAction(s, opts[rnd(opts.length)])
        if (chips(s) !== total) throw new Error(`筹码不守恒：第 ${h} 手`)
        if (++steps > 200) throw new Error('死循环')
      }
      expect(s.players.reduce((a, p) => a + p.stack, 0)).toBe(total)
      expect(s.result!.net.reduce((a, b) => a + b, 0)).toBe(0)
      expect(s.players.every((p) => p.stack >= 0)).toBe(true)
    }
  })
})
