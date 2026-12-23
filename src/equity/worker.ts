// 后台线程：所有重计算都放这里，避免界面卡顿
import { smartEquity, exactKnownHands, exactVsCombos, monteCarlo, type EquityResult } from './equity'
import { computeOuts } from '../data/draws'
import type { Card } from '../engine/cards'

export type WorkerRequest =
  | { id: number; kind: 'smart'; hero: Card[]; knownOpp: Card[][]; randomOpp: number; board: Card[] }
  | { id: number; kind: 'known'; hands: Card[][]; board: Card[] }
  | { id: number; kind: 'vsCombos'; hero: Card[]; board: Card[]; combos: [Card, Card][] }
  | { id: number; kind: 'mc'; hands: Card[][]; randomOpp: number; board: Card[]; trials: number }
  | { id: number; kind: 'outs'; hero: Card[]; villain: Card[]; board: Card[] }

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const r = e.data
  const t0 = performance.now()
  let result: EquityResult | ReturnType<typeof computeOuts>
  try {
    switch (r.kind) {
      case 'smart': result = smartEquity(r.hero, r.knownOpp, r.randomOpp, r.board); break
      case 'known': result = exactKnownHands(r.hands, r.board); break
      case 'vsCombos': result = exactVsCombos(r.hero, r.board, r.combos); break
      case 'mc': result = monteCarlo(r.hands, r.randomOpp, r.board, r.trials); break
      case 'outs': result = computeOuts(r.hero, r.villain, r.board); break
    }
    ;(self as unknown as Worker).postMessage({ id: r.id, ok: true, result, ms: performance.now() - t0 })
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ id: r.id, ok: false, error: String(err) })
  }
}
