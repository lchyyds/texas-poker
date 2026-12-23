import { describe, expect, it } from 'vitest'
import { evaluate, eval7, categoryOf, describeHand } from '../src/engine/eval'
import { bestFiveSlow, categoryOfRawKey } from '../src/engine/evalSlow'
import { cardsFromStr, newDeck, shuffle, xorshift, classCombos, classLabel, classFromLabel, classIndexOf } from '../src/engine/cards'

const ev = (s: string) => evaluate(cardsFromStr(s))
const cat = (s: string) => categoryOf(ev(s))

describe('牌型判定（查表）', () => {
  it('识别全部 9 种牌型', () => {
    expect(cat('As Kd 9h 7c 4s 3d 2h')).toBe(0)
    expect(cat('As Ad 9h 7c 4s 3d 2h')).toBe(1)
    expect(cat('As Ad 9h 9c 4s 3d 2h')).toBe(2)
    expect(cat('As Ad Ah 9c 4s 3d 2h')).toBe(3)
    expect(cat('As Kd Qh Jc Ts 3d 2h')).toBe(4)
    expect(cat('As 2d 3h 4c 5s Kd Qh')).toBe(4) // A-2-3-4-5
    expect(cat('As Ks 9s 7s 4s 3d 2h')).toBe(5)
    expect(cat('As Ad Ah 9c 9s 3d 2h')).toBe(6)
    expect(cat('As Ad Ah Ac 9s 3d 2h')).toBe(7)
    expect(cat('9s 8s 7s 6s 5s 3d 2h')).toBe(8)
    expect(cat('As Ks Qs Js Ts 3d 2h')).toBe(8)
    expect(cat('As 2s 3s 4s 5s 3d 2h')).toBe(8)
  })
  it('边界：最弱与最强', () => {
    expect(ev('7s 5d 4h 3c 2s')).toBe(1)
    expect(ev('As Ks Qs Js Ts')).toBe(7462)
  })
  it('同牌型比踢脚', () => {
    expect(ev('As Ad Kh 7c 4s 3d 2h')).toBeGreaterThan(ev('As Ad Qh 7c 4s 3d 2h'))
    expect(ev('Ks Kd Qh Qc 4s 3d 2h')).toBeLessThan(ev('As Ad 3h 3c 4s 5d 9h'))
    expect(ev('6s 5d 4h 3c 2s')).toBeGreaterThan(ev('As 2d 3h 4c 5s')) // 6 高顺 > 5 高顺
    expect(ev('As Ad Ah Kc Ks')).toBeGreaterThan(ev('Ks Kd Kh Ac As'))
    expect(ev('As Ks 9s 7s 4s')).toBeGreaterThan(ev('As Ks 9s 7s 3s'))
  })
  it('平局：牌面一样大', () => {
    expect(ev('As Kd Qh Jc Ts 3d 2h')).toBe(ev('Ah Kc Qd Js Th 4d 2c'))
    expect(ev('2s 3d Ah Kh Qh Jh Th')).toBe(ev('4c 5c Ah Kh Qh Jh Th'))
  })
  it('第 6、7 张牌不影响已成的同花顺', () => {
    expect(ev('9s 8s 7s 6s 5s 4s 2h')).toBe(ev('9s 8s 7s 6s 5s'))
  })
  it('5/6/7 张牌都可判定，且与"笨办法"完全一致（随机 30 万手交叉验证）', () => {
    const rnd = xorshift(12345)
    for (let t = 0; t < 300000; t++) {
      const n = 5 + (t % 3)
      const d = shuffle(newDeck(), rnd).slice(0, n)
      const fast = evaluate(d)
      const slow = bestFiveSlow(d).key
      // 强度等级与原始键的牌型必须一致
      expect(categoryOf(fast)).toBe(categoryOfRawKey(slow))
      if (n === 7) expect(eval7(d[0], d[1], d[2], d[3], d[4], d[5], d[6])).toBe(fast)
    }
  })
  it('强度顺序与"笨办法"顺序完全一致', () => {
    const rnd = xorshift(777)
    for (let t = 0; t < 50000; t++) {
      const d = shuffle(newDeck(), rnd)
      const a = d.slice(0, 7), b = d.slice(7, 14)
      const fa = evaluate(a), fb = evaluate(b)
      const sa = bestFiveSlow(a).key, sb = bestFiveSlow(b).key
      expect(Math.sign(fa - fb)).toBe(Math.sign(sa - sb))
    }
  })
  it('文字描述', () => {
    expect(describeHand(cardsFromStr('As Ad 9h 9c 4s 3d 2h')).detail).toBe('A 和 9，踢脚 4')
    expect(describeHand(cardsFromStr('As 2d 3h 4c 5s Kd Qh')).detail).toBe('5 高顺子')
    expect(describeHand(cardsFromStr('As Ks Qs Js Ts 3d 2h')).detail).toBe('皇家同花顺')
  })
})

describe('起手牌分类', () => {
  it('169 类、1326 组合', () => {
    let total = 0
    for (let i = 0; i < 169; i++) {
      const cs = classCombos(i)
      total += cs.length
      for (const [a, b] of cs) expect(classIndexOf(a, b)).toBe(i)
      expect(classFromLabel(classLabel(i))).toBe(i)
    }
    expect(total).toBe(1326)
    expect(classLabel(0)).toBe('AA')
    expect(classLabel(1)).toBe('AKs')
    expect(classLabel(13)).toBe('AKo')
  })
})
