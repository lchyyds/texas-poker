// 主线程调用后台计算的封装
import type { WorkerRequest } from './worker'
import type { EquityResult } from './equity'
import type { OutsResult } from '../data/draws'

type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void }
let worker: Worker | null = null
let seq = 0
const pending = new Map<number, Pending>()

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const { id, ok, result, error, ms } = e.data
      const p = pending.get(id)
      if (!p) return
      pending.delete(id)
      if (ok) p.resolve({ ...result, ms })
      else p.reject(new Error(error))
    }
  }
  return worker
}

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never
function call<T>(req: DistributiveOmit<WorkerRequest, 'id'>): Promise<T> {
  const id = ++seq
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
    getWorker().postMessage({ ...req, id })
  })
}

export type Timed<T> = T & { ms: number }

export const calc = {
  smart: (hero: number[], knownOpp: number[][], randomOpp: number, board: number[]) =>
    call<Timed<EquityResult>>({ kind: 'smart', hero, knownOpp, randomOpp, board }),
  known: (hands: number[][], board: number[]) => call<Timed<EquityResult>>({ kind: 'known', hands, board }),
  vsCombos: (hero: number[], board: number[], combos: [number, number][]) => call<Timed<EquityResult>>({ kind: 'vsCombos', hero, board, combos }),
  mc: (hands: number[][], randomOpp: number, board: number[], trials: number) => call<Timed<EquityResult>>({ kind: 'mc', hands, randomOpp, board, trials }),
  outs: (hero: number[], villain: number[], board: number[]) => call<Timed<OutsResult>>({ kind: 'outs', hero, villain, board }),
}
