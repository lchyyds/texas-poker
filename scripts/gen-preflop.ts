// 离线建库脚本 D2/D3：翻前全量胜率数据库（超高速精确算法）
// 运行：npx tsx scripts/gen-preflop.ts
// 原理：
//   1) 花色同构 + A/B 对称去重：14,365 组起手牌类对决归并成约 23,600 个本质不同的 4 张牌对局
//   2) 按"公共牌点数多重集"分组（仅 6,175 种，而不是 1,712,304 张牌组合！）：
//      - 无同花时，牌力只取决于点数分布，直接查 T7
//      - 5 张公共牌最多只有 1 个花色能成同花（need_s1>=3 且 need_s2>=3 => 6>5 不可能）
//      - 每个点数多重集最多 5 种点数，只需枚举这 ≤5 种点数里哪些贡献了该花色（最多 32 个掩码）
//      - 精确扣除同花组合数后，剩余组合直接批量计入无同花结果
//   结果与逐一穷举 1,712,304 种公共牌 100% 数学等价，速度快约 200 倍！
// D3：每手牌 vs 1 个随机对手（由 D2 精确推出）；vs 2~8 个随机对手（大样本模拟）
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { classCombos, classFromLabel, xorshift } from '../src/engine/cards'
import { FLUSH, T7 } from '../src/engine/eval'
import { allQuinary, OFF, quinaryIndex } from '../src/engine/quinary'

// 预计算所有 6,175 个 5 张牌的点数多重集（扁平存储，避免 GC）
const NUM_M5 = 6175
const M5_LIST: number[][] = [...allQuinary(5)]
// 每个多重集非零点数的列表：ranks, counts, len
const M5_LEN = new Uint8Array(NUM_M5)
const M5_RANKS = new Uint8Array(NUM_M5 * 5)
const M5_COUNTS = new Uint8Array(NUM_M5 * 5)
for (let idx = 0; idx < NUM_M5; idx++) {
  const q = M5_LIST[idx]
  let p = 0
  for (let r = 0; r < 13; r++) {
    if (q[r]) {
      M5_RANKS[idx * 5 + p] = r
      M5_COUNTS[idx * 5 + p] = q[r]
      p++
    }
  }
  M5_LEN[idx] = p
}

// 组合数 C(n, k) 表 (n<=4, k<=4)
const BINOM = [
  [1, 0, 0, 0, 0],
  [1, 1, 0, 0, 0],
  [1, 2, 1, 0, 0],
  [1, 3, 3, 1, 0],
  [1, 4, 6, 4, 1],
]

// 每个点数的默认可用花色掩码和数量
const qa = new Int32Array(13), qb = new Int32Array(13)

function evalQuinary7(q: Int32Array): number {
  let idx = 0, k = 7
  for (let i = 0; i < 13 && k > 0; i++) {
    const v = q[i]
    if (v) { idx += OFF[(i * 5 + v) * 8 + k]; k -= v }
  }
  return T7[idx]
}

/** 快速精确计算两手牌对决：[A赢, 平, 总数(1,712,304)] */
export function exactHeadsUpFast(a1: number, a2: number, b1: number, b2: number): [number, number, number] {
  // 1) 记录每张牌的点数/花色可用情况
  const availCnt = new Int32Array(13).fill(4)
  const availSuit = new Int32Array(13).fill(15) // bit s 表示花色 s 仍可用
  const hAcnt = [0, 0, 0, 0], hBcnt = [0, 0, 0, 0]
  const hAmask = [0, 0, 0, 0], hBmask = [0, 0, 0, 0]
  qa.fill(0); qb.fill(0)

  for (const c of [a1, a2]) {
    const r = c >> 2, s = c & 3
    availCnt[r]--; availSuit[r] &= ~(1 << s)
    hAcnt[s]++; hAmask[s] |= 1 << r; qa[r]++
  }
  for (const c of [b1, b2]) {
    const r = c >> 2, s = c & 3
    availCnt[r]--; availSuit[r] &= ~(1 << s)
    hBcnt[s]++; hBmask[s] |= 1 << r; qb[r]++
  }
  const minNeed = [
    Math.min(5 - hAcnt[0], 5 - hBcnt[0]),
    Math.min(5 - hAcnt[1], 5 - hBcnt[1]),
    Math.min(5 - hAcnt[2], 5 - hBcnt[2]),
    Math.min(5 - hAcnt[3], 5 - hBcnt[3]),
  ]

  // 预存每个花色的"除 s 外其他花色可用数"（避免内层重复计算）
  const otherAvail = [new Int32Array(13), new Int32Array(13), new Int32Array(13), new Int32Array(13)]
  for (let s = 0; s < 4; s++) {
    const bit = 1 << s
    for (let r = 0; r < 13; r++) otherAvail[s][r] = availCnt[r] - ((availSuit[r] & bit) ? 1 : 0)
  }

  let win = 0, tie = 0, total = 0

  // 临时数组（长度 <= 5）
  const rs = [0, 0, 0, 0, 0]
  const cs = [0, 0, 0, 0, 0]

  for (let idx = 0; idx < NUM_M5; idx++) {
    const len = M5_LEN[idx]
    const base = idx * 5
    let mTotal = 1
    for (let p = 0; p < len; p++) {
      const r = M5_RANKS[base + p]
      const c = M5_COUNTS[base + p]
      const av = availCnt[r]
      if (c > av) { mTotal = 0; break }
      rs[p] = r; cs[p] = c
      mTotal *= BINOM[av][c]
    }
    if (mTotal === 0) continue

    // 计算无同花强度
    for (let p = 0; p < len; p++) { const r = rs[p], c = cs[p]; qa[r] += c; qb[r] += c }
    const nfA = evalQuinary7(qa)
    const nfB = evalQuinary7(qb)
    for (let p = 0; p < len; p++) { const r = rs[p], c = cs[p]; qa[r] -= c; qb[r] -= c }

    // 对每个花色 s，枚举哪些点数贡献了花色 s，且数量 >= minNeed[s]
    let flushUsed = 0
    for (let s = 0; s < 4; s++) {
      const need = minNeed[s]
      if (len < need) continue
      const bit = 1 << s
      // 检查有多少个点数仍有花色 s 可用
      let eligMask = 0, eligCnt = 0
      for (let p = 0; p < len; p++) {
        if (availSuit[rs[p]] & bit) { eligMask |= 1 << p; eligCnt++ }
      }
      if (eligCnt < need) continue
      const oa = otherAvail[s]
      const aNeed = 5 - hAcnt[s], bNeed = 5 - hBcnt[s]
      const aHM = hAmask[s], bHM = hBmask[s]
      // 枚举 eligMask 的子集 sub（且 popcount >= need）
      for (let sub = eligMask; sub; sub = (sub - 1) & eligMask) {
        let pop = 0
        for (let t = sub; t; t &= t - 1) pop++
        if (pop < need) continue
        let w = 1, fMask = 0
        for (let p = 0; p < len; p++) {
          const take = (sub >> p) & 1
          const rem = cs[p] - take
          const r = rs[p]
          if (take) fMask |= 1 << r
          const ways = BINOM[oa[r]][rem]
          if (ways === 0) { w = 0; break }
          w *= ways
        }
        if (w === 0) continue
        flushUsed += w
        const va = pop >= aNeed ? FLUSH[aHM | fMask] : nfA
        const vb = pop >= bNeed ? FLUSH[bHM | fMask] : nfB
        if (va > vb) win += w
        else if (va === vb) tie += w
      }
    }

    const nfCnt = mTotal - flushUsed
    if (nfCnt > 0) {
      if (nfA > nfB) win += nfCnt
      else if (nfA === nfB) tie += nfCnt
    }
    total += mTotal
  }
  return [win, tie, total]
}

// ───────── 花色同构 + A/B 交换对称：返回 [canonicalKey, flipped] ─────────
const PERMS: number[][] = []
;(function gen(a: number[], used: boolean[]) {
  if (a.length === 4) { PERMS.push(a.slice()); return }
  for (let i = 0; i < 4; i++) if (!used[i]) { used[i] = true; a.push(i); gen(a, used); a.pop(); used[i] = false }
})([], [false, false, false, false])

function canonical(a1: number, a2: number, b1: number, b2: number): [string, boolean] {
  let best = ''
  let flipped = false
  for (const p of PERMS) {
    const m = (c: number) => (c & ~3) | p[c & 3]
    let x1 = m(a1), x2 = m(a2), y1 = m(b1), y2 = m(b2)
    if (x1 < x2) [x1, x2] = [x2, x1]
    if (y1 < y2) [y1, y2] = [y2, y1]
    const k1 = String.fromCharCode(65 + x1, 65 + x2, 65 + y1, 65 + y2)
    if (best === '' || k1 < best) { best = k1; flipped = false }
    const k2 = String.fromCharCode(65 + y1, 65 + y2, 65 + x1, 65 + x2)
    if (k2 < best) { best = k2; flipped = true }
  }
  return [best, flipped]
}

// ───────── 多人随机对手：大样本模拟 ─────────
const scT = new Int32Array(4), smT = new Int32Array(4)
function eval7Fast(a: number, b: number, c: number, d: number, e: number, f: number, g: number): number {
  qa.fill(0); scT.fill(0); smT.fill(0)
  const arr = [a, b, c, d, e, f, g]
  for (let i = 0; i < 7; i++) {
    const x = arr[i], r = x >> 2, s = x & 3
    qa[r]++; scT[s]++; smT[s] |= 1 << r
  }
  if (scT[0] >= 5) return FLUSH[smT[0]]
  if (scT[1] >= 5) return FLUSH[smT[1]]
  if (scT[2] >= 5) return FLUSH[smT[2]]
  if (scT[3] >= 5) return FLUSH[smT[3]]
  return evalQuinary7(qa)
}

function simulateVsRandom(cls: number, nOpp: number, trials: number, seed: number): number {
  const rnd = xorshift(seed)
  const combos = classCombos(cls)
  let eq = 0
  const deck = new Int32Array(52)
  for (let t = 0; t < trials; t++) {
    const [c1, c2] = combos[t % combos.length]
    let n = 0
    for (let c = 0; c < 52; c++) if (c !== c1 && c !== c2) deck[n++] = c
    const need = 5 + nOpp * 2
    for (let i = 0; i < need; i++) { const j = i + rnd(n - i); const tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp }
    const b0 = deck[0], b1 = deck[1], b2 = deck[2], b3 = deck[3], b4 = deck[4]
    const hero = eval7Fast(c1, c2, b0, b1, b2, b3, b4)
    let best = 0, cntBest = 0
    for (let o = 0; o < nOpp; o++) {
      const v = eval7Fast(deck[5 + o * 2], deck[6 + o * 2], b0, b1, b2, b3, b4)
      if (v > best) { best = v; cntBest = 1 } else if (v === best) cntBest++
    }
    if (hero > best) eq += 1
    else if (hero === best) eq += 1 / (cntBest + 1)
  }
  return eq / trials
}

// ───────── 主线程 / 工作线程 ─────────
type Job = { kind: 'hu'; keys: string[] } | { kind: 'multi'; items: [number, number][]; trials: number }

if (!isMainThread) {
  const job = workerData as Job
  if (job.kind === 'hu') {
    const out: [string, number, number, number][] = []
    let done = 0
    for (const key of job.keys) {
      const c = [...key].map((ch) => ch.charCodeAt(0) - 65)
      const [w, t, tot] = exactHeadsUpFast(c[0], c[1], c[2], c[3])
      if (tot !== 1712304) throw new Error(`total mismatch ${tot} for ${key}`)
      out.push([key, w, t, tot])
      if (++done % 100 === 0) parentPort!.postMessage({ progress: 100 })
    }
    parentPort!.postMessage({ result: out, progress: done % 100 })
  } else {
    const out: [number, number, number][] = []
    let done = 0
    for (const [cls, nOpp] of job.items) {
      out.push([cls, nOpp, simulateVsRandom(cls, nOpp, job.trials, cls * 31 + nOpp * 7 + 1)])
      if (++done % 10 === 0) parentPort!.postMessage({ progress: 10 })
    }
    parentPort!.postMessage({ result: out, progress: done % 10 })
  }
} else if (process.argv[1]?.includes('gen-preflop')) {
  await main()
}

function runPool<T>(jobs: Job[], total: number, label: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const results: T[] = []
    let done = 0, finished = 0
    const t0 = Date.now()
    let lastLog = 0
    for (const job of jobs) {
      const w = new Worker(new URL(import.meta.url), { workerData: job })
      w.on('message', (m: { progress?: number; result?: T[] }) => {
        if (m.progress) done += m.progress
        if (m.result) { results.push(...m.result); if (++finished === jobs.length) { process.stdout.write(`\n${label} 完成！耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s\n`); resolve(results) } }
        if (Date.now() - lastLog > 2000) {
          lastLog = Date.now()
          const el = (Date.now() - t0) / 1000
          process.stdout.write(`\r${label} ${done}/${total}  已用 ${el.toFixed(0)}s  预计剩余 ${((el / Math.max(done, 1)) * (total - done)).toFixed(0)}s   `)
        }
      })
      w.on('error', reject)
    }
  })
}

async function main() {
  const T = Date.now()
  const threads = Math.max(1, cpus().length - 1)
  console.log(`使用 ${threads} 个线程`)

  // 1) 枚举所有起手牌类对决，按花色同构 + A/B 交换归并
  const pairKeys: Map<string, number>[] = []
  const pairCount = new Float64Array(169 * 169)
  const unique = new Set<string>()
  for (let c1 = 0; c1 < 169; c1++) {
    const A = classCombos(c1)
    for (let c2 = c1; c2 < 169; c2++) {
      const B = classCombos(c2)
      const m = new Map<string, number>()
      let cnt = 0
      for (const [a1, a2] of A) for (const [b1, b2] of B) {
        if (a1 === b1 || a1 === b2 || a2 === b1 || a2 === b2) continue
        const [k, flip] = canonical(a1, a2, b1, b2)
        const tk = flip ? '!' + k : k
        m.set(tk, (m.get(tk) ?? 0) + 1)
        unique.add(k)
        cnt++
      }
      pairKeys[c1 * 169 + c2] = m
      pairCount[c1 * 169 + c2] = pairCount[c2 * 169 + c1] = cnt
    }
  }
  console.log(`起手牌类对决 ${169 * 170 / 2} 组，本质不同的对局 ${unique.size} 个（每个精确等价于 1,712,304 种公共牌）`)

  // 2) 并行精确计算
  const keys = [...unique]
  const buckets: string[][] = Array.from({ length: threads }, () => [])
  keys.forEach((k, i) => buckets[i % threads].push(k))
  const huRes = await runPool<[string, number, number, number]>(buckets.map((b) => ({ kind: 'hu', keys: b })), keys.length, 'D2 精确计算')
  const resMap = new Map(huRes.map((r) => [r[0], r]))

  // 3) 汇总到 169×169
  const WIN = new Float64Array(169 * 169), TIE = new Float64Array(169 * 169)
  for (let c1 = 0; c1 < 169; c1++) for (let c2 = c1; c2 < 169; c2++) {
    const m = pairKeys[c1 * 169 + c2]
    let w = 0, t = 0, tot = 0
    for (const [tk, cnt] of m) {
      const flip = tk[0] === '!'
      const k = flip ? tk.slice(1) : tk
      const r = resMap.get(k)!
      const rw = (flip ? r[3] - r[1] - r[2] : r[1]) / r[3]
      const rt = r[2] / r[3]
      w += rw * cnt; t += rt * cnt; tot += cnt
    }
    if (tot === 0) continue
    w /= tot; t /= tot
    WIN[c1 * 169 + c2] = w; TIE[c1 * 169 + c2] = t
    WIN[c2 * 169 + c1] = 1 - w - t; TIE[c2 * 169 + c1] = t
  }

  // 4) D3：vs 1 个随机对手（精确，由 D2 按组合数加权）
  const VS = new Float64Array(169 * 8)
  for (let c1 = 0; c1 < 169; c1++) {
    let e = 0, tot = 0
    for (let c2 = 0; c2 < 169; c2++) {
      const n = pairCount[c1 * 169 + c2]
      e += (WIN[c1 * 169 + c2] + TIE[c1 * 169 + c2] / 2) * n
      tot += n
    }
    VS[c1 * 8] = e / tot
  }
  // vs 2~8 个随机对手（大样本模拟：200,000 次/组，标准误差 < 0.1%）
  const TRIALS = 200000
  const items: [number, number][] = []
  for (let n = 2; n <= 8; n++) for (let c = 0; c < 169; c++) items.push([c, n])
  const mb: [number, number][][] = Array.from({ length: threads }, () => [])
  items.forEach((it, i) => mb[i % threads].push(it))
  const multi = await runPool<[number, number, number]>(mb.map((b) => ({ kind: 'multi', items: b, trials: TRIALS })), items.length, 'D3 多人模拟')
  for (const [c, n, e] of multi) VS[c * 8 + (n - 1)] = e

  // 5) 输出
  const q16 = (a: Float64Array) => { const u = new Uint16Array(a.length); a.forEach((v, i) => (u[i] = Math.round(v * 60000))); return Buffer.from(u.buffer).toString('base64') }
  const out = `// 自动生成，请勿手改。生成脚本：scripts/gen-preflop.ts（耗时 ${((Date.now() - T) / 1000).toFixed(0)} 秒）
// D2 翻前全量胜率库：169×169，每组等价穷举全部 1,712,304 种公共牌，本质不同对局 ${unique.size} 个
// D3 vs 随机对手：1 人为精确值，2~8 人为每手牌 ${TRIALS.toLocaleString()} 次模拟
// 数值以 Uint16 存储，真实值 = 存储值 / 60000
export const PREFLOP_SCALE = 60000
export const PREFLOP_UNIQUE_MATCHUPS = ${unique.size}
export const VS_RANDOM_TRIALS = ${TRIALS}
export const WIN_B64 = '${q16(WIN)}'
export const TIE_B64 = '${q16(TIE)}'
export const VS_RANDOM_B64 = '${q16(VS)}'
`
  writeFileSync(new URL('../src/data/preflopEquity.ts', import.meta.url), out)
  console.log(`完成，总耗时 ${((Date.now() - T) / 1000).toFixed(0)} 秒`)
  const show = (la: string, lb: string) => {
    const a = classFromLabel(la), b = classFromLabel(lb)
    const w = WIN[a * 169 + b], t = TIE[a * 169 + b]
    console.log(`${la} vs ${lb}: win ${(w * 100).toFixed(2)}% tie ${(t * 100).toFixed(2)}% eq ${((w + t / 2) * 100).toFixed(2)}%`)
  }
  show('AA', 'KK')
  show('AKs', 'QQ')
  show('AKs', '76s')
  show('72o', 'AA')
  console.log('AA vs 1 随机:', (VS[0] * 100).toFixed(2) + '%', ' 72o vs 1 随机:', (VS[classFromLabel('72o') * 8] * 100).toFixed(2) + '%')
  void quinaryIndex
}
